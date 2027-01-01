import type { Clock, Direction, Equator } from './contracts.mjs';
// SPDX-License-Identifier: GPL-3.0-only
import { minimum } from './minimum.mjs';
// Solar shadow geometry in an Earth-fixed frame. Kilometres, days UT and degrees.
// Radii match observer.mts, so the cone agrees with the local contact solver.
const rad = Math.PI / 180,
	au = 149597870.7,
	earth = 6378.137,
	polar = 1 - 1 / 298.257223563,
	sunRadius = 695700,
	moonRadius = 1737.4;
const pulse = 5 / 86400;
export interface PathOptions {
	/** Optional TT minus UT in seconds for replaying a catalog prediction. */
	deltaTSeconds?: number;
	/** Defaults to the same mean limbs as localEclipseUT. */
	limbs?: 'mean' | 'traditional';
}

type Vec = readonly [number, number, number];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a: Vec, b: Vec, k = 1): Vec => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
const scale = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k];
const size = (a: Vec) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: Vec) => scale(a, 1 / size(a));
const cross = (a: Vec, b: Vec): Vec => [
	a[1] * b[2] - a[2] * b[1],
	a[2] * b[0] - a[0] * b[2],
	a[0] * b[1] - a[1] * b[0]
];

export interface GroundPoint {
	lat: number;
	lon: number;
}
export interface PathSample {
	jdUT: number;
	kind: 'total' | 'annular';
	center: GroundPoint;
	/** Null where the limit has left the Earth near sunrise or sunset. */
	north: GroundPoint | null;
	south: GroundPoint | null;
	/** Geometric central duration, including any part below the horizon. */
	durationSeconds: number;
	/** Separation of the limits across the track. Null unless both exist. */
	widthKm: number | null;
}
export interface SolarPath {
	kind: 'total' | 'annular' | 'hybrid';
	/** Instant at which the shadow axis passes closest to the geocentre. */
	greatest: PathSample;
	samples: PathSample[];
}

// First intersection of a ray from the Moon with the WGS84 ellipsoid.
// Scaling the polar axis turns it into a sphere. `miss` is the distance of
// the line from the centre in that space.
function meet(origin: Vec, direction: Vec) {
	const o: Vec = [origin[0], origin[1], origin[2] / polar];
	const d: Vec = [direction[0], direction[1], direction[2] / polar];
	const a = dot(d, d),
		middle = -dot(o, d) / a;
	const miss = size(add(o, d, middle));
	const near = middle - Math.sqrt(Math.max(0, earth * earth - miss * miss) / a);
	return { miss, point: add(origin, direction, near) };
}
function ground([x, y, z]: Vec): GroundPoint {
	return { lat: Math.atan2(z, polar * polar * Math.hypot(x, y)) / rad, lon: Math.atan2(y, x) / rad };
}

// Cone tangent to both smooth limbs. Its radius is positive before the apex
// (total) and negative beyond it (annular).
function shadowCone(state: Equator, clock: Clock, t: number, sunRadius: number, moonRadius: number) {
	const { tt, sidereal } = clock(t, 0);
	function body(id: number): Vec {
		const p = state(tt, id, true);
		const r = p.distance * au,
			a = (p.ra - sidereal) * rad,
			d = p.dec * rad;
		return [r * Math.cos(d) * Math.cos(a), r * Math.cos(d) * Math.sin(a), r * Math.sin(d)];
	}
	const moon = body(1),
		line = add(moon, body(0), -1);
	const length = size(line),
		sine = (sunRadius - moonRadius) / length,
		cosine = Math.sqrt(1 - sine * sine);
	return { moon, axis: scale(line, 1 / length), base: moonRadius / cosine, slope: sine / cosine };
}
type Cone = ReturnType<typeof shadowCone>;
function place(cone: Cone, point: Vec) {
	const q = add(point, cone.moon, -1),
		along = dot(q, cone.axis);
	return { offset: add(q, cone.axis, -along), radius: cone.base - cone.slope * along };
}
function gap(cone: Cone, point: Vec) {
	const { offset, radius } = place(cone, point);
	return size(offset) - Math.abs(radius);
}
// Squared form of the gap, smooth through the cone apex.
function power(cone: Cone, point: Vec) {
	const { offset, radius } = place(cone, point);
	return dot(offset, offset) - radius * radius;
}

