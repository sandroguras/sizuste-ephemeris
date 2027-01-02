// SPDX-License-Identifier: GPL-3.0-only
// Print the "eclipses" rows of tests/fixtures/calendar52.json: the Delta T for which a solar
// eclipse was total or annular at the place of a known observer.
//
// The list of records was fixed before any limit was calculated, and none was removed afterwards.
// Positions are from the Moshier ephemeris in Swiss Ephemeris, independent of our Delta T model.
// Places are modern city coordinates and the Moon is round. docs/PROVENANCE.md says which records
// were checked against the original reports. Published limits for 1567 are 14 to 16 s lower.
import assert from 'node:assert/strict';
import Swiss from 'swisseph-wasm';
import { calendarToJD } from '../calendar.mjs';

const swiss = new Swiss() as unknown as {
	initSwissEph(): Promise<void>;
	set_delta_t_userdef(days: number): void;
	get_tid_acc(): number;
	version(): string;
	calc(jd: number, body: number, flags: number): unknown;
	sol_eclipse_when_loc(
		jd: number,
		flags: number,
		place: number[],
		backward: number
	): { retFlag: number; tret: Float64Array } | null;
};
await swiss.initSwissEph();
const moshier = 4;
const central = 4 | 8; // SE_ECL_TOTAL | SE_ECL_ANNULAR
swiss.calc(2451545, 1, moshier);
console.error('Swiss Ephemeris', swiss.version(), 'lunar acceleration', swiss.get_tid_acc());

// Year, month, day (Julian calendar), latitude, east longitude, widest Delta T searched.
const records = [
	['Babylon, total (cuneiform diaries)', -135, 4, 15, 32.54, 44.42, 6000, 18000],
	['Arezzo, total (Ristoro d’Arezzo)', 1239, 6, 3, 43.46, 11.88, -12000, 12000],
	['Coimbra, total (Clavius)', 1560, 8, 21, 40.21, -8.43, -3000, 4000],
	['Rome, ring or total (Clavius)', 1567, 4, 9, 41.9, 12.48, -3000, 4000],
	['London, total (Halley)', 1715, 4, 22, 51.51, -0.11, -3000, 3000]
] as const;

const rows = records.map(([name, year, month, day, lat, lon, from, to]) => {
	const noon = calendarToJD('julian', year, month, day, 43200);
	const seen = (deltaT: number): boolean => {
		swiss.set_delta_t_userdef(deltaT / 86400);
		const x = swiss.sol_eclipse_when_loc(noon - 1, moshier, [lon, lat, 0], 0);
		return x !== null && Math.abs(x.tret[0]! - noon) < 1 && (x.retFlag & central) !== 0;
	};
	const step = 20;
	const inside: number[] = [];
	for (let d = from; d <= to; d += step) if (seen(d)) inside.push(d);
	if (!inside.length) return [year, month, day, name, null, null];
	const first = inside[0]!;
	const last = inside.at(-1)!;
	assert.equal((last - first) / step + 1, inside.length, `${name}: more than one interval`);
	assert.ok(first > from && last < to, `${name}: limit outside the search`);
	const edge = (yes: number, no: number): number => {
		for (let i = 0; i < 12; i++) {
			const middle = (yes + no) / 2;
			if (seen(middle)) yes = middle;
			else no = middle;
		}
		return +yes.toFixed(1);
	};
	return [year, month, day, name, edge(first, first - step), edge(last, last + step)];
});
console.log(JSON.stringify(rows));
