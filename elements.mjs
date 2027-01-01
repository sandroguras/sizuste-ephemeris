// SPDX-License-Identifier: GPL-3.0-only
// JPL DE440 GM, km^3/s^2, using Earth itself and system masses for Mars–Pluto.
const gm = {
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
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const angle = (y, x) => (Math.atan2(y, x) / deg + 360) % 360;
// State in the fixed J2000 ecliptic, AU and AU/day.
export function elementsFromFixed(r, velocity, id) {
	const mu = ((132712440041.279419 + gm[id]) * 86400 ** 2) / 149597870.7 ** 3;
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
