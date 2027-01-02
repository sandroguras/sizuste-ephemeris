// SPDX-License-Identifier: GPL-3.0-only
import Swiss from 'swisseph-wasm';
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { planetCenteredTT, orbitalDistancesTT } from '../index.mjs';
import { ellipseExtrema } from '../extrema42.mjs';
import { orbitMu, elementsFromFixed } from '../elements.mjs';
import type { OrbitState } from '../orbit-frame.mjs';
const sw = new Swiss() as unknown as {
	initSwissEph(): Promise<void>;
	calc_pctr(t: number, id: number, c: number, f: number): Float64Array | null;
	calc(
		t: number,
		id: number,
		f: number
	): {
		longitude: number;
		latitude: number;
		distance: number;
		longitudeSpeed: number;
		latitudeSpeed: number;
		distanceSpeed: number;
	};
	orbit_max_min_true_distance(
		t: number,
		id: number,
		f: number
	): { minDistance: number; maxDistance: number } | null;
};
await sw.initSwissEph();
const satellites = process.argv.includes('--satellites');
if (satellites) {
	const fs = (
		sw as unknown as { SweModule: { FS: { mkdir(p: string): void; writeFile(p: string, b: Uint8Array): void } } }
	).SweModule.FS;
	fs.mkdir('/sweph/sat');
	for (let i = 5; i <= 9; i++) {
		const file = 'sepm9' + i + '99.se1';
		fs.writeFile('/sweph/sat/' + file, readFileSync('.cache/lab/' + file));
	}
}
/** Number of dates in each workload. Phase 43 reused the Phase 42 dates. */
const workloads: Record<string, number> = { 42: 54, 44: 48, 45: 40, 46: 40, 47: 40, 48: 40, 49: 96, 50: 96 };
const requested = process.argv.filter((arg) => arg.startsWith('--phase'));
assert.ok(requested.length < 2, 'Choose one phase');
const selected = requested[0]?.slice(7) ?? '42',
	phase = selected === '43' ? '42' : selected,
	epochs = workloads[phase];
assert.ok(epochs, 'Unknown phase ' + selected);
/**
 * Older results describe older releases. Those dates are still checked, but never saved again.
 * Phase 54 has no workload until its validation dates are added above.
 */
const save = selected === '54';
const rows: { tt: number; states: number[][]; pairs: number[][] }[] = JSON.parse(
	readFileSync(`tests/fixtures/orbits${phase}.json`, 'utf8')
);
// Ask Swiss for equatorial ICRS to avoid confusing different J2000 obliquities with position errors.
const obliquity = ((84381.448 / 3600) * Math.PI) / 180,
	cs = Math.cos(obliquity),
	sn = Math.sin(obliquity);
function rotate(x: number, y: number, z: number) {
	return [x, cs * y + sn * z, cs * z - sn * y];
}
const flags = 2048 | 2 | 16 | 32 | 64 | 256 | 4096 | 131072,
	km = 149597870.7,
	options = { mass: 'horizons' } as const;
const samples: Record<string, number[]> = {};
function add(key: string, x: number) {
	assert.ok(Number.isFinite(x));
	(samples[key] ??= []).push(Math.abs(x));
}
const vectors: number[][] = [],
	solar: number[][] = [],
	earth: number[][] = [];
