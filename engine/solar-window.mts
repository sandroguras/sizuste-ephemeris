// SPDX-License-Identifier: GPL-3.0-only
// Dense longitude samples in short windows that replace a base reader near their centres.
// File: the signature "SZWIND30", then records of 208 bytes sorted by body ID and centre.
// Record: uint32 body ID (2 to 9), float64 centre JD TT, 49 int32 longitudes from
// centre - 6 to centre + 6 days in steps of 0.25 day.
// Longitudes are signed, in units of 1e-7 degree. All numbers are little endian.

type Reader = (jd: number, id: number) => { lon: number; speed: number };

const signature = 'SZWIND30';
const samples = 49;
const recordSize = 12 + samples * 4;
const step = 0.25;
/** Days from the centre to the first and last samples. */
const reach = 6;
/** The window alone is used up to this distance from the centre, in days. */
const inner = 4;
/** The base alone is used from this distance. The blend between them is one day wide. */
const outer = 5;
const unitsPerDegree = 1e7;
const halfTurn = 180 * unitsPerDegree;
const turn = 2 * halfTurn;
// Polynomial of degree 9. Its samples stay centred on the date everywhere inside `outer`.
const points = 10;
/** Whether typed arrays on this platform can read the file's numbers in place. */
const littleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
/** Position of the first sample and distance between records, in int32 words of the file. */
const firstSample = (signature.length + 12) / 4;
const recordWords = recordSize / 4;

interface Windows {
	ids: Uint8Array;
	centers: Float64Array;
	/** The whole file as int32 words. Samples of record r start at firstSample + r * recordWords. */
	words: Int32Array;
}

function decode(bytes: Uint8Array): Windows {
	const invalid = 'Invalid window data: ';
	if (!(bytes instanceof Uint8Array)) throw RangeError(invalid + 'expected a Uint8Array');
	const size = bytes.byteLength;
	if (size < signature.length) throw RangeError(invalid + 'truncated');
	for (let i = 0; i < signature.length; i++) {
		if (bytes[i] !== signature.charCodeAt(i)) throw RangeError(invalid + 'wrong signature');
	}
	const count = (size - signature.length) / recordSize;
	if (count === 0) throw RangeError(invalid + 'no records');
	if (!Number.isInteger(count)) throw RangeError(invalid + 'incomplete record');

	// One copy keeps the result independent of later changes to the input. It also starts
	// at offset 0 of its own buffer, where all samples are aligned to 4 bytes. The centres
	// are not aligned to 8 bytes, so they are read through the DataView.
	// The constructor always copies, unlike slice, which returns a view for a Node Buffer.
	const { buffer } = new Uint8Array(bytes);
	const view = new DataView(buffer);
	const ids = new Uint8Array(count);
	const centers = new Float64Array(count);
	let words: Int32Array;
	if (littleEndian) words = new Int32Array(buffer);
	else {
		words = new Int32Array(size / 4);
		for (let i = 0; i < words.length; i++) words[i] = view.getInt32(i * 4, true);
	}
	for (let r = 0; r < count; r++) {
		const offset = signature.length + r * recordSize;
		const id = view.getUint32(offset, true);
		const center = view.getFloat64(offset + 4, true);
		if (id < 2 || id > 9) throw RangeError(`${invalid}bad body in record ${r}`);
		if (!Number.isFinite(center)) throw RangeError(`${invalid}bad date in record ${r}`);
		if (r > 0) {
			if (id < ids[r - 1]) throw RangeError(`${invalid}record ${r} is out of order`);
			if (id === ids[r - 1] && center - centers[r - 1] < 2 * reach) {
				throw RangeError(`${invalid}record ${r} overlaps or is out of order`);
			}
		}
		ids[r] = id;
		centers[r] = center;
		const first = firstSample + r * recordWords;
		for (let i = 0; i < samples; i++) {
			const value = words[first + i];
			// Rounding can carry a longitude just below 180 degrees to exactly 180.
			if (value < -halfTurn || value > halfTurn) {
				throw RangeError(`${invalid}longitude out of range in record ${r}`);
			}
		}
	}
	return { ids, centers, words };
}

const normalize = (degrees: number): number => ((degrees % 360) + 360) % 360;

/** Interpolate one record at an offset in days from its centre. */
function interpolate(words: Int32Array, record: number, offset: number): { lon: number; speed: number } {
	const position = (offset + reach) / step;
	const start = Math.max(0, Math.min(Math.floor(position) - points / 2 + 1, samples - points));
	const t = position - start;
	const first = firstSample + record * recordWords + start;

	// Unwrap relative to the first sample. These integer operations are exact.
	const p = new Array<number>(points).fill(0);
	const d = new Array<number>(points).fill(0);
	for (let i = 1; i < points; i++) {
		let change = words[first + i] - words[first + i - 1];
		if (change >= halfTurn) change -= turn;
		else if (change < -halfTurn) change += turn;
		p[i] = p[i - 1] + change;
	}

	// Neville's recurrence and its derivative, as in history.mts.
	for (let m = 1; m < points; m++) {
		for (let i = 0; i < points - m; i++) {
			const left = t - i;
			const right = left - m;
			d[i] = (left * d[i + 1] + p[i + 1] - right * d[i] - p[i]) / m;
			p[i] = (left * p[i + 1] - right * p[i]) / m;
		}
	}
	return {
		lon: normalize((words[first] + p[0]) / unitsPerDegree),
		speed: d[0] / step / unitsPerDegree
	};
}

/**
 * Refine a longitude reader with the contents of windows30.bin.
 *
 * The returned reader has the same form as `base`: a TT Julian date and a body ID give
 * the longitude in degrees [0, 360) and its rate in degrees per day. Up to 4 days from
 * a window centre it uses the window. From 4 to 5 days it blends smoothly into `base`,
 * and the rate includes the derivative of the blend. Elsewhere it returns the result of
 * `base`. Every call goes through `base` first, so `base` decides which dates and bodies
 * are supported. Its errors are passed on.
 *
 * @throws RangeError for malformed, unsorted or overlapping records.
 */
export function createSolarWindow(
	bytes: Uint8Array,
	base: (jd: number, id: number) => { lon: number; speed: number }
): Reader {
	const { ids, centers, words } = decode(bytes);
	return (jd, id) => {
		const outside = base(jd, id);

		// Find the first record of this body whose centre is later than jd - outer.
		let low = 0;
		let high = ids.length;
		while (low < high) {
			const middle = (low + high) >>> 1;
			if (ids[middle] < id || (ids[middle] === id && jd - centers[middle] >= outer)) low = middle + 1;
			else high = middle;
		}
		if (low === ids.length || ids[low] !== id) return outside;
		const offset = jd - centers[low];
		const distance = Math.abs(offset);
		// The negated form also rejects NaN.
		if (!(distance < outer)) return outside;

		const inside = interpolate(words, low, offset);
		if (distance <= inner) return inside;

		// Smoothstep weight of the window: 1 at `inner`, 0 at `outer`.
		const x = (outer - distance) / (outer - inner);
		const weight = x * x * (3 - 2 * x);
		const weightRate = (-Math.sign(offset) * 6 * x * (1 - x)) / (outer - inner);
		// Shortest signed difference, so the blend never goes the long way round.
		const difference = normalize(inside.lon - outside.lon + 180) - 180;
		return {
			lon: normalize(outside.lon + weight * difference),
			speed: outside.speed + weight * (inside.speed - outside.speed) + weightRate * difference
		};
	};
}
