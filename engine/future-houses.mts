// SPDX-License-Identifier: GPL-3.0-only
// Tropical houses for 2101-01-01 to 2199-01-01. UT1 and Delta T are supplied by the caller.
// Future Earth rotation is unknown, so this module contains no Delta T prediction or default.
// The "SZROTA30" table format is described in rotation.mts.
import { housesARMC } from './geometry.mjs';
import { createRotationHouses } from './rotation.mjs';

const pack = { signature: 'SZROTA30', firstDate: 2488434.5, endDate: 2524228.5 };

export type FutureHouses = (
	jdUT1: number,
	deltaTSeconds: number,
	lat: number,
	lon: number,
	system?: string,
	solarDeclination?: number
) => ReturnType<typeof housesARMC>;

/**
 * Create a house calculator from the contents of rotation30.bin.
 *
 * The calculator takes a UT1 Julian date, Delta T = TT - UT1 in seconds, and
 * geographic latitude and east longitude in degrees. Both the UT1 and the TT
 * date must be in [2488434.5, 2524228.5). Delta T is required. To study its
 * uncertainty at fixed TT, shift UT1 and subtract the same seconds from Delta T.
 *
 * @throws RangeError for malformed data or incomplete coverage. The calculator
 * throws RangeError for an unsupported date, site or house system.
 */
export function createFutureHouses(bytes: Uint8Array): FutureHouses {
	return createRotationHouses(bytes, pack);
}
