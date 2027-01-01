import Swiss from 'swisseph-wasm';
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { positionTT } from '../index.mjs';
import { searchConjunctions, searchOccultations } from '../events.mjs';
import reference from '../tests/fixtures/events.json' with { type: 'json' };
const start = 2458849.5,
	end = 2462502.5;
const sw = new Swiss();
await sw.initSwissEph();
const fs = sw.SweModule.FS;
fs.mkdir('/sweph/sat');
for (let id = 5; id <= 9; id++) {
	const file = 'sepm9' + id + '99.se1';
	fs.writeFile('/sweph/sat/' + file, readFileSync('.cache/lab/' + file));
}
const original = sw.SweModule.ccall;
sw.SweModule.ccall = function (...args) {
	const flag = original.apply(this, args);
	if (args[0] === 'swe_calc') assert.ok(flag >= 0 && (flag & 7) === 2);
	return flag;
};
const swiss = (t, i, equatorial = false) => {
	if (equatorial) {
		const p = sw.calc(t, i, 2050 + (i >= 5 ? 1048576 : 0));
		return { ra: p.longitude, dec: p.latitude, distance: p.distance };
	}
	const p = sw.calc(t, i, 258 + (i >= 5 ? 1048576 : 0));
	return { lon: p.longitude, lat: p.latitude, speed: p.longitudeSpeed };
};
function conjunctions(state) {
	const result = [];
	for (let a = 0; a < 10; a++)
		for (let b = a + 1; b < 10; b++) {
			for (const e of searchConjunctions(state, a, b, start, end)) result.push([a, b, e.jdTT]);
		}
	return result;
}
function occultations(native, state = positionTT) {
	const rows = [];
	for (let i = 2; i <= 9; i++) {
		if (!native) {
			for (const e of searchOccultations(state, i, start, end)) rows.push([i, e.jdTT]);
			continue;
		}
		let t = start - 1;
		while (t < end) {
			const r = sw.lun_occult_when_glob(t, i, '', 2, 0, 0);
			if (!r || !(r.tret[0] > t)) throw Error('Swiss occultation search failed ' + i + ' ' + t);
			const jd = r.tret[0] + sw.deltat_ex(r.tret[0], 2);
			if (jd >= start && jd < end) rows.push([i, jd]);
			t = r.tret[0] + 1;
		}
	}
	return rows;
}
function stats(rows) {
	if (!rows.length) return null;
	const a = rows.map(Math.abs).sort((a, b) => a - b),
		n = a.length;
	return {
		n,
		median: (a[Math.floor((n - 1) / 2)] + a[Math.floor(n / 2)]) / 2,
		p95: a[Math.ceil(0.95 * n) - 1],
		max: a[n - 1],
		rms: Math.sqrt(a.reduce((s, x) => s + x * x, 0) / n)
	};
}
function compare(name, ours, theirs) {
	const idx = name === 'conjunctions' ? 2 : 1;
	const x = ours.slice(),
		y = theirs.slice();
	function take(list, r) {
		const i = list.findIndex(
			(e) => e[0] === r[0] && (idx === 1 || e[1] === r[1]) && Math.abs(e[idx] - r[idx]) < 0.25
		);
		if (i !== -1) return list.splice(i, 1)[0][idx];
	}
	const missing = [[], []],
		matches = [];
	for (const r of reference[name]) {
		const a = take(x, r),
			b = take(y, r);
		if (!a) missing[0].push(r);
		if (!b) missing[1].push(r);
		if (a && b) matches.push([r[0], (a - r[idx]) * 86400, (b - r[idx]) * 86400]);
	}
	const score = (i, extra) => ({
		missing: missing[i - 1],
		extra,
		seconds: stats(matches.map((r) => r[i])),
		...(idx === 2
			? {
					planetPairs: stats(matches.filter((r) => r[0] >= 2).map((r) => r[i])),
					moonPlanet: stats(matches.filter((r) => r[0] === 1).map((r) => r[i])),
					sun: stats(matches.filter((r) => r[0] === 0).map((r) => r[i]))
				}
			: {})
	});
	return { reference: reference[name].length, sizuste: score(1, x), swiss: score(2, y) };
}
const report = {};
for (const [name, fn] of [
	['occultations', (s) => occultations(s)],
	['conjunctions', (s) => conjunctions(s ? swiss : positionTT)]
]) {
	const a = fn(false),
		b = fn(true);
	report[name] = compare(name, a, b);
	if (name === 'occultations') {
		// Separate differences in the definition of maximum from the state model.
		report[name].swissStatesSameSolver = compare(name, a, occultations(false, swiss)).swiss;
	}
	console.log(name, JSON.stringify(report[name]).slice(0, 1300));
	const times = [[], []];
	for (let i = 0; i < 4; i++)
		for (const k of i % 2 ? [1, 0] : [0, 1]) {
			const now = performance.now();
			const results = fn(k);
			times[k].push(performance.now() - now);
			assert.equal(results.length, (k ? b : a).length);
		}
	report[name].warmMs = { sizuste: stats(times[0]).median, swiss: stats(times[1]).median };
	console.log(name, report[name].warmMs);
}
writeFileSync('benchmarks/events.json', JSON.stringify(report, null, 2) + '\n');
