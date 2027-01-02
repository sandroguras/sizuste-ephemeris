// SPDX-License-Identifier: GPL-3.0-only
// Conversions between UT1, TT and TDB Julian dates.

const daySeconds = 86400;

function checkDate(jd: number): void {
	if (!Number.isFinite(jd)) throw RangeError('Invalid Julian date: expected a finite number');
}

function checkDeltaT(deltaTSeconds: number): void {
	if (!Number.isFinite(deltaTSeconds)) throw RangeError('Invalid deltaTSeconds: expected a finite number');
}

/** Adds Delta T = TT - UT1 in seconds to a UT1 Julian date. */
export function ut1ToTT(jdUT1: number, deltaTSeconds: number): number {
	checkDate(jdUT1);
	checkDeltaT(deltaTSeconds);
	return jdUT1 + deltaTSeconds / daySeconds;
}

/** Subtracts Delta T = TT - UT1 in seconds from a TT Julian date. */
export function ttToUT1(jdTT: number, deltaTSeconds: number): number {
	checkDate(jdTT);
	checkDeltaT(deltaTSeconds);
	return jdTT - deltaTSeconds / daySeconds;
}

/**
 * TDB minus TT in seconds at the geocenter, from a TT or TDB Julian date.
 *
 * USNO Circular 179, equation 2.6: seven terms, good to about 10 microseconds
 * from 1600 to 2200. The value never exceeds about 2 milliseconds.
 */
export function tdbMinusTT(jd: number): number {
	checkDate(jd);
	const t = (jd - 2451545) / 36525;
	return (
		0.001657 * Math.sin(628.3076 * t + 6.2401) +
		0.000022 * Math.sin(575.3385 * t + 4.297) +
		0.000014 * Math.sin(1256.6152 * t + 6.1969) +
		0.000005 * Math.sin(606.9777 * t + 4.0212) +
		0.000005 * Math.sin(52.9691 * t + 0.4444) +
		0.000002 * Math.sin(21.3299 * t + 5.5431) +
		0.00001 * t * Math.sin(628.3076 * t + 4.249)
	);
}

export function ttToTDB(jdTT: number): number {
	return jdTT + tdbMinusTT(jdTT) / daySeconds;
}

/** Uses the offset at the TDB date, which differs by far less than a nanosecond. */
export function tdbToTT(jdTDB: number): number {
	return jdTDB - tdbMinusTT(jdTDB) / daySeconds;
}
