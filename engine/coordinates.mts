// SPDX-License-Identifier: GPL-3.0-only
// index.mjs re-exports this module. Use positionTT only inside functions,
// because the import cycle leaves it uninitialized during evaluation.
import { positionTT } from './index.mjs';

export type CoordinateFrame = 'ecliptic' | 'equatorial';
export type CoordinateForm = 'spherical' | 'cartesian';
export type AngleUnit = 'degrees' | 'radians';

interface CommonOptions {
	/** True ecliptic or true equator, both with the equinox of date. Default: 'ecliptic'. */
	frame?: CoordinateFrame | undefined;
	/** Include rates per day of TT. Default: false. */
	velocity?: boolean | undefined;
}
export interface SphericalOptions extends CommonOptions {
	form?: 'spherical' | undefined;
	/** Unit of angles and angular rates. Default: 'degrees'. */
	angle?: AngleUnit | undefined;
}
export interface CartesianOptions extends CommonOptions {
	form: 'cartesian';
	/** Cartesian output has no angles, so a unit is rejected. */
	angle?: undefined;
}
export type CoordinateOptions = SphericalOptions | CartesianOptions;

/** Angles in the selected unit, distance in AU. */
export interface EclipticSpherical {
	frame: 'ecliptic';
	form: 'spherical';
	angle: AngleUnit;
	lon: number;
	lat: number;
	distance: number;
}
/** Angles in the selected unit per day, distance in AU per day. */
export interface EclipticSphericalRates {
	lonSpeed: number;
	latSpeed: number;
	distanceSpeed: number;
}
/** Right ascension is an angle in the selected unit, never hours. Distance in AU. */
export interface EquatorialSpherical {
	frame: 'equatorial';
	form: 'spherical';
	angle: AngleUnit;
	ra: number;
	dec: number;
	distance: number;
}
/** Coordinate rates: raSpeed has no cos(dec) factor. */
export interface EquatorialSphericalRates {
	raSpeed: number;
	decSpeed: number;
	distanceSpeed: number;
}
/** AU. +x points to the equinox of date, +z to the north pole of the frame. */
export interface CartesianPosition<F extends CoordinateFrame = CoordinateFrame> {
	frame: F;
	form: 'cartesian';
	x: number;
	y: number;
	z: number;
}
/** AU per day, including the rotation of the frame of date. */
export interface CartesianRates {
	vx: number;
	vy: number;
	vz: number;
}

type Shape<F, M, V> = F extends CoordinateFrame
	? M extends 'cartesian'
		? V extends true
			? CartesianPosition<F> & CartesianRates
			: CartesianPosition<F>
		: F extends 'equatorial'
			? V extends true
				? EquatorialSpherical & EquatorialSphericalRates
				: EquatorialSpherical
			: V extends true
				? EclipticSpherical & EclipticSphericalRates
				: EclipticSpherical
	: never;
type Choice<O, K extends string, Default> = K extends keyof O
	? undefined extends O[K]
		? Exclude<O[K], undefined> | Default
		: O[K]
	: Default;
/** Result type for a given set of options. Widened options give a union. */
export type CoordinateResult<O extends CoordinateOptions> = O extends unknown
	? Shape<Choice<O, 'frame', 'ecliptic'>, Choice<O, 'form', 'spherical'>, Choice<O, 'velocity', false>>
	: never;
export type Coordinates = Shape<CoordinateFrame, CoordinateForm, boolean>;

type Vector = [number, number, number];
const rad = Math.PI / 180;
// A power of two, so that adding it to a Julian date is exact.
const step = 1 / 16;

function vector(longitude: number, latitude: number, distance: number): Vector {
	const l = longitude * rad,
		b = latitude * rad,
		across = distance * Math.cos(b);
	return [across * Math.cos(l), across * Math.sin(l), distance * Math.sin(b)];
}

/** Rotation in radians about the equinox axis, with the lever arm that conditions it. */
function obliquity(jdTT: number, id: number) {
	const p = positionTT(jdTT, id, true);
	const [, y, z] = vector(p.lon, p.lat, 1);
	const [, v, w] = vector(p.ra, p.dec, 1);
	return { value: Math.atan2(w * y - v * z, v * y + w * z), arm: Math.hypot(y, z) };
}

/**
 * Obliquity and its rate in radians and radians per day. The angle is common
 * to all bodies, so use one that lies well away from the equinox axis.
 */
function obliquityMotion(jdTT: number, id: number): { value: number; rate: number } {
	let best = id,
		current = obliquity(jdTT, id);
	for (let other = 0; other < 10 && current.arm < 0.5; other++) {
		const candidate = obliquity(jdTT, other);
		if (candidate.arm > current.arm) {
			best = other;
			current = candidate;
		}
	}
	const sample = (offset: number): number | undefined => {
		try {
			return obliquity(jdTT + offset, best).value;
		} catch (error) {
			// The date itself was accepted, so this neighbor is past the table edge.
			if (error instanceof RangeError) return undefined;
			throw error;
		}
	};
	const { value } = current;
	const before = sample(-step),
		after = sample(step);
	if (before !== undefined && after !== undefined) return { value, rate: (after - before) / (2 * step) };
	// Second-order one-sided difference, pointing into the domain.
	const side = after === undefined ? -1 : 1;
	const near = after ?? before,
		far = sample(2 * side * step);
	if (near === undefined || far === undefined) throw RangeError('Unsupported date or body');
	return { value, rate: (side * (4 * near - far - 3 * value)) / (2 * step) };
}

