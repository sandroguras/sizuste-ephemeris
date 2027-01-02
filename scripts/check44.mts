// SPDX-License-Identifier: GPL-3.0-only
// Compare the current Jupiter center with the Phase 43 one against JPL Horizons.
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { makeHeliocentric } from './ephemeris-lab/longitude.mjs';
import type { HeliocentricMetadata } from './ephemeris-lab/longitude.mjs';
import { relativeState, extrema } from '../relative42.mjs';
import type { CenterModel, FixedOrbitMetadata, OrbitFunction } from '../orbit-frame.mjs';

/** States are [id, x, y, z, vx, vy, vz, q, Q], pairs are [id, id, minimum, maximum]. */
type Row = { tt: number; states: number[][]; pairs: number[][] };
const load = <T,>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;
const fixtures: Record<string, Row[]> = {
	orbits42: load('tests/fixtures/orbits42.json'),
	orbits44: load('tests/fixtures/orbits44.json'),
	orbits44b: load('tests/fixtures/orbits44b.json')
};
const natal = load<HeliocentricMetadata>('data/natal.json'),
	orbits = load<FixedOrbitMetadata>('data/orbits.json'),
	bytes = readFileSync('data/orbits.bin'),
	previous = load<CenterModel>('tests/fixtures/jupiter43.json');

const pluto = load<CenterModel>('tests/fixtures/pluto43.json');
assert.equal(pluto.terms.length, 42);
assert.equal(orbits.centers[9]?.terms.length, 42);
assert.equal(orbits.centers[5]?.terms.length, 72);
const jupiter = 5,
	earth = 14,
	ids = [2, 3, 4, 5, 6, 7, 8, 9, 14];
assert.ok(previous.mean.length === 3 && previous.mean.every(Number.isFinite), 'Invalid baseline mean');
assert.ok(
	previous.terms.length > 0 && previous.terms.every((r) => r.length === 7 && r.every(Number.isFinite)),
	'Invalid baseline terms'
);
assert.notDeepEqual(orbits.centers[jupiter], previous, 'The Jupiter center has not changed');

// Hold Neptune at its archived value on both sides of the Jupiter/Pluto
// comparison. A moving third planet can determine both middle observations
// of the all-planet median. Test today's aggregate separately against v0.47.
const shared = { ...orbits.centers, 8: load<CenterModel>('tests/fixtures/neptune47.json') };
const engines: Record<string, OrbitFunction> = {
	latest: makeHeliocentric(natal, orbits, bytes).fixed,
	current: makeHeliocentric(natal, { ...orbits, centers: shared }, bytes).fixed,
	baseline: makeHeliocentric(natal, { ...orbits, centers: { ...shared, [jupiter]: previous, 9: pluto } }, bytes)
		.fixed
};
const names = Object.keys(engines);

const km = 149597870.7,
	mps = (km * 1000) / 86400,
	options = { mass: 'horizons' } as const;
const samples: Record<string, Record<string, number[]>> = Object.fromEntries(names.map((name) => [name, {}]));
function add(name: string, keys: string[], error: number) {
	assert.ok(Number.isFinite(error), name + ' ' + keys[0]);
	for (const key of keys) (samples[name][key] ??= []).push(Math.abs(error));
}
const distance = (a: number[], b: number[]) => Math.hypot(...a.map((x, i) => x - b[i]));

