// SPDX-License-Identifier: GPL-3.0-only
// Contacts of Mercury and Venus with the disk of the Sun, seen from a place on the Earth.
// File: the signature "SZSITE39", then records of 2704 bytes sorted strictly by centre.
// Record: float64 body ID (2 or 3), float64 centre JD TT, then 21 Chebyshev series of 16
// float64 each. All numbers are little endian. Each series is the sum of c[k] * T_k(x), with
// the whole of c[0], where x = (JD TT - centre) / 3.
// Series 0 to 2: geocentric astrometric position of the Sun, km, ICRS.
// Series 3 to 5: the same for the planet.
// Series 6 to 8: barycentric velocity of the Sun when its light left it, km/s.
// Series 9 to 11: the same for the planet.
// Series 12 to 20: matrix by rows, from the terrestrial frame to ICRS. It applies after the
// observer is turned about the z axis by +2 pi (JD TT - centre), which keeps it slow.
import { solveContact38, type Contact38 } from './contacts38.mjs';

/** WGS84 geodetic degrees, east positive, and metres above the ellipsoid (0 by default). */
export type Site39 = { lat: number; lon: number; height?: number };

type Vector = [x: number, y: number, z: number];

const signature = 'SZSITE39';
const seriesCount = 21;
const seriesTerms = 16;
const terms = seriesCount * seriesTerms;
const recordSize = (2 + terms) * 8;
/** First series of each group. */
const sunPosition = 0;
const planetPosition = 3;
const sunVelocity = 6;
const planetVelocity = 9;
const rotation = 12;

/** Half the width of the search window, in days. */
const reach = 3;
/** Supported dates, JD TT. */
const firstDate = 2378527.5;
const lastDate = 2524228.5;
/** Centres may lie this many days outside the supported dates. */
const margin = 366;
/** Largest absolute coefficients, in km, km/s and as a ratio. */
const positionLimit = 1e9;
const velocityLimit = 1e3;
const rotationLimit = 1.01;
/** Largest error in the products of the matrix columns at the centre. */
const rotationSlack = 1e-6;

const lightSpeed = 299792.458;
const sunRadius = 695700;
const mercuryRadius = 2439.7;
const venusRadius = 6051.8;
const equator = 6378.137;
const polarRatio = 1 - 1 / 298.257223563;
const degree = Math.PI / 180;

/** Sum one Chebyshev series by Clenshaw's recurrence. */
function evaluate(coefficients: Float64Array, series: number, x: number): number {
	const start = series * seriesTerms;
	let b1 = 0;
	let b2 = 0;
	for (let k = seriesTerms - 1; k > 0; k--) {
		const b = coefficients[start + k] + 2 * x * b1 - b2;
		b2 = b1;
		b1 = b;
	}
	return coefficients[start] + x * b1 - b2;
}

function vector(coefficients: Float64Array, series: number, x: number): Vector {
	return [
		evaluate(coefficients, series, x),
		evaluate(coefficients, series + 1, x),
		evaluate(coefficients, series + 2, x)
	];
}

/** Terrestrial position of a site, km. */
function terrestrial({ lat, lon, height = 0 }: Site39): Vector {
	if (
		![lat, lon, height].every(Number.isFinite) ||
		Math.abs(lat) > 90 ||
		Math.abs(lon) > 180 ||
		height < -500 ||
		height > 10000
	) {
		throw RangeError('Invalid observer coordinates');
	}
	const c = Math.cos(lat * degree);
	const s = Math.sin(lat * degree);
	const n = equator / Math.hypot(c, polarRatio * s);
	const axis = (n + height / 1000) * c;
	return [axis * Math.cos(lon * degree), axis * Math.sin(lon * degree), (n * polarRatio ** 2 + height / 1000) * s];
}

/** Turn a terrestrial position into ICRS, `days` after the centre. */
function orient([x, y, z]: Vector, coefficients: Float64Array, days: number): Vector {
	const angle = 2 * Math.PI * days;
	const c = Math.cos(angle);
	const s = Math.sin(angle);
	const east = x * c - y * s;
	const north = x * s + y * c;
	const row = (i: number): number => {
		const [a, b, d] = vector(coefficients, rotation + 3 * i, days / reach);
		return a * east + b * north + d * z;
	};
	return [row(0), row(1), row(2)];
}

/**
 * Geocentric ICRS position of a site in km, at most 3 days from `center` (both JD TT).
 * `coeff` holds the 336 coefficients of a record, without its ID and centre.
 *
 * @throws RangeError for a bad site, a bad number of coefficients or a date out of the window.
 */
export function observer39(
	jdTT: number,
	center: number,
	site: Site39,
	coeff: Float64Array
): [x: number, y: number, z: number] {
	if (coeff.length !== terms) throw RangeError(`Expected ${terms} coefficients`);
	const days = jdTT - center;
	// The negated form also rejects NaN.
	if (!(Math.abs(days) <= reach)) throw RangeError(`jdTT must be within ${reach} days of center`);
	return orient(terrestrial(site), coeff, days);
}

/** Direction from the observer, corrected for the different light time. */
function relative(geocentric: Vector, velocity: Vector, observer: Vector): Vector {
	const [x, y, z] = geocentric;
	const local: Vector = [x - observer[0], y - observer[1], z - observer[2]];
	// Light that reaches a nearer observer at the same moment left the body later.
	const delay = (Math.hypot(x, y, z) - Math.hypot(...local)) / lightSpeed;
	return [local[0] + velocity[0] * delay, local[1] + velocity[1] * delay, local[2] + velocity[2] * delay];
}

