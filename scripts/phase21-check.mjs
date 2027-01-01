// SPDX-License-Identifier: GPL-3.0-only
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import Swiss from 'swisseph-wasm';
import * as s from '../index.mjs';
import { lunarContacts } from '../eclipses.mjs';
import { elementsFromFixed } from '../elements.mjs';
import angles from '../tests/fixtures/angles.json' with { type: 'json' };
import lunar from '../tests/fixtures/lunar-contacts.json' with { type: 'json' };
import sites from '../tests/fixtures/lunar-sites.json' with { type: 'json' };
import { createObserver } from '../observer.mjs';
const w = new Swiss();
await w.initSwissEph();
const wasm = w.SweModule;
const fs = wasm.FS;
fs.mkdir('/sweph/sat');
for (let i = 5; i <= 9; i++) {
	const file = 'sepm9' + i + '99.se1';
	fs.writeFile('/sweph/sat/' + file, readFileSync('.cache/lab/' + file));
}
function swissFixed(t, id, options) {
	const flags = 2 | 8 | 16 | 32 | 64 | 256 | 4096 | 131072 | (id >= 5 && id <= 9 ? 1048576 : 0);
	const v = w.calc(t, id, flags);
	return elementsFromFixed(
		[v.longitude, v.latitude, v.distance],
		[v.longitudeSpeed, v.latitudeSpeed, v.distanceSpeed],
		id,
		options
	);
}
const report = {
	engineOrder: ['sizuste', 'swissMatched'],
	node: process.version,
	arch: process.arch,
	comparator: 'swisseph-wasm 0.1.0',
	order: 'median, p95, maximum absolute error'
};
function stats(a) {
	assert(a.length && a.every(Number.isFinite));
	a.sort((x, y) => x - y);
	return [
		(a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2,
		a[Math.ceil(a.length * 0.95) - 1],
		a.at(-1)
	];
}
const keys = [
	'ascendingNode',
	'argumentOfPerihelion',
	'trueAnomaly',
	'meanAnomaly',
	'perihelion',
	'aphelion',
	'period'
];
// Vector errors stay well conditioned for small inclinations and eccentricities.
function vectors(node, peri, e, inc) {
	const [a, w, i] = [node, peri, inc].map((x) => (x * Math.PI) / 180);
	const C = Math.cos(a),
		S = Math.sin(a),
		c = Math.cos(w),
		d = Math.sin(w),
		h = Math.sin(i),
		z = Math.cos(i);
	return [
		[S * h, -C * h, z],
		[e * (C * c - S * d * z), e * (S * c + C * d * z), e * d * h]
	];
}
const reference = angles.map((row) => vectors(row[2], row[3], row[9], row[10]));
for (const mass of ['system', 'horizons']) {
	const results = [s.orbitalElementsTT, swissFixed].map((fn) => angles.map(([t, id]) => fn(t, id, { mass })));
	report[mass] = Object.fromEntries(
		keys.map((key, k) => {
			function score(rows, id) {
				return stats(
					rows.flatMap((r, i) => {
						if (id && angles[i][1] !== id) return [];
						const d = r[key] - angles[i][k + 2];
						return [Math.abs(k < 4 ? (((d + 540) % 360) - 180) * 3600 : d)];
					})
				);
			}
			const summary = (id) => ({ sizuste: score(results[0], id), swiss: score(results[1], id) });
			return [
				key,
				{
					unit: k < 4 ? 'arcsec' : k < 6 ? 'AU' : 'days',
					...summary(),
					bodies: Object.fromEntries([2, 3, 4, 5, 6, 7, 8, 9, 14].map((id) => [id, summary(id)]))
				}
			];
		})
	);
	for (const [j, key] of ['orbitNormal', 'eccentricityVector'].entries()) {
		const errors = results.map((rows) =>
			stats(
				rows.map((p, i) => {
					const v = vectors(p.ascendingNode, p.argumentOfPerihelion, p.e, p.inclination)[j];
					return Math.hypot(...v.map((x, k) => x - reference[i][j][k]));
				})
			)
		);
		report[mass][key] = { unit: 'Euclidean distance', sizuste: errors[0], swiss: errors[1] };
	}
}
function swissState(tt, id) {
	const { longitude: ra, latitude: dec, distance } = w.calc(tt, id, 2050);
	return { ra, dec, distance };
}
const methods = [
	s.lunarContactsTT,
	(t) => lunarContacts(swissState, t),
	(t) => {
		const a = w.lun_eclipse_when(t - 1, 2, 0, 0).tret;
		if (Math.abs(a[0] - t) > 1) return null;
		const times = {};
		for (const [k, i] of Object.entries({ p1: 6, p4: 7, u1: 2, u4: 3, u2: 4, u3: 5, peak: 0 }))
			if (a[i]) times[k] = a[i] + w.deltat_ex(a[i], 2);
		return { times };
	}
];
const seeds = lunar.map((r) => Math.round(r.peak * 4) / 4);
report.lunar = methods.map((fn) => {
	const errors = [],
		peak = [],
		missing = [],
		extra = [];
	lunar.forEach((row, i) => {
		const times = fn(seeds[i])?.times ?? {};
		for (const k of Object.keys(row)) {
			if (!(k in times)) missing.push([i, k]);
			else (k === 'peak' ? peak : errors).push(Math.abs(row[k] - times[k]) * 86400);
		}
		for (const k of Object.keys(times)) if (!(k in row)) extra.push([i, k]);
	});
	return { n: errors.length, contactSeconds: stats(errors), peakSeconds: stats(peak), missing, extra };
});
report.lunar = Object.fromEntries(['sizuste', 'swissMatched', 'swissNative'].map((k, i) => [k, report.lunar[i]]));
console.log(report.lunar);
for (const [k, v] of Object.entries(report.horizons)) console.log(k, v.sizuste[0], v.swiss[0]);
const observer = createObserver((jd, lon) => ({ tt: s.julianTT(jd), sidereal: w.sidtime(jd) * 15 + lon }), swissState);
const siteCache = new Map(),
	swissCache = new Map();
const altitude = [[], []],
	mismatches = [0, 0];
for (const [t, lat, lon, phase, , expected, visible] of sites) {
	const seed = Math.round(t * 4) / 4,
		key = [t, lat, lon].join(',');
	if (!siteCache.has(key)) siteCache.set(key, s.localLunarEclipseUT(seed - 69.184 / 86400, { lat, lon }));
	if (!swissCache.has(t)) swissCache.set(t, methods[1](seed));
	const our = siteCache.get(key).contacts.find((c) => c.phase === phase);
	const other = observer.horizontalPosition(swissCache.get(t).times[phase] - 69.184 / 86400, 1, { lat, lon });
	altitude[0].push(Math.abs(our.altitude - expected) * 3600);
	altitude[1].push(Math.abs(other.altitude - expected) * 3600);
	if (our.visible !== visible) mismatches[0]++;
	if (other.altitude + other.semidiameter + 34 / 60 >= 0 !== visible) mismatches[1]++;
}
report.sites = {
	samples: sites.length,
	events: swissCache.size,
	altitudeArcsec: altitude.map(stats),
	visibilityMismatches: mismatches
};
console.log(report.sites);
function timed(fns, rows) {
	const runs = fns.map(() => []);
	let sink = 0;
	for (let i = 0; i < 8; i++) {
		for (const k of i % 2 ? [0, 1] : [1, 0]) {
			const start = performance.now();
			for (const row of rows) sink += fns[k](row);
			if (i) runs[k].push(performance.now() - start);
		}
	}
	assert(Number.isFinite(sink));
	return runs.map((r) => stats(r)[0]);
}
report.medianBatchMs = {
	orbit486: timed(
		[s.orbitalElementsTT, swissFixed].map(
			(fn) =>
				([t, id]) =>
					fn(t, id, { mass: 'horizons' }).period
		),
		angles
	),
	lunar459: timed(
		methods.slice(0, 2).map((fn) => (t) => fn(t).times.p1),
		seeds
	)
};
console.log(report.medianBatchMs);
writeFileSync('benchmarks/phase21.json', JSON.stringify(report, null, 2) + '\n');
