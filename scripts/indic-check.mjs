// SPDX-License-Identifier: GPL-3.0-only
import Swiss from 'swisseph-wasm';
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import * as sz from '../index.mjs';
import { transitions } from '../sidereal.mjs';
const sw = new Swiss();
await sw.initSwissEph();
sw.set_sid_mode(1, 0, 0);
const fixture = (name) => JSON.parse(readFileSync('tests/fixtures/' + name + '.json'));
const houses = fixture('house-geometry'),
	sidereal = fixture('sidereal'),
	events = fixture('panchanga');
const codes = {
	equal: 'E',
	'whole-sign': 'W',
	vehlow: 'V',
	'equal-mc': 'D',
	aries: 'N',
	meridian: 'X',
	morinus: 'M',
	porphyry: 'O',
	sripati: 'S',
	alcabitius: 'B',
	topocentric: 'T'
};
const errors = {};
function record(key, ref, a, b, seconds = false) {
	const err = (x) => (seconds ? Math.abs(x - ref) * 86400 : Math.abs(((x - ref + 540) % 360) - 180) * 3600);
	assert(Number.isFinite(a) && Number.isFinite(b));
	(errors[key] ??= []).push([err(a), err(b)]);
}
const swissLon = (t, i) => sw.calc(t, i, 65538).longitude;
for (const [t, lat, lon, , , rows] of houses)
	for (const [key, ref] of Object.entries(rows)) {
		const a = sz.housesUT(t, lat, lon, key).cusps,
			b = sw.houses(t, lat, lon, codes[key]).cusps;
		ref.forEach((r, i) => {
			record(key, r, a[i], b[i + 1]);
			record('allCusps', r, a[i], b[i + 1]);
		});
	}
for (const [t, l, s, m] of sidereal) {
	record('lahiri', l, sz.ayanamshaTT(t), sw.get_ayanamsa_ex(t, 2));
	for (const [id, ref] of [s, m].entries())
		record(id ? 'moon' : 'sun', ref, sz.siderealPositionTT(t, id).lon, swissLon(t, id));
}
// Hold the reference offset fixed to isolate errors in planetary longitudes.
for (const [t, l, s, m] of sidereal)
	for (const [id, ref] of [s, m].entries()) {
		record(id ? 'commonMoon' : 'commonSun', ref, sz.positionTT(t, id).lon - l, sw.calc(t, id, 2).longitude - l);
	}
for (const [name, id] of [
	['fagan-bradley', 0],
	['krishnamurti', 5],
	['j2000', 18],
	['b1950', 20],
	['icrc', 46]
]) {
	sw.set_sid_mode(id, 0, 0);
	for (const [t, refs] of fixture('offsets'))
		record(name, refs[name], sz.ayanamshaTT(t, name), sw.get_ayanamsa_ex(t, 2));
}
sw.set_sid_mode(1, 0, 0);
const start = 2460310.5,
	end = 2460676.5;
const runA = () => sz.panchangaTransitions(start, end);
const runB = () => transitions((t) => [swissLon(t, 0), swissLon(t, 1)], start, end);
const a = runA(),
	b = runB();
for (const [kind, ref] of Object.entries(events)) {
	const x = a.filter((v) => v.kind === kind),
		y = b.filter((v) => v.kind === kind);
	assert.equal(x.length, ref.length);
	assert.equal(y.length, ref.length);
	ref.forEach((t, i) => {
		record(kind, t, x[i].jdTT, y[i].jdTT, true);
		record('allTransitions', t, x[i].jdTT, y[i].jdTT, true);
	});
}
const quantile = (v, q) => v.sort((a, b) => a - b)[Math.ceil(q * v.length) - 1];
const accuracy = {};
for (const [key, rows] of Object.entries(errors)) {
	const summary = (i) =>
		[0.5, 0.95, 1].map((q) =>
			quantile(
				rows.map((r) => r[i]),
				q
			)
		);
	accuracy[key] = { n: rows.length, sizuste: summary(0), swiss: summary(1) };
}
const speed = {};
function time(name, first, second) {
	const samples = [[], []];
	for (let round = 0; round < 10; round++)
		for (const i of round % 2 ? [0, 1] : [1, 0]) {
			const f = i ? second : first;
			const t = performance.now();
			f();
			const ms = performance.now() - t;
			if (round) samples[i].push(ms);
		}
	speed[name] = { sizuste: quantile(samples[0], 0.5), swiss: quantile(samples[1], 0.5) };
}
const houseBatch = (fn) => () => {
	for (const [t, lat, lon] of houses) for (const key in codes) fn(t, lat, lon, key);
};
time(
	'houses',
	houseBatch(sz.housesUT),
	houseBatch((t, x, y, key) => sw.houses(t, x, y, codes[key]))
);
time(
	'lahiri',
	() => sidereal.map(([t]) => sz.ayanamshaTT(t)),
	() => sidereal.map(([t]) => sw.get_ayanamsa_ex(t, 2))
);
time(
	'positionsWithSpeed',
	() => sidereal.map(([t]) => [0, 1].map((id) => sz.siderealPositionTT(t, id))),
	() => sidereal.map(([t]) => [0, 1].map((id) => sw.calc(t, id, 65794)))
);
time('transitions', runA, runB);
const report = {
	node: process.version,
	arch: process.arch,
	swiss: 'swisseph-wasm 0.1.0',
	statistics: 'median, p95, maximum absolute errors in arcseconds or seconds for transitions',
	accuracy,
	medianWarmBatchMs: speed
};
writeFileSync('benchmarks/indic.json', JSON.stringify(report, null, 2) + '\n');
for (const [key, v] of Object.entries(accuracy))
	console.log(key, v.n, ...[...v.sizuste, ...v.swiss].map((x) => x.toPrecision(3)));
console.log(speed);
