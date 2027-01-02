// SPDX-License-Identifier: GPL-3.0-only
// Tropical houses for 1800-02-01 to 1900-01-01. UT1 and Delta T are supplied by the caller.
// The "SZORNT29" table format is described in rotation.mts.
import { housesARMC } from './geometry.mjs';
import { createRotationHouses } from './rotation.mjs';

const pack = { signature: 'SZORNT29', firstDate: 2378527.5, endDate: 2415020.5 };

export type HistoricalHouses = (
	jdUT1: number,
	deltaTSeconds: number,
	lat: number,
	lon: number,
	system?: string,
	solarDeclination?: number
) => ReturnType<typeof housesARMC>;

/**
 * Create a house calculator from the contents of orientation29.bin.
 *
 * The calculator takes a UT1 Julian date, Delta T = TT - UT1 in seconds, and
 * geographic latitude and east longitude in degrees. Both the UT1 and the TT
 * date must be in [2378527.5, 2415020.5).
 *
 * @throws RangeError for malformed data or incomplete coverage. The calculator
 * throws RangeError for an unsupported date, site or house system.
 */
export function createHistoricalHouses(bytes: Uint8Array): HistoricalHouses {
	return createRotationHouses(bytes, pack);
}
