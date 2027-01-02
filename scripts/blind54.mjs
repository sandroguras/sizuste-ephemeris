// SPDX-License-Identifier: GPL-3.0-only
// Recompute the Phase 54 blind comparison with JPL Horizons and check it against the saved report.
//   node scripts/blind54.mjs
// Options:
//   --runtime <checkout>  also score that release, 0.49.0, 0.50.0 or 0.53.0. May be repeated.
//   --swiss               also score Swiss Ephemeris without satellite files. Needs npm ci.
//   --satellites          as --swiss, and with satellite files sepm9599 to sepm9999 from .cache/lab
//   --timing              warm timings of every engine above. They are printed and not checked.
// The dates were blind until 2027-01-02. They now guard against regressions, and nothing here
// writes the saved results. A newer model needs new dates for a blind test.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { loadavg } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import assert from 'node:assert/strict';
import * as live from '../index.mjs';
import { orbitMu } from '../elements.mjs';
import { ellipseExtrema } from '../extrema42.mjs';
import { differences, earth, losses, planets, refitted, regressions, score, summarize, tolerances } from './score54.mjs';

const file = (path) => readFileSync(new URL('../' + path, import.meta.url));
const json = (path) => JSON.parse(file(path).toString());
export const loadReport = () => json('benchmarks/blind54.json');
export const loadProtocol = () => json('benchmarks/protocol54.json');
/** A sealed file, after checking that it is the one sealed before any result was known. */
export function sealed(name) {
	const { path, sha256 } = loadProtocol().seal[name];
	assert.equal(createHash('sha256').update(file(path)).digest('hex'), sha256, path + ' differs from the seal');
	return json(path);
}

const names = {
	stock: 'Swiss barycenters, no satellite files',
	satellites: 'Swiss centers, satellite files',
	native: 'Swiss native distances, barycenters'
};
const ids = planets.map(([id]) => id),
	others = ids.filter((id) => id !== earth),
	outer = (id) => id >= 5 && id <= 9;
const state = (r) => ({ position: r.slice(1, 4), velocity: r.slice(4, 7) });
const add = (a, b) => ({
	position: a.position.map((x, i) => x + b.position[i]),
	velocity: a.velocity.map((x, i) => x + b.velocity[i])
});
const horizonsMu = (id) => orbitMu(id, { mass: 'horizons' }),
	systemMu = (id) => orbitMu(id, { mass: outer(id) ? 'system' : 'horizons' });
const solve = (a, b, id, mu) => ellipseExtrema(a, b, mu(id), horizonsMu(earth));

/** Horizons planet centers and ellipse bounds, the main reference. */
export const centers = (rows) =>
	rows.map(({ tt, states, pairs }) => ({
		tt,
		states: new Map(states.map((r) => [r[0], state(r)])),
		bounds: new Map(
			pairs
				.filter(([a, b]) => a === earth || b === earth)
				.map(([a, b, minimum, maximum]) => [a === earth ? b : a, { minimum, maximum }])
		)
	}));
/**
 * What Swiss itself represents. Horizons takes Uranus and Neptune centers from newer satellite
 * solutions, thousands of km from DE441, and Swiss follows an older DE solution.
 *   de441Center      DE441 barycenter plus the center offset of the satellite solution
 *   de441Barycenter  DE441 system barycenters for Jupiter to Pluto
 */
function matched(reference, barycenters) {
	const make = (pick, mu) =>
		reference.map(({ tt, states: known }, i) => {
			const row = barycenters[i];
			assert.equal(row.tt, tt, 'Barycenter dates');
			const find = (rows, id) => state(rows.find((r) => r[0] === id));
			const states = new Map(ids.map((id) => [id, outer(id) ? pick((key) => find(row[key], id)) : known.get(id)]));
			return { tt, states, bounds: new Map(others.map((id) => [id, solve(states.get(id), states.get(earth), id, mu)])) };
		});
	return {
		de441Center: make((get) => add(get('states'), get('offsets')), horizonsMu),
		de441Barycenter: make((get) => get('states'), systemMu)
	};
}
export const engine = (api) => ({
	state: (tt, id) => api.planetCenteredTT(tt, id, 0),
	bounds: (tt, id) => api.orbitalDistancesTT(tt, id, earth, { mass: 'horizons' })
});
/** Swiss states through the ellipse solver of Sizuste, unchanged since 0.49.0. */
const solved = ({ state }, mu = horizonsMu) => ({
	state,
	bounds: (tt, id) => solve(state(tt, id), state(tt, earth), id, mu)
});

export const lost = (l, only) => l.dates.reduce((n, d) => n + (!only || only.includes(d.name) ? d.lost : 0), 0);
/** Warm batches in one process. The order rotates so that no engine always runs first. */
function timing(engines, inputs, rounds = 9, warmup = 2) {
	const keys = Object.keys(engines),
		times = Object.fromEntries(keys.map((k) => [k, []]));
	let sum = 0;
	for (let k = 0; k < rounds + warmup; k++)
		for (let j = 0; j < keys.length; j++) {
			const key = keys[(j + k) % keys.length],
				start = performance.now();
			for (const [tt, id] of inputs) sum += engines[key](tt, id);
			if (k >= warmup) times[key].push(performance.now() - start);
		}
	assert.ok(Number.isFinite(sum));
	return Object.fromEntries(
		keys.map((k) => [k, { usPerCall: +((1000 * times[k].toSorted((a, b) => a - b)[rounds >> 1]) / inputs.length).toFixed(3) }])
	);
}

