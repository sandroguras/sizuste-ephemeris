// SPDX-License-Identifier: GPL-3.0-only
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import Swiss from 'swisseph-wasm';
import { extendedNodeTT } from '../index.mjs';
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
const rows = data('nodes31');
function compare(kind: 'true' | 'mean', period: 'past' | 'future') {
	const i = kind === 'true' ? 1 : 2;
	const errors = rows
		.filter(([t]) => t < 2451545 === (period === 'past'))
		.map((row) => {
			const t = row[0],
				s = extendedNodeTT(t, kind),
				w = swiss.calc(t, i === 1 ? 11 : 10, 258);
			return [
				gap(s.lon, row[i]),
				gap(w.longitude, row[i]),
				s.speed - row[i + 2],
				w.longitudeSpeed - row[i + 2]
			].map((v) => Math.abs(v) * 3600);
		});
	const column = (i: number) => stats(errors.map((r) => r[i]));
	return {
		period,
		kind,
		arcsec: { sizuste: column(0), swiss: column(1) },
		arcsecPerDay: { sizuste: column(2), swiss: column(3) }
	};
}
writeFileSync(
	'benchmarks/nodes31.json',
	JSON.stringify(
		(['past', 'future'] as const).flatMap((p) => [compare('true', p), compare('mean', p)]),
		null,
		2
	) + '\n'
);
