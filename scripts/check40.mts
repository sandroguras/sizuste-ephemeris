// SPDX-License-Identifier: GPL-3.0-only
import Swiss from 'swisseph-wasm';
import { ayanamshaTT, siderealModes, housesARMC, houseCodes } from '../index.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
const sw = new Swiss() as unknown as {
	initSwissEph(): Promise<void>;
	set_sid_mode(id: number, t: number, a: number): void;
	get_ayanamsa_ex(t: number, flags: number): number | null;
	SweModule: {
		_malloc(n: number): number;
		_free(p: number): void;
		HEAPF64: Float64Array;
		ccall(name: string, result: string, types: string[], args: number[]): number;
	};
};
await sw.initSwissEph();
const m = sw.SweModule;
const delta = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180) * 3600;
const stats = (a: number[]) => {
	assert(a.length && a.every(Number.isFinite));
	a.sort((x, y) => x - y);
	return {
		count: a.length,
		median: a[a.length >> 1],
		p95: a[Math.ceil(0.95 * a.length) - 1],
		max: a[a.length - 1]
	};
};
const modes = siderealModes.map((name, id) => {
	sw.set_sid_mode(id, 0, 0);
	const errors = Array.from({ length: 81 }, (_, i) => {
		const t = 2415021.25 + i * 917.65;
		const ref = sw.get_ayanamsa_ex(t, 2);
		assert(ref !== null && Number.isFinite(ref));
		return delta(ayanamshaTT(t, name), ref);
	});
	return { name, id, ...stats(errors) };
});
// The JS convenience wrapper allocates only 13 doubles. Gauquelin needs 37,
// and Sunshine requires the Sun's declination in ascmc[9].
const ptr = m._malloc(47 * 8);
const houses = Object.entries({
	azimuthal: 'H',
	krusinski: 'U',
	apc: 'Y',
	sunshine: 'I',
	'sunshine-makransky': 'i',
	gauquelin: 'G'
}).map(([name, code]) => {
	assert.equal(houseCodes[code as keyof typeof houseCodes], name);
	const errors: number[] = [];
	for (const lat of [-59, -39, -10, 0, 12, 39, 60])
		for (let j = 0; j < 24; j++) {
			const theta = 7.35 + 15 * j,
				eps = 23.4393,
				dec = 22 * Math.sin(j * 1.83);
			m.HEAPF64.fill(0, ptr / 8, ptr / 8 + 47);
			m.HEAPF64[ptr / 8 + 46] = dec;
			const rc = m.ccall('swe_houses_armc', 'number', Array(6).fill('number'), [
				theta,
				lat,
				eps,
				code.charCodeAt(0),
				ptr,
				ptr + 37 * 8
			]);
			assert.equal(rc, 0);
			const result = housesARMC(theta, lat, eps, name, 0, dec);
			assert.equal(result.systemUsed, name);
			assert.equal(result.cusps.length, code === 'G' ? 36 : 12);
			const diff = result.cusps.map((v, i) => delta(v, m.HEAPF64[ptr / 8 + i + 1]));
			errors.push(...diff);
		}
	return { name, code, ...stats(errors) };
});
m._free(ptr);
console.table(houses);
console.table(modes.filter((x) => x.max > 1));
if (process.argv.includes('--write'))
	writeFileSync(
		'benchmarks/coverage40.json',
		JSON.stringify({ units: 'arcseconds', houses, modes }, null, 2) + '\n'
	);

assert.equal(modes.length, 47);
for (const row of modes) assert(row.max < 1, row.name);
for (const row of houses) assert(row.max < 0.001, row.name);
