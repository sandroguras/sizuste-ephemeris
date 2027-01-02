// SPDX-License-Identifier: GPL-3.0-only
// Contacts of a planet's disk with the disk of the Sun, in transits and occultations.
// File: the signature "SZCONT38", then records of 160 bytes sorted strictly by centre.
// Record: uint32 body ID (2 to 9), uint32 kind (1 transit, 0 occultation), float64 centre JD TT,
// then the coefficients of two Chebyshev series: 24 for C (4 float64, then 20 float32) and
// 8 for r (float32). Centres of the same body are more than 6 days apart.
// All numbers are little endian. Each series is the sum of c[k] * T_k(x), with the whole
// of c[0], where x = (JD TT - centre) / 3.
// C: squared separation of the two centres, in solar radii squared.
// r: angular radius of the planet divided by the angular radius of the Sun.
//
// Assumptions: within 3 days of the centre there is one closest approach, and C - (scale + r)^2
// and C - (scale - r)^2 each fall to a single minimum and then rise. The planet looks smaller
// than the Sun, and its disk is clear of the Sun at both ends of the window.

export type Contact38 = {
	id: number;
	/** JD TT of the middle of the search window, close to the closest approach. */
	center: number;
	kind: 'transit' | 'occultation';
	/** Exterior contacts, JD TT. */
	c1: number;
	c4: number;
	/** Interior contacts, JD TT. Both are null when the planet only grazes the limb. */
	c2: number | null;
	c3: number | null;
};

/** Squared separation in solar radii squared, and planet radius over solar radius. */
type Geometry = (time: number) => readonly [number, number];

const signature = 'SZCONT38';
const recordSize = 160;
/** Number of coefficients in C and r, and how many of C are float64. */
const separationTerms = 24;
const wideTerms = 4;
const radiusTerms = 8;
const terms = separationTerms + radiusTerms;
/** Half the width of the search window, in days. */
const reach = 3;
/** Supported dates, JD TT. */
const firstDate = 2378527.5;
const lastDate = 2524228.5;
/** Centres may lie this many days outside the supported dates. */
const margin = 366;
/** Largest absolute value of a coefficient of C. */
const separationLimit = 1e4;
/** Largest sum of the absolute coefficients of r. Venus, the largest, stays below 0.04. */
const radiusLimit = 0.1;
/** A fitted C may fall this far below 0 by fitting error. It is then taken as 0. */
const separationSlack = 0.01;

const golden = (Math.sqrt(5) - 1) / 2;
/** These steps shrink 6 days below 1e-9 days. Rounding hides any finer position of a minimum. */
const minimumSteps = 48;
/** These steps shrink 6 days below the spacing of Julian dates in float64. */
const rootSteps = 48;

/** Find the minimum of a function that falls and then rises, by golden section. */
function minimize(f: (t: number) => number, low: number, high: number): { time: number; value: number } {
	let left = high - golden * (high - low);
	let right = low + golden * (high - low);
	let atLeft = f(left);
	let atRight = f(right);
	let time = left;
	let value = atLeft;
	const keep = (t: number, v: number) => {
		if (v < value) {
			time = t;
			value = v;
		}
	};
	keep(right, atRight);
	for (let i = 0; i < minimumSteps; i++) {
		if (atLeft <= atRight) {
			high = right;
			right = left;
			atRight = atLeft;
			left = high - golden * (high - low);
			atLeft = f(left);
			keep(left, atLeft);
		} else {
			low = left;
			left = right;
			atLeft = atRight;
			right = low + golden * (high - low);
			atRight = f(right);
			keep(right, atRight);
		}
	}
	return { time, value };
}

/** Bisect between a time where f is positive and a time where it is not, in either order. */
function bisect(f: (t: number) => number, outside: number, inside: number): number {
	for (let i = 0; i < rootSteps; i++) {
		const middle = (outside + inside) / 2;
		if (middle === outside || middle === inside) break;
		if (f(middle) > 0) outside = middle;
		else inside = middle;
	}
	return (outside + inside) / 2;
}

function checkScale(scale: number): void {
	// The negated form also rejects NaN.
	if (!(scale >= 0.999 && scale <= 1.001)) throw RangeError('scale must be from 0.999 to 1.001');
}

