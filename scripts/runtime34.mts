// SPDX-License-Identifier: GPL-3.0-only
// Run from the repository root after compile. Cold means fresh process, warm OS file cache.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const worker = `
const start=performance.now();
const s=await import('./index.mjs');
const settings={houseSystem:'placidus',node:'true',zodiac:'tropical'};
function chart(i){return s.buildChart({jdUT:2451545+i/8,lat:35,lon:-90,timeKnown:true,settings});}
const sample=chart(0);
const cold=performance.now()-start;
let sum=0;
function batch(n){for(let i=0;i<n;i++)sum+=chart(i).points[0].lon}
batch(500);
const ready=performance.now();
batch(2000);
const warm=performance.now()-ready;
console.log(JSON.stringify({cold,warm,sum,points:sample.points.map(p=>p.lon),houses:sample.cusps}));
`;
type Row = { cold: number; warm: number; elapsed: number };
const results: { node: Row[]; bun: Row[] } = { node: [], bun: [] };
let baseline: number[] = [];
for (let i = 0; i < 20; i++) {
	const order: ('node' | 'bun')[] = ['node', 'bun'];
	if (i % 2) order.reverse();
	for (const runtime of order) {
		const args = runtime === 'node' ? ['--input-type=module', '-e', worker] : ['--no-install', '-e', worker];
		const start = performance.now();
		const output = execFileSync(runtime, args, { encoding: 'utf8' });
		const elapsed = performance.now() - start;
		const { cold, warm, sum, points, houses } = JSON.parse(output);
		assert.equal(houses.length, 12);
		assert(points.length >= 10);
		const values = [...points, ...houses, sum / 2500];
		if (!baseline.length) baseline = values;
		assert.equal(values.length, baseline.length);
		values.forEach((v, i) => assert(Math.abs(v - baseline[i]) < 1e-8));
		results[runtime].push({ cold, warm, elapsed });
	}
}
function summary(rows: Row[]) {
	return Object.fromEntries(
		(['cold', 'warm', 'elapsed'] as const).map((k) => {
			const x = rows.map((row) => row[k]).sort((a, b) => a - b);
			return [k, { median: (x[9] + x[10]) / 2, p95: x[18] }];
		})
	);
}
const report = {
	platform: process.platform,
	arch: process.arch,
	unit: 'ms',
	node: process.version,
	bun: execFileSync('bun', ['--version'], { encoding: 'utf8' }).trim(),
	summary: { node: summary(results.node), bun: summary(results.bun) },
	results
};
writeFileSync('benchmarks/runtime34.json', JSON.stringify(report, null, 2) + '\n');
console.log(report.summary);
