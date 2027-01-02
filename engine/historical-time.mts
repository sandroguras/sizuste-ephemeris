// SPDX-License-Identifier: GPL-3.0-only
// UT1 to TT for 1800-02-01 to 1900-01-01 (TT, end excluded).
// Delta T = TT - UT1 and its uncertainty are always supplied by the caller.

const firstDate = 2378527.5;
const endDate = 2415020.5;
const daySeconds = 86400;

export interface HistoricalTT {
	jdTT: number;
	earliestTT: number;
	latestTT: number;
}

function daysInMonth(year: number, month: number): number {
	if (month === 2) {
		return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28;
	}
	return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

// Julian date at 0h of a proleptic Gregorian date. Years are counted from March.
function julianMidnight(year: number, month: number, day: number): number {
	const y = month <= 2 ? year - 1 : year;
	const m = month <= 2 ? month + 9 : month - 3;
	return (
		day +
		Math.floor((153 * m + 2) / 5) +
		365 * y +
		Math.floor(y / 4) -
		Math.floor(y / 100) +
		Math.floor(y / 400) +
		1721118.5
	);
}

/**
 * Converts a proleptic Gregorian UT1 date and time to a Julian date in TT.
 * secondsUT1 counts from 0h and must be in [0, 86400).
 * The bounds are jdTT minus and plus uncertaintySeconds.
 */
export function historicalTT(
	year: number,
	month: number,
	day: number,
	secondsUT1: number,
	deltaTSeconds: number,
	uncertaintySeconds: number
): HistoricalTT {
	if (
		!Number.isSafeInteger(year) ||
		!Number.isInteger(month) ||
		!Number.isInteger(day) ||
		month < 1 ||
		month > 12 ||
		day < 1 ||
		day > daysInMonth(year, month)
	) {
		throw RangeError('Invalid date');
	}
	if (!Number.isFinite(secondsUT1) || secondsUT1 < 0 || secondsUT1 >= daySeconds) {
		throw RangeError('Invalid secondsUT1: expected a number in [0, 86400)');
	}
	if (!Number.isFinite(deltaTSeconds)) throw RangeError('Invalid deltaTSeconds: expected a finite number');
	if (!Number.isFinite(uncertaintySeconds) || uncertaintySeconds < 0) {
		throw RangeError('Invalid uncertaintySeconds: expected a finite number of at least 0');
	}
	const midnight = julianMidnight(year, month, day);
	// Seconds are summed before the division to avoid extra rounding in the Julian date.
	const secondsTT = secondsUT1 + deltaTSeconds;
	const jdTT = midnight + secondsTT / daySeconds;
	const earliestTT = midnight + (secondsTT - uncertaintySeconds) / daySeconds;
	const latestTT = midnight + (secondsTT + uncertaintySeconds) / daySeconds;
	if (!(earliestTT >= firstDate && latestTT < endDate)) {
		throw RangeError('TT interval outside 1800-02-01 to 1900-01-01');
	}
	return { jdTT, earliestTT, latestTT };
}