// Bracketed false position with the Illinois correction, in days from t.
function contact(at: (t: number) => Cone, now: Cone, t: number, point: Vec, sign: number) {
	let a = 0,
		b = sign * 0.01,
		fa = gap(now, point),
		fb = gap(at(t + b), point);
	if (fa >= 0) return 0;
	for (let i = 0; i < 4 && fb <= 0; i++) {
		a = b;
		fa = fb;
		b += sign * 0.01;
		fb = gap(at(t + b), point);
	}
	if (fb <= 0) throw RangeError('Unbracketed central contact');
	let last = 0;
	for (let i = 0; i < 60 && Math.abs(b - a) > 1e-9; i++) {
		const x = (a * fb - b * fa) / (fb - fa),
			y = gap(at(t + x), point);
		if (Math.abs(y) < 1e-6) return x;
		if (y < 0) {
			a = x;
			fa = y;
			if (last < 0) fb /= 2;
			last = -1;
		} else {
			b = x;
			fb = y;
			if (last > 0) fa /= 2;
			last = 1;
		}
	}
	return (a + b) / 2;
}

// Each limit is the envelope of the moving outline: a point on the cone whose
// limb gap is also stationary in time. Trace the cone's straight generators to
// the ellipsoid and solve for the two angles satisfying that condition.
function limits(now: Cone, before: Cone, after: Cone, center: Vec, side: Vec) {
	const forward = cross(side, now.axis);
	function outline(angle: number) {
		const e = add(scale(forward, Math.cos(angle)), side, Math.sin(angle));
		const { miss, point } = meet(add(now.moon, e, now.base), add(now.axis, e, -now.slope));
		return miss > earth ? null : { point, rate: power(after, point) - power(before, point) };
	}
	let north: Vec | null = null,
		south: Vec | null = null,
		high = 0,
		low = 0;
	// The entire outline intersects away from the limb. Near a tangent,
	// use a denser scan to bracket the short surviving arcs.
	const steps = meet(now.moon, now.axis).miss > earth - 250 ? 180 : 8,
		angle = (i: number) => ((i + 0.5) * 2 * Math.PI) / steps;
	let left = outline(angle(0));
	for (let i = 1; i <= steps; i++) {
		const right = outline(angle(i));
		if (left && right && left.rate * right.rate <= 0 && left.rate !== right.rate) {
			let a = angle(i - 1),
				b = angle(i),
				point = left.point;
			for (let n = 0; n < 22; n++) {
				const mid = (a + b) / 2,
					p = outline(mid);
				if (!p) break;
				point = p.point;
				if (p.rate * left.rate > 0) a = mid;
				else b = mid;
			}
			const offset = dot(add(point, center, -1), side);
			if (offset > high) {
				high = offset;
				north = point;
			} else if (offset < low) {
				low = offset;
				south = point;
			}
		}
		left = right;
	}
	return { north, south };
}

