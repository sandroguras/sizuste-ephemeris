// SPDX-License-Identifier: GPL-3.0-only
// Compare the current Neptune center with the Phase 47 one against JPL Horizons.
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
	orbits47edges: 24,
	orbits48: 40,
	orbits48b: 24,
	orbits48edges: 24,
	orbits48extra: 32
};
/** Block boundary and follow-up epochs are reported on their own and never pooled. */
const separate = ['orbits47edges', 'orbits48edges', 'orbits48extra'];
const fixtures = Object.entries(counts).map(([name, count]) => {
	const rows = load<Row[]>(`tests/fixtures/${name}.json`);
	assert.equal(rows.length, count, 'Invalid epoch count ' + name);
	return { name, rows };
});
const natal = load<HeliocentricMetadata>('data/natal.json'),
	orbits = load<FixedOrbitMetadata>('data/orbits.json'),
	bytes = readFileSync('data/orbits.bin'),
	previous = load<CenterModel>('tests/fixtures/neptune47.json');

const earth = 14,
	neptune = 8,
	ids = [2, 3, 4, 5, 6, 7, 8, 9, 14];
const current = orbits.centers[neptune];
assert.ok(current, 'Missing current center');
for (const [name, { mean, terms, block }] of Object.entries({ current, previous })) {
	assert.ok(mean.length === 3 && mean.every(Number.isFinite), 'Invalid mean ' + name);
	assert.ok(
		terms.length > 0 && terms.every((r) => r.length === 7 && r.every(Number.isFinite)),
		'Invalid terms ' + name
	);
	if (block) assert.ok(Number.isFinite(block.rate) && block.coeff.every(Number.isFinite), 'Invalid block ' + name);
}

// Both engines share the binary tracks and every other center. Only Neptune's center differs.
const baseline: FixedOrbitMetadata = { ...orbits, centers: { ...orbits.centers, [neptune]: previous } };
const engines: Record<string, OrbitFunction> = {
	current: makeHeliocentric(natal, orbits, bytes).fixed,
	baseline: makeHeliocentric(natal, baseline, bytes).fixed
};
const names = Object.keys(engines);

const km = 149597870.7,
	mps = (km * 1000) / 86400,
	options = { mass: 'horizons' } as const;
const metrics = [`sun/${neptune}/km`, `sun/${neptune}/mps`, `minimum/${neptune}`, `maximum/${neptune}`];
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

		const bounds = pairs.filter(([a, b]) => (a === earth && b === neptune) || (a === neptune && b === earth));
		assert.equal(bounds.length, 1, 'Invalid pairs ' + tt);
		const [, , low, high] = bounds[0];
		assert.ok(low >= 0 && low < high && Number.isFinite(high), 'Invalid bounds ' + tt);

		const reference = states.find((r) => r[0] === neptune)!;
		for (const [name, fixed] of Object.entries(engines)) {
			const s = relativeState(fixed, tt, neptune, 0),
				r = extrema(fixed, tt, neptune, earth, options);
			const errors: Record<string, number> = {
				[`sun/${neptune}/km`]: km * distance(s.position, reference.slice(1, 4)),
				[`sun/${neptune}/mps`]: mps * distance(s.velocity, reference.slice(4, 7)),
				[`minimum/${neptune}`]: km * Math.abs(r.minimum - low),
				[`maximum/${neptune}`]: km * Math.abs(r.maximum - high)
			};
			for (const [metric, error] of Object.entries(errors)) {
				assert.ok(Number.isFinite(error), [name, tt, metric].join(' '));
				for (const group of separate.includes(fixture) ? [fixture] : [fixture, 'pooled'])
					(samples[name][`${group}/${metric}`] ??= []).push({ tt, error });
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
const total = Object.values(counts).reduce((a, b) => a + b, 0);
const groups: Record<string, number> = {
	...counts,
	pooled: separate.reduce((n, name) => n - counts[name], total)
};
assert.equal(epochs.size, total, 'Epoch coverage');
const expected = Object.fromEntries(
	Object.entries(groups).flatMap(([group, n]) => metrics.map((metric) => [`${group}/${metric}`, n]))
);
for (const name of names)
	assert.deepEqual(
		Object.fromEntries(Object.entries(errors[name]).map(([key, e]) => [key, e.n])),
		expected,
		name + ' coverage'
	);

assert.ok(
	current.waves?.length === 6 &&
		current.waves.every(
			({ rate, coeff }) => Number.isFinite(rate) && coeff.length === 66 && coeff.every(Number.isFinite)
		),
	'Invalid Neptune quadratures'
);
assert.ok(readFileSync('data/orbits.json').length <= 47083, 'Phase 47 metadata budget');
const ceilings: Record<string, number> = {
	'sun/8/km': 0.0015,
	'sun/8/mps': 0.000025,
	'minimum/8': 30,
	'maximum/8': 30
};
for (const set of ['pooled', 'orbits48', 'orbits48b', ...separate]) {
	for (const metric of metrics) {
		const key = set + '/' + metric;
		const now = errors.current[key],
			old = errors.baseline[key];
		assert.ok(now.max < ceilings[metric], key);
		for (const stat of ['median', 'p95', 'max'] as const) assert.ok(now[stat] < old[stat], key + ' ' + stat);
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
		'benchmarks/neptune48.json',
		JSON.stringify({ node: process.version, mass: options.mass, epochs: groups, errors }, null, 2) + '\n'
	);
