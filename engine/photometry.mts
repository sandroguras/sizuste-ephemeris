import type { State } from './contracts.mjs';
// SPDX-License-Identifier: GPL-3.0-only
// Visual phase laws after Mallama & Hilton (2018). The simple Pluto law
// is a separate approximation. The Sun and Earth vectors share one frame.
const rad = Math.PI / 180;
function vector({ lon, lat, distance }: { lon: number; lat: number; distance: number }) {
	const a = lon * rad,
		b = lat * rad;
	return [Math.cos(b) * Math.cos(a) * distance, Math.cos(b) * Math.sin(a) * distance, Math.sin(b) * distance];
}
function dot(a: number[], b: number[]) {
	return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function ringLatitudes(id: number, t: number, planet: number[], relative: number[]) {
	// IAU pole directions in equatorial J2000, expressed in ecliptic of date.
	const T = (t - 2451545) / 36525;
	const [ra, dec] = id === 6 ? [40.589 - 0.036 * T, 83.537 - 0.004 * T] : [257.311, -15.175];
	const [x, y, z] = vector({ lon: ra, lat: dec, distance: 1 });
	const eps = 23.4392911 * rad,
		p = 1.397 * T * rad;
	const u = y * Math.cos(eps) + z * Math.sin(eps);
	const pole = [
		x * Math.cos(p) - u * Math.sin(p),
		x * Math.sin(p) + u * Math.cos(p),
		z * Math.cos(eps) - y * Math.sin(eps)
	];
	return [planet, relative].map((v) => Math.asin(-dot(v, pole) / Math.hypot(...v)) / rad);
}
export function visualMagnitude(state: State, t: number, id: number) {
	if (!Number.isInteger(id) || id < 2 || id > 9 || !Number.isFinite(t) || t < 2415020.5 || t >= 2488434.5)
		throw RangeError('Expected Mercury through Pluto');
	const sun = vector(state(t, 0)),
		planet = vector(state(t, id)),
		relative = planet.map((x, i) => x - sun[i]);
	const product = Math.hypot(...planet) * Math.hypot(...relative);
	const phase = Math.acos(Math.min(1, Math.max(-1, dot(planet, relative) / product))) / rad;
	const offset = 5 * Math.log10(product);
	const law = (...terms: number[]) => offset + terms.reduceRight((sum, c) => sum * phase + c, 0);
	switch (id) {
		case 2:
			return law(-0.613, 0.06328, -0.0016336, 0.000033644, -3.4265e-7, 1.6893e-9, -3.0334e-12);
		case 3:
			return phase <= 163.7
				? law(-4.384, -0.001044, 0.0003687, -0.000002814, 8.938e-9)
				: law(236.05828, -2.81914, 0.00839034);
		case 4:
			return phase <= 50 ? law(-1.601, 0.02267, -0.0001302) : law(-0.367, -0.02573, 0.0003445);
		case 5:
			return law(-9.395, -0.00037, 0.000616);
		case 6: {
			const [a, b] = ringLatitudes(id, t, planet, relative);
			const s = Math.sqrt(Math.max(0, Math.sin(a * rad) * Math.sin(b * rad)));
			return law(-8.914 - 1.825 * s - 0.378 * s * Math.exp(-2.25 * phase), 0.026);
		}
		case 7: {
			const [a, b] = ringLatitudes(id, t, planet, relative);
			return law(-7.11 - 0.00042 * (Math.abs(a) + Math.abs(b)), 0.006587, 0.0001045);
		}
		case 8:
			return law(t >= 2451545 ? -7 : -6.89 - 0.0054 * Math.max(0, 20 + (t - 2451545) / 365.25));
		default:
			return law(-1, 0.04);
	}
}
