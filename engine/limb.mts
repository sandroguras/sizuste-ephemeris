// SPDX-License-Identifier: GPL-3.0-only
// Chebyshev series that replace a base longitude reader close to the limb of the Sun.
// File: the signature "SZLIMB36", then records of 276 bytes sorted by body ID and centre.
// Record: uint32 body ID (2 to 9), float64 centre JD TT (a whole number), then mixed-precision
// coefficients of four series: 21 for A, 11 for B, 11 for C and 11 for D.
// All numbers are little endian. Each series is the sum of c[k] * T_k(x), with the whole
// of c[0], where x = (JD TT - centre) / 2.
// A: smooth unwrapped longitude in degrees, without solar light bending.
// B / C: solar light bending in degrees.
// C: squared geometric separation from the Sun's centre, in solar radii squared.
// D: squared apparent separation from the Sun's centre, in solar radii squared.
//
// Corrections file: the signature "SZEDGE37", then one record of 16 bytes for each record above,
// in the same order: int32 bias of A in microarcseconds, int32 slope of A in microarcseconds per
// day, then float32 start and float32 end of the crossing behind the Sun, in days from the
// centre. Both are 0 when there is no crossing.

type Reader = (jdTT: number, id: number) => { lon: number; speed: number };

/** A value and its rate of change. */
interface Rated {
	value: number;
	rate: number;
}

const signature = 'SZLIMB36';
/** Number of coefficients in A, and in each of B, C and D. */
const longTerms = 21;
const shortTerms = 11;
/** Positions of the series among the coefficients of a record. */
const startB = longTerms;
const startC = startB + shortTerms;
const startD = startC + shortTerms;
const terms = startD + shortTerms;
// Keep the leading three terms of each series in float64, the smaller terms in float32.
const recordSize = 12 + terms * 4 + 4 * 3 * 4;
/** Largest absolute value of a coefficient. */
const limit = 1e5;
/** The base alone is used from this distance to the centre, in days. */
const reach = 2;
/** The fade into the base starts at this distance, in days. */
const inner = 1.5;
/** The base alone is used up to the lower bound of C or D. The upper bound ends the blend. */
const geometricLow = 0.5;
const geometricHigh = 0.8;
const apparentLow = 0.8;
const apparentHigh = 0.99;

const edgeSignature = 'SZEDGE37';
const edgeRecordSize = 16;
/** Microarcseconds in a degree. */
const microarcseconds = 3.6e9;
/** Largest absolute bias (microarcseconds) and slope (microarcseconds per day): 10 arcseconds. */
const edgeLimit = 1e7;
/** The boundary reader adds light bending only where C is above this value. */
const bendingLow = 0.25;

interface Limbs {
	ids: Uint8Array;
	centers: Float64Array;
	/** Coefficients of record r start at r * terms. */
	coefficients: Float64Array;
}

interface Edges {
	/** Correction to A in degrees, and its slope in degrees per day. */
	biases: Float64Array;
	slopes: Float64Array;
	/** The crossing is [start, end) in days from the centre, and empty when both are 0. */
	starts: Float64Array;
	ends: Float64Array;
}

/** Check the signature and the size of a file, and count its records. */
function open(bytes: Uint8Array, expected: string, size: number, invalid: string): { view: DataView; count: number } {
	if (!(bytes instanceof Uint8Array)) throw RangeError(invalid + 'expected a Uint8Array');
	const length = bytes.byteLength;
	if (length < expected.length) throw RangeError(invalid + 'truncated');
	for (let i = 0; i < expected.length; i++) {
		if (bytes[i] !== expected.charCodeAt(i)) throw RangeError(invalid + 'wrong signature');
	}
	const count = (length - expected.length) / size;
	if (count === 0) throw RangeError(invalid + 'no records');
	if (!Number.isInteger(count)) throw RangeError(invalid + 'incomplete record');
	// The numbers are not aligned to 8 bytes, so they are copied through a DataView.
	return { view: new DataView(bytes.buffer, bytes.byteOffset, length), count };
}

