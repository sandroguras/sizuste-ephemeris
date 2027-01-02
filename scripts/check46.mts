// SPDX-License-Identifier: GPL-3.0-only
// Compare the current Uranus center with the Phase 45 one against JPL Horizons.
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { makeHeliocentric } from './ephemeris-lab/longitude.mjs';
import type { HeliocentricMetadata } from './ephemeris-lab/longitude.mjs';
import { relativeState, extrema } from '../relative42.mjs';
import type { CenterModel, FixedOrbitMetadata, OrbitFunction } from '../orbit-frame.mjs';

/** States are [id, x, y, z, vx, vy, vz, q, Q], pairs are [id, id, minimum, maximum]. */
type Row = { tt: number; states: number[][]; pairs: number[][] };
const load = <T,>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;
const counts: Record<string, number> = {
	orbits42: 54,
	orbits44: 48,
	orbits44b: 24,
	orbits45: 40,
	orbits45b: 24,
	orbits46: 40,
	orbits46b: 24
};
const fixtures = Object.entries(counts).map(([name, count]) => {
	const rows = load<Row[]>(`tests/fixtures/${name}.json`);
	assert.equal(rows.length, count, 'Invalid epoch count ' + name);
	return { name, rows };
});
const natal = load<HeliocentricMetadata>('data/natal.json'),
	orbits = load<FixedOrbitMetadata>('data/orbits.json'),
	bytes = readFileSync('data/orbits.bin'),
	previous = load<CenterModel>('tests/fixtures/uranus45.json');

const earth = 14,
	uranus = 7,
	ids = [2, 3, 4, 5, 6, 7, 8, 9, 14];
const current = orbits.centers[uranus];
assert.ok(current, 'Missing current center');
for (const [name, { mean, terms }] of Object.entries({ current, previous })) {
	assert.ok(mean.length === 3 && mean.every(Number.isFinite), 'Invalid mean ' + name);
	assert.ok(
		terms.length > 0 && terms.every((r) => r.length === 7 && r.every(Number.isFinite)),
		'Invalid terms ' + name
	);
}
// Identical centers would make the comparison meaningless.
assert.notDeepEqual(current, previous, 'Unchanged Uranus center');

// Both engines share the binary tracks. Only the Uranus center differs.
const baseline: FixedOrbitMetadata = { ...orbits, centers: { ...orbits.centers, [uranus]: previous } };
const engines: Record<string, OrbitFunction> = {
	current: makeHeliocentric(natal, orbits, bytes).fixed,
	baseline: makeHeliocentric(natal, baseline, bytes).fixed
};
const names = Object.keys(engines);

const km = 149597870.7,
	mps = (km * 1000) / 86400,
	options = { mass: 'horizons' } as const;
const metrics = ['sun/7/km', 'sun/7/mps', 'minimum/7', 'maximum/7'] as const;
const samples: Record<string, Record<string, number[]>> = Object.fromEntries(names.map((name) => [name, {}]));
const distance = (a: number[], b: number[]) => Math.hypot(...a.map((x, i) => x - b[i]));

const epochs = new Set<number>();
for (const { name: fixture, rows } of fixtures)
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
		const bounds = pairs.filter(([a, b]) => (a === earth && b === uranus) || (a === uranus && b === earth));
		assert.equal(bounds.length, 1, 'Invalid pairs ' + t);
		const [, , low, high] = bounds[0];
		assert.ok(low >= 0 && low < high && Number.isFinite(high), 'Invalid bounds ' + t);

		const reference = states.find((r) => r[0] === uranus)!;
		for (const [name, fixed] of Object.entries(engines)) {
			const s = relativeState(fixed, t, uranus, 0),
				r = extrema(fixed, t, uranus, earth, options);
			const errors: Record<(typeof metrics)[number], number> = {
				'sun/7/km': km * distance(s.position, reference.slice(1, 4)),
				'sun/7/mps': mps * distance(s.velocity, reference.slice(4, 7)),
				'minimum/7': km * Math.abs(r.minimum - low),
				'maximum/7': km * Math.abs(r.maximum - high)
			};
			for (const metric of metrics) {
				assert.ok(Number.isFinite(errors[metric]), [name, t, metric].join(' '));
				for (const group of [fixture, 'pooled']) (samples[name][`${group}/${metric}`] ??= []).push(errors[metric]);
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
const groups: Record<string, number> = { ...counts, pooled: Object.values(counts).reduce((a, b) => a + b, 0) };
const expected = Object.fromEntries(
	Object.entries(groups).flatMap(([group, n]) => metrics.map((metric) => [`${group}/${metric}`, n]))
);
for (const name of names)
	assert.deepEqual(
		Object.fromEntries(Object.entries(errors[name]).map(([key, e]) => [key, e.n])),
		expected,
		name + ' coverage'
	);

// Require smaller pooled errors across the distribution, plus a median
// improvement on each new split. Keep the optional metadata within v0.45.
for (const metric of metrics) {
	for (const stat of ['median', 'p95', 'max'] as const) {
		const key = 'pooled/' + metric;
		assert.ok(errors.current[key][stat] < errors.baseline[key][stat], key + ' ' + stat);
	}
	for (const group of ['orbits46', 'orbits46b']) {
		const key = group + '/' + metric;
		assert.ok(errors.current[key].median < errors.baseline[key].median, key);
	}
}
assert.ok(readFileSync('data/orbits.json').length <= 50484, 'Phase 45 metadata budget');

console.table(
	Object.fromEntries(
		Object.keys(expected).map((key) => {
			const b = errors.baseline[key];
			return [key, { ...errors.current[key], oldMedian: b.median, oldP95: b.p95, oldMax: b.max }];
		})
	)
);
if (process.argv.includes('--write'))
	writeFileSync(
		'benchmarks/uranus46.json',
		JSON.stringify({ node: process.version, mass: options.mass, epochs: groups, errors }, null, 2) + '\n'
	);
