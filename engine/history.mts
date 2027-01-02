// SPDX-License-Identifier: GPL-3.0-only
// Geocentric apparent ecliptic longitude of date for two optional packs:
// "SZHIST28" covers 1800-02-01 to 1900-01-01, "SZFUTR29" covers 2101-01-01 to 2199-01-01.
// File: the signature, then one record for each ID from 0 (Sun) to 9 (Pluto).
// Record: float64 first JD TT, uint32 step in days, uint32 count, count int32 longitudes.
// Longitudes are signed, in units of 1e-7 degree. All numbers are little endian.

interface Pack {
	name: string;
	signature: string;
	/** First supported JD TT, inclusive. */
	firstBody?: number;
	firstDate: number;
	/** End of the supported range in JD TT, exclusive. */
	endDate: number;
}

type Reader = (jdTT: number, id: number) => { lon: number; speed: number };

const historyPack: Pack = { name: 'history', signature: 'SZHIST28', firstDate: 2378527.5, endDate: 2415020.5 };
const futurePack: Pack = { name: 'future', signature: 'SZFUTR29', firstDate: 2488434.5, endDate: 2524228.5 };
const bodies = 10;
const recordHeader = 16;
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

function decode(bytes: Uint8Array, { name, signature, firstDate, endDate, firstBody = 0 }: Pack): Series[] {
	const invalid = `Invalid ${name} data: `;
	if (!(bytes instanceof Uint8Array)) throw RangeError(invalid + 'expected a Uint8Array');
	const size = bytes.byteLength;
	if (size < signature.length) throw RangeError(invalid + 'truncated');
	for (let i = 0; i < signature.length; i++) {
		if (bytes[i] !== signature.charCodeAt(i)) throw RangeError(invalid + 'wrong signature');
	}
	const view = new DataView(bytes.buffer, bytes.byteOffset, size);
	const series: Series[] = [];
	let offset = signature.length;
	for (let id = firstBody; id < bodies; id++) {
		if (size - offset < recordHeader) throw RangeError(invalid + 'truncated');
		const first = view.getFloat64(offset, true);
		const step = view.getUint32(offset + 8, true);
		const count = view.getUint32(offset + 12, true);
		offset += recordHeader;
		if (!Number.isFinite(first) || step === 0 || count < points) {
			throw RangeError(`${invalid}bad header for body ${id}`);
		}
		if (count * 4 > size - offset) throw RangeError(invalid + 'truncated');
		if (first > firstDate || first + step * (count - 1) < endDate) {
			throw RangeError(`${invalid}incomplete coverage for body ${id}`);
		}
		// A copy keeps the result independent of later changes to the input.
		const values = new Int32Array(count);
		for (let i = 0; i < count; i++) {
			const value = view.getInt32(offset + i * 4, true);
			// Rounding can carry a longitude just below 180 degrees to exactly 180.
			if (value < -halfTurn || value > halfTurn) {
				throw RangeError(`${invalid}longitude out of range for body ${id}`);
			}
			values[i] = value;
		}
		offset += count * 4;
		series.push({ first, step, values });
	}
	if (offset !== size) throw RangeError(invalid + 'trailing bytes');
	return series;
}

function createReader(bytes: Uint8Array, pack: Pack): Reader {
	const series = decode(bytes, pack);
	const { firstDate, endDate } = pack;
	return (jdTT, id) => {
		if (
			!Number.isFinite(jdTT) ||
			jdTT < firstDate ||
			jdTT >= endDate ||
			!Number.isInteger(id) ||
			id < (pack.firstBody ?? 0) ||
			id >= bodies
		) {
			throw RangeError('Unsupported date or body');
		}
		const { first, step, values } = series[id - (pack.firstBody ?? 0)];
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
	return createReader(bytes, historyPack);
}

/**
 * Create a longitude reader from the contents of future29.bin.
 *
 * The reader takes a TT Julian date in [2488434.5, 2524228.5), 2101-01-01 to
 * 2199-01-01, and otherwise behaves like the reader from createHistory.
 *
 * @throws RangeError for malformed data or incomplete coverage. The reader throws
 * RangeError for an unsupported date or body.
 */
export function createFuture(bytes: Uint8Array): (jdTT: number, id: number) => { lon: number; speed: number } {
	return createReader(bytes, futurePack);
}

/** Daily Mercury–Pluto tables for rate and station calculations. */
export function createDaily(bytes: Uint8Array, period: 'past' | 'future'): Reader {
	if (period !== 'past' && period !== 'future') throw RangeError('Invalid period');
	return createReader(bytes, {
		...(period === 'past' ? historyPack : futurePack),
		firstBody: 2,
		signature: period === 'past' ? 'SZDAILYP' : 'SZDAILYF'
	});
}