/** Central track of a solar eclipse, or null when the axis misses the Earth. */
export function solarPath(
	state: Equator,
	clock: Clock,
	seed: number,
	stepMinutes: number,
	options: PathOptions = {}
): SolarPath | null {
	if (!Number.isFinite(seed) || seed < 2415021 || seed >= 2488434) throw RangeError('Invalid solar eclipse seed');
	if (!Number.isFinite(stepMinutes) || stepMinutes < 0.05 || stepMinutes > 60)
		throw RangeError('Expected a path step from 0.05 to 60 minutes');
	const { deltaTSeconds, limbs = 'mean' } = options;
	if (limbs !== 'mean' && limbs !== 'traditional') throw RangeError('Invalid limb model');
	if (deltaTSeconds !== undefined && (!Number.isFinite(deltaTSeconds) || Math.abs(deltaTSeconds) > 1000))
		throw RangeError('Invalid delta T');
	const time: Clock =
		deltaTSeconds === undefined
			? clock
			: (t, lon) => ({ tt: t + deltaTSeconds / 86400, sidereal: clock(t, lon).sidereal });
	const sun = limbs === 'traditional' ? au * Math.sin((959.63 * rad) / 3600) : sunRadius;
	const moon = limbs === 'traditional' ? earth * 0.272281 : moonRadius;
	const at = (t: number) => shadowCone(state, time, t, sun, moon);
	const miss = (t: number) => {
		const { moon, axis } = at(t);
		return meet(moon, axis).miss;
	};
	const peak = minimum(miss, seed - 0.3, seed + 0.3);
	const middle = at(peak);
	// The Moon must lie between the Sun and the Earth.
	if (Math.abs(peak - seed) > 0.25 || dot(middle.moon, middle.axis) >= 0 || miss(peak) > earth) return null;

	function end(sign: number) {
		let a = peak,
			b = peak + sign * 0.25;
		if (miss(b) <= earth) throw RangeError('Unbracketed path end');
		for (let i = 0; i < 32; i++) {
			const mid = (a + b) / 2;
			if (miss(mid) <= earth) a = mid;
			else b = mid;
		}
		return a;
	}
	function radius(t: number) {
		const cone = at(t);
		return place(cone, meet(cone.moon, cone.axis).point).radius;
	}
	function sample(t: number): PathSample {
		const now = at(t),
			before = at(t - pulse),
			after = at(t + pulse);
		const center = meet(now.moon, now.axis).point;
		// Shadow motion relative to the rotating ground, in the fundamental plane.
		const drift = add(place(before, center).offset, place(after, center).offset, -1);
		let side = unit(cross(now.axis, drift));
		// Orient by the celestial pole so the limits never swap along the track,
		// even where a polar path runs westward over the ground.
		if (side[2] < 0) side = scale(side, -1);
		const { north, south } = limits(now, before, after, center, side);
		const normal = unit([center[0], center[1], center[2] / (polar * polar)]);
		// Width is measured perpendicular to the local track, not along
		// the oblique chord between the simultaneous envelope points.
		const across = size(cross(side, normal));
		const widthKm = north && south && across > 0 ? (2 * Math.abs(place(now, center).radius)) / across : null;
		return {
			jdUT: t,
			kind: place(now, center).radius > 0 ? 'total' : 'annular',
			center: ground(center),
			north: north && ground(north),
			south: south && ground(south),
			durationSeconds: (contact(at, now, t, center, 1) - contact(at, now, t, center, -1)) * 86400,
			widthKm
		};
	}
	const first = end(-1),
		last = end(1),
		step = stepMinutes / 1440;
	const times = [first];
	// Align interior samples to UT clock ticks for reproducible comparisons.
	const midnight = Math.floor(first - 0.5) + 0.5;
	for (let i = Math.floor((first - midnight) / step) + 1; midnight + i * step < last; i++) {
		const jd = midnight + i * step;
		if (jd > first) times.push(jd);
	}
	if (last > first) times.push(last);
	// The cone radius peaks once along the track. Test that maximum and both
	// ends so a brief total section is found regardless of the output step.
	const widest = radius(minimum((t) => -radius(t), first, last));
	const narrowest = Math.min(radius(first), radius(last));
	return {
		kind: widest <= 0 ? 'annular' : narrowest < 0 ? 'hybrid' : 'total',
		greatest: sample(peak),
		samples: times.map(sample)
	};
}

type Limb = Direction & { semidiameter: number };
/** Fraction of the solar disc area covered by the Moon, from 0 to 1. */
export function obscuration(moon: Limb, sun: Limb) {
	const u = moon.dec * rad,
		v = sun.dec * rad,
		a = (moon.ra - sun.ra) * rad;
	const d =
		Math.atan2(
			Math.hypot(Math.cos(u) * Math.sin(a), Math.sin(u) * Math.cos(v) - Math.cos(u) * Math.sin(v) * Math.cos(a)),
			Math.sin(u) * Math.sin(v) + Math.cos(u) * Math.cos(v) * Math.cos(a)
		) / rad;
	const m = moon.semidiameter,
		s = sun.semidiameter;
	if (d >= m + s) return 0;
	if (d <= Math.abs(m - s)) return Math.min(1, (m / s) ** 2);
	const acos = (x: number) => Math.acos(Math.max(-1, Math.min(1, x)));
	const p = acos((d * d + m * m - s * s) / (2 * d * m)),
		q = acos((d * d + s * s - m * m) / (2 * d * s));
	const area = m * m * (p - Math.sin(2 * p) / 2) + s * s * (q - Math.sin(2 * q) / 2);
	return Math.max(0, Math.min(1, area / (Math.PI * s * s)));
}
