// SPDX-License-Identifier: GPL-3.0-only
// Reproduce optional table overhead with warm filesystem caches, outside the chart benchmark.
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { unpackMinor } from '../minor-codec.mjs';
import { packs } from '../packs.mjs';
import { asteroidModel } from '../stellar.mjs';

const samples: number[] = [];
let stored = 0,
	original = 0;
for (const file of packs.minor26) {
	const packed = readFileSync(new URL('../data/' + file, import.meta.url));
	const raw = unpackMinor(packed);
	stored += packed.length;
	original += raw.length;
	const id = Number(file.split('-')[1].split('.')[0]);
	const reference = asteroidModel(id, raw)(2451545);
	for (let i = 0; i < 20; i++) {
		const start = performance.now();
		const model = asteroidModel(id, unpackMinor(packed));
		const result = model(2451545);
		samples.push(performance.now() - start);
		assert.deepEqual(result, reference);
	}
}
samples.sort((a, b) => a - b);
assert(stored < original / 3);
const report = {
	node: process.version,
	platform: process.platform,
	arch: process.arch,
	stored,
	original,
	decodeAndFirstPositionMs: {
		count: samples.length,
		median: (samples[samples.length / 2 - 1] + samples[samples.length / 2]) / 2,
		p95: samples[Math.ceil(samples.length * 0.95) - 1],
		max: samples.at(-1)
	}
};
writeFileSync('benchmarks/storage27.json', JSON.stringify(report, null, 2) + '\n');
console.log(report);
