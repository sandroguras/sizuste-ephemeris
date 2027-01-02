// SPDX-License-Identifier: GPL-3.0-only
// Compare the current Uranus and Neptune centers with the Phase 44 ones against JPL Horizons.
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
	orbits45: load('tests/fixtures/orbits45.json'),
	orbits45b: load('tests/fixtures/orbits45b.json')
};
assert.deepEqual(
	Object.values(fixtures).map((rows) => rows.length),
	[54, 48, 40, 24]
);
const natal = load<HeliocentricMetadata>('data/natal.json'),
	orbits = load<FixedOrbitMetadata>('data/orbits.json'),
	bytes = readFileSync('data/orbits.bin'),
	previous = load<Record<string, CenterModel>>('tests/fixtures/outer44.json');

const earth = 14,
	outer = [7, 8],
	ids = [2, 3, 4, 5, 6, 7, 8, 9, 14],
	planets = ids.filter((id) => id !== earth);
assert.deepEqual(Object.keys(previous).sort(), outer.map(String), 'Invalid baseline bodies');
for (const id of outer) {
	const model = previous[id];
	assert.ok(model.mean.length === 3 && model.mean.every(Number.isFinite), 'Invalid baseline mean ' + id);
	assert.ok(
		model.terms.length > 0 && model.terms.every((r) => r.length === 7 && r.every(Number.isFinite)),
		'Invalid baseline terms ' + id
	);
	// Identical centers would make the comparison meaningless.
	assert.ok(orbits.centers[id], 'Missing center ' + id);
	assert.notDeepEqual(orbits.centers[id], model, 'Unchanged center ' + id);
}

// Restore only the two changed tracks and their previous center models.
const tracks = load<FixedOrbitMetadata['tracks']>('tests/fixtures/tracks44.json');
const start = orbits.tracks[7].offset,
	end = orbits.tracks[9].offset;
const old = Buffer.concat([
	bytes.subarray(0, start),
	readFileSync('tests/fixtures/outer44.bin'),
	bytes.subarray(end)
]);
const shift = old.length - bytes.length;
const baseline = {
	...orbits,
	nutationOffset: orbits.nutationOffset + shift,
	tracks: { ...orbits.tracks, ...tracks, 9: { ...orbits.tracks[9], offset: end + shift } },
	centers: { ...orbits.centers, ...previous }
};
assert.ok(shift >= 0);
const engines: Record<string, OrbitFunction> = {
	current: makeHeliocentric(natal, orbits, bytes).fixed,
	baseline: makeHeliocentric(natal, baseline, old).fixed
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
		assert.deepEqual(
			states.map((r) => r[0]).sort((a, b) => a - b),
			ids,
			'Invalid bodies ' + t
		);
		for (const r of states)
			assert.ok(r.length === 9 && r.every(Number.isFinite), 'Invalid state ' + t + ' ' + r[0]);
		const jpl = new Map(states.map((r) => [r[0], r]));
		const bounds = pairs.filter(([a, b]) => a === earth || b === earth);
		assert.deepEqual(
			bounds.map(([a, b]) => (a === earth ? b : a)).sort((a, b) => a - b),
			planets,
			'Invalid pairs ' + t
		);
		for (const [a, b, low, high] of bounds)
			assert.ok(low >= 0 && low < high && Number.isFinite(high), `Invalid bounds ${t} ${a} ${b}`);

		const origin = jpl.get(earth)!.slice(1, 4);
		for (const [name, fixed] of Object.entries(engines)) {
			for (const id of outer) {
				const reference = jpl.get(id)!,
					s = relativeState(fixed, t, id, 0);
				add(name, [`${fixture}/sun/${id}/km`], km * distance(s.position, reference.slice(1, 4)));
				add(name, [`${fixture}/sun/${id}/mps`], mps * distance(s.velocity, reference.slice(4, 7)));
			}
			for (const [a, b, low, high] of bounds) {
				const id = a === earth ? b : a,
					expected = jpl
						.get(id)!
						.slice(1, 4)
						.map((x, i) => x - origin[i]),
					r = extrema(fixed, t, id, earth, options);
				for (const [kind, error] of [
					['earth', distance(relativeState(fixed, t, id, earth).position, expected)],
					['minimum', r.minimum - low],
					['maximum', r.maximum - high]
				] as const)
					add(name, [`${fixture}/${kind}/${id}`, `${fixture}/${kind}/all`], km * error);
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

// Every metric must cover every epoch in both engines.
const expected: Record<string, number> = {};
for (const [fixture, { length }] of Object.entries(fixtures)) {
	for (const id of outer) for (const unit of ['km', 'mps']) expected[`${fixture}/sun/${id}/${unit}`] = length;
	for (const kind of ['earth', 'minimum', 'maximum']) {
		expected[`${fixture}/${kind}/all`] = planets.length * length;
		for (const id of planets) expected[`${fixture}/${kind}/${id}`] = length;
	}
}
for (const name of names)
	assert.deepEqual(
		Object.fromEntries(Object.entries(errors[name]).map(([key, e]) => [key, e.n])),
		expected,
		name + ' coverage'
	);

for (const fixture of Object.keys(fixtures)) {
	for (const key of ['sun/7/km', 'sun/8/km', 'sun/8/mps', 'maximum/8']) {
		const path = fixture + '/' + key;
		assert.ok(errors.current[path].median < errors.baseline[path].median, path);
	}
}
console.table(
	Object.fromEntries(
		Object.entries(errors.current).map(([key, e]) => {
			const b = errors.baseline[key];
			return [key, { ...e, oldMedian: b.median, oldP95: b.p95, oldMax: b.max }];
		})
	)
);
if (process.argv.includes('--write'))
	writeFileSync(
		'benchmarks/outer45.json',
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
