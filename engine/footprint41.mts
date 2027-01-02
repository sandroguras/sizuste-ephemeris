// SPDX-License-Identifier: GPL-3.0-only
// Instantaneous ground footprint of a lunar occultation. Kilometres and degrees
// in an Earth-fixed frame. Radii match events.mts and path.mts.
const rad = Math.PI / 180,
	au = 149597870.7,
	earth = 6378.137,
	polar = 1 - 1 / 298.257223563,
	moonRadius = 1737.4;

type Vec = readonly [number, number, number];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a: Vec, b: Vec, k = 1): Vec => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
const scale = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k];
const size = (a: Vec) => Math.hypot(a[0], a[1], a[2]);
const cross = (a: Vec, b: Vec): Vec => [
	a[1] * b[2] - a[2] * b[1],
	a[2] * b[0] - a[0] * b[2],
	a[0] * b[1] - a[1] * b[0]
];

/** Apparent geocentric place: degrees and astronomical units. */
export interface FootprintBody {
	ra: number;
	dec: number;
	distance: number;
}
/** Geodetic latitude and east longitude from -180 to 180, in degrees. */
export interface FootprintPoint {
	lat: number;
	lon: number;
}
export interface Footprint {
	/** Where the shadow axis first meets the Earth. Null when it misses. */
	center: FootprintPoint | null;
	/** The center, or the limb point lying deepest inside the shadow cone. */
	closest: FootprintPoint;
	/** Outer shadow edge by position angle, from celestial north through east. */
	boundary: (FootprintPoint | null)[];
}

function fixed(p: FootprintBody, gast: number): Vec {
	const a = (p.ra - gast) * rad,
		d = p.dec * rad,
		r = p.distance * au;
	return [r * Math.cos(d) * Math.cos(a), r * Math.cos(d) * Math.sin(a), r * Math.sin(d)];
}
function ground([x, y, z]: Vec): FootprintPoint {
	return { lat: Math.atan2(z, polar * polar * Math.hypot(x, y)) / rad, lon: Math.atan2(y, x) / rad };
}
// First intersection of a ray with the ellipsoid, or null. Stretching the
// polar axis turns the ellipsoid into a sphere. The discriminant comes from the
// point nearest the centre, which avoids subtracting squared lunar distances.
function meet(origin: Vec, direction: Vec): Vec | null {
	const o: Vec = [origin[0], origin[1], origin[2] / polar],
		d: Vec = [direction[0], direction[1], direction[2] / polar];
	const a = dot(d, d),
		middle = -dot(o, d) / a,
		miss = size(add(o, d, middle));
	if (miss > earth) return null;
	return add(origin, direction, middle - Math.sqrt(((earth - miss) * (earth + miss)) / a));
}

// For an axis that misses the Earth, find the ellipsoid point with the smallest
// signed distance to the cone. Every plane touching the cone along a generator
// has normal n = e - slope * axis, with e a unit vector across the axis.
// Maximizing the clearance between that plane and the ellipsoid over e gives the
// true separation of the two convex bodies, without sampling any generator.
export function nearest(off: Vec, axis: Vec, depth: number, base: number, slope: number) {
	const d = size(off),
		inward = scale(off, -1 / d),
		side = cross(axis, inward);
	const stretch = (v: Vec): Vec => [earth * earth * v[0], earth * earth * v[1], (earth * polar) ** 2 * v[2]];
	function plane(angle: number) {
		const e = add(scale(inward, Math.cos(angle)), side, Math.sin(angle)),
			turn = add(scale(side, Math.cos(angle)), inward, -Math.sin(angle));
		const normal = add(e, axis, -slope),
			image = stretch(normal),
			support = Math.sqrt(dot(normal, image)),
			slopeSupport = dot(image, turn) / support;
		return {
			rate: -d * Math.sin(angle) - slopeSupport,
			curvature: -d * Math.cos(angle) - (dot(stretch(turn), turn) - dot(image, e) - slopeSupport ** 2) / support,
			gap: d * Math.cos(angle) - slope * depth - support - base,
			point: scale(image, -1 / support)
		};
	}
	// Near and beyond the limb the angular correction is under 0.01 rad.
	// Newton iteration from the radial normal converges quadratically.
	let angle = 0;
	for (let i = 0; i < 5; i++) {
		const r = plane(angle);
		if (Math.abs(r.rate) < 1e-10) return r;
		angle -= r.rate / r.curvature;
	}
	return plane(angle);
}

/**
 * Ground footprint of the Moon's outer shadow cone, inside which at least part
 * of the target is hidden. Null when the cone misses the Earth. Place a star at
 * a distance of 1e15 au with radius zero. Refraction and terrain are ignored.
 */
export function footprint41(
	moon: FootprintBody,
	target: FootprintBody,
	radiusKm: number,
	gast: number,
	samples = 72
): Footprint | null {
	for (const p of [moon, target])
		if (![p.ra, p.dec, p.distance].every(Number.isFinite) || Math.abs(p.dec) > 90 || p.distance <= 0)
			throw RangeError('Invalid footprint position');
	if (moon.distance * au <= earth + moonRadius) throw RangeError('Invalid lunar distance');
	if (!Number.isFinite(radiusKm) || radiusKm < 0) throw RangeError('Invalid target radius');
	if (!Number.isFinite(gast)) throw RangeError('Invalid sidereal time');
	if (!Number.isInteger(samples) || samples < 12 || samples > 720)
		throw RangeError('Expected from 12 to 720 boundary samples');

	const m = fixed(moon, gast),
		line = add(m, fixed(target, gast), -1),
		length = size(line);
	// Overlapping bodies have no internal tangent cone.
	if (length <= moonRadius + radiusKm) return null;
	// The axis points from the target through the Moon.
	const axis = scale(line, 1 / length),
		depth = -dot(m, axis);
	// The Moon must lie between the target and the Earth.
	if (depth <= 0) return null;
	// Internal tangents to both spheres: the cone widens beyond the Moon and
	// becomes a cylinder for a star.
	const sine = (moonRadius + radiusKm) / length,
		cosine = Math.sqrt((1 - sine) * (1 + sine)),
		base = moonRadius / cosine,
		slope = sine / cosine;

	const hit = meet(m, axis);
	let closest: FootprintPoint;
	if (hit) closest = ground(hit);
	else {
		const edge = nearest(add(m, axis, depth), axis, depth, base, slope);
		if (edge.gap > 0) return null;
		closest = ground(edge.point);
	}

	// Celestial east and north across the line of sight. At a celestial pole
	// the direction of north is arbitrary.
	const across = Math.hypot(axis[0], axis[1]);
	const east: Vec = across > 1e-12 ? [axis[1] / across, -axis[0] / across, 0] : [0, 1, 0],
		north = cross(east, axis);
	const boundary = Array.from({ length: samples }, (_, i) => {
		const angle = (i * 2 * Math.PI) / samples,
			e = add(scale(north, Math.cos(angle)), east, Math.sin(angle)),
			point = meet(add(m, e, base), add(axis, e, slope));
		return point && ground(point);
	});
	return { center: hit && { ...closest }, closest, boundary };
}
