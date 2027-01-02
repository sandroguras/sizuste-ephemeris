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

interface Limbs {
	ids: Uint8Array;
	centers: Float64Array;
	/** Coefficients of record r start at r * terms. */
	coefficients: Float64Array;
}

function decode(bytes: Uint8Array): Limbs {
	const invalid = 'Invalid limb data: ';
	if (!(bytes instanceof Uint8Array)) throw RangeError(invalid + 'expected a Uint8Array');
	const size = bytes.byteLength;
	if (size < signature.length) throw RangeError(invalid + 'truncated');
	for (let i = 0; i < signature.length; i++) {
		if (bytes[i] !== signature.charCodeAt(i)) throw RangeError(invalid + 'wrong signature');
	}
	const count = (size - signature.length) / recordSize;
	if (count === 0) throw RangeError(invalid + 'no records');
	if (!Number.isInteger(count)) throw RangeError(invalid + 'incomplete record');

	// The numbers are not aligned to 8 bytes, so they are copied through a DataView.
	const view = new DataView(bytes.buffer, bytes.byteOffset, size);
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
	const { ids, centers, coefficients } = decode(bytes);
	return (jdTT, id) => {
		const outside = base(jdTT, id);

		// Find the first record of this body whose centre is later than jdTT - reach.
		let low = 0;
		let high = ids.length;
		while (low < high) {
			const middle = (low + high) >>> 1;
			if (ids[middle] < id || (ids[middle] === id && jdTT - centers[middle] >= reach)) low = middle + 1;
			else high = middle;
		}
		if (low === ids.length || ids[low] !== id) return outside;
		const offset = jdTT - centers[low];
		const distance = Math.abs(offset);
		// The negated form also rejects NaN.
		if (!(distance < reach)) return outside;

		const x = offset / reach;
		const first = low * terms;
		const c = evaluate(coefficients, first + startC, shortTerms, x);
		if (c.value <= geometricLow) return outside;
		const d = evaluate(coefficients, first + startD, shortTerms, x);
		if (d.value <= apparentLow) return outside;
		const a = evaluate(coefficients, first, longTerms, x);
		const b = evaluate(coefficients, first + startB, shortTerms, x);

		const bending = b.value / c.value;
		const insideLon = a.value + bending;
		const insideSpeed = a.rate + (b.rate - bending * c.rate) / c.value;

		// Weight of the series: the product of the three blends, with its derivative.
		const geometric = smoothstep(c, geometricLow, geometricHigh);
		const apparent = smoothstep(d, apparentLow, apparentHigh);
		const fade = smoothstep({ value: reach - distance, rate: -Math.sign(offset) }, 0, reach - inner);
		const weight = geometric.value * apparent.value * fade.value;
		const weightRate =
			geometric.rate * apparent.value * fade.value +
			geometric.value * apparent.rate * fade.value +
			geometric.value * apparent.value * fade.rate;

		// Shortest signed difference, so the blend never goes the long way round.
		const difference = normalize(insideLon - outside.lon + 180) - 180;
		return {
			lon: normalize(outside.lon + weight * difference),
			speed: outside.speed + weight * (insideSpeed - outside.speed) + weightRate * difference
		};
	};
}
