// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { astronomicalYear, calendarFromJD, calendarToJD, convertCalendar, eraYear } from '../calendar.mjs';
import { historicalTT } from '../index.mjs';

const { jpl } = JSON.parse(readFileSync(new URL('./fixtures/calendar52.json', import.meta.url), 'utf8'));
const invalidDate = { name: 'RangeError', message: /^Invalid date/ };

// Integer arithmetic of eraCal2jd (ERFA cal2jd.c, proleptic Gregorian, years from -4799).
function erfaCal2jd(iy, im, id) {
	const q = Math.trunc;
	const my = q((im - 14) / 12);
	const iypmy = iy + my;
	const mjd =
		q((1461 * (iypmy + 4800)) / 4) +
		q((367 * (im - 2 - 12 * my)) / 12) -
		q((3 * q((iypmy + 4900) / 100)) / 4) +
		id -
		2432076;
	return 2400000.5 + mjd;
}

test('matches the JPL calendar service in both directions', () => {
	for (const [jd, year, month, day, seconds, weekday] of jpl) {
		assert.ok(Math.abs(calendarToJD('1582', year, month, day, seconds) - jd) < 1e-9, String(jd));
		const date = calendarFromJD('1582', jd);
		assert.deepEqual([date.year, date.month, date.day], [year, month, day], String(jd));
		assert.ok(Math.abs(date.seconds - seconds) < 1e-4, String(jd));
		assert.equal((((Math.floor(jd + 1.5) % 7) + 7) % 7) + 1, weekday);
	}
});

test('proleptic Gregorian dates match the ERFA algorithm from -4799 to 3000', () => {
	for (let year = -4799; year <= 3000; year++) {
		for (let month = 1; month <= 12; month++) {
			for (const day of [1, 28]) {
				assert.equal(calendarToJD('gregorian', year, month, day), erfaCal2jd(year, month, day), `${year}-${month}-${day}`);
			}
		}
	}
});

test('Gregorian dates from 1800 to 1900 match historicalTT', () => {
	for (let jd = 2378527.5; jd < 2415020.5; jd++) {
		const { year, month, day } = calendarFromJD('gregorian', jd);
		assert.equal(historicalTT(year, month, day, 0, 0, 0).jdTT, jd);
	}
});

test('every day from -5000 to 2500 round trips and advances by one day', () => {
	for (const calendar of ['julian', 'gregorian', '1582']) {
		const first = calendarToJD(calendar, -5000, 1, 1);
		const last = calendarToJD(calendar, 2500, 1, 1);
		let before = calendarFromJD(calendar, first - 1);
		for (let jd = first; jd <= last; jd++) {
			const date = calendarFromJD(calendar, jd);
			if (date.seconds !== 0 || calendarToJD(calendar, date.year, date.month, date.day) !== jd) {
				assert.fail(`${calendar} ${jd}`);
			}
			const nextDay = date.year === before.year && date.month === before.month && date.day === before.day + 1;
			const nextMonth = date.day === 1 && date.month === (before.month % 12) + 1;
			const reform = calendar === '1582' && jd === 2299160.5;
			if (!nextDay && !nextMonth && !reform) assert.fail(`${calendar} ${jd} does not follow the previous day`);
			before = date;
		}
	}
});

test('leap years follow each calendar, including year 0 and BCE', () => {
	for (const year of [-4712, -400, -4, 0, 4, 1600, 2000]) {
		for (const calendar of ['julian', 'gregorian']) {
			assert.equal(calendarToJD(calendar, year, 3, 1) - calendarToJD(calendar, year, 2, 29), 1);
		}
	}
	for (const year of [-500, -300, -100, 100, 1500, 1700, 1900]) {
		assert.equal(calendarToJD('julian', year, 3, 1) - calendarToJD('julian', year, 2, 29), 1);
		assert.throws(() => calendarToJD('gregorian', year, 2, 29), invalidDate);
	}
	for (const year of [-1, 1, 1582]) {
		for (const calendar of ['julian', 'gregorian', '1582']) {
			assert.throws(() => calendarToJD(calendar, year, 2, 29), invalidDate);
		}
	}
});

test('the 1582 calendar skips 5 to 14 October', () => {
	assert.equal(calendarToJD('1582', 1582, 10, 15) - calendarToJD('1582', 1582, 10, 4), 1);
	for (let day = 5; day <= 14; day++) assert.throws(() => calendarToJD('1582', 1582, 10, day), invalidDate);
	assert.equal(calendarToJD('1582', 1582, 10, 4, 86399), calendarToJD('julian', 1582, 10, 4, 86399));
	assert.equal(calendarFromJD('1582', 2299160.5 - 1e-6).day, 4);
	// Both proleptic calendars name these days.
	assert.equal(calendarToJD('gregorian', 1582, 10, 10), 2299155.5);
	assert.equal(calendarToJD('julian', 1582, 10, 10), 2299165.5);
});