/** Solve one event. Here `geometry` takes days from the centre, which keeps full precision. */
function solve(
	id: number,
	center: number,
	kind: Contact38['kind'],
	geometry: Geometry,
	scale: number
): Contact38 | null {
	const invalid = 'Invalid contact profile: ';
	/** C - (scale + side * r)^2: negative inside the contact, and smooth at C = 0. */
	const boundary =
		(side: 1 | -1) =>
		(offset: number): number => {
			const [separation, radius] = geometry(offset);
			if (!(separation >= 0 && separation < Infinity)) throw RangeError(`${invalid}bad separation`);
			if (!(radius >= 0 && radius < scale)) throw RangeError(`${invalid}bad radius`);
			const distance = scale + side * radius;
			return separation - distance * distance;
		};

	const exterior = boundary(1);
	if (exterior(-reach) <= 0 || exterior(reach) <= 0) {
		throw RangeError(`${invalid}the disks overlap at the end of the window`);
	}
	const outer = minimize(exterior, -reach, reach);
	if (outer.value > 0) return null;
	const c1 = bisect(exterior, -reach, outer.time);
	const c4 = bisect(exterior, reach, outer.time);

	// The interior boundary is never below the exterior one, so it can only be crossed
	// between c1 and c4. This also keeps the four contacts in order.
	const interior = boundary(-1);
	const inner = minimize(interior, c1, c4);
	const full = inner.value <= 0;
	return {
		id,
		center,
		kind,
		c1: center + c1,
		c2: full ? center + bisect(interior, c1, inner.time) : null,
		c3: full ? center + bisect(interior, c4, inner.time) : null,
		c4: center + c4
	};
}

/**
 * Find the contacts of one transit or occultation, up to 3 days from `center` (JD TT).
 *
 * `geometry` takes a JD TT and gives the squared separation of the centres in solar radii
 * squared, and the planet's angular radius divided by the Sun's. `scale` multiplies the Sun's
 * angular radius. Returns null when the disks do not touch. c2 and c3 are null when the planet
 * is never wholly inside the Sun's outline. `id` is only copied to the result.
 *
 * @throws RangeError for bad arguments, for values of `geometry` that are not finite or are
 * negative, for a planet as large as the Sun, and for disks that overlap 3 days from `center`.
 */
export function solveContact38(
	id: number,
	center: number,
	kind: 'transit' | 'occultation',
	geometry: (jdTT: number) => readonly [number, number],
	scale = 1
): Contact38 | null {
	if (!Number.isFinite(center)) throw RangeError('center must be finite');
	if (kind !== 'transit' && kind !== 'occultation') throw RangeError('kind must be transit or occultation');
	checkScale(scale);
	return solve(id, center, kind, (offset) => geometry(center + offset), scale);
}

interface Events {
	ids: Uint8Array;
	/** 1 for a transit, 0 for an occultation. */
	kinds: Uint8Array;
	centers: Float64Array;
	/** Coefficients of record r start at r * terms: first C, then r. */
	coefficients: Float64Array;
}

function decode(bytes: Uint8Array): Events {
	const invalid = 'Invalid contact data: ';
	if (!(bytes instanceof Uint8Array)) throw RangeError(invalid + 'expected a Uint8Array');
	const length = bytes.byteLength;
	if (length < signature.length) throw RangeError(invalid + 'truncated');
	for (let i = 0; i < signature.length; i++) {
		if (bytes[i] !== signature.charCodeAt(i)) throw RangeError(invalid + 'wrong signature');
	}
	const count = (length - signature.length) / recordSize;
	if (count === 0) throw RangeError(invalid + 'no records');
	if (!Number.isInteger(count)) throw RangeError(invalid + 'incomplete record');

	// A DataView also reads files that do not start on a multiple of 8 bytes in their buffer.
	const view = new DataView(bytes.buffer, bytes.byteOffset, length);
	const ids = new Uint8Array(count);
	const kinds = new Uint8Array(count);
	const centers = new Float64Array(count);
	const coefficients = new Float64Array(count * terms);
	/** Latest centre of each body so far, by ID. */
	const latest = new Float64Array(10).fill(-Infinity);
	for (let r = 0; r < count; r++) {
		const offset = signature.length + r * recordSize;
		const id = view.getUint32(offset, true);
		const kind = view.getUint32(offset + 4, true);
		const center = view.getFloat64(offset + 8, true);
		if (id < 2 || id > 9) throw RangeError(`${invalid}bad body in record ${r}`);
		if (kind > 1) throw RangeError(`${invalid}bad kind in record ${r}`);
		// The negated forms also reject NaN.
		if (!(center >= firstDate - margin && center <= lastDate + margin)) {
			throw RangeError(`${invalid}bad date in record ${r}`);
		}
		if (r > 0 && !(center > centers[r - 1])) throw RangeError(`${invalid}record ${r} is out of order`);
		if (!(center - latest[id] > 2 * reach)) {
			throw RangeError(`${invalid}record ${r} overlaps another of the same body`);
		}
		latest[id] = center;
		ids[r] = id;
		kinds[r] = kind;
		centers[r] = center;

		let cursor = offset + 16;
		/** Sum of the absolute coefficients of r, without the constant term. */
		let variation = 0;
		for (let i = 0; i < terms; i++) {
			const wide = i < wideTerms;
			const value = wide ? view.getFloat64(cursor, true) : view.getFloat32(cursor, true);
			cursor += wide ? 8 : 4;
			if (!(Math.abs(value) <= separationLimit)) {
				throw RangeError(`${invalid}coefficient out of range in record ${r}`);
			}
			if (i > separationTerms) variation += Math.abs(value);
			coefficients[r * terms + i] = value;
		}
		// |T_k(x)| <= 1, so this keeps r from 0 to radiusLimit in the whole window.
		const radius = coefficients[r * terms + separationTerms];
		if (radius < variation || radius + variation > radiusLimit) {
			throw RangeError(`${invalid}radius out of range in record ${r}`);
		}
	}
	return { ids, kinds, centers, coefficients };
}

