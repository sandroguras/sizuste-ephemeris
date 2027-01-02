// SPDX-License-Identifier: GPL-3.0-only
import Swiss from 'swisseph-wasm';
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { findGlobalOccultationsTT } from '../index.mjs';

type Row = [number, number, number, number, [number, number] | null];
const ref: Row[] = JSON.parse(readFileSync('tests/fixtures/global41.json', 'utf8'));
const sw = new Swiss() as unknown as {
	initSwissEph(): Promise<void>;
	lun_occult_when_glob(
		t: number,
		id: number,
		star: string,
		flags: number,
		kind: number,
		back: number
	): { retFlag: number; tret: Float64Array } | null;
	lun_occult_where(
		t: number,
		id: number,
		star: string,
		flags: number
	): { retFlag: number; geopos: Float64Array } | null;
	deltat(t: number): number;
};
await sw.initSwissEph();
const start = 2455197.5,
	end = 2462502.5;
function sizuste() {
	const result: Row[] = [];
	for (let id = 2; id <= 9; id++)
		for (const r of findGlobalOccultationsTT(id, start, end)) {
			const c = r.footprint.center;
			result.push([id, r.jdTT, r.beginTT, r.endTT, c ? [c.lat, c.lon] : null]);
		}
	return result;
}
function swiss() {
	const result: Row[] = [];
	const tt = (t: number) => t + sw.deltat(t);
	for (let id = 2; id <= 9; id++) {
		let t = start - 1;
		for (;;) {
			const event = sw.lun_occult_when_glob(t, id, '', 2, 0, 0);
			assert(event && event.retFlag > 0);
			const [peak, , begin, finish] = event.tret;
			assert(peak > t && begin < peak && finish > peak);
			if (tt(peak) >= end) break;
			t = peak + 1;
			if (tt(peak) < start) continue;
			const where = sw.lun_occult_where(peak, id, '', 2);
			assert(where && where.retFlag > 0);
			const [lon, lat] = where.geopos;
			result.push([id, tt(peak), tt(begin), tt(finish), event.retFlag & 1 ? [lat, lon] : null]);
		}
	}
	return result;
}
const stats = (values: number[]) => {
	assert(values.length && values.every(Number.isFinite));
	const sorted = values.toSorted((a, b) => a - b),
		n = values.length;
	return {
		count: n,
		median: (sorted[n >> 1] + sorted[(n - 1) >> 1]) / 2,
		p95: sorted[Math.ceil(n * 0.95) - 1],
		max: sorted[n - 1]
	};
};
function distance([a, b]: [number, number], [x, y]: [number, number]) {
	const r = Math.PI / 180;
	return (
		12742000 *
		Math.asin(
			Math.sqrt(
				Math.sin(((a - x) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(x * r) * Math.sin(((b - y) * r) / 2) ** 2
			)
		)
	);
}
function measure(run: () => Row[]) {
	const result = run();
	const peaks: number[] = [],
		contacts: number[] = [],
		centers: number[] = [];
	for (const [id, peak, begin, finish, center] of ref) {
		const matches = result.filter((r) => r[0] === id && Math.abs(r[1] - peak) < 0.5);
		assert.equal(matches.length, 1, 'unmatched ' + id + ' ' + peak);
		const [, p, b, e, c] = matches[0];
		peaks.push(Math.abs(p - peak) * 86400);
		contacts.push(Math.abs(b - begin) * 86400, Math.abs(e - finish) * 86400);
		assert.equal(Boolean(c), Boolean(center), 'centrality ' + id + ' ' + peak);
		if (c && center) centers.push(distance(c, center));
	}
	assert.equal(result.length, ref.length);
	return { peakSeconds: stats(peaks), contactSeconds: stats(contacts), centerMeters: stats(centers) };
}
const report = { sizuste: measure(sizuste), swiss: measure(swiss) };
console.log(report);
if (process.argv.includes('--bench')) {
	const times = { sizuste: [] as number[], swiss: [] as number[] };
	for (let i = 0; i < 9; i++)
		for (const k of (i % 2 ? ['swiss', 'sizuste'] : ['sizuste', 'swiss']) as ('sizuste' | 'swiss')[]) {
			const t = performance.now();
			const rows = (k === 'sizuste' ? sizuste : swiss)();
			times[k].push(performance.now() - t);
			assert.equal(rows.length, ref.length);
		}
	console.log(stats(times.sizuste), stats(times.swiss));
	writeFileSync(
		'benchmarks/global41.json',
		JSON.stringify({ ...report, batchMilliseconds: times }, null, 2) + '\n'
	);
}
assert.equal(ref.length, 321);
assert.equal(report.sizuste.centerMeters.count, 260);
for (const metric of ['peakSeconds', 'contactSeconds', 'centerMeters'] as const) {
	for (const key of ['median', 'p95', 'max'] as const) {
		assert(report.sizuste[metric][key] < report.swiss[metric][key], metric + ' ' + key);
	}
}
