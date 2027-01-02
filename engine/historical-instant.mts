// SPDX-License-Identifier: GPL-3.0-only
// One calendar date in UT1 to all the values needed by the chart functions.
import { calendarToJD, type Calendar } from './calendar.mjs';
import { historicalDeltaT, type DeltaTEstimate, type HistoricalDeltaT } from './delta-t.mjs';
import { ttToTDB } from './time-scales.mjs';

export interface HistoricalInstant extends DeltaTEstimate {
	/** As in historicalDeltaT, or 'supplied' if the caller passed an estimate. */
	uncertaintyKind: HistoricalDeltaT['uncertaintyKind'] | 'supplied';
	jdUT1: number;
	jdTT: number;
	earliestTT: number;
	latestTT: number;
	jdTDB: number;
}

/**
 * Converts a calendar date and seconds of UT1 since 0h to UT1, TT and TDB Julian dates.
 * The TT bounds are one uncertaintySeconds away from jdTT.
 *
 * Without an estimate, Delta T comes from historicalDeltaT and is limited to its dates.
 * For local mean time, subtract 240 seconds per degree of east longitude first.
 */
export function historicalInstant(
	calendar: Calendar,
	year: number,
	month: number,
	day: number,
	secondsUT1: number,
	estimate?: DeltaTEstimate
): HistoricalInstant {
	const midnight = calendarToJD(calendar, year, month, day);
	const jdUT1 = calendarToJD(calendar, year, month, day, secondsUT1);
	const { deltaTSeconds, uncertaintySeconds, uncertaintyKind } = estimate
		? { ...estimate, uncertaintyKind: 'supplied' as const }
		: historicalDeltaT(jdUT1);
	if (!Number.isFinite(deltaTSeconds)) throw RangeError('Invalid deltaTSeconds: expected a finite number');
	if (!Number.isFinite(uncertaintySeconds) || uncertaintySeconds < 0) {
		throw RangeError('Invalid uncertaintySeconds: expected a finite number of at least 0');
	}
	// Seconds are summed before the division, as in historicalTT.
	const secondsTT = secondsUT1 + deltaTSeconds;
	const jdTT = midnight + secondsTT / 86400;
	return {
		jdUT1,
		deltaTSeconds,
		uncertaintySeconds,
		uncertaintyKind,
		jdTT,
		earliestTT: midnight + (secondsTT - uncertaintySeconds) / 86400,
		latestTT: midnight + (secondsTT + uncertaintySeconds) / 86400,
		jdTDB: ttToTDB(jdTT)
	};
}