/** Sum a Chebyshev series by Clenshaw's recurrence. */
function evaluate(coefficients: Float64Array, start: number, length: number, x: number): number {
	let b1 = 0;
	let b2 = 0;
	for (let k = length - 1; k > 0; k--) {
		const b = coefficients[start + k] + 2 * x * b1 - b2;
		b2 = b1;
		b1 = b;
	}
	return coefficients[start] + x * b1 - b2;
}

/** Geometry of a record as a function of days from its centre. */
function profile(coefficients: Float64Array, record: number): Geometry {
	const first = record * terms;
	return (offset) => {
		const x = offset / reach;
		const separation = evaluate(coefficients, first, separationTerms, x);
		// The radius is checked in decode. The maximum only removes a rounding error below 0.
		const radius = Math.max(0, evaluate(coefficients, first + separationTerms, radiusTerms, x));
		// A lower value is left negative, so that the solver rejects it.
		return [separation < 0 && separation >= -separationSlack ? 0 : separation, radius];
	};
}

/**
 * Read a contact file.
 *
 * The returned function gives every event with its first contact c1 in [startTT, endTT),
 * sorted by c1. Equal dates give an empty list. Dates are JD TT from 2378527.5 to 2524228.5.
 * `id` (2 to 9) selects one body. `scale` multiplies the Sun's angular radius, from 0.999 to
 * 1.001. Records whose disks do not touch at that scale are left out.
 *
 * @throws RangeError for malformed, unsorted or overlapping records, or a file without any.
 * The returned function throws RangeError for bad arguments and for impossible profiles.
 */
export function createContactReader38(
	bytes: Uint8Array
): (startTT: number, endTT: number, id?: number, scale?: number) => Contact38[] {
	const { ids, kinds, centers, coefficients } = decode(bytes);
	return (startTT, endTT, id, scale = 1) => {
		// The negated form also rejects NaN.
		if (!(startTT >= firstDate && startTT <= endTT && endTT <= lastDate)) {
			throw RangeError(`Dates must be in order, from ${firstDate} to ${lastDate}`);
		}
		if (id !== undefined && !(Number.isInteger(id) && id >= 2 && id <= 9)) {
			throw RangeError('id must be an integer from 2 to 9');
		}
		checkScale(scale);

		// Find the first record that can have a contact at or after startTT.
		let low = 0;
		let high = centers.length;
		while (low < high) {
			const middle = (low + high) >>> 1;
			if (centers[middle] < startTT - reach) low = middle + 1;
			else high = middle;
		}
		const found: Contact38[] = [];
		for (let r = low; r < centers.length && centers[r] <= endTT + reach; r++) {
			if (id !== undefined && ids[r] !== id) continue;
			const kind = kinds[r] === 1 ? 'transit' : 'occultation';
			const event = solve(ids[r], centers[r], kind, profile(coefficients, r), scale);
			if (event && event.c1 >= startTT && event.c1 < endTT) found.push(event);
		}
		// The order of centres is not always the order of first contacts.
		return found.sort((a, b) => a.c1 - b.c1 || a.id - b.id);
	};
}
