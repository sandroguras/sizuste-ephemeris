// SPDX-License-Identifier: GPL-3.0-only
// Compare the current Uranus and Neptune centers with the Phase 46 ones against JPL Horizons.
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { makeHeliocentric } from './ephemeris-lab/longitude.mjs';
import type { HeliocentricMetadata } from './ephemeris-lab/longitude.mjs';
import { relativeState, extrema } from '../relative42.mjs';
import type { CenterModel, FixedOrbitMetadata, OrbitFunction } from '../orbit-frame.mjs';

/** States are [id, x, y, z, vx, vy, vz, q, Q], pairs are [id, id, minimum, maximum]. */
type Row = { tt: number; states: number[][]; pairs: number[][] };
type Sample = { tt: number; error: number };
const load = <T,>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;
const counts: Record<string, number> = {
	orbits42: 54,
	orbits44: 48,
	orbits44b: 24,
	orbits45: 40,
	orbits45b: 24,
	orbits46: 40,
	orbits46b: 24,
	orbits47: 40,
	orbits47b: 24,
	orbits47edges: 24
};
const fixtures = Object.entries(counts).map(([name, count]) => {
	const rows = load<Row[]>(`tests/fixtures/${name}.json`);
	assert.equal(rows.length, count, 'Invalid epoch count ' + name);
	return { name, rows };
});
const natal = load<HeliocentricMetadata>('data/natal.json'),
	orbits = load<FixedOrbitMetadata>('data/orbits.json'),
	bytes = readFileSync('data/orbits.bin'),
	previous = load<Record<string, CenterModel>>('tests/fixtures/outer46.json');

const earth = 14,
	outer = [7, 8],
	ids = [2, 3, 4, 5, 6, 7, 8, 9, 14];
assert.deepEqual(Object.keys(previous).sort(), outer.map(String), 'Invalid baseline bodies');
for (const id of outer) {
	const current = orbits.centers[id];
	assert.ok(current, 'Missing current center ' + id);
	for (const [name, { mean, terms }] of Object.entries({ current, previous: previous[id] })) {
		assert.ok(mean.length === 3 && mean.every(Number.isFinite), `Invalid mean ${name} ${id}`);
		assert.ok(
			terms.length > 0 && terms.every((r) => r.length === 7 && r.every(Number.isFinite)),
			`Invalid terms ${name} ${id}`
		);
	}
	// Identical centers would make the comparison meaningless.
	assert.notDeepEqual(current, previous[id], 'Unchanged center ' + id);
}

// Both engines share the binary tracks. Only the two centers differ.
const baseline: FixedOrbitMetadata = { ...orbits, centers: { ...orbits.centers, ...previous } };
const engines: Record<string, OrbitFunction> = {
	current: makeHeliocentric(natal, orbits, bytes).fixed,
	baseline: makeHeliocentric(natal, baseline, bytes).fixed
};
const names = Object.keys(engines);

const km = 149597870.7,
	mps = (km * 1000) / 86400,
	options = { mass: 'horizons' } as const;
const metrics = outer.flatMap((id) => [`sun/${id}/km`, `sun/${id}/mps`, `minimum/${id}`, `maximum/${id}`]);
const samples: Record<string, Record<string, Sample[]>> = Object.fromEntries(names.map((name) => [name, {}]));
const distance = (a: number[], b: number[]) => Math.hypot(...a.map((x, i) => x - b[i]));