for (const { tt: t, states, pairs } of rows) {
	const baseline = new Map<number, OrbitState>();
	for (const [id, , , , , , , q, Q] of states) {
		solar.push([t, id]);
		const s = orbitalDistancesTT(t, id, 0, options),
			w = sw.orbit_max_min_true_distance(t, id, 10);
		assert.ok(w);
		add('solar', km * (s.minimum - q));
		add('solar', km * (s.maximum - Q));
		add('solarSwiss', km * (w.minDistance - q));
		add('solarSwiss', km * (w.maxDistance - Q));
		const b = sw.calc(t, id, flags | 8 | (satellites && id >= 5 && id <= 9 ? 1048576 : 0));
		baseline.set(id, {
			position: rotate(b.longitude, b.latitude, b.distance),
			velocity: rotate(b.longitudeSpeed, b.latitudeSpeed, b.distanceSpeed)
		});
	}
	if (satellites)
		for (const [id, , , , , , , q, Q] of states) {
			const v = baseline.get(id)!;
			const el = elementsFromFixed(v.position, v.velocity, id, options);
			add('solarSwissStates', km * (el.perihelion - q));
			add('solarSwissStates', km * (el.aphelion - Q));
		}
	for (const [i, j, low, high] of pairs) {
		const a = states.find((r) => r[0] === i)!,
			b = states.find((r) => r[0] === j)!;
		for (const sign of [1, -1]) {
			const id = sign === 1 ? i : j,
				c = sign === 1 ? j : i;
			vectors.push([t, id, c]);
			const s = planetCenteredTT(t, id, c),
				w = sw.calc_pctr(t, id, c, flags);
			assert.ok(w);
			for (const [name, v] of [
				['', [...s.position, ...s.velocity]],
				['Swiss', [...rotate(w[0], w[1], w[2]), ...rotate(w[3], w[4], w[5])]],
				...(satellites
					? [
							[
								'SwissStates',
								[...baseline.get(id)!.position, ...baseline.get(id)!.velocity].map(
									(x, k) => x - [...baseline.get(c)!.position, ...baseline.get(c)!.velocity][k]
								)
							] as const
						]
					: [])
			] as const) {
				const d = Array.from(v, (x, k) => x - sign * (a[k + 1] - b[k + 1]));
				add('km' + name, km * Math.hypot(...d.slice(0, 3)));
				add('mps' + name, ((km * 1000) / 86400) * Math.hypot(...d.slice(3)));
			}
		}
		const s = orbitalDistancesTT(t, i, j, options);
		const referenceState = (v: number[]) => ({ position: v.slice(1, 4), velocity: v.slice(4, 7) });
		const exact = ellipseExtrema(referenceState(a), referenceState(b), orbitMu(i, options), orbitMu(j, options));
		add('solverKm', km * (exact.minimum - low));
		add('solverKm', km * (exact.maximum - high));
		const control = ellipseExtrema(baseline.get(i)!, baseline.get(j)!, orbitMu(i, options), orbitMu(j, options));
		for (const [name, v] of [
			['', s],
			['SwissStates', control]
		] as const) {
			add('allMin' + name, km * (v.minimum - low));
			add('allMax' + name, km * (v.maximum - high));
		}
		if (i === 14 || j === 14) {
			const id = i === 14 ? j : i;
			earth.push([t, id]);
			const w = sw.orbit_max_min_true_distance(t, id, 2);
			assert.ok(w);
			add('earthMin', km * (s.minimum - low));
			add('earthMax', km * (s.maximum - high));
			if (satellites) {
				add('earthMinSwissStates', km * (control.minimum - low));
				add('earthMaxSwissStates', km * (control.maximum - high));
			}
			add('earthMinSwiss', km * (w.minDistance - low));
			add('earthMaxSwiss', km * (w.maxDistance - high));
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
const errors = Object.fromEntries(Object.entries(samples).map(([k, v]) => [k, summary(v)]));
console.table(errors);
assert.ok(errors.solverKm.max < 0.0001);
if (satellites) {
	const matched = Object.fromEntries(Object.entries(errors).filter(([key]) => !key.endsWith('Swiss')));
	if (save) writeFileSync(`benchmarks/centers${phase}.json`, JSON.stringify(matched, null, 2) + '\n');
	process.exit(0);
}
assert.equal(vectors.length, 72 * epochs);
assert.equal(earth.length, 8 * epochs);
assert.equal(solar.length, 9 * epochs);
for (const k of ['km', 'mps', 'solar', 'earthMin', 'earthMax', 'allMin', 'allMax']) {
	const ref = errors[k + (k.startsWith('all') ? 'SwissStates' : 'Swiss')];
	for (const stat of ['median', 'p95', 'max'] as const) assert.ok(errors[k][stat] < ref[stat], k + ' ' + stat);
}
assert.ok(errors.km.max < 11 && errors.allMin.max < 3000 && errors.allMax.max < 4000);
if (process.argv.includes('--bench')) {
	const timings: Record<string, number> = {};
	function time(key: string, inputs: number[][], a: (t: number, id: number, c: number) => number, b: typeof a) {
		const times = [[], []] as number[][];
		let sum = 0;
		for (let k = 0; k < 10; k++)
			for (const idx of [k % 2, 1 - (k % 2)]) {
				const fn = [a, b][idx],
					start = performance.now();
				for (const [t, id, c] of inputs) sum += fn(t, id, c);
				if (k > 1) times[idx].push(performance.now() - start);
			}
		assert.ok(Number.isFinite(sum));
		timings[key] = summary(times[0]).median;
		timings[key + 'Swiss'] = summary(times[1]).median;
	}
	time(
		'vectors',
		vectors,
		(t, id, c) => planetCenteredTT(t, id, c).position[0],
		(t, id, c) => sw.calc_pctr(t, id, c, flags)![0]
	);
	const changing = Array.from({ length: 72 }, (_, k) => rows.map((_, i) => vectors[72 * i + k])).flat();
	time(
		'changing',
		changing,
		(t, id, c) => planetCenteredTT(t, id, c).position[0],
		(t, id, c) => sw.calc_pctr(t, id, c, flags)![0]
	);
	for (const [name, inputs, c] of [
		['solar', solar, 0],
		['earth', earth, 14]
	] as const)
		time(
			name,
			inputs,
			(t, id) => orbitalDistancesTT(t, id, c, options).minimum,
			(t, id) => sw.orbit_max_min_true_distance(t, id, c ? 2 : 10)!.minDistance
		);
	console.log(timings);
	if (save)
		writeFileSync(
			`benchmarks/orbits${phase}.json`,
			JSON.stringify({ node: process.version, flags, errors, warmBatchMs: timings }, null, 2) + '\n'
		);
}