test('converts dates between calendars', () => {
	// Britain: Wednesday 2 September 1752 was followed by Thursday 14 September.
	assert.deepEqual(convertCalendar({ year: 1752, month: 9, day: 3 }, 'julian', 'gregorian'), { year: 1752, month: 9, day: 14 });
	// Russia: 1 February 1918 became 14 February.
	assert.deepEqual(convertCalendar({ year: 1918, month: 2, day: 14 }, 'gregorian', 'julian'), { year: 1918, month: 2, day: 1 });
	// The Julian day epoch in the proleptic Gregorian calendar.
	assert.deepEqual(convertCalendar({ year: -4712, month: 1, day: 1 }, 'julian', 'gregorian'), { year: -4713, month: 11, day: 24 });
	// Julian 1900-02-29 exists only in the Julian calendar.
	assert.deepEqual(convertCalendar({ year: 1900, month: 2, day: 29 }, 'julian', 'gregorian'), { year: 1900, month: 3, day: 13 });
});

test('astronomical years include zero and era years do not', () => {
	for (const [year, era, astronomical] of [
		[1, 'CE', 1],
		[2000, 'CE', 2000],
		[1, 'BCE', 0],
		[2, 'BCE', -1],
		[585, 'BCE', -584],
		[4713, 'BCE', -4712]
	]) {
		assert.equal(astronomicalYear(year, era), astronomical);
		assert.deepEqual(eraYear(astronomical), { year, era });
	}
	for (const year of [0, -1, 1.5, NaN, '1']) {
		assert.throws(() => astronomicalYear(year, 'BCE'), RangeError);
		assert.throws(() => astronomicalYear(year, 'CE'), RangeError);
	}
	assert.throws(() => astronomicalYear(1, 'BC'), RangeError);
	for (const year of [0.5, NaN, '1']) assert.throws(() => eraYear(year), RangeError);
});

test('seconds stay in [0, 86400) near every kind of midnight', () => {
	const up = (x) => x + Math.max(Number.MIN_VALUE, Math.abs(x) * Number.EPSILON);
	const down = (x) => x - Math.max(Number.MIN_VALUE, Math.abs(x) * Number.EPSILON);
	for (const midnight of [-1000000.5, -1.5, -0.5, 0.5, 1.5, 1721057.5, 2299160.5, 2451544.5]) {
		for (const jd of [down(midnight), midnight, up(midnight)]) {
			const date = calendarFromJD('julian', jd);
			assert.ok(date.seconds >= 0 && date.seconds < 86400, `${jd}: ${date.seconds}`);
			assert.ok(calendarToJD('julian', date.year, date.month, date.day) <= jd);
		}
	}
});

test('time of day round trips within the resolution of a Julian date', () => {
	for (const year of [-4712, -584, 0, 1066, 1999]) {
		for (const seconds of [0, 0.001, 1, 43199.999, 43200, 86399.999]) {
			const date = calendarFromJD('julian', calendarToJD('julian', year, 7, 9, seconds));
			assert.deepEqual([date.year, date.month, date.day], [year, 7, 9]);
			assert.ok(Math.abs(date.seconds - seconds) < 3e-5);
		}
	}
});

test('both directions share the same year limits', () => {
	for (const calendar of ['julian', 'gregorian', '1582']) {
		const first = calendarToJD(calendar, -99999, 1, 1);
		const last = calendarToJD(calendar, 99999, 12, 31);
		assert.equal(calendarFromJD(calendar, first).year, -99999);
		assert.equal(calendarFromJD(calendar, last).year, 99999);
		assert.throws(() => calendarFromJD(calendar, first - 1), /Invalid Julian date/);
		assert.throws(() => calendarFromJD(calendar, last + 1), /Invalid Julian date/);
	}
});

test('rejects invalid dates, times, calendars and Julian dates', () => {
	for (const date of [
		[2000, 0, 1],
		[2000, 13, 1],
		[2000, 1, 0],
		[2000, 1, 32],
		[2000, 4, 31],
		[2000.5, 1, 1],
		[2000, 1.5, 1],
		[2000, 1, 1.5],
		[NaN, 1, 1],
		[Infinity, 1, 1],
		['2000', 1, 1],
		[100000, 1, 1],
		[-100000, 1, 1]
	]) {
		for (const calendar of ['julian', 'gregorian', '1582']) {
			assert.throws(() => calendarToJD(calendar, ...date), invalidDate, String(date));
		}
	}
	for (const seconds of [-1, 86400, NaN, '0', null]) {
		assert.throws(() => calendarToJD('julian', 2000, 1, 1, seconds), /Invalid seconds/);
	}
	for (const calendar of ['Julian', '', undefined, 'constructor']) {
		assert.throws(() => calendarToJD(calendar, 2000, 1, 1), /Invalid calendar/);
		assert.throws(() => calendarFromJD(calendar, 2451545), /Invalid calendar/);
	}
	for (const jd of [NaN, Infinity, '0', 1e9, -1e9]) assert.throws(() => calendarFromJD('julian', jd), /Invalid Julian date/);
});
