// SPDX-License-Identifier: GPL-3.0-only
// Internal: tropical houses from a daily IAU 2006/2000A orientation table.
// File: 8-byte signature, float64 first JD TT, uint32 count, then count daily rows of
// int32 nutation in obliquity and int32 equation of the equinoxes.
// Values are in units of 0.1 microarcsecond. All numbers are little endian.
import { housesARMC } from './geometry.mjs';
import { interpolate } from './stellar.mjs';

const header = 20;
const rowBytes = 8;
const unitsPerDegree = 3.6e10;
// The 12-point interpolation uses 5 rows before the current one and 6 after it.
const before = 5;
const after = 6;

export type RotationPack = { signature: string; firstDate: number; endDate: number };

export type RotationHouses = (
	jdUT1: number,
	deltaTSeconds: number,
	lat: number,
	lon: number,
	system?: string,
	solarDeclination?: number
) => ReturnType<typeof housesARMC>;

function decode(bytes: Uint8Array, pack: RotationPack): { first: number; rows: DataView } {
	const { signature, firstDate, endDate } = pack;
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

/** Create a house calculator for the half-open UT1 and TT range of the pack. */
export function createRotationHouses(bytes: Uint8Array, pack: RotationPack): RotationHouses {
	const { firstDate, endDate } = pack;
	const { first, rows } = decode(bytes, pack);
	return (jdUT1, deltaTSeconds, lat, lon, system = 'placidus', solarDeclination) => {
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
		return housesARMC(rotation + precession + equinoxes + lon, lat, obliquity, system, 0, solarDeclination);
	};
}
