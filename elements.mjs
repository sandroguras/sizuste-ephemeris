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
const xrot = ([x, y, z], a) => [x, y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)];
const zrot = ([x, y, z], a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), z];
// Undo true ecliptic of date, IAU 1976 precession, then rotate to J2000 ecliptic.
function fixed(v, t, nutation) {
	const T = (t - 2451545) / 36525,
		k = deg / 3600;
	const eps = (84381.448 + T * (-46.815 + T * (-0.00059 + 0.001813 * T))) * k;
	const zeta = T * (2306.2181 + T * (0.30188 + 0.017998 * T)) * k;
	const z = T * (2306.2181 + T * (1.09468 + 0.018203 * T)) * k;
	const theta = T * (2004.3109 + T * (-0.42665 - 0.041833 * T)) * k;
	const [a, b, c] = zrot(xrot(zrot(v, -nutation(t) * deg), eps), -z);
	const back = [a * Math.cos(theta) + c * Math.sin(theta), b, c * Math.cos(theta) - a * Math.sin(theta)];
	return xrot(zrot(back, -zeta), -84381.448 * k);
}
export function elementsAt(orbit, nutation, t, id) {
	if (!Number.isInteger(id) || !Object.hasOwn(gm, id) || !Number.isFinite(t) || t < 2415020.5 || t >= 2488434.5)
		throw RangeError('Unsupported orbit');
	const { position: p, velocity: v } = orbit(t, id);
	const r = fixed(p, t, nutation),
		w = fixed(v, t, nutation);
	// Differentiate the inverse frame rotation at fixed coordinates.
	const dt = 0.005,
		plus = fixed(p, t + dt, nutation),
		minus = fixed(p, t - dt, nutation);
	const velocity = w.map((x, i) => x + (plus[i] - minus[i]) / (2 * dt));
	return elementsFromFixed(r, velocity, id);
}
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
