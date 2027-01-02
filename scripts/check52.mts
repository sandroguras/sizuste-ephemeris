// SPDX-License-Identifier: GPL-3.0-only
// Compare the calendar and Delta T with Swiss Ephemeris and tabulate house uncertainty.
// Run with node after compiling. Prints JSON and exits with an error on a calendar mismatch.
import assert from 'node:assert/strict';
import Swiss from 'swisseph-wasm';
import { calendarFromJD, calendarToJD } from '../calendar.mjs';
import { historicalDeltaT } from '../delta-t.mjs';
import { houseUncertainty } from '../house-uncertainty.mjs';
import { housesARMC } from '../index.mjs';

const swiss = new Swiss() as unknown as {
	initSwissEph(): Promise<void>;
	date_conversion(year: number, month: number, day: number, hour: number, calendar: string): number;
	revjul(jd: number, gregorian: number): { year: number; month: number; day: number; hour: number };
	deltat(jd: number): number;
};
await swiss.initSwissEph();

// Repeatable random numbers in [0, 1) (Park and Miller).
let state = 520096;
const random = () => (state = (state * 48271) % 2147483647) / 2147483647;

let dates = 0;
for (const calendar of ['julian', 'gregorian'] as const) {
	const letter = calendar === 'julian' ? 'j' : 'g';
	for (let i = 0; i < 20000; i++) {
		const year = Math.floor(random() * 7700) - 4700;
		const month = 1 + Math.floor(random() * 12);
		const day = 1 + Math.floor(random() * 28);
		const jd = calendarToJD(calendar, year, month, day);
		assert.equal(jd, swiss.date_conversion(year, month, day, 0, letter), `${calendar} ${year}-${month}-${day}`);
		// Any day of the month, including 29 to 31, through the inverse.
		const other = jd + Math.floor(random() * 400);
		const a = calendarFromJD(calendar, other);
		const b = swiss.revjul(other, calendar === 'julian' ? 0 : 1);
		assert.deepEqual([a.year, a.month, a.day], [b.year, b.month, b.day], `${calendar} ${other}`);
		dates++;
	}
}

// Swiss uses a lunar acceleration of -25.8 and its own Delta T tables.
const atYear = (y: number) => 2451545 + (y - 2000) * 365.25;
const ranges: Record<string, { maxSeconds: number; atYear: number; maxSigma: number; sigmaYear: number }> = {};
for (const [from, to] of [
	[-1998.9, -1000],
	[-1000, -500],
	[-500, 500],
	[500, 1000],
	[1000, 1300],
	[1300, 1600],
	[1600, 1700],
	[1700, 1800],
	[1800, 1900],
	[1900, 1955],
	[1955, 2005],
	[2005, 2018.99]
] as const) {
	const row = { maxSeconds: 0, atYear: 0, maxSigma: 0, sigmaYear: 0 };
	for (let y = from; y < to; y += (to - from) / 200) {
		const x = historicalDeltaT(atYear(y), { lunarAcceleration: -25.8 });
		const gap = Math.abs(x.deltaTSeconds - swiss.deltat(atYear(y)) * 86400);
		if (gap > row.maxSeconds) Object.assign(row, { maxSeconds: +gap.toFixed(3), atYear: +y.toFixed(1) });
		const sigma = gap / x.uncertaintySeconds;
		if (sigma > row.maxSigma) Object.assign(row, { maxSigma: +sigma.toFixed(2), sigmaYear: +y.toFixed(1) });
	}
	assert.ok(row.maxSigma <= 1, `Uncertainty is smaller than the difference from Swiss Ephemeris, ${from} to ${to}`);
	ranges[`${from} to ${to}`] = row;
}

// One-sigma cusp ranges for a known TT, as the largest over 96 times of day. Widths do not
// depend on an accurate sidereal time, so mean rotation and a fixed obliquity are enough.
const widths = [];
for (const year of [-1998.9, -1000, -500, 0, 500, 1000, 1200, 1500, 1700, 1800, 1900]) {
	const jd = atYear(year + 0.01);
	const { deltaTSeconds, uncertaintySeconds } = historicalDeltaT(jd);
	const row: Record<string, number> = { year, deltaTSeconds: Math.round(deltaTSeconds), sigma: +uncertaintySeconds.toFixed(2) };
	for (const lat of [0, 40, 60]) {
		const houses = (jdUT1: number) =>
			housesARMC(360 * (0.779057273264 + (jdUT1 % 1) + 0.00273781191135448 * (jdUT1 - 2451545)), lat, 23.6);
		let asc = 0;
		let mc = 0;
		for (let i = 0; i < 96; i++) {
			const x = houseUncertainty(houses, {
				jdUT1: jd + i / 96,
				deltaTSeconds,
				deltaTUncertaintySeconds: uncertaintySeconds,
				known: 'TT'
			});
			row.rotation = +x.rotationDegrees.toFixed(4);
			asc = Math.max(asc, x.asc!.minus, x.asc!.plus);
			mc = Math.max(mc, x.mc!.minus, x.mc!.plus);
		}
		row.mc = +mc.toFixed(4);
		row[`asc${lat}`] = +asc.toFixed(4);
	}
	widths.push(row);
}
console.log(JSON.stringify({ dates, ranges }, null, 1));
console.table(widths);
