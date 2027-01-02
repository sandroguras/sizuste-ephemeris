// SPDX-License-Identifier: GPL-3.0-only
// Julian and Gregorian calendar dates to and from Julian dates, in any uniform day scale.
// Years are astronomical: year 0 is 1 BCE and year -1 is 2 BCE.

/**
 * 'julian' and 'gregorian' are proleptic. '1582' is Julian through 1582-10-04 and
 * Gregorian from 1582-10-15, as in the JPL and NASA eclipse tables.
 */
export type Calendar = 'julian' | 'gregorian' | '1582';
export type Era = 'BCE' | 'CE';

export interface CalendarDate {
	year: number;
	month: number;
	day: number;
}
export interface CalendarMoment extends CalendarDate {
	/** Seconds since 0h, in [0, 86400). */
	seconds: number;
}

const daySeconds = 86400;
const maxYear = 99999;
const gregorianStart = 2299160.5;

function checkCalendar(calendar: Calendar): void {
	if (calendar !== 'julian' && calendar !== 'gregorian' && calendar !== '1582') {
		throw RangeError("Invalid calendar: expected 'julian', 'gregorian' or '1582'");
	}
}

function daysInMonth(gregorian: boolean, year: number, month: number): number {
	if (month === 2) return year % 4 === 0 && (!gregorian || year % 100 !== 0 || year % 400 === 0) ? 29 : 28;
	return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

// Julian date at 0h. Years are counted from March so that the leap day comes last.
function midnightOf(gregorian: boolean, year: number, month: number, day: number): number {
	const y = month <= 2 ? year - 1 : year;
	const m = month <= 2 ? month + 9 : month - 3;
	const days = day + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4);
	return gregorian ? days - Math.floor(y / 100) + Math.floor(y / 400) + 1721118.5 : days + 1721116.5;
}

/**
 * Converts a calendar date, and optionally seconds since 0h, to a Julian date.
 * The result is in the time scale of the input. One number resolves about 40 microseconds
 * in modern times. Years must be in [-99999, 99999].
 *
 * @throws RangeError for a date missing from the calendar, such as 1582-10-10 in '1582'.
 */
export function calendarToJD(calendar: Calendar, year: number, month: number, day: number, seconds = 0): number {
	checkCalendar(calendar);
	if (
		!Number.isInteger(year) ||
		!Number.isInteger(month) ||
		!Number.isInteger(day) ||
		Math.abs(year) > maxYear ||
		month < 1 ||
		month > 12
	) {
		throw RangeError('Invalid date');
	}
	// 1582-10-05 to 1582-10-14 fall on the Gregorian side here and are rejected below.
	const key = (year * 12 + month) * 32 + day;
	const gregorian = calendar === 'gregorian' || (calendar === '1582' && key > (1582 * 12 + 10) * 32 + 4);
	if (day < 1 || day > daysInMonth(gregorian, year, month)) throw RangeError('Invalid date');
	const midnight = midnightOf(gregorian, year, month, day);
	if (calendar === '1582' && gregorian && midnight < gregorianStart) {
		throw RangeError('Invalid date: skipped by the 1582 reform');
	}
	if (!Number.isFinite(seconds) || seconds < 0 || seconds >= daySeconds) {
		throw RangeError('Invalid seconds: expected a number in [0, 86400)');
	}
	return midnight + seconds / daySeconds;
}

/** Converts a Julian date to a calendar date and seconds since 0h in the same time scale. */
export function calendarFromJD(calendar: Calendar, jd: number): CalendarMoment {
	checkCalendar(calendar);
	if (!Number.isFinite(jd)) throw RangeError('Invalid Julian date: expected a finite number');
	let midnight = Math.floor(jd + 0.5) - 0.5;
	// jd + 0.5 can round up to the next day close to JD 0.
	if (midnight > jd) midnight--;
	const gregorian = calendar === 'gregorian' || (calendar === '1582' && jd >= gregorianStart);
	// Days since 1 March of year 0, then a cycle of 400 or 4 years.
	const days = midnight - (gregorian ? 1721119.5 : 1721117.5);
	const cycleDays = gregorian ? 146097 : 1461;
	const cycle = Math.floor(days / cycleDays);
	const d = days - cycle * cycleDays;
	// Leap days before day d are removed, so that every year has 365 days.
	const y = gregorian
		? Math.floor((d - Math.floor(d / 1460) + Math.floor(d / 36524) - Math.floor(d / 146096)) / 365)
		: Math.floor((d - Math.floor(d / 1460)) / 365);
	const dayOfYear = d - (365 * y + Math.floor(y / 4) - (gregorian ? Math.floor(y / 100) : 0));
	const m = Math.floor((5 * dayOfYear + 2) / 153);
	const month = m < 10 ? m + 3 : m - 9;
	const year = y + cycle * (gregorian ? 400 : 4) + (month <= 2 ? 1 : 0);
	if (Math.abs(year) > maxYear) throw RangeError('Invalid Julian date: year outside [-99999, 99999]');
	return {
		year,
		month,
		day: dayOfYear - Math.floor((153 * m + 2) / 5) + 1,
		seconds: (jd - midnight) * daySeconds
	};
}

/** Names the same day in another calendar. */
export function convertCalendar(date: CalendarDate, from: Calendar, to: Calendar): CalendarDate {
	const { year, month, day } = calendarFromJD(to, calendarToJD(from, date.year, date.month, date.day));
	return { year, month, day };
}

/** Converts a year of an era to an astronomical year. 585 BCE is -584. */
export function astronomicalYear(year: number, era: Era): number {
	if (!Number.isSafeInteger(year) || year < 1) throw RangeError('Invalid year: expected a positive integer');
	if (era !== 'BCE' && era !== 'CE') throw RangeError("Invalid era: expected 'BCE' or 'CE'");
	return era === 'CE' ? year : 1 - year;
}

/** Converts an astronomical year to a year and era. */
export function eraYear(year: number): { year: number; era: Era } {
	if (!Number.isSafeInteger(year)) throw RangeError('Invalid year: expected an integer');
	return year > 0 ? { year, era: 'CE' } : { year: 1 - year, era: 'BCE' };
}