function choose<T extends string>(name: string, value: unknown, allowed: readonly T[], fallback: T): T {
	if (value === undefined) return fallback;
	const match = allowed.find((item) => item === value);
	if (match === undefined) throw RangeError(`Invalid ${name}: expected ${allowed.join(' or ')}`);
	return match;
}

function parse(options: unknown) {
	if (typeof options !== 'object' || options === null || Array.isArray(options))
		throw RangeError('Invalid coordinate options');
	for (const key of Reflect.ownKeys(options))
		if (key !== 'frame' && key !== 'form' && key !== 'angle' && key !== 'velocity')
			throw RangeError('Unknown coordinate option: ' + String(key));
	const given: { frame?: unknown; form?: unknown; angle?: unknown; velocity?: unknown } = options;
	const frame = choose('frame', given.frame, ['ecliptic', 'equatorial'], 'ecliptic');
	const form = choose('form', given.form, ['spherical', 'cartesian'], 'spherical');
	const angle = choose('angle', given.angle, ['degrees', 'radians'], 'degrees');
	if (form === 'cartesian' && given.angle !== undefined)
		throw RangeError('Cartesian coordinates do not take an angle unit');
	const velocity = given.velocity ?? false;
	if (typeof velocity !== 'boolean' || given.velocity === null)
		throw RangeError('Invalid velocity: expected a boolean');
	return { frame, form, angle, velocity };
}

/**
 * Apparent geocentric coordinates of a body at a Julian date in TT.
 *
 * Uses the same bodies, dates and corrections as `positionTT`. Defaults to
 * ecliptic spherical coordinates in degrees and AU, without rates. Spherical
 * output in degrees returns the values of `positionTT` unchanged.
 *
 * Ecliptic rates and the distance rate come from the derivative of the series.
 * Equatorial rates rotate that motion analytically and add the slow change of
 * the obliquity, the only quantity differentiated numerically. Differences
 * turn one-sided at the ends of the table. Longitudes are never differenced,
 * so rates are continuous across 0/360 degrees.
 *
 * @example
 * coordinatesTT(2451545, 4, { frame: 'equatorial', angle: 'radians', velocity: true });
 * coordinatesTT(2451545, 1, { form: 'cartesian' });
 *
 * @throws RangeError for an unsupported date or body, an unknown option or
 * value, or an angle unit combined with Cartesian output.
 */
export function coordinatesTT<const O extends CoordinateOptions = Record<never, never>>(
	jdTT: number,
	id: number,
	options?: O
): CoordinateResult<O>;
export function coordinatesTT(jdTT: number, id: number, options: CoordinateOptions = {}): Coordinates {
	const { frame, form, angle, velocity } = parse(options);
	if (!Number.isFinite(jdTT)) throw RangeError('Unsupported date or body');
	const unit = angle === 'radians' ? rad : 1;

	if (frame === 'ecliptic') {
		const p = positionTT(jdTT, id);
		if (form === 'spherical') {
			const position: EclipticSpherical = {
				frame,
				form,
				angle,
				lon: p.lon * unit,
				lat: p.lat * unit,
				distance: p.distance
			};
			if (!velocity) return position;
			return {
				...position,
				lonSpeed: p.speed * unit,
				latSpeed: p.latSpeed * unit,
				distanceSpeed: p.distanceSpeed
			};
		}
		const [x, y, z] = vector(p.lon, p.lat, p.distance);
		const position: CartesianPosition<'ecliptic'> = { frame, form, x, y, z };
		if (!velocity) return position;
		const [vx, vy, vz] = eclipticVelocity(p);
		return { ...position, vx, vy, vz };
	}

	const p = positionTT(jdTT, id, true);
	const [x, y, z] = vector(p.ra, p.dec, p.distance);
	let rates: Vector = [0, 0, 0];
	if (velocity) {
		const [ex, ey, ez] = eclipticVelocity(p);
		const { value, rate } = obliquityMotion(jdTT, id);
		const c = Math.cos(value),
			s = Math.sin(value);
		rates = [ex, ey * c - ez * s - rate * z, ey * s + ez * c + rate * y];
	}
	const [vx, vy, vz] = rates;
	if (form === 'cartesian') {
		const position: CartesianPosition<'equatorial'> = { frame, form, x, y, z };
		return velocity ? { ...position, vx, vy, vz } : position;
	}
	const position: EquatorialSpherical = {
		frame,
		form,
		angle,
		ra: p.ra * unit,
		dec: p.dec * unit,
		distance: p.distance
	};
	if (!velocity) return position;
	const across = Math.hypot(x, y);
	return {
		...position,
		raSpeed: ((x * vy - y * vx) / (across * across) / rad) * unit,
		decSpeed: ((vz - (z * p.distanceSpeed) / p.distance) / across / rad) * unit,
		distanceSpeed: p.distanceSpeed
	};
}

/** Derivative of the ecliptic vector, from rates in degrees and AU per day. */
function eclipticVelocity(p: {
	lon: number;
	lat: number;
	distance: number;
	speed: number;
	latSpeed: number;
	distanceSpeed: number;
}): Vector {
	const l = p.lon * rad,
		b = p.lat * rad;
	const cl = Math.cos(l),
		sl = Math.sin(l),
		cb = Math.cos(b),
		sb = Math.sin(b);
	const across = p.distance * cb,
		turn = p.speed * rad,
		tilt = p.latSpeed * rad;
	const outward = p.distanceSpeed * cb - p.distance * sb * tilt;
	return [outward * cl - across * sl * turn, outward * sl + across * cl * turn, p.distanceSpeed * sb + across * tilt];
}
