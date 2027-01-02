// SPDX-License-Identifier: GPL-3.0-only
// Extract git archive v0.33.0 under .cache/base33 to supply the baseline.
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import * as current from '../index.mjs';
const base: typeof current = await import(new URL('../.cache/base33/index.mjs', import.meta.url).href);
const cases: number[][] = JSON.parse(readFileSync('tests/fixtures/limb34.json', 'utf8'));
const loops = 100;
let checksum = 0;
function compare(read: (api: typeof current, id: number, jd: number) => { lon: number; speed: number }) {
	for (const [id, jd] of cases) assert.deepEqual(read(base, id, jd), read(current, id, jd));
	function time(api: typeof current) {
		const start = performance.now();
		for (let i = 0; i < loops; i++)
			for (const row of cases) {
				const s = read(api, row[0], row[1]);
				checksum += s.lon + s.speed;
			}
		return performance.now() - start;
	}
	const a: number[] = [],
		b: number[] = [];
	for (let i = -4; i < 20; i++) {
		const pair = i % 2 === 0 ? [time(base), time(current)] : [time(current), time(base)].reverse();
		if (i >= 0) {
			a.push(pair[0]);
			b.push(pair[1]);
		}
	}
	function stats(x: number[]) {
		x.sort((p, q) => p - q);
		return { median: (x[9] + x[10]) / 2, p95: x[18] };
	}
	return { stable: stats(a), candidate: stats(b) };
}
const result = {
	node: process.version,
	arch: process.arch,
	unit: 'ms',
	trials: 20,
	calls: cases.length * loops,
	daily: compare((api, id, t) => api.dailyLongitudeTT(t, id)),
	solar: compare((api, id, t) => api.preciseLongitudeTT(t, id)),
	nodes: compare((api, id, t) => api.extendedNodeTT(t, id % 2 ? 'mean' : 'true'))
};
assert(Number.isFinite(checksum));
console.log(result);
writeFileSync('benchmarks/grid34.json', JSON.stringify(result, null, 2) + '\n');