function decode(bytes: Uint8Array): Limbs {
	const invalid = 'Invalid limb data: ';
	const { view, count } = open(bytes, signature, recordSize, invalid);
	const ids = new Uint8Array(count);
	const centers = new Float64Array(count);
	const coefficients = new Float64Array(count * terms);
	for (let r = 0; r < count; r++) {
		const offset = signature.length + r * recordSize;
		const id = view.getUint32(offset, true);
		const center = view.getFloat64(offset + 4, true);
		if (id < 2 || id > 9) throw RangeError(`${invalid}bad body in record ${r}`);
		// This also rejects NaN and infinities.
		if (!Number.isInteger(center)) throw RangeError(`${invalid}bad date in record ${r}`);
		if (r > 0) {
			if (id < ids[r - 1]) throw RangeError(`${invalid}record ${r} is out of order`);
			if (id === ids[r - 1] && center - centers[r - 1] < 2 * reach) {
				throw RangeError(`${invalid}record ${r} overlaps or is out of order`);
			}
		}
		ids[r] = id;
		centers[r] = center;
		let cursor = offset + 12;
		for (let i = 0; i < terms; i++) {
			const wide = i < 3 || (i >= startB && (i - startB) % shortTerms < 3);
			const value = wide ? view.getFloat64(cursor, true) : view.getFloat32(cursor, true);
			cursor += wide ? 8 : 4;
			// The negated form also rejects NaN.
			if (!(Math.abs(value) <= limit)) {
				throw RangeError(`${invalid}coefficient out of range in record ${r}`);
			}
			coefficients[r * terms + i] = value;
		}
	}
	return { ids, centers, coefficients };
}

/** Read the corrections of `records` limb records. */
function decodeEdges(bytes: Uint8Array, records: number): Edges {
	const invalid = 'Invalid limb corrections: ';
	const { view, count } = open(bytes, edgeSignature, edgeRecordSize, invalid);
	if (count !== records) throw RangeError(`${invalid}expected ${records} records, found ${count}`);

	const biases = new Float64Array(count);
	const slopes = new Float64Array(count);
	const starts = new Float64Array(count);
	const ends = new Float64Array(count);
	for (let r = 0; r < count; r++) {
		const offset = edgeSignature.length + r * edgeRecordSize;
		const bias = view.getInt32(offset, true);
		const slope = view.getInt32(offset + 4, true);
		const start = view.getFloat32(offset + 8, true);
		const end = view.getFloat32(offset + 12, true);
		if (Math.abs(bias) > edgeLimit) throw RangeError(`${invalid}bias out of range in record ${r}`);
		if (Math.abs(slope) > edgeLimit) throw RangeError(`${invalid}slope out of range in record ${r}`);
		const none = start === 0 && end === 0;
		// The negated form also rejects NaN, and the bounds reject infinities.
		if (!none && !(-inner <= start && start < end && end <= inner)) {
			throw RangeError(`${invalid}bad crossing in record ${r}`);
		}
		biases[r] = bias / microarcseconds;
		slopes[r] = slope / microarcseconds;
		starts[r] = start;
		ends[r] = end;
	}
	return { biases, slopes, starts, ends };
}

const normalize = (degrees: number): number => ((degrees % 360) + 360) % 360;

/** Sum a Chebyshev series by Clenshaw's recurrence. The rate is per day, not per unit of x. */
function evaluate(coefficients: Float64Array, start: number, length: number, x: number): Rated {
	let b1 = 0;
	let b2 = 0;
	// Derivatives of b1 and b2 with respect to x.
	let d1 = 0;
	let d2 = 0;
	for (let k = length - 1; k > 0; k--) {
		const d = 2 * b1 + 2 * x * d1 - d2;
		const b = coefficients[start + k] + 2 * x * b1 - b2;
		d2 = d1;
		d1 = d;
		b2 = b1;
		b1 = b;
	}
	return {
		value: coefficients[start] + x * b1 - b2,
		rate: (b1 + x * d1 - d2) / reach
	};
}

/** Smoothstep of a changing quantity: 0 up to `low`, 1 from `high`. */
function smoothstep({ value, rate }: Rated, low: number, high: number): Rated {
	if (value <= low) return { value: 0, rate: 0 };
	if (value >= high) return { value: 1, rate: 0 };
	const x = (value - low) / (high - low);
	return { value: x * x * (3 - 2 * x), rate: (6 * x * (1 - x) * rate) / (high - low) };
}

/** Find the record of this body less than `reach` days from jdTT, or return -1. */
function locate({ ids, centers }: Limbs, jdTT: number, id: number): number {
	// Find the first record of this body whose centre is later than jdTT - reach.
	let low = 0;
	let high = ids.length;
	while (low < high) {
		const middle = (low + high) >>> 1;
		if (ids[middle] < id || (ids[middle] === id && jdTT - centers[middle] >= reach)) low = middle + 1;
		else high = middle;
	}
	if (low === ids.length || ids[low] !== id) return -1;
	// This comparison is also false for NaN.
	return Math.abs(jdTT - centers[low]) < reach ? low : -1;
}

/** Solar light bending B / C, with its derivative. */
function bend(b: Rated, c: Rated): Rated {
	const value = b.value / c.value;
	return { value, rate: (b.rate - value * c.rate) / c.value };
}

