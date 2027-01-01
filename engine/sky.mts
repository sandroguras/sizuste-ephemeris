// SPDX-License-Identifier: GPL-3.0-only
const rad = Math.PI / 180;
// Preserve low bits on angles already in range.
const norm = (x: number) => {
	const r = x % 360;
	return r < 0 ? (r + 360) % 360 : r;
};
// Passive rotation around the x axis. Positive obliquity maps equatorial
// coordinates to ecliptic. Angular velocities are in degrees per day.
export function rotateSky(state: number[], angle: number) {
	if (
		![3, 6].includes(state.length) ||
		!Number.isFinite(angle) ||
		!state.every(Number.isFinite) ||
		Math.abs(state[1]) > 90 ||
		state[2] < 0
	)
		throw RangeError('Invalid spherical state');
	const [lon, lat, r, dl, db, dr] = state;
	const a = lon * rad,
		b = lat * rad,
		c = Math.cos(angle * rad),
		s = Math.sin(angle * rad);
	const ca = Math.cos(a),
		sa = Math.sin(a),
		cb = Math.cos(b),
		sb = Math.sin(b);
	const x = ca * cb,
		y = c * sa * cb + s * sb,
		z = c * sb - s * sa * cb;
	const h = Math.hypot(x, y);
	if (h < 1e-14) throw RangeError('Undefined output longitude');
	const result = [norm(Math.atan2(y, x) / rad), Math.atan2(z, h) / rad, r];
	if (state.length === 6) {
		const dx = -sa * cb * dl - ca * sb * db,
			dy = ca * cb * dl - sa * sb * db,
			dz = cb * db;
		result.push((x * (c * dy + s * dz) - y * dx) / (h * h), (c * dz - s * dy) / h, dr);
	}
	return result;
}
// Plane of the local horizon. Azimuth measured east from north.
function local(a: number, b: number, lat: number) {
	if (![a, b, lat].every(Number.isFinite) || Math.abs(b) > 90 || Math.abs(lat) > 90)
		throw RangeError('Invalid local angles');
	const c = Math.cos(lat * rad),
		s = Math.sin(lat * rad);
	const x = Math.cos(a * rad) * Math.cos(b * rad),
		y = -Math.sin(a * rad) * Math.cos(b * rad),
		z = Math.sin(b * rad);
	return [norm(Math.atan2(y, c * z - s * x) / rad), Math.asin(Math.min(1, Math.max(-1, c * x + s * z))) / rad];
}
export function toHorizon(ra: number, dec: number, meridian: number, lat: number) {
	return local(meridian - ra, dec, lat);
}
export function fromHorizon(az: number, alt: number, meridian: number, lat: number) {
	if (!Number.isFinite(meridian)) throw RangeError('Invalid meridian');
	const [ha, dec] = local(az, alt, lat);
	return [norm(meridian - ha), dec];
}
// Dry spherical atmosphere with constant lapse below 11 km and isothermal
// stratosphere. Integrate -tan(z) d(log n) along a ray using n*r*sin(z).
// Square-root height coordinates remove the horizon singularity.
export function atmosphere({ pressure = 1013.25, celsius = 15, height = 0, lapse = 0.0065 } = {}) {
	const temp = celsius + 273.15,
		top = 11000 - height,
		cold = temp - lapse * top;
	if (
		![pressure, celsius, height, lapse].every(Number.isFinite) ||
		pressure < 0 ||
		pressure > 1150 ||
		temp < 190 ||
		temp > 340 ||
		height < -500 ||
		height > 10000 ||
		lapse < 0 ||
		lapse > 0.01 ||
		cold < 130
	)
		throw RangeError('Invalid atmosphere');
	const R = 6371008.8 + height,
		g = 9.80665 / 287.053;
	const excess = (((0.0002773 * 288.15) / 1013.25) * pressure) / temp;
	const base = (1 + excess) * R;
	const density = (h: number) =>
		lapse === 0 ? Math.exp((-g * h) / temp) : Math.pow(1 - (lapse * h) / temp, g / lapse - 1);
	const upper = density(top);
	const nodes: [number, number][] = [];
	for (const [a, b] of [
		[0, Math.sqrt(top)],
		[Math.sqrt(top), Math.sqrt(85000 - height)]
	]) {
		for (let i = 0; i < 48; i++) {
			// Concentrate nodes near the observer for grazing rays.
			const f = (i + 0.5) / 48,
				step = a === 0 ? (2 * b * f) / 48 : (b - a) / 48,
				u = a === 0 ? b * f * f : a + (b - a) * f,
				h = u * u;
			const low = h < top;
			const e = excess * (low ? density(h) : upper * Math.exp((-g * (h - top)) / cold));
			const ratio = ((1 + e) * (R + h)) / base;
			const w = (((2 * u * step * e) / (1 + e)) * (low ? (g - lapse) / (temp - lapse * h) : g / cold)) / rad;
			nodes.push([ratio * ratio - 1, w]);
		}
	}
	function bending(apparent: number) {
		if (!Number.isFinite(apparent) || apparent < 0 || apparent > 90)
			throw RangeError('Expected visible apparent altitude');
		if (apparent === 90) return 0;
		const sin2 = Math.sin(apparent * rad) ** 2;
		let sum = 0;
		for (let i = 0; i < nodes.length; i++) sum += nodes[i][1] / Math.sqrt(nodes[i][0] + sin2);
		return sum * Math.cos(apparent * rad);
	}
	const geometric = (alt: number) => alt - bending(alt);
	function apparent(alt: number) {
		if (!Number.isFinite(alt) || Math.abs(alt) > 90) throw RangeError('Invalid geometric altitude');
		if (alt < geometric(0)) return null;
		let lo = 0,
			hi = 90;
		for (let i = 0; i < 42; i++) {
			const mid = (lo + hi) / 2;
			if (geometric(mid) < alt) lo = mid;
			else hi = mid;
		}
		return (lo + hi) / 2;
	}
	return { bending, geometric, apparent };
}
