// SPDX-License-Identifier: GPL-3.0-only
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import Swiss from 'swisseph-wasm';
import {
	historicalHousesUT,
	dailyLongitudeTT,
	futureLongitudeTT,
	historicalStationsTT,
	futureStationsTT
} from '../index.mjs';
const swiss = new Swiss() as unknown as {
	initSwissEph(): Promise<void>;
	SweModule: { ccall: (...args: unknown[]) => number };
	calc(t: number, id: number, flags: number): { longitude: number; longitudeSpeed: number };
};
await swiss.initSwissEph();
const module = swiss.SweModule,
	original = module.ccall;
module.ccall = function (...args) {
	const flags = original.apply(this, args);
	if (args[0] === 'swe_calc') assert(flags >= 0 && (flags & 7) === 2, 'Swiss file fallback');
	return flags;
};
function stats(x: number[]) {
	assert(x.length && x.every(Number.isFinite));
	x.sort((a, b) => a - b);
	return {
		count: x.length,
		median: (x[(x.length - 1) >> 1] + x[x.length >> 1]) / 2,
		p95: x[Math.ceil(0.95 * x.length) - 1],
		max: x.at(-1)
	};
}
const gap = (x: number, y: number) => ((x - y + 540) % 360) - 180;
const data = (name: string): number[][] => JSON.parse(readFileSync('tests/fixtures/' + name + '.json', 'utf8'));
const compare = (pairs: number[][]) => ({
	sizuste: stats(pairs.map((x) => Math.abs(x[0]))),
	swiss: stats(pairs.map((x) => Math.abs(x[1])))
});
const futureArcsec = compare(
	data('future29').map(([t, id, ref]) =>
		[futureLongitudeTT(t, id).lon, swiss.calc(t, id, 258).longitude].map((v) => gap(v, ref) * 3600)
	)
);
function root(fn: (x: number) => number, a: number, b: number) {
	const sign = fn(a) < 0;
	assert(sign !== fn(b) < 0);
	for (let i = 0; i < 42; i++) {
		const mid = (a + b) / 2;
		if (fn(mid) < 0 === sign) a = mid;
		else b = mid;
	}
	return (a + b) / 2;
}
const all = data('rates29');
function period(rows: number[][]) {
	const speeds: number[][] = [],
		stations: number[][] = [];
	for (const [id, event, t, ...lon] of rows) {
		// Quartic through five Horizons longitudes spaced 1/8 day. x is measured in steps.
		const [a, b, , d, e] = lon.map((v) => gap(v, lon[2]));
		const c1 = (a - 8 * b + 8 * d - e) / 12,
			c2 = (-a + 16 * b + 16 * d - e) / 24,
			c3 = (-a + 2 * b - 2 * d + e) / 12,
			c4 = (a - 4 * b - 4 * d + e) / 24;
		if (!event) {
			const ref = c1 * 8;
			speeds.push(
				[dailyLongitudeTT(t, id).speed, swiss.calc(t, id, 258).longitudeSpeed].map((v) => (v - ref) * 3600)
			);
		} else {
			const ref = t + root((x) => c1 + 2 * c2 * x + 3 * c3 * x * x + 4 * c4 * x * x * x, -2, 2) / 8;
			const found = (t < 2415020.5 ? historicalStationsTT : futureStationsTT)(id, t - 1, t + 1);
			assert.equal(found.length, 1);
			const other = root((jd) => swiss.calc(jd, id, 258).longitudeSpeed, t - 1, t + 1);
			stations.push([found[0].jdTT, other].map((v) => (v - ref) * 86400));
		}
	}
	return { speedArcsecPerDay: compare(speeds), stationSeconds: compare(stations) };
}
// Hold TT fixed while varying the observer's Earth rotation time by one second.
const rotationSensitivityArcsec = stats(
	data('houses29').flatMap(([t, dt, lat, lon]) => {
		const sign = t + 1 / 86400 >= 2415020.5 || t + 1 / 86400 + dt / 86400 >= 2415020.5 ? -1 : 1;
		const base = historicalHousesUT(t, dt, lat, lon);
		const shifted = historicalHousesUT(t + sign / 86400, dt - sign, lat, lon);
		return base.cusps.map((v, i) => Math.abs(gap(v, shifted.cusps[i])) * 3600);
	})
);
const report = {
	rotationSensitivityArcsec,
	futureArcsec,
	history: period(all.filter((r) => r[2] < 2415020.5)),
	future: period(all.filter((r) => r[2] > 2488434)),
	both: period(all)
};
writeFileSync('benchmarks/extended29.json', JSON.stringify(report, null, 2) + '\n');
console.log(report.futureArcsec, report.both);