/** Weight of the series by time: 1 up to `inner` days from the centre, 0 from `reach` days. */
const fadeAt = (offset: number): Rated =>
	smoothstep({ value: reach - Math.abs(offset), rate: -Math.sign(offset) }, 0, reach - inner);

/** Blend the base into the series. The speed includes the derivative of the weight. */
function blend(outside: { lon: number; speed: number }, inside: Rated, weight: Rated): { lon: number; speed: number } {
	// Shortest signed difference, so the blend never goes the long way round.
	const difference = normalize(inside.value - outside.lon + 180) - 180;
	return {
		lon: normalize(outside.lon + weight.value * difference),
		speed: outside.speed + weight.value * (inside.rate - outside.speed) + weight.rate * difference
	};
}

/**
 * Refine a longitude reader near the limb of the Sun with Chebyshev series.
 *
 * The returned reader has the same form as `base`: a TT Julian date and a body ID give
 * the longitude in degrees [0, 360) and its rate in degrees per day. Less than 2 days from
 * a record's centre the longitude is A + B / C, blended smoothly into `base` from 1.5 to
 * 2 days, for C from 0.8 down to 0.5 and for D from 0.99 down to 0.8. The rate includes
 * the derivative of the blend. Elsewhere it returns the result of `base`. Every call goes
 * through `base` first, so `base` decides which dates and bodies are supported. Its errors
 * are passed on.
 *
 * @throws RangeError for malformed, unsorted or overlapping records.
 */
export function createLimbReader(
	bytes: Uint8Array,
	base: (jdTT: number, id: number) => { lon: number; speed: number }
): Reader {
	const limbs = decode(bytes);
	const { centers, coefficients } = limbs;
	return (jdTT, id) => {
		const outside = base(jdTT, id);
		const record = locate(limbs, jdTT, id);
		if (record < 0) return outside;

		const offset = jdTT - centers[record];
		const x = offset / reach;
		const first = record * terms;
		const c = evaluate(coefficients, first + startC, shortTerms, x);
		if (c.value <= geometricLow) return outside;
		const d = evaluate(coefficients, first + startD, shortTerms, x);
		if (d.value <= apparentLow) return outside;
		const a = evaluate(coefficients, first, longTerms, x);
		const bending = bend(evaluate(coefficients, first + startB, shortTerms, x), c);

		// Weight of the series: the product of the three blends, with its derivative.
		const geometric = smoothstep(c, geometricLow, geometricHigh);
		const apparent = smoothstep(d, apparentLow, apparentHigh);
		const fade = fadeAt(offset);
		return blend(
			outside,
			{ value: a.value + bending.value, rate: a.rate + bending.rate },
			{
				value: geometric.value * apparent.value * fade.value,
				rate:
					geometric.rate * apparent.value * fade.value +
					geometric.value * apparent.rate * fade.value +
					geometric.value * apparent.value * fade.rate
			}
		);
	};
}

/**
 * Refine a longitude reader near and behind the Sun with corrected Chebyshev series.
 *
 * This is internal to the engine. `bytes` is the same file that createLimbReader takes, and
 * `corrections` has one record for each of its records. Less than 2 days from a record's
 * centre the longitude is A + bias + slope * offset, plus B / C where the offset is outside
 * [start, end) and C is above 0.25. It is blended smoothly into `base` from 1.5 to 2 days.
 * The longitude jumps where the bending is switched on or off. The speed there is the
 * one-sided rate of the side that applies, without an impulse for the jump. Elsewhere it
 * returns the result of `base`. Every call goes through `base` first, and its errors are
 * passed on.
 *
 * @throws RangeError for malformed data, or corrections that do not match the records.
 */
export function createBoundaryReader(bytes: Uint8Array, corrections: Uint8Array, base: Reader): Reader {
	const limbs = decode(bytes);
	const { centers, coefficients } = limbs;
	const { biases, slopes, starts, ends } = decodeEdges(corrections, centers.length);
	return (jdTT, id) => {
		const outside = base(jdTT, id);
		const record = locate(limbs, jdTT, id);
		if (record < 0) return outside;

		const offset = jdTT - centers[record];
		const x = offset / reach;
		const first = record * terms;
		const a = evaluate(coefficients, first, longTerms, x);
		const inside: Rated = {
			value: a.value + biases[record] + offset * slopes[record],
			rate: a.rate + slopes[record]
		};
		if (offset < starts[record] || offset >= ends[record]) {
			const c = evaluate(coefficients, first + startC, shortTerms, x);
			if (c.value > bendingLow) {
				const bending = bend(evaluate(coefficients, first + startB, shortTerms, x), c);
				inside.value += bending.value;
				inside.rate += bending.rate;
			}
		}
		return blend(outside, inside, fadeAt(offset));
	};
}
