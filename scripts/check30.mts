// SPDX-License-Identifier: GPL-3.0-only
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import Swiss from 'swisseph-wasm';
import { dailyLongitudeTT, preciseLongitudeTT, extendedMinorTT } from '../index.mjs';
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

function velocity(rows: number[][]) {
	const errors = rows.map(([id, t, ...lon]) => {
		const [a, b, , d, e] = lon.map((v) => gap(v, lon[2]));
		const ref = ((a - 8 * b + 8 * d - e) * 2) / 3;
		return [
			dailyLongitudeTT(t, id).speed,
			preciseLongitudeTT(t, id).speed,
			swiss.calc(t, id, 258).longitudeSpeed
		].map((v) => Math.abs(v - ref) * 3600);
	});
	return {
		daily: stats(errors.map((r) => r[0])),
		precise: stats(errors.map((r) => r[1])),
		swiss: stats(errors.map((r) => r[2]))
	};
}
const report = {
	velocityUnit: 'arcsec/day',
	original: velocity(
		data('rates29')
			.filter((r) => !r[1])
			.map(([id, , ...row]) => [id, ...row])
	),
	conjunctions: velocity(data('velocity30')),
	minorLongitudeArcsec: stats(
		data('minor30').map(([t, id, lon]) => Math.abs(gap(extendedMinorTT(t, id).lon, lon)) * 3600)
	)
};
writeFileSync('benchmarks/precision30.json', JSON.stringify(report, null, 2) + '\n');
console.log(report);
