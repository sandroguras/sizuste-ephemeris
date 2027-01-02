// SPDX-License-Identifier: GPL-3.0-only
import Swiss from 'swisseph-wasm';
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { planetCenteredTT } from '../index.mjs';
type Row = { tt: number; states: number[][] };
type Polar = Record<
	'longitude' | 'latitude' | 'distance' | 'longitudeSpeed' | 'latitudeSpeed' | 'distanceSpeed',
	number
>;
const sw = new Swiss() as unknown as {
	initSwissEph(): Promise<void>;
	calc(t: number, id: number, f: number): Polar;
	SweModule: { FS: { mkdir(p: string): void; writeFile(p: string, b: Uint8Array): void } };
};
await sw.initSwissEph();
const satellites = process.argv.includes('--satellites');
if (satellites) {
	const fs = sw.SweModule.FS;
	fs.mkdir('/sweph/sat');
	for (let i = 5; i <= 9; i++) {
		const file = 'sepm9' + i + '99.se1';
		fs.writeFile('/sweph/sat/' + file, readFileSync('.cache/lab/' + file));
	}
}
const ids = [2, 3, 4, 5, 6, 7, 8, 9, 14];
const load = (name: string): Row[] => JSON.parse(readFileSync('tests/fixtures/' + name, 'utf8'));
const strata = { original: load('orbits42.json'), edges: load('edges43.json'), holdout: load('holdout43.json') };

// Swiss returns equatorial ICRS. Rotate it with the JPL J2000 obliquity, as in check42.
const obliquity = ((84381.448 / 3600) * Math.PI) / 180,
	cs = Math.cos(obliquity),
	sn = Math.sin(obliquity);
const rotate = (x: number, y: number, z: number) => [x, cs * y + sn * z, cs * z - sn * y];
const flags = 2048 | 2 | 8 | 16 | 32 | 64 | 256 | 4096 | 131072,
	km = 149597870.7;
function swiss(t: number, id: number) {
	const b = sw.calc(t, id, flags | (satellites && id >= 5 && id <= 9 ? 1048576 : 0));
	return [
		...rotate(b.longitude, b.latitude, b.distance),
		...rotate(b.longitudeSpeed, b.latitudeSpeed, b.distanceSpeed)
	];
}
function sizuste(t: number, id: number, center: number) {
	const s = planetCenteredTT(t, id, center);
	return [...s.position, ...s.velocity];
}
const subtract = (a: number[], b: number[]) => a.map((x, i) => x - b[i]);

const samples: Record<string, Record<string, number[]>> = {};
function add(keys: string[], reference: number[], ours: number[], theirs: number[]) {
	for (const [suffix, state] of [
		['', ours],
		['Swiss', theirs]
	] as const) {
		const d = subtract(state, reference);
		const errors = {
			km: km * Math.hypot(...d.slice(0, 3)),
			mps: ((km * 1000) / 86400) * Math.hypot(...d.slice(3))
		};
		for (const [unit, x] of Object.entries(errors)) {
			assert.ok(d.length === 6 && Number.isFinite(x), keys[0] + ' ' + unit + suffix);
			for (const key of keys) ((samples[key] ??= {})[unit + suffix] ??= []).push(x);
		}
	}
}
const epochs = new Set<number>();
let pairs = 0;
for (const [stratum, rows] of Object.entries(strata)) {
	assert.ok(rows.length > 0, 'Empty ' + stratum);
	for (const { tt: t, states } of rows) {
		assert.ok(Number.isFinite(t) && !epochs.has(t), 'Invalid or repeated epoch ' + t);
		epochs.add(t);
		assert.deepEqual(
			states.map((r) => r[0]).sort((a, b) => a - b),
			ids
		);
		const jpl = new Map<number, number[]>(states.map((r) => [r[0], r.slice(1, 7)]));
		const baseline = new Map<number, number[]>(ids.map((id) => [id, swiss(t, id)]));
		for (const id of ids) {
			const a = jpl.get(id)!,
				b = baseline.get(id)!;
			assert.ok(a.length === 6 && a.every(Number.isFinite), 'Invalid state ' + t + ' ' + id);
			add(['sun', 'sun/' + id, 'sun/' + stratum + '/' + id], a, sizuste(t, id, 0), b);
			for (const center of ids) {
				if (center === id) continue;
				pairs++;
				add(
					['all', stratum, 'target/' + id, stratum + '/' + id],
					subtract(a, jpl.get(center)!),
					sizuste(t, id, center),
					subtract(b, baseline.get(center)!)
				);
			}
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
	Object.entries(samples).map(([key, units]) => [
		key,
		Object.fromEntries(Object.entries(units).map(([unit, values]) => [unit, summary(values)]))
	])
);
for (const unit of ['km', 'mps'])
	console.table(
		Object.fromEntries(
			Object.entries(errors).map(([key, e]) => {
				const a = e[unit],
					b = e[unit + 'Swiss'];
				return [
					key,
					{
						n: a.n,
						[unit]: a.median,
						p95: a.p95,
						max: a.max,
						swiss: b.median,
						swissP95: b.p95,
						swissMax: b.max
					}
				];
			})
		)
	);
assert.deepEqual(
	Object.values(strata).map((r) => r.length),
	[54, 24, 32]
);
assert.equal(pairs, 72 * epochs.size);
for (const key of Object.keys(strata)) {
	const group = errors[key];
	assert.ok(group.km.max < 2 && group.mps.max < 0.006, key);
	assert.ok(errors['sun/' + key + '/6'].km.max < 0.4, 'Saturn ' + key);
	for (const unit of ['km', 'mps']) assert.ok(group[unit].median < group[unit + 'Swiss'].median, key + ' ' + unit);
}
assert.equal(errors.all.km.n, pairs);
assert.equal(errors.sun.km.n, 9 * epochs.size);
for (const unit of ['km', 'mps'])
	assert.ok(errors.all[unit].median < errors.all[unit + 'Swiss'].median, unit + ' median');
if (process.argv.includes('--write'))
	writeFileSync(
		'benchmarks/' + (satellites ? 'satellites43' : 'centers43') + '.json',
		JSON.stringify(
			{
				node: process.version,
				flags,
				satellites,
				epochs: { original: strata.original.length, edges: strata.edges.length, holdout: strata.holdout.length },
				pairs,
				errors
			},
			null,
			2
		) + '\n'
	);