const epochs = new Set<number>();
for (const { name: fixture, rows } of fixtures)
	for (const { tt, states, pairs } of rows) {
		assert.ok(Number.isFinite(tt) && !epochs.has(tt), 'Invalid or repeated epoch ' + tt);
		epochs.add(tt);
		assert.deepEqual(
			states.map((r) => r[0]).sort((a, b) => a - b),
			ids,
			'Invalid bodies ' + tt
		);
		for (const r of states)
			assert.ok(r.length === 9 && r.every(Number.isFinite), 'Invalid state ' + tt + ' ' + r[0]);

		for (const id of outer) {
			const bounds = pairs.filter(([a, b]) => (a === earth && b === id) || (a === id && b === earth));
			assert.equal(bounds.length, 1, `Invalid pairs ${tt} ${id}`);
			const [, , low, high] = bounds[0];
			assert.ok(low >= 0 && low < high && Number.isFinite(high), `Invalid bounds ${tt} ${id}`);

			const reference = states.find((r) => r[0] === id)!;
			for (const [name, fixed] of Object.entries(engines)) {
				const s = relativeState(fixed, tt, id, 0),
					r = extrema(fixed, tt, id, earth, options);
				const errors: Record<string, number> = {
					[`sun/${id}/km`]: km * distance(s.position, reference.slice(1, 4)),
					[`sun/${id}/mps`]: mps * distance(s.velocity, reference.slice(4, 7)),
					[`minimum/${id}`]: km * Math.abs(r.minimum - low),
					[`maximum/${id}`]: km * Math.abs(r.maximum - high)
				};
				for (const [metric, error] of Object.entries(errors)) {
					assert.ok(Number.isFinite(error), [name, tt, metric].join(' '));
					for (const group of fixture === 'orbits47edges' ? [fixture] : [fixture, 'pooled'])
						(samples[name][`${group}/${metric}`] ??= []).push({ tt, error });
				}
			}
		}
	}

function summary(values: Sample[]) {
	const sorted = values.toSorted((a, b) => a.error - b.error);
	const n = sorted.length,
		worst = sorted[n - 1];
	return {
		n,
		median: (sorted[Math.floor((n - 1) / 2)].error + sorted[Math.floor(n / 2)].error) / 2,
		p95: sorted[Math.ceil(n * 0.95) - 1].error,
		max: worst.error,
		/** TT Julian day of the maximum. */
		worstTT: worst.tt
	};
}
const errors = Object.fromEntries(
	names.map((name) => [
		name,
		Object.fromEntries(Object.entries(samples[name]).map(([key, values]) => [key, summary(values)]))
	])
);

// Every metric must cover every epoch in both engines.
const groups: Record<string, number> = {
	...counts,
	pooled: Object.values(counts).reduce((a, b) => a + b, 0) - counts.orbits47edges
};
assert.equal(epochs.size, groups.pooled + counts.orbits47edges, 'Epoch coverage');
const expected = Object.fromEntries(
	Object.entries(groups).flatMap(([group, n]) => metrics.map((metric) => [`${group}/${metric}`, n]))
);
for (const name of names)
	assert.deepEqual(
		Object.fromEntries(Object.entries(errors[name]).map(([key, e]) => [key, e.n])),
		expected,
		name + ' coverage'
	);

const block = orbits.centers[7]?.block;
assert.ok(block && Number.isFinite(block.rate) && block.coeff.length === 96 && block.coeff.every(Number.isFinite));
assert.ok(readFileSync('data/orbits.json').length <= 50413, 'Phase 46 metadata budget');
for (const metric of metrics) {
	const key = 'pooled/' + metric;
	const now = errors.current[key],
		before = errors.baseline[key];
	assert.ok(now.median < before.median && now.p95 < before.p95, key);
	if (metric.endsWith('/km')) assert.ok(now.max < 0.008, key);
	else assert.ok(now.max < before.max, key);
}
for (const bound of ['minimum', 'maximum']) {
	for (const set of ['pooled', 'orbits47edges']) {
		const key = set + '/' + bound + '/7';
		assert.ok(errors.current[key].max < 120 && errors.current[key].max < errors.baseline[key].max, key);
	}
}

console.table(
	Object.fromEntries(
		Object.keys(expected).map((key) => {
			const b = errors.baseline[key];
			return [
				key,
				{ ...errors.current[key], oldMedian: b.median, oldP95: b.p95, oldMax: b.max, oldWorstTT: b.worstTT }
			];
		})
	)
);
if (process.argv.includes('--write'))
	writeFileSync(
		'benchmarks/outer47.json',
		JSON.stringify({ node: process.version, mass: options.mass, epochs: groups, errors }, null, 2) + '\n'
	);