if (import.meta.main) {
	const { values } = parseArgs({
		options: {
			runtime: { type: 'string', multiple: true, default: [] },
			swiss: { type: 'boolean', default: false },
			satellites: { type: 'boolean', default: false },
			timing: { type: 'boolean', default: false }
		}
	});
	const report = loadReport(),
		rows = sealed('fixture'),
		reference = centers(rows),
		runtimes = {};
	for (const path of values.runtime) {
		const { version } = JSON.parse(readFileSync(resolve(path, 'package.json'), 'utf8'));
		assert.ok(report.runtimes['v' + version], 'No saved result for ' + version);
		runtimes['v' + version] = engine(await import(pathToFileURL(resolve(path, 'index.mjs')).href));
	}
	// The saved report calls the frozen 0.54.0 model the candidate.
	runtimes.candidate = engine(live);
	const swiss = values.swiss || values.satellites ? await (await import('./swiss54.mjs')).loadSwiss(values.satellites) : undefined;
	const engines = { ...runtimes };
	if (swiss) {
		engines[names.stock] = solved(swiss.stock);
		engines[names.native] = { bounds: swiss.native };
		if (values.satellites) engines[names.satellites] = solved(swiss.satellites);
	}
	const run = () => Object.fromEntries(Object.entries(engines).map(([name, e]) => [name, score(e, reference)])),
		samples = swiss ? swiss.guarded(run) : run();
	const problems = [];
	for (const [name, s] of Object.entries(samples))
		problems.push(...differences(report.centers[name], summarize(s)).map((text) => `${name}: ${text}`));
	if (swiss) {
		const { de441Center, de441Barycenter } = matched(reference, sealed('barycenters'));
		const pairs = { 'Swiss barycenters vs DE441 barycenters': [solved(swiss.stock, systemMu), de441Barycenter] };
		if (values.satellites) pairs['Swiss centers vs DE441 centers'] = [solved(swiss.satellites), de441Center];
		for (const [name, [e, r]] of Object.entries(pairs)) {
			const now = swiss.guarded(() => summarize(score(e, r)));
			problems.push(...differences(report.matched[name], now).map((text) => `${name}: ${text}`));
			console.log(name + ', largest position error in km');
			console.table(Object.fromEntries(Object.entries(now).map(([p, m]) => [p, +(m.position.max / 1000).toPrecision(4)])));
		}
	}
	const now = summarize(samples.candidate);
	problems.push(...regressions(report.centers['v0.53.0'], now).map((text) => 'Against v0.53.0: ' + text));
	console.table(
		Object.fromEntries(
			Object.entries(now).flatMap(([name, m]) =>
				Object.entries(m).map(([metric, s]) => {
					const old = report.centers['v0.53.0'][name][metric];
					return [`${name}/${metric}`, { ...s, oldMedian: old.median, oldP95: old.p95, oldMax: old.max }];
				})
			)
		)
	);
	// Single dates can be worse even where every statistic improves. Print them all.
	for (const [name, other] of Object.entries(samples)) {
		if (name === 'candidate') continue;
		const found = losses(samples.candidate, other),
			saved = report.losses['candidate vs ' + name],
			real = name.startsWith('Swiss') ? undefined : refitted;
		console.log(
			`\nWorse than ${name} on ${lost(found)} of ${found.dates.reduce((n, d) => n + d.of, 0)} single comparisons` +
				(real ? `, ${lost(found, real)} of them for ${real.join(' and ')}` : '')
		);
		console.table(found.dates.filter((d) => d.worst && d.worst.ours - d.worst.theirs > tolerances[d.metric]).map(({ worst, ...d }) => ({ ...d, ...worst })));
		// Equal models differ only by rounding, which may depend on the math library.
		if (lost(found, real) !== lost(saved, real)) problems.push(`${name}: ${lost(found, real)} losses, saved ${lost(saved, real)}`);
	}
	if (values.timing) {
		const byDate = rows.flatMap((r) => ids.map((id) => [r.tt, id])),
			byPlanet = ids.flatMap((id) => rows.map((r) => [r.tt, id])),
			pairs = rows.flatMap((r) => others.map((id) => [r.tt, id]));
		const before = loadavg(),
			own = (pick) => Object.fromEntries(Object.entries(runtimes).map(([k, e]) => [k, pick(e)]));
		const states = own((e) => (tt, id) => e.state(tt, id).position[0]),
			distances = own((e) => (tt, id) => e.bounds(tt, id).minimum);
		if (swiss) {
			states[names.stock] = (tt, id) => swiss.stock.raw(tt, id).longitude;
			if (values.satellites) states[names.satellites] = (tt, id) => swiss.satellites.raw(tt, id).longitude;
			distances[names.native] = (tt, id) => swiss.native(tt, id).minimum;
		}
		for (const [name, e, inputs] of [
			['States, same date', states, byDate],
			['States, changing date', states, byPlanet],
			['Earth distances', distances, pairs]
		]) {
			console.log('\n' + name);
			console.table(timing(e, inputs));
		}
		console.log('load', before, loadavg());
	}
	assert.deepEqual(problems, [], 'The saved blind result was not reproduced');
	console.log('\nSaved blind results reproduced for ' + Object.keys(samples).join('; '));
}
