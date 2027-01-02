import type { Star } from './contracts.mjs';
// SPDX-License-Identifier: GPL-3.0-only
// Equatorial angles in degrees. Proper motions and parallax in milliarcseconds.
const auPerYearKmS = 149597870.7 / (365.25 * 86400);
const rad = Math.PI / 180,
	mas = rad / 3600000;
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: number[], b: number[]) => [
	a[1] * b[2] - a[2] * b[1],
	a[2] * b[0] - a[0] * b[2],
	a[0] * b[1] - a[1] * b[0]
];
const unit = (a: number[]) => {
	const r = Math.hypot(...a);
	return a.map((x) => x / r);
};
const norm = (x: number) => ((x % 360) + 360) % 360;
const angle = (x: number, y: number) => norm(Math.atan2(y, x) / rad);
const latitude = (x: number, y: number, z: number) => Math.atan2(z, Math.hypot(x, y)) / rad;
function check(t: number, pad = 0) {
	if (!Number.isFinite(t) || t < 2415020.5 - pad || t >= 2488434.5 + pad) throw RangeError('Unsupported TT date');
}
// Local degree-11 Lagrange interpolation, unwrapping angles around the center node.
export function interpolate(data: DataView, x: number, n: number, angles = false, angleScale = 5e6) {
	const offset = Math.floor(x) - 5;
	const result = Array<number>(n).fill(0);
	for (let i = 0; i < 12; i++) {
		let w = 1;
		for (let j = 0; j < 12; j++) if (j !== i) w *= (x - offset - j) / (i - j);
		for (let k = 0; k < n; k++) {
			let v = data.getInt32(((offset + i) * n + k) * 4, true);
			if (angles && (k === 0 || k === 3)) {
				const delta = v - data.getInt32(((offset + 5) * n + k) * 4, true);
				if (delta > 180 * angleScale) v -= 360 * angleScale;
				if (delta < -180 * angleScale) v += 360 * angleScale;
			}
			result[k] += w * v;
		}
	}
	return result;
}
export const asteroids = Object.freeze({
	5: 'Astraea',
	6: 'Hebe',
	7: 'Iris',
	8: 'Flora',
	9: 'Metis',
	10: 'Hygiea',
	11: 'Parthenope',
	12: 'Victoria',
	15: 'Eunomia',
	16: 'Psyche',
	19: 'Fortuna',
	29: 'Amphitrite',
	52: 'Europa',
	433: 'Eros'
});
export function asteroidModel(id: number, bytes: Uint8Array) {
	if (!Number.isInteger(id) || !Object.hasOwn(asteroids, id)) throw RangeError('Unsupported asteroid number');
	// New tables map longitude and RA to signed degrees before rounding.
	// Their 32-bit fields can therefore use twice the original angular scale.
	const angularScale = [8, 9, 11, 12, 15, 19, 29, 52].includes(id) ? 1e7 : 5e6;
	const step = id === 433 ? 1 : 2;
	if (bytes.byteLength !== (73446 / step + 1) * 20) throw RangeError('Invalid asteroid table');
	const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	return (t: number) => {
		check(t);
		const [l, b, r, a, d] = interpolate(data, (t - 2415004.5) / step, 5, true, angularScale);
		return {
			lon: norm(l / angularScale),
			lat: b / angularScale,
			distance: r / 1e8,
			ra: norm(a / angularScale),
			dec: d / angularScale
		};
	};
}
function motion(row: Star, t: number, observer: number[]) {
	const { ra, dec, pmRa = 0, pmDec = 0, radialVelocity = 0, parallax = 0 } = row;
	if (![ra, dec, pmRa, pmDec, radialVelocity, parallax].every(Number.isFinite) || Math.abs(dec) > 90 || parallax < 0)
		throw RangeError('Invalid J2000 star');
	const a = ra * rad,
		b = dec * rad;
	const u = [Math.cos(a) * Math.cos(b), Math.sin(a) * Math.cos(b), Math.sin(b)];
	const east = [-Math.sin(a), Math.cos(a), 0],
		north = cross(u, east);
	const years = (t - 2451545 + dot(u, observer) / 173.1446326846693) / 365.25;
	return unit(
		u.map(
			(v, i) =>
				v +
				mas *
					(years * (east[i] * pmRa + north[i] * pmDec + (v * parallax * radialVelocity) / auPerYearKmS) -
						parallax * observer[i])
		)
	);
}
export function propagateStar(row: Star, t: number) {
	check(t);
	const [x, y, z] = motion(row, t, [0, 0, 0]);
	return { ra: angle(x, y), dec: latitude(x, y, z) };
}
export function stellarModel(bytes: Uint8Array) {
	if (bytes.byteLength !== 73431 * 64) throw RangeError('Invalid stellar table');
	const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	let last: number | undefined,
		frame: {
			earth: number[];
			velocity: number[];
			solar: number[];
			spin: number[];
			epsilon: number;
			lunar: number[];
		};
	return (t: number, row: Star, lunarFrame = false) => {
		check(t, lunarFrame ? 1 : 0);
		if (t !== last) {
			const q = interpolate(data, t - 2415012.5, 16);
			frame = {
				earth: q.slice(0, 3).map((x) => x / 1e9),
				velocity: q.slice(3, 6).map((x) => x / 1e13),
				solar: q.slice(6, 9).map((x) => x / 1e9),
				spin: q.slice(9, 12).map((x) => x / 5e10),
				epsilon: q[12] / 4e9,
				lunar: q.slice(13, 16).map((x) => x / 1e13)
			};
			last = t;
		}
		const { earth, velocity, solar, spin, epsilon } = frame;
		const u = motion(row, t, earth);
		// Solar monopole deflection, capped at the apparent limb, then aberration.
		const radius = Math.hypot(...solar),
			e = unit(solar),
			d = dot(u, e);
		const gravity = 1.97412574336e-8 / radius;
		const scale = gravity / Math.max(1 + d, 1e-6 / Math.max(1, radius * radius));
		const p = unit(u.map((x, i) => x + scale * (e[i] - d * x)));
		const beta = Math.sqrt(1 - dot(velocity, velocity)),
			v = dot(p, velocity);
		const q = unit(
			p.map((x, i) => beta * x + (1 + v / (1 + beta)) * velocity[i] + gravity * (velocity[i] - v * x))
		);
		// Reconstruct the IAU 2006/2000A rotation from its antisymmetric part.
		const k = cross(spin, q),
			l = cross(spin, k),
			f = 1 / (1 + Math.sqrt(1 - dot(spin, spin)));
		let [x, y, z] = q.map((s, i) => s + k[i] + f * l[i]);
		if (lunarFrame) {
			const delta = cross(frame.lunar, [x, y, z]);
			x += delta[0];
			y += delta[1];
			z += delta[2];
		}
		const c = Math.cos(epsilon),
			s = Math.sin(epsilon);
		return {
			ra: angle(x, y),
			dec: latitude(x, y, z),
			lon: angle(x, y * c + z * s),
			lat: latitude(x, y * c + z * s, z * c - y * s)
		};
	};
}
