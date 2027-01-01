// SPDX-License-Identifier: GPL-3.0-only
import { localOverlap } from '../geometry.mjs';
import { createObserver } from '../observer.mjs';
import { localOccultationUT, timedGauquelinUT, julianTT, toHorizon, starCatalog } from '../index.mjs';
import cases from '../tests/fixtures/local-occultations.json' with { type: 'json' };
import stars from '../tests/fixtures/stellar.json' with { type: 'json' };
import Swiss from 'swisseph-wasm';
import { timedSector } from '../observer.mjs';
import sectors from '../tests/fixtures/timed-sectors.json' with { type: 'json' };
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const sw = new Swiss();
await sw.initSwissEph();
const fs = sw.SweModule.FS;
const get = (name) => Object.values(starCatalog()).find((s) => s.name === name);
const label = (name, still = false) => (still ? 'Static' : 'Moving') + name.replace(/[^A-Za-z]/g, '');
function sexagesimal(value) {
	const a = Math.abs(value),
		b = Math.floor(a),
		c = Math.floor((a - b) * 60);
	return [(value < 0 ? '-' : '') + b, c, (a - b - c / 60) * 3600];
}
const lines = [];
for (const name of new Set(stars.map((r) => r[0]))) {
	const p = get(name);
	for (const still of [false, true]) {
		const code = label(name, still);
		lines.push(
			[
				code,
				code,
				'ICRS',
				...sexagesimal(p.ra / 15),
				...sexagesimal(p.dec),
				...(still ? [0, 0, 0] : [p.pmRa, p.pmDec, p.radialVelocity]),
				p.parallax,
				p.mag
			].join(',')
		);
	}
}
fs.writeFile('/sweph/sefstars.txt', lines.join('\n') + '\n');
fs.mkdir('/sweph/sat');
for (let i = 5; i <= 9; i++) {
	const file = 'sepm9' + i + '99.se1';
	fs.writeFile('/sweph/sat/' + file, readFileSync('.cache/lab/' + file));
}
const observer = createObserver(
	(jd, lon) => ({ tt: julianTT(jd), sidereal: sw.sidtime(jd) * 15 + lon }),
	(tt, id) => {
		const { longitude: ra, latitude: dec, distance } = sw.calc(tt, id, 2050 | (id >= 5 ? 1048576 : 0));
		return { ra, dec, distance };
	}
);
const { horizontalPosition } = observer;
function swiss([key, t, lat, lon]) {
	if (typeof key === 'number') return localOverlap(horizontalPosition, t, { lat, lon }, key);
	return localOverlap(
		(jd, id, site) => {
			if (id === 1) return horizontalPosition(jd, id, site);
			const [ra, dec] = sw.fixstar2(label(key), julianTT(jd), 2050);
			return { ra, dec, semidiameter: 0, altitude: toHorizon(ra, dec, sw.sidtime(jd) * 15 + lon, lat)[1] };
		},
		t,
		{ lat, lon }
	);
}
function ours([key, t, lat, lon]) {
	return localOccultationUT(t, { lat, lon }, key);
}
function stats(a) {
	assert(a.length && a.every(Number.isFinite));
	a.sort((x, y) => x - y);
	return [
		(a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2,
		a[Math.ceil(a.length * 0.95) - 1],
		a.at(-1)
	];
}
const report = {
	node: process.version,
	arch: process.arch,
	comparator: 'swisseph-wasm 0.1.0',
	order: 'median, p95, max'
};
for (const group of ['planet', 'star']) {
	const rows = cases.filter((r) => (typeof r[0] === 'number') === (group === 'planet'));
	const out = (report[group] = { searches: rows.length, expected: rows.filter((r) => r[4].length).length });
	for (const [name, fn] of Object.entries({ sizuste: ours, swiss })) {
		const errors = [],
			missed = [],
			extra = [];
		rows.forEach((r, i) => {
			const hit = fn(r),
				ref = r[4];
			if (hit && ref.length)
				errors.push(Math.abs(hit.c1.jdUT - ref[0]) * 86400, Math.abs(hit.c4.jdUT - ref[1]) * 86400);
			else if (hit) extra.push(i);
			else if (ref.length) missed.push(i);
		});
		out[name] = { contacts: errors.length, seconds: stats(errors), missed, extra };
	}
	const runs = { sizuste: [], swiss: [] };
	for (let pass = 0; pass < 6; pass++) {
		const methods = Object.entries({ sizuste: ours, swiss });
		for (const [name, fn] of pass % 2 ? methods : methods.reverse()) {
			const start = performance.now();
			let n = 0;
			for (const row of rows) if (fn(row)) n++;
			if (pass) runs[name].push(performance.now() - start);
			assert.equal(n, out.expected - out[name].missed.length + out[name].extra.length);
		}
	}
	for (const name of Object.keys(runs)) out[name].medianBatchMs = stats(runs[name])[0];
	console.log(group, out);
}
report.timed = {};
for (const method of [2, 3, 4, 5]) {
	const rows = sectors.filter((r) => r[4] === method);
	const out = (report.timed[method] = { n: rows.length });
	const methods = {
		sizuste: ([t, id, lat, lon]) => timedGauquelinUT(t, id, { lat, lon }, method),
		swissMatched: ([t, id, lat, lon]) => timedSector(observer, t, id, { lat, lon }, method),
		swissNative: ([t, id, lat, lon]) => sw.gauquelin_sector(t, id, '', 2, method, [lon, lat, 0], 1013.25, 15)
	};
	const times = {};
	for (const [name, fn] of Object.entries(methods)) {
		const errors = [],
			missing = [];
		for (const row of rows) {
			const x = fn(row);
			if (!Number.isFinite(x) || x < 1 || x >= 37) missing.push(row.slice(0, 4));
			else errors.push(Math.abs(((x - row[5] + 54) % 36) - 18));
		}
		out[name] = { sector: errors.length ? stats(errors) : null, missing };
		times[name] = [];
	}
	for (let pass = 0; pass < 6; pass++) {
		const entries = Object.entries(methods);
		for (const [name, fn] of pass % 2 ? entries : entries.reverse()) {
			const start = performance.now();
			for (const r of rows) fn(r);
			if (pass) times[name].push(performance.now() - start);
		}
	}
	for (const name of Object.keys(methods)) out[name].medianBatchMs = stats(times[name])[0];
	console.log(method, out);
}
writeFileSync('benchmarks/local22.json', JSON.stringify(report, null, 2) + '\n');
