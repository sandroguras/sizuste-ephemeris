// SPDX-License-Identifier: GPL-3.0-only
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { elementsFromFixed } from '../elements.mjs';
import Swiss from 'swisseph-wasm';
import * as s from '../index.mjs';
import { localOverlap } from '../geometry.mjs';
import { createObserver } from '../observer.mjs';
const w = new Swiss();
await w.initSwissEph();
const report = {
	node: process.version,
	arch: process.arch,
	comparator: 'swisseph-wasm 0.1.0',
	absoluteDeviation: 'median, p95, max',
	results: {}
};
const fixture = (name) => JSON.parse(readFileSync('tests/fixtures/' + name + '.json'));
function stats(a) {
	assert(a.length && a.every(Number.isFinite));
	a.sort((a, b) => a - b);
	return [
		(a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2,
		a[Math.ceil(0.95 * a.length) - 1],
		a.at(-1)
	];
}
function measure(name, unit, rows, f, g, delta, group) {
	const batches = [[], []],
		metrics = [[], []],
		groups = {};
	let sink = 0;
	for (let i = 0; i < 2; i++) {
		for (const row of rows) {
			const x = [f, g][i](row);
			const values = delta(x, row).map(Math.abs);
			metrics[i].push(...values);
			if (group) {
				const key = group(row);
				(groups[key] ??= [[], []])[i].push(...values);
			}
		}
	}
	for (let pass = 0; pass < 10; pass++)
		for (const i of pass % 2 ? [0, 1] : [1, 0]) {
			const run = i ? g : f,
				t = performance.now();
			for (const row of rows) sink += run(row)[0];
			if (pass) batches[i].push(performance.now() - t);
		}
	assert(Number.isFinite(sink));
	const summary = (i) => ({ error: stats(metrics[i]), medianBatchMs: stats(batches[i])[0] });
	const details = Object.fromEntries(
		Object.entries(groups).map(([key, [a, b]]) => [key, { n: a.length, sizuste: stats(a), swiss: stats(b) }])
	);
	report.results[name] = {
		unit,
		calls: rows.length,
		n: metrics[0].length,
		sizuste: summary(0),
		swiss: summary(1),
		details
	};
	console.log(
		name,
		metrics[0].length,
		...[0, 1].flatMap((i) => [...summary(i).error, summary(i).medianBatchMs].map((x) => x.toPrecision(4)))
	);
}
const sectorRows = fixture('sectors');
measure(
	'sectors',
	'sector',
	sectorRows,
	([t, id, lat, lon, m]) => [s.gauquelinUT(t, id, { lat, lon }, m)],
	([t, id, lat, lon, m]) => [w.gauquelin_sector(t, id, '', 2, m, [lon, lat, 0], 0, 15)],
	([x], row) => {
		assert(Number.isFinite(x));
		return [((x - row[5] + 54) % 36) - 18];
	},
	(r) => r[4]
);
for (const [name, code, j] of [
	['carter', 'F', 3],
	['pullen-sd', 'L', 4],
	['pullen-sr', 'Q', 5]
]) {
	measure(
		name,
		'arcsec',
		fixture('partitions'),
		([t, lat, lon]) => s.housesUT(t, lat, lon, name).cusps,
		([t, lat, lon]) => w.houses(t, lat, lon, code).cusps.slice(1),
		(cusps, row) => Array.from(cusps, (v, i) => (((v - row[j][i] + 540) % 360) - 180) * 3600)
	);
}
const wasm = w.SweModule,
	out = wasm._malloc(160),
	err = wasm._malloc(256);
function mag([t, id]) {
	const rc = wasm.ccall('swe_pheno', 'number', Array(5).fill('number'), [t, id, 2, out, err]);
	if (rc < 0) throw Error('Swiss magnitude failed');
	return [wasm.HEAPF64[(out >> 3) + 4]];
}
measure(
	'magnitude',
	'mag',
	fixture('magnitudes'),
	([t, id]) => [s.magnitudeTT(t, id)],
	mag,
	([v], r) => [v - r[2]],
	(r) => r[1]
);
wasm._free(out);
wasm._free(err);
for (const [key, j, scale, unit] of [
	['a', 0, 1, 'AU'],
	['e', 1, 1, 'fraction'],
	['inclination', 2, 3600, 'arcsec']
]) {
	measure(
		key,
		unit,
		fixture('elements'),
		([t, id]) => [s.orbitalElementsTT(t, id)[key]],
		([t, id]) => [w.get_orbital_elements(t, id, 10)[j]],
		([v], row) => [(v - row[j + 2]) * scale],
		(r) => r[1]
	);
}
// A second orbit comparison uses planet centers and identical two-body constants.
const fs = wasm.FS;
fs.mkdir('/sweph/sat');
for (let i = 5; i <= 9; i++) {
	const file = 'sepm9' + i + '99.se1';
	fs.writeFile('/sweph/sat/' + file, readFileSync('.cache/lab/' + file));
}
function swissFixed(t, id) {
	const flags = 2 | 8 | 16 | 32 | 64 | 256 | 4096 | 131072 | (id >= 5 && id <= 9 ? 1048576 : 0);
	const v = w.calc(t, id, flags);
	return elementsFromFixed(
		[v.longitude, v.latitude, v.distance],
		[v.longitudeSpeed, v.latitudeSpeed, v.distanceSpeed],
		id
	);
}
for (const [source, prefix] of [
	['elements', 'common-'],
	['offgrid', 'offgrid-']
]) {
	for (const [key, j, scale, unit] of [
		['a', 0, 1, 'AU'],
		['e', 1, 1, 'fraction'],
		['inclination', 2, 3600, 'arcsec']
	]) {
		measure(
			prefix + key,
			unit,
			fixture(source),
			([t, id]) => [s.orbitalElementsTT(t, id)[key]],
			([t, id]) => [swissFixed(t, id)[key]],
			([v], row) => [(v - row[j + 2]) * scale],
			(r) => r[1]
		);
	}
}
const { horizontalPosition } = createObserver(
	(jd, lon) => ({ tt: s.julianTT(jd), sidereal: w.sidtime(jd) * 15 + lon }),
	(tt, id) => {
		const { distance, longitude, latitude } = w.calc(tt, id, 2050);
		return { ra: longitude, dec: latitude, distance };
	}
);
function list(v) {
	return [v.c1, v.c2, v.c3, v.c4].filter(Boolean).map((c) => c.jdUT);
}
const contacts = fixture('local-solar');
const ours = ([t, lat, lon]) => list(s.localEclipseUT(t, { lat, lon }));
const delta = (values, row) => {
	assert.equal(values.length, row[3].length);
	return values.map((x, i) => (x - row[3][i]) * 86400);
};
measure(
	'solarContacts',
	'seconds',
	contacts,
	ours,
	([t, lat, lon]) => Array.from(w.sol_eclipse_when_loc(t - 1, 2, [lon, lat, 0], 0).tret.slice(1, 5)).filter(Boolean),
	delta
);
measure(
	'commonContacts',
	'seconds',
	contacts,
	ours,
	([t, lat, lon]) => list(localOverlap(horizontalPosition, t, { lat, lon })),
	delta
);
measure(
	'directContacts',
	'seconds',
	fixture('direct-solar'),
	ours,
	([t, lat, lon]) => list(localOverlap(horizontalPosition, t, { lat, lon })),
	delta
);
report.signedSeconds = fixture('direct-solar').map((row) => {
	const [seed, lat, lon] = row;
	return {
		seed,
		lat,
		lon,
		sizuste: delta(ours(row), row),
		swiss: delta(list(localOverlap(horizontalPosition, seed, { lat, lon })), row)
	};
});
// Threshold dates and atmospheric visibility are different definitions.
// Preserve raw dates separately from the accuracy comparisons.
report.twilight = [];
for (const star of ['Sirius', 'Spica', 'Aldebaran', 'Regulus'])
	for (const event of ['dawn', 'dusk']) {
		const jd = 2460310.5;
		const a = s.heliacalUT(jd, star, { lat: 30, lon: 31.2 }, event);
		const b = w.heliacal_ut(
			jd,
			[31.2, 30, 0],
			[1013, 15, 40, 0],
			[36, 1, 0, 0, 0, 0],
			star,
			event === 'dawn' ? 1 : 2,
			2
		);
		report.twilight.push({ star, event, sizuste: a?.jdUT ?? null, swiss: b?.[1] ?? null });
	}
writeFileSync('benchmarks/geometry20.json', JSON.stringify(report, null, 2) + '\n');
