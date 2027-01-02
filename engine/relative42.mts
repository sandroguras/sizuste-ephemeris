// SPDX-License-Identifier: GPL-3.0-only
import type { OrbitFunction, OrbitState } from './orbit-frame.mjs';
import { orbitMu } from './elements.mjs';
import type { MassOptions } from './contracts.mjs';
import { ellipseExtrema } from './extrema42.mjs';

// Keep just one epoch. Never expose the cached vectors to the caller.
const zero: OrbitState = { position: [0, 0, 0], velocity: [0, 0, 0] };
let epoch = NaN,
	source: OrbitFunction | undefined;
const cache = new Map<number, OrbitState>();
function pair(fixed: OrbitFunction, t: number, id: number, center: number) {
	if (!Number.isFinite(t) || t < 2415020.5 || t >= 2488434.5 || id === center)
		throw RangeError('Expected a supported date and distinct bodies');
	if (epoch !== t || source !== fixed) {
		cache.clear();
		epoch = t;
		source = fixed;
	}
	const state = (body: number): OrbitState => {
		if (body === 0) return zero;
		const prior = cache.get(body);
		if (prior) return prior;
		const value = fixed(t, body);
		cache.set(body, value);
		return value;
	};
	return [state(id), state(center)] as const;
}
const difference = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

export function relativeState(fixed: OrbitFunction, t: number, id: number, center: number) {
	const [a, b] = pair(fixed, t, id, center);
	const position = difference(a.position, b.position),
		velocity = difference(a.velocity, b.velocity);
	const [x, y, z] = position,
		[vx, vy, vz] = velocity;
	const distance = Math.hypot(x, y, z),
		horizontal = Math.hypot(x, y);
	const deg = 180 / Math.PI;
	return {
		position,
		velocity,
		distance,
		distanceSpeed: (x * vx + y * vy + z * vz) / distance,
		lon: (Math.atan2(y, x) * deg + 360) % 360,
		lat: Math.atan2(z, horizontal) * deg,
		speed: ((x * vy - y * vx) * deg) / (horizontal * horizontal),
		latSpeed: ((horizontal * vz - (z * (x * vx + y * vy)) / horizontal) * deg) / (distance * distance)
	};
}

export function extrema(fixed: OrbitFunction, t: number, id: number, center: number, options: MassOptions) {
	const [a, b] = pair(fixed, t, id, center);
	const current = Math.hypot(...difference(a.position, b.position));
	if (id === 0 || center === 0) {
		const body = id === 0 ? b : a;
		// Vis-viva and the two eccentric-anomaly components of eccentricity.
		const mu = orbitMu(id || center, options);
		const [x, y, z] = body.position,
			[vx, vy, vz] = body.velocity;
		const axis = 1 / (2 / current - (vx * vx + vy * vy + vz * vz) / mu);
		const offset = Math.hypot(axis - current, (x * vx + y * vy + z * vz) * Math.sqrt(axis / mu));
		return { minimum: axis - offset, maximum: axis + offset, current };
	}
	return { ...ellipseExtrema(a, b, orbitMu(id, options), orbitMu(center, options)), current };
}
