// SPDX-License-Identifier: GPL-3.0-only
// House systems derived from their geometric definitions as plane intersections.
// Vectors are equatorial of date. Hour angles are positive towards the west.
import { norm } from './scripts/ephemeris-lab/natal/houses.mjs';

type Vec = readonly [number, number, number];
const rad = Math.PI / 180;
const tiny = 1e-12;
const sin = (x: number) => Math.sin(x * rad);
const cos = (x: number) => Math.cos(x * rad);
const tan = (x: number) => Math.tan(x * rad);
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [
	a[1] * b[2] - a[2] * b[1],
	a[2] * b[0] - a[0] * b[2],
	a[0] * b[1] - a[1] * b[0]
];
const mix = (a: Vec, x: number, b: Vec, y: number): Vec => [
	a[0] * x + b[0] * y,
	a[1] * x + b[1] * y,
	a[2] * x + b[2] * y
];
const complete = (values: (number | null)[]) => (values.includes(null) ? null : (values as number[]));

export const extraSystems = Object.freeze([
	'azimuthal',
	'krusinski',
	'apc',
	'sunshine',
	'sunshine-makransky',
	'gauquelin'
]);

/**
 * Tropical cusps in degrees: 12 from house 1, or 36 clockwise sectors for Gauquelin.
 * Null means that the construction has no unique solution for this sky.
 */
export function extraCusps(
	system: string,
	theta: number,
	lat: number,
	eps: number,
	asc: number,
	mc: number,
	solarDeclination?: number
): number[] | null {
	if (!extraSystems.includes(system)) throw RangeError('Unknown house system');
	if (![theta, lat, eps, asc, mc].every(Number.isFinite) || Math.abs(lat) >= 90 || eps < 0 || eps >= 90)
		throw RangeError('Invalid house input');
	const ce = cos(eps),
		se = sin(eps);
	// Ecliptic longitude on the meridian half-circle of a right ascension.
	const meridian = (ra: number) => norm(Math.atan2(sin(ra), ce * cos(ra)) / rad);

	if (system === 'gauquelin') {
		const p = tan(lat) * tan(eps);
		if (Math.abs(p) >= 1) return null;
		const half = Array.from({ length: 18 }, (_, i) => {
			if (i === 0) return norm(asc);
			if (i === 9) return norm(mc);
			// The hour angle is a fixed fraction c of the point's own semidiurnal arc.
			// This residual increases strictly with right ascension while |p| < 1.
			const c = (i - 9) / 9;
			let a = theta - 90 * c - 90 * Math.abs(c),
				b = theta - 90 * c + 90 * Math.abs(c);
			for (let j = 0; j < 60; j++) {
				const ra = (a + b) / 2;
				if (ra - theta + c * (90 + Math.asin(p * sin(ra)) / rad) < 0) a = ra;
				else b = ra;
			}
			return meridian((a + b) / 2);
		});
		return [...half, ...half.map((x) => norm(x + 180))];
	}

	const up: Vec = [cos(lat) * cos(theta), cos(lat) * sin(theta), sin(lat)];
	const east: Vec = [-sin(theta), cos(theta), 0];
	const north: Vec = [-sin(lat) * cos(theta), -sin(lat) * sin(theta), cos(lat)];
	const pole: Vec = [0, -se, ce];
	const rising: Vec = [cos(asc), sin(asc) * ce, sin(asc) * se];
	// Longitude where the plane with this normal cuts the ecliptic, on the given side.
	function meet(normal: Vec, side: Vec) {
		const size = Math.hypot(...normal);
		const v = cross(normal, pole);
		const length = Math.hypot(...v);
		const s = dot(v, side);
		if (size < tiny || length < tiny * size || Math.abs(s) < tiny * length) return null;
		const sign = Math.sign(s);
		return norm(Math.atan2(sign * (v[1] * ce + v[2] * se), sign * v[0]) / rad);
	}
	// Six cusps from house 10 to house 3, completed by their opposites.
	function opposed(cusp: (k: number) => number | null) {
		const six = complete(Array.from({ length: 6 }, (_, k) => cusp(k)));
		return six && Array.from({ length: 12 }, (_, i) => norm(six[(i + 3) % 6] + (i >= 3 && i < 9 ? 180 : 0)));
	}

	if (system === 'azimuthal') {
		// Keep cusp ten on the upper meridian. When the MC crosses the zenith
		// all twelve vertical circles select their antipodes together.
		const branch = (lat <= 0 ? 1 : -1) * Math.sign(dot(north, [cos(mc), sin(mc) * ce, sin(mc) * se]));
		if (!branch) return null;
		return opposed((k) => {
			// Half circles start at the MC and step around the horizon.
			const direction = mix(north, (lat <= 0 ? 1 : -1) * branch * cos(30 * k), east, branch * sin(30 * k));
			return meet(cross(up, direction), direction);
		});
	}
	if (system === 'krusinski')
		return opposed((k) => {
			if (k === 3) return norm(asc);
			const p = mix(up, cos(30 * k), rising, sin(30 * k));
			return Math.hypot(p[0], p[1]) < tiny ? null : meridian(Math.atan2(p[1], p[0]) / rad);
		});

	// APC divides the parallel of the Ascendant, Sunshine the parallel of the Sun.
	let day: number, z: number;
	if (system === 'apc') {
		z = rising[2];
		day = norm(Math.atan2(rising[1], rising[0]) / rad - theta);
	} else {
		if (typeof solarDeclination !== 'number' || !(Math.abs(solarDeclination) < 90))
			throw RangeError('Sunshine houses need a valid solar declination');
		const q = -tan(lat) * tan(solarDeclination);
		// The Makransky variant requires a Sun that rises and sets.
		if (system === 'sunshine-makransky' && Math.abs(q) >= 1) return null;
		z = sin(solarDeclination);
		day = Math.acos(Math.max(-1, Math.min(1, q))) / rad;
	}
	const r = Math.sqrt(1 - z * z);
	return complete(
		Array.from({ length: 12 }, (_, i) => {
			if (i === 0) return norm(asc);
			if (i === 6) return norm(asc + 180);
			const above = i > 6;
			const h = above ? (day * (9 - i)) / 3 : 180 + ((180 - day) * (3 - i)) / 3;
			const point: Vec = [r * cos(theta - h), r * sin(theta - h), z];
			// At culmination the position circle is the meridian, even if the Sun is on the horizon.
			const normal = Math.abs(sin(h)) < tiny ? east : cross(north, point);
			return meet(normal, above ? up : mix(up, -1, up, 0));
		})
	);
}
