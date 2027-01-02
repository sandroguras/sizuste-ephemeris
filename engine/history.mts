// SPDX-License-Identifier: GPL-3.0-only
// Geocentric apparent ecliptic longitude of date for 1800-02-01 to 1900-01-01.
// File: "SZHIST28", then one record for each ID from 0 (Sun) to 9 (Pluto).
// Record: float64 first JD TT, uint32 step in days, uint32 count, count int32 longitudes.
// Longitudes are signed, in units of 1e-7 degree. All numbers are little endian.

const signature = 'SZHIST28';
const bodies = 10;
const recordHeader = 16;
const firstDate = 2378527.5;
const endDate = 2415020.5;
const unitsPerDegree = 1e7;
const halfTurn = 180 * unitsPerDegree;
const turn = 2 * halfTurn;
// Polynomial of degree 13 through the 14 nearest samples.
const points = 14;

interface Series {
	first: number;
	step: number;
	values: Int32Array;
}

function decode(bytes: Uint8Array): Series[] {
	if (!(bytes instanceof Uint8Array)) throw RangeError('Invalid history data: expected a Uint8Array');
	const size = bytes.byteLength;
	if (size < signature.length) throw RangeError('Invalid history data: truncated');
	for (let i = 0; i < signature.length; i++) {
		if (bytes[i] !== signature.charCodeAt(i)) throw RangeError('Invalid history data: wrong signature');
	}
	const view = new DataView(bytes.buffer, bytes.byteOffset, size);
	const series: Series[] = [];
	let offset = signature.length;
	for (let id = 0; id < bodies; id++) {
		if (size - offset < recordHeader) throw RangeError('Invalid history data: truncated');
		const first = view.getFloat64(offset, true);
		const step = view.getUint32(offset + 8, true);
		const count = view.getUint32(offset + 12, true);
		offset += recordHeader;
		if (!Number.isFinite(first) || step === 0 || count < points) {
			throw RangeError(`Invalid history data: bad header for body ${id}`);
		}
		if (count * 4 > size - offset) throw RangeError('Invalid history data: truncated');
		if (first > firstDate || first + step * (count - 1) < endDate) {
			throw RangeError(`Invalid history data: incomplete coverage for body ${id}`);
		}
		// A copy keeps the result independent of later changes to the input.
		const values = new Int32Array(count);
		for (let i = 0; i < count; i++) {
			const value = view.getInt32(offset + i * 4, true);
			// Rounding can carry a longitude just below 180 degrees to exactly 180.
			if (value < -halfTurn || value > halfTurn) {
				throw RangeError(`Invalid history data: longitude out of range for body ${id}`);
			}
			values[i] = value;
		}
		offset += count * 4;
		series.push({ first, step, values });
	}
	if (offset !== size) throw RangeError('Invalid history data: trailing bytes');
	return series;
}

/**
 * Create a longitude reader from the contents of history28.bin.
 *
 * The reader takes a TT Julian date in [2378527.5, 2415020.5) and a body ID from
 * 0 (Sun) to 9 (Pluto). It returns the geocentric apparent ecliptic longitude of
 * date in degrees [0, 360) and its rate in degrees per day.
 *
 * @throws RangeError for malformed data or incomplete coverage. The reader throws
 * RangeError for an unsupported date or body.
 */
export function createHistory(bytes: Uint8Array): (jdTT: number, id: number) => { lon: number; speed: number } {
	const series = decode(bytes);
	return (jdTT, id) => {
		if (
			!Number.isFinite(jdTT) ||
			jdTT < firstDate ||
			jdTT >= endDate ||
			!Number.isInteger(id) ||
			id < 0 ||
			id >= bodies
		) {
			throw RangeError('Unsupported date or body');
		}
		const { first, step, values } = series[id];
		const interval = Math.floor((jdTT - first) / step);
		// Centre the window on the date, or shift it inward at the ends of the table.
		const start = Math.max(0, Math.min(interval - points / 2 + 1, values.length - points));
		const t = (jdTT - first - start * step) / step;

		// Unwrap relative to the first sample. These integer operations are exact.
		const base = values[start];
		const p = new Array<number>(points).fill(0);
		const d = new Array<number>(points).fill(0);
		for (let i = 1; i < points; i++) {
			let change = values[start + i] - values[start + i - 1];
			if (change >= halfTurn) change -= turn;
			else if (change < -halfTurn) change += turn;
			p[i] = p[i - 1] + change;
		}

		// Neville's recurrence and its derivative. No divisor depends on t, so dates
		// that fall exactly on a sample need no special case.
		for (let m = 1; m < points; m++) {
			for (let i = 0; i < points - m; i++) {
				const left = t - i;
				const right = left - m;
				d[i] = (left * d[i + 1] + p[i + 1] - right * d[i] - p[i]) / m;
				p[i] = (left * p[i + 1] - right * p[i]) / m;
			}
		}

		const lon = ((((base + p[0]) / unitsPerDegree) % 360) + 360) % 360;
		return { lon, speed: d[0] / step / unitsPerDegree };
	};
}
