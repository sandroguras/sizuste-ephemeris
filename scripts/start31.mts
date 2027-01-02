// SPDX-License-Identifier: GPL-3.0-only
// Extract v0.30.0 to .cache/base30 first. Fresh Node processes, warm filesystem.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
function measure(t: number) {
	const samples = { stable: [] as number[][], candidate: [] as number[][], withNodes: [] as number[][] };
	let expected = '';
	for (let round = 0; round < 18; round++) {
		const keys = ['stable', 'candidate', 'withNodes'] as const;
		for (let i = 0; i < 3; i++) {
			const key = keys[(round + i) % 3];
			const code = `
const start=performance.now();
const s=await import('${key === 'stable' ? './.cache/base30' : './'}/index.mjs');
const ready=performance.now();
const chart=s.${key === 'withNodes' ? 'extendedChartWithAspectsUT' : 'extendedChartUT'}(${t},${t < 2451545 ? 5 : 100},40,20);
const done=performance.now();
console.log(JSON.stringify([[ready-start,done-ready,done-start],chart.houses,chart.bodies.slice(0,15)]))`;
			const [times, ...result] = JSON.parse(
				execFileSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' })
			);
			expected ||= JSON.stringify(result);
			assert.equal(JSON.stringify(result), expected);
			samples[key].push(times);
		}
	}
	return Object.fromEntries(
		Object.entries(samples).map(([name, rows]) => [
			name,
			Object.fromEntries(
				['import', 'firstCall', 'total'].map((label, i) => {
					const v = rows.map((r) => r[i]).sort((a, b) => a - b);
					return [label, { median: (v[8] + v[9]) / 2, p95: v[17] }];
				})
			)
		])
	);
}
writeFileSync(
	'benchmarks/loading31.json',
	JSON.stringify(
		{
			node: process.version,
			platform: process.platform,
			arch: process.arch,
			unit: 'ms',
			samples: 18,
			past: measure(2400000),
			future: measure(2500000)
		},
		null,
		2
	) + '\n'
);
