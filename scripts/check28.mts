// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import Swiss from 'swisseph-wasm';
import { createHistory } from '../history.mjs';
type Row = [number, number, number];
const rows: Row[] = JSON.parse(readFileSync('tests/fixtures/history28.json', 'utf8'));
const bytes = readFileSync('data/history28.bin');
const at = createHistory(bytes);
const sw = new Swiss() as unknown as {
	initSwissEph(): Promise<void>;
	SweModule: { ccall: (...args: unknown[]) => number };
	calc(t: number, id: number, flags: number): { longitude: number };
};
await sw.initSwissEph();
const module = sw.SweModule,
	original = module.ccall;
module.ccall = function (...args) {
	const flags = original.apply(this, args);
	if (args[0] === 'swe_calc') assert(flags >= 0 && (flags & 7) === 2, 'Swiss file fallback');
	return flags;
};
function stats(values: number[]) {
	assert(values.every(Number.isFinite) && values.length);
	const a = values.toSorted((x, y) => x - y);
	return {
		count: a.length,
		median: a[Math.ceil(a.length / 2) - 1],
		p95: a[Math.ceil(a.length * 0.95) - 1],
		max: a.at(-1)!
	};
}
const engines = {
	sizuste: (jd: number, id: number) => at(jd, id).lon,
	swiss: (jd: number, id: number) => sw.calc(jd, id, 258).longitude
};
function compare(data: Row[]) {
	return Object.fromEntries(
		Object.entries(engines).map(([name, fn]) => [
			name,
			stats(data.map(([t, id, lon]) => Math.abs(((fn(t, id) - lon + 540) % 360) - 180) * 3600))
		])
	);
}
const accuracy = compare(rows);
const byBody = Array.from({ length: 10 }, (_, id) => compare(rows.filter((r) => r[1] === id)));
const timings: Record<string, number[]> = { sizuste: [], swiss: [] };
for (let i = 0; i < 17; i++) {
	const entries = Object.entries(engines);
	for (const [name, fn] of i % 2 ? entries.reverse() : entries) {
		const start = performance.now();
		let total = 0;
		for (const [t, id] of rows) total += fn(t, id);
		const elapsed = performance.now() - start;
		assert(Number.isFinite(total));
		if (i >= 2) timings[name].push(elapsed);
	}
}
const warmMs = { sizuste: stats(timings.sizuste), swiss: stats(timings.swiss) };
console.log({ accuracy, warmMs });
writeFileSync(
	'benchmarks/history28.json',
	JSON.stringify(
		{
			node: process.version,
			platform: process.platform,
			arch: process.arch,
			bytes: bytes.length,
			unit: 'arcsec',
			accuracy,
			byBody,
			warmMs
		},
		null,
		2
	) + '\n'
);
