// SPDX-License-Identifier: GPL-3.0-only
// Geocentric apparent ecliptic longitude of date for optional packs in two periods:
// past, 1800-02-01 to 1900-01-01, and future, 2101-01-01 to 2199-01-01.
// File: an eight-byte signature, then one record for each body ID of the pack, in order.
// "SZHIST28" and "SZFUTR29" hold 0 (Sun) to 9 (Pluto), "SZDAILYP" and "SZDAILYF" hold 2 to 9,
// "SZMINORP" and "SZMINORF" hold the minor planets 1, 2, 3, 4 and 2060.
// Record: float64 first JD TT, uint32 step in days, uint32 count, count int32 longitudes.
// Longitudes are signed, in units of 1e-7 degree. All numbers are little endian.

interface Pack {
	name: string;
	signature: string;
	/** Body IDs in file order. */
	ids: readonly number[];
	/** First supported JD TT, inclusive. */
	firstDate: number;
	/** End of the supported range in JD TT, exclusive. */
	endDate: number;
}

type Reader = (jdTT: number, id: number) => { lon: number; speed: number };

const bodies = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const minorBodies = [1, 2, 3, 4, 2060];
const historyPack: Pack = {
	name: 'history',
	signature: 'SZHIST28',
	ids: bodies,
	firstDate: 2378527.5,
	endDate: 2415020.5
};
const futurePack: Pack = {
	name: 'future',
	signature: 'SZFUTR29',
	ids: bodies,
	firstDate: 2488434.5,
	endDate: 2524228.5
};
const recordHeader = 16;
const unitsPerDegree = 1e7;
const halfTurn = 180 * unitsPerDegree;
const turn = 2 * halfTurn;
// Polynomial of degree 13 through the 14 nearest samples.
const points = 14;
/** Whether typed arrays on this platform can read the file's numbers in place. */
const littleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

interface Series {
	first: number;
	step: number;
	values: Int32Array;
}

function decode(bytes: Uint8Array, { name, signature, ids, firstDate, endDate }: Pack): Series[] {
	const invalid = `Invalid ${name} data: `;
	if (!(bytes instanceof Uint8Array)) throw RangeError(invalid + 'expected a Uint8Array');
	const size = bytes.byteLength;
	if (size < signature.length) throw RangeError(invalid + 'truncated');
	for (let i = 0; i < signature.length; i++) {
		if (bytes[i] !== signature.charCodeAt(i)) throw RangeError(invalid + 'wrong signature');
	}
	// One copy keeps the result independent of later changes to the input. It also starts
	// at offset 0 of its own buffer, where every block of longitudes is aligned to 4 bytes.
	// The constructor always copies, unlike slice, which returns a view for a Node Buffer.
	const { buffer } = new Uint8Array(bytes);
	const view = new DataView(buffer);
	const series: Series[] = [];
	let offset = signature.length;
	for (const id of ids) {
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
		let values: Int32Array;
		if (littleEndian) values = new Int32Array(buffer, offset, count);
		else {
			values = new Int32Array(count);
			for (let i = 0; i < count; i++) values[i] = view.getInt32(offset + i * 4, true);
		}
		for (let i = 0; i < count; i++) {
			const value = values[i];
			// Rounding can carry a longitude just below 180 degrees to exactly 180.
			if (value < -halfTurn || value > halfTurn) {
				throw RangeError(`${invalid}longitude out of range for body ${id}`);
			}
		}
		offset += count * 4;
		series.push({ first, step, values });
	}
	if (offset !== size) throw RangeError(invalid + 'trailing bytes');
	return series;
}

function createReader(bytes: Uint8Array, pack: Pack): Reader {
	const series = decode(bytes, pack);
	const { ids, firstDate, endDate } = pack;
	return (jdTT, id) => {
		const index = ids.indexOf(id);
		if (!Number.isFinite(jdTT) || jdTT < firstDate || jdTT >= endDate || index < 0) {
			throw RangeError('Unsupported date or body');
		}
		const { first, step, values } = series[index];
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
		ids: bodies.slice(2),
		signature: period === 'past' ? 'SZDAILYP' : 'SZDAILYF'
	});
}

/**
 * Create a longitude reader from the contents of past-minor30.bin or future-minor30.bin.
 *
 * The reader takes a TT Julian date in [2378527.5, 2415020.5) for 'past' or
 * [2488434.5, 2524228.5) for 'future', and a minor planet number: 1 (Ceres),
 * 2 (Pallas), 3 (Juno), 4 (Vesta) or 2060 (Chiron). These numbers are not the
 * body IDs of createHistory. The result has the same form.
 *
 * @throws RangeError for an invalid period, malformed data or incomplete coverage.
 * The reader throws RangeError for an unsupported date or body.
 */
export function createExtendedMinor(
	bytes: Uint8Array,
	period: 'past' | 'future'
): (jdTT: number, id: number) => { lon: number; speed: number } {
	if (period !== 'past' && period !== 'future') throw RangeError('Invalid period');
	return createReader(bytes, {
		...(period === 'past' ? historyPack : futurePack),
		name: period + ' minor',
		ids: minorBodies,
		signature: period === 'past' ? 'SZMINORP' : 'SZMINORF'
	});
}
