import type { MassOptions } from './contracts.mjs';
// SPDX-License-Identifier: GPL-3.0-only
// JPL DE440 GM, km^3/s^2, using Earth itself and system masses for Mars–Pluto.
const gm: Record<number, number> = {
	2: 22031.868551,
	3: 324858.592,
	4: 42828.375816,
	5: 126712764.1,
	6: 37940584.8418,
	7: 5794556.4,
	8: 6836527.10058,
	9: 975.5,
	14: 398600.435507
};
const deg = Math.PI / 180;
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: number[], b: number[]) => [
	a[1] * b[2] - a[2] * b[1],
	a[2] * b[0] - a[0] * b[2],
	a[0] * b[1] - a[1] * b[0]
];
const angle = (y: number, x: number) => (Math.atan2(y, x) / deg + 360) % 360;
// Keplerian GM (AU³/day²) from Horizons ELEMENTS headers, center 500@10.
const horizonsGM: Record<number, number> = {
	2: 2.9591225740912142e-4,
	3: 2.9591293262935277e-4,
	14: 2.9591309705336418e-4,
	4: 2.9591230377960565e-4,
	5: 2.9619468437605811e-4,
	6: 2.959967844323404e-4,
	7: 2.9592512719902496e-4,
	8: 2.9592744867548655e-4,
	9: 2.9591221022247746e-4
};
export function orbitMu(id: number, { mass = 'system' }: MassOptions) {
	if (mass !== 'system' && mass !== 'horizons') throw RangeError('Unknown mass convention');
	return mass === 'horizons' ? horizonsGM[id] : ((132712440041.279419 + gm[id]) * 86400 ** 2) / 149597870.7 ** 3;
}
// State in the fixed J2000 ecliptic, AU and AU/day.
export function elementsFromFixed(r: number[], velocity: number[], id: number, options: MassOptions = {}) {
	const mu = orbitMu(id, options);
	const R = Math.hypot(...r),
		h = cross(r, velocity),
		H = Math.hypot(...h);
	const n = [-h[1], h[0], 0];
	const ev = cross(velocity, h).map((x, i) => x / mu - r[i] / R);
	const a = 1 / (2 / R - dot(velocity, velocity) / mu),
		e = Math.hypot(...ev);
	const inclination = angle(Math.hypot(h[0], h[1]), h[2]);
	const ascendingNode = angle(n[1], n[0]);
	const argumentOfPerihelion = angle(dot(cross(n, ev), h) / H, dot(n, ev));
	const trueAnomaly = angle(dot(cross(ev, r), h) / H, dot(ev, r));
	const E = Math.atan2(dot(r, velocity) / Math.sqrt(mu * a), 1 - R / a);
	const meanAnomaly = ((E - e * Math.sin(E)) / deg + 360) % 360;
	return {
		a,
		e,
		inclination,
		ascendingNode,
		argumentOfPerihelion,
		trueAnomaly,
		meanAnomaly,
		perihelion: a * (1 - e),
		aphelion: a * (1 + e),
		period: 2 * Math.PI * Math.sqrt(a ** 3 / mu)
	};
}