const epochs = new Set<number>();
for (const [fixture, rows] of Object.entries(fixtures))
	for (const { tt: t, states, pairs } of rows) {
		assert.ok(Number.isFinite(t) && !epochs.has(t), 'Invalid or repeated epoch ' + t);
		epochs.add(t);
		const jpl = new Map(states.map((r) => [r[0], r]));
		assert.deepEqual(
			states.map((r) => r[0]).sort((a, b) => a - b),
			ids
		);
		for (const r of states)
			assert.ok(r.length === 9 && r.every(Number.isFinite), 'Invalid state ' + t + ' ' + r[0]);
		const bounds = pairs.filter(([a, b]) => a === earth || b === earth);
		assert.deepEqual(
			bounds.map(([a, b]) => (a === earth ? b : a)).sort((a, b) => a - b),
			ids.filter((id) => id !== earth)
		);
		for (const [name, fixed] of Object.entries(engines)) {
			const pv = relativeState(fixed, t, 9, 0);
			add(name, [fixture + '/pluto/km'], km * distance(pv.position, jpl.get(9)!.slice(1, 4)));
			add(name, [fixture + '/pluto/mps'], mps * distance(pv.velocity, jpl.get(9)!.slice(4, 7)));
			const reference = jpl.get(jupiter)!,
				s = relativeState(fixed, t, jupiter, 0);
			add(name, [fixture + '/sun/km'], km * distance(s.position, reference.slice(1, 4)));
			add(name, [fixture + '/sun/mps'], mps * distance(s.velocity, reference.slice(4, 7)));
			for (const id of ids)
				for (const center of ids) {
					if (id === center) continue;
					const a = jpl.get(id)!,
						b = jpl.get(center)!;
					const expected = [1, 2, 3].map((k) => a[k] - b[k]);
					add(
						name,
						[fixture + '/relative/' + id, fixture + '/relative/all'],
						km * distance(relativeState(fixed, t, id, center).position, expected)
					);
				}
			for (const [a, b, low, high] of bounds) {
				assert.ok(low >= 0 && low < high && Number.isFinite(high), 'Invalid bounds ' + t);
				const id = a === earth ? b : a,
					r = extrema(fixed, t, id, earth, options);
				for (const [kind, error] of [
					['minimum', r.minimum - low],
					['maximum', r.maximum - high]
				] as const)
					add(name, [fixture + '/' + kind + '/' + id, fixture + '/' + kind + '/all'], km * error);
			}
		}
	}

function summary(values: number[]) {
	values.sort((a, b) => a - b);
	const n = values.length;
	return {
		n,
		median: (values[Math.floor((n - 1) / 2)] + values[Math.floor(n / 2)]) / 2,
		p95: values[Math.ceil(n * 0.95) - 1],
		max: values[n - 1]
	};
}
const errors = Object.fromEntries(
	names.map((name) => [
		name,
		Object.fromEntries(Object.entries(samples[name]).map(([key, values]) => [key, summary(values)]))
	])
);
console.table(
	Object.fromEntries(
		Object.entries(errors.current).map(([key, e]) => {
			const b = errors.baseline[key];
			return [key, { ...e, oldMedian: b.median, oldP95: b.p95, oldMax: b.max }];
		})
	)
);

assert.deepEqual(
	Object.values(fixtures).map((rows) => rows.length),
	[54, 48, 24]
);
for (const [fixture, { length }] of Object.entries(fixtures)) {
	const expected: Record<string, number> = {
		'pluto/km': length,
		'pluto/mps': length,
		'sun/km': length,
		'sun/mps': length,
		'relative/all': 72 * length
	};
	for (const id of ids) expected['relative/' + id] = 8 * length;
	for (const kind of ['minimum', 'maximum']) {
		expected[kind + '/all'] = 8 * length;
		for (const id of ids) if (id !== earth) expected[kind + '/' + id] = length;
	}
	for (const name of names) {
		const counts = Object.entries(errors[name]).filter(([key]) => key.startsWith(fixture + '/'));
		assert.deepEqual(Object.fromEntries(counts.map(([key, e]) => [key.slice(fixture.length + 1), e.n])), expected);
	}
	const aggregate = fixture + '/maximum/all';
	assert.ok(errors.latest[aggregate].median < errors.current[aggregate].median, aggregate + ' vs v0.47');
	// Guard both refits against the preceding stable release.
	for (const key of ['sun/km', 'sun/mps', 'pluto/km', 'pluto/mps', 'maximum/all', 'relative/' + jupiter]) {
		const path = fixture + '/' + key;
		assert.ok(errors.current[path].median < errors.baseline[path].median, path + ' median');
	}
}
if (process.argv.includes('--write'))
	writeFileSync(
		'benchmarks/jupiter44.json',
		JSON.stringify(
			{
				node: process.version,
				mass: options.mass,
				epochs: Object.fromEntries(Object.entries(fixtures).map(([key, rows]) => [key, rows.length])),
				errors
			},
			null,
			2
		) + '\n'
	);