/** Squared separation in solar radii squared, and planet radius over solar radius. */
function geometry(
	coefficients: Float64Array,
	radius: number,
	place: Vector,
	days: number
): readonly [number, number] {
	const x = days / reach;
	const observer = orient(place, coefficients, days);
	const sun = relative(vector(coefficients, sunPosition, x), vector(coefficients, sunVelocity, x), observer);
	const planet = relative(
		vector(coefficients, planetPosition, x),
		vector(coefficients, planetVelocity, x),
		observer
	);
	const cross = Math.hypot(
		sun[1] * planet[2] - sun[2] * planet[1],
		sun[2] * planet[0] - sun[0] * planet[2],
		sun[0] * planet[1] - sun[1] * planet[0]
	);
	const dot = sun[0] * planet[0] + sun[1] * planet[1] + sun[2] * planet[2];
	const sunAngle = Math.asin(sunRadius / Math.hypot(...sun));
	return [(Math.atan2(cross, dot) / sunAngle) ** 2, Math.asin(radius / Math.hypot(...planet)) / sunAngle];
}

interface Transit {
	id: number;
	center: number;
	coefficients: Float64Array;
}

function decode(bytes: Uint8Array): Transit[] {
	const invalid = 'Invalid local contact data: ';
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
	const records: Transit[] = [];
	for (let r = 0; r < count; r++) {
		const offset = signature.length + r * recordSize;
		const id = view.getFloat64(offset, true);
		const center = view.getFloat64(offset + 8, true);
		if (id !== 2 && id !== 3) throw RangeError(`${invalid}bad body in record ${r}`);
		// The negated forms also reject NaN.
		if (!(center >= firstDate - margin && center <= lastDate + margin)) {
			throw RangeError(`${invalid}bad date in record ${r}`);
		}
		if (r > 0 && !(center > records[r - 1].center)) {
			throw RangeError(`${invalid}record ${r} is out of order`);
		}
		const previous = records.findLast((record) => record.id === id);
		if (previous && !(center - previous.center > 2 * reach)) {
			throw RangeError(`${invalid}record ${r} overlaps another of the same body`);
		}
		const coefficients = new Float64Array(terms);
		for (let i = 0; i < terms; i++) {
			const series = Math.floor(i / seriesTerms);
			const limit = series < sunVelocity ? positionLimit : series < rotation ? velocityLimit : rotationLimit;
			const value = view.getFloat64(offset + 16 + 8 * i, true);
			if (!(Math.abs(value) <= limit)) {
				throw RangeError(`${invalid}coefficient out of range in record ${r}`);
			}
			coefficients[i] = value;
		}
		checkRotation(coefficients, `${invalid}bad rotation in record ${r}`);
		records.push({ id, center, coefficients });
	}
	return records;
}

/** The matrix must keep lengths and angles at the centre. */
function checkRotation(coefficients: Float64Array, message: string): void {
	const rows = [0, 3, 6].map((i) => vector(coefficients, rotation + i, 0));
	for (let i = 0; i < 3; i++) {
		for (let j = i; j < 3; j++) {
			const product = rows.reduce((sum, row) => sum + row[i] * row[j], 0);
			if (Math.abs(product - (i === j ? 1 : 0)) > rotationSlack) throw RangeError(message);
		}
	}
}

/**
 * Read a file of transits for observers on the Earth.
 *
 * The returned function gives every transit of Mercury (2) and Venus (3) with its first contact
 * c1 at the site in [startTT, endTT), sorted by c1. Equal dates give an empty list. Dates are
 * JD TT from 2378527.5 to 2524228.5. `id` selects one of the two planets. Transits that miss
 * the Sun at the site are left out. The Sun may be below the horizon at any contact.
 *
 * @throws RangeError for malformed, unsorted or overlapping records, or a file without any.
 * The returned function throws RangeError for bad arguments and for impossible geometry.
 */
export function createLocalReader39(
	bytes: Uint8Array
): (startTT: number, endTT: number, site: Site39, id?: number) => Contact38[] {
	const records = decode(bytes);
	return (startTT, endTT, site, id) => {
		// The negated form also rejects NaN.
		if (!(startTT >= firstDate && startTT <= endTT && endTT <= lastDate)) {
			throw RangeError(`Dates must be in order, from ${firstDate} to ${lastDate}`);
		}
		if (id !== undefined && id !== 2 && id !== 3) throw RangeError('id must be 2 or 3');
		const place = terrestrial(site);

		const found: Contact38[] = [];
		for (const { id: body, center, coefficients } of records) {
			if (center < startTT - reach || (id !== undefined && body !== id)) continue;
			if (center > endTT + reach) break;
			const radius = body === 2 ? mercuryRadius : venusRadius;
			const event = solveContact38(body, center, 'transit', (jdTT) =>
				geometry(coefficients, radius, place, jdTT - center)
			);
			if (event && event.c1 >= startTT && event.c1 < endTT) found.push(event);
		}
		// The order of centres is not always the order of first contacts.
		return found.sort((a, b) => a.c1 - b.c1 || a.id - b.id);
	};
}
