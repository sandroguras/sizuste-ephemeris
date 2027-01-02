// SPDX-License-Identifier: GPL-3.0-only
// Tropical houses for 1800-02-01 to 1900-01-01. UT1 and Delta T are supplied by the caller.
// File: "SZORNT29", float64 first JD TT, uint32 count, then count daily rows of
// int32 nutation in obliquity and int32 equation of the equinoxes (IAU 2006/2000A).
// Values are in units of 0.1 microarcsecond. All numbers are little endian.
import { housesARMC } from './geometry.mjs';
import { interpolate } from './stellar.mjs';

const signature = 'SZORNT29';
const header = 20;
const rowBytes = 8;
const firstDate = 2378527.5;
const endDate = 2415020.5;
const unitsPerDegree = 3.6e10;
// The 12-point interpolation uses 5 rows before the current one and 6 after it.
const before = 5;
const after = 6;

export type HistoricalHouses = (
	jdUT1: number,
	deltaTSeconds: number,
	lat: number,
	lon: number,
	system?: string
) => ReturnType<typeof housesARMC>;

function decode(bytes: Uint8Array): { first: number; rows: DataView } {
	if (!(bytes instanceof Uint8Array)) throw RangeError('Invalid orientation data: expected a Uint8Array');
	if (bytes.byteLength < header) throw RangeError('Invalid orientation data: truncated');
	for (let i = 0; i < signature.length; i++) {
		if (bytes[i] !== signature.charCodeAt(i)) throw RangeError('Invalid orientation data: wrong signature');
	}
	// A copy keeps the result independent of later changes to the input.
	const copy = Uint8Array.from(bytes);
	const view = new DataView(copy.buffer);
	const first = view.getFloat64(8, true);
	const count = view.getUint32(16, true);
	if (copy.byteLength !== header + count * rowBytes) throw RangeError('Invalid orientation data: wrong length');
	if (!Number.isFinite(first) || first + before > firstDate || first + count - 1 - after < endDate) {
		throw RangeError('Invalid orientation data: incomplete coverage');
	}
	return { first, rows: new DataView(copy.buffer, header) };
}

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
	const { first, rows } = decode(bytes);
	return (jdUT1, deltaTSeconds, lat, lon, system = 'placidus') => {
		if (!Number.isFinite(jdUT1) || jdUT1 < firstDate || jdUT1 >= endDate) {
			throw RangeError('Unsupported UT1 date');
		}
		if (!Number.isFinite(deltaTSeconds)) throw RangeError('Invalid deltaTSeconds: expected a finite number');
		const jdTT = jdUT1 + deltaTSeconds / 86400;
		if (jdTT < firstDate || jdTT >= endDate) throw RangeError('Unsupported TT date');
		if (!Number.isFinite(lat) || Math.abs(lat) >= 90 || !Number.isFinite(lon) || Math.abs(lon) > 180) {
			throw RangeError('Invalid house site');
		}
		const [de, equinoxes] = interpolate(rows, jdTT - first, 2).map((x) => x / unitsPerDegree);
		const x = (jdTT - 2451545) / 36525;
		// IAU 2006 mean obliquity plus nutation.
		const obliquity =
			(84381.406 +
				x * (-46.836769 + x * (-0.0001831 + x * (0.0020034 + x * (-0.000000576 - 0.0000000434 * x))))) /
				3600 +
			de;
		// Earth rotation angle from UT1. Whole turns are dropped to keep precision.
		const rotation = 360 * (0.779057273264 + (jdUT1 % 1) + 0.00273781191135448 * (jdUT1 - 2451545));
		// IAU 2006 GMST minus the Earth rotation angle, from TT.
		const precession =
			(0.014506 +
				x * (4612.156534 + x * (1.3915817 + x * (-0.00000044 + x * (-0.000029956 - 0.0000000368 * x))))) /
			3600;
		return housesARMC(rotation + precession + equinoxes + lon, lat, obliquity, system);
	};
}
