// SPDX-License-Identifier: GPL-3.0-only
// Apparent tropical longitude of the ascending lunar node, including nutation, for two periods:
// past, 1800-02-01 to 1900-01-01, and future, 2101-01-01 to 2199-01-01.
// File: signature "SZIND31P" or "SZIND31F", float64 first JD TT, uint32 count, then count
// pairs of int32 longitudes [true, mean] at half-day steps.
// Longitudes are signed, in units of 1e-7 degree. All numbers are little endian.
import { createGridInterpolator, halfTurn } from './longitude-grid.mjs';

const periods = {
	past: { signature: 'SZIND31P', firstDate: 2378527.5, endDate: 2415020.5 },
	future: { signature: 'SZIND31F', firstDate: 2488434.5, endDate: 2524228.5 }
};
const headerSize = 20;
const pairSize = 8;
const step = 0.5;
// Polynomial of degree 13 through the 14 nearest samples.
const points = 14;
// Days of data needed beyond each end of the range to keep every window centred.
const margin = (points / 2) * step;

/**
 * Create a lunar node reader from the contents of past-nodes31.bin or future-nodes31.bin.
 *
 * The reader takes a TT Julian date in [2378527.5, 2415020.5) for 'past' or
 * [2488434.5, 2524228.5) for 'future', and the kind of node, 'true' by default.
 * It returns the apparent tropical longitude of the ascending node in degrees
 * [0, 360) and its rate in degrees per day.
 *
 * @throws RangeError for an invalid period, malformed data or incomplete coverage.
 * The reader throws RangeError for an unsupported date or node kind.
 */
export function createExtendedNodes(
	bytes: Uint8Array,
	period: 'past' | 'future'
): (jdTT: number, kind?: 'true' | 'mean') => { lon: number; speed: number } {
	if (period !== 'past' && period !== 'future') throw RangeError('Invalid period');
	const { signature, firstDate, endDate } = periods[period];
	const invalid = `Invalid ${period} nodes data: `;
	if (!(bytes instanceof Uint8Array)) throw RangeError(invalid + 'expected a Uint8Array');
	const size = bytes.byteLength;
	if (size < headerSize) throw RangeError(invalid + 'truncated');
	for (let i = 0; i < signature.length; i++) {
		if (bytes[i] !== signature.charCodeAt(i)) throw RangeError(invalid + 'wrong signature');
	}
	const view = new DataView(bytes.buffer, bytes.byteOffset, size);
	const first = view.getFloat64(8, true);
	const count = view.getUint32(16, true);
	if (!Number.isFinite(first) || count < points) throw RangeError(invalid + 'bad header');
	const expectedSize = headerSize + count * pairSize;
	if (size < expectedSize) throw RangeError(invalid + 'truncated');
	if (size > expectedSize) throw RangeError(invalid + 'trailing bytes');
	if (first > firstDate - margin || first + step * (count - 1) < endDate + margin) {
		throw RangeError(invalid + 'incomplete coverage');
	}
	// A copy keeps the result independent of later changes to the input.
	const values = new Int32Array(count * 2);
	for (let i = 0; i < values.length; i++) {
		const value = view.getInt32(headerSize + i * 4, true);
		// Rounding can carry a longitude just below 180 degrees to exactly 180.
		if (value < -halfTurn || value > halfTurn) throw RangeError(invalid + 'longitude out of range');
		values[i] = value;
	}

	const interpolate = createGridInterpolator(points, 2);
	return (jdTT, kind = 'true') => {
		if (!Number.isFinite(jdTT) || jdTT < firstDate || jdTT >= endDate) {
			throw RangeError('Unsupported date');
		}
		if (kind !== 'true' && kind !== 'mean') throw RangeError('Invalid node kind');
		const column = kind === 'true' ? 0 : 1;
		const position = (jdTT - first) / step;
		const start = Math.floor(position) - points / 2 + 1;
		const t = position - start;

		return interpolate(values, start * 2 + column, t, step);
	};
}
