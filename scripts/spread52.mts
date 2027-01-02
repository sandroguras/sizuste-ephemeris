// SPDX-License-Identifier: GPL-3.0-only
// Differences in seconds between our Delta T and Swiss Ephemeris, both with a lunar acceleration
// of -25.8, and from observed values. They support the spread table in delta-t.mts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Swiss from 'swisseph-wasm';
import { historicalDeltaT, historicalDeltaTFromTT } from '../delta-t.mjs';

const swiss = new Swiss() as unknown as {
	initSwissEph(): Promise<void>;
	deltat(jd: number): number;
	version(): string;
	get_tid_acc(): number;
};
await swiss.initSwissEph();
swiss.deltat(2451545);
console.log('Swiss Ephemeris', swiss.version(), 'lunar acceleration', swiss.get_tid_acc());
const rows = [];
const lastYear = 2018.99;
for (let from = -1998.9; from < lastYear; ) {
	const step = from < -1000 ? 333 : from < 400 ? 100 : from < 1600 ? 50 : from < 1700 ? 20 : 10;
	const row = { from: Math.round(from), difference: 0, uncertainty: Infinity, kind: '', ratio: 0 };
	for (let y = from; y < Math.min(from + step, lastYear); y += step / 100) {
		const jd = 2451545 + (y - 2000) * 365.25;
		const x = historicalDeltaT(jd, { lunarAcceleration: -25.8 });
		const gap = x.deltaTSeconds - swiss.deltat(jd) * 86400;
		if (Math.abs(gap) > Math.abs(row.difference)) row.difference = +gap.toFixed(2);
		row.ratio = Math.max(row.ratio, +(Math.abs(gap) / x.uncertaintySeconds).toFixed(3));
		if (x.uncertaintySeconds < row.uncertainty) row.uncertainty = +x.uncertaintySeconds.toFixed(2);
		row.kind = x.uncertaintyKind;
	}
	assert.ok(row.ratio <= 1, `The uncertainty is too small from ${row.from}`);
	rows.push(row);
	from += step;
}
console.table(rows);

// Differences from observed values, with the lunar acceleration of the model. From 2005 the IERS
// rows are the model itself.
const observed = JSON.parse(readFileSync(new URL('../tests/fixtures/erfa52.json', import.meta.url), 'utf8'));
for (const key of ['usno', 'iers'] as const) {
	const worst = new Map<number, number>();
	let largestRatio = 0;
	for (const [jdTT, seconds] of observed[key] as [number, number][]) {
		const decade = Math.floor((2000 + (jdTT - 2451545) / 365.25) / 10) * 10;
		const x = historicalDeltaTFromTT(jdTT);
		const gap = Math.abs(x.deltaTSeconds - seconds);
		worst.set(decade, Math.max(worst.get(decade) ?? 0, gap));
		largestRatio = Math.max(largestRatio, gap / x.uncertaintySeconds);
	}
	assert.ok(largestRatio <= 1);
	console.log(key, 'largest ratio to the uncertainty', largestRatio.toFixed(3));
	for (const [decade, gap] of worst) console.log(decade, gap.toFixed(3));
}
