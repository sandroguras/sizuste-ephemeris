// SPDX-License-Identifier: GPL-3.0-only
// Same ARMC and obliquity for both engines, independently generated cusp references.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import Swiss from 'swisseph-wasm';
import { housesARMC } from '../index.mjs';
const sw = new Swiss() as unknown as {
	initSwissEph(): Promise<void>;
	houses_armc(theta: number, lat: number, eps: number, code: string): { cusps: Float64Array };
};
await sw.initSwissEph();
type Row = [number, number, number, number, number, Record<string, number[]>];
const data: Row[] = JSON.parse(readFileSync('tests/fixtures/house-geometry.json', 'utf8'));
const angles: Record<string, [number, number]> = JSON.parse(readFileSync('tests/fixtures/armc27.json', 'utf8'));
const codes: Record<string, string> = {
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
function stats(values: number[]) {
	values.sort((a, b) => a - b);
	return {
		count: values.length,
		median: values[values.length >> 1],
		p95: values[Math.floor(values.length * 0.95)],
		max: values.at(-1)
	};
}
const results: Record<string, { sizuste: ReturnType<typeof stats>; swiss: ReturnType<typeof stats> }> = {};
const all: number[] = [],
	other: number[] = [];
for (const [system, code] of Object.entries(codes)) {
	const a: number[] = [],
		b: number[] = [];
	for (const [jd, lat, , , , rows] of data) {
		const [theta, eps] = angles[jd];
		const ours = housesARMC(theta, lat, eps, system).cusps;
		const theirs = sw.houses_armc(theta, lat, eps, code).cusps;
		rows[system].forEach((ref, i) => {
			const error = (x: number) => Math.abs(((x - ref + 540) % 360) - 180) * 3600;
			assert(Number.isFinite(ours[i]) && Number.isFinite(theirs[i + 1]));
			a.push(error(ours[i]));
			b.push(error(theirs[i + 1]));
		});
	}
	results[system] = { sizuste: stats(a), swiss: stats(b) };
	all.push(...a);
	other.push(...b);
}
const aggregate = { sizuste: stats(all), swiss: stats(other) };
console.log(aggregate);
writeFileSync('benchmarks/armc27.json', JSON.stringify({ unit: 'arcsec', aggregate, results }, null, 2) + '\n');
