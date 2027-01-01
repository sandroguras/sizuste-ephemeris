import type { Equator } from './contracts.mjs';
// SPDX-License-Identifier: GPL-3.0-only
// Apparent geocentric Cartesian vectors at half-day TT intervals.
// Interpolate across RA wrap without introducing an angular discontinuity.
export function solarDirections(bytes: Uint8Array, fallback: Equator) {
	const stride = 103;
	const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const get = (i: number) => data.getFloat64(i * 8, true);
	const count = bytes.length / (stride * 8);
	if (!Number.isInteger(count) || !count) throw RangeError('Invalid limb table');
	return (tt: number, id: number) => {
		let lo = 0,
			hi = count;
		while (lo < hi) {
			const mid = (lo + hi) >> 1;
			if (get(mid * stride) < tt - 1) lo = mid + 1;
			else hi = mid;
		}
		const start = lo * stride;
		if (lo === count || get(start) > tt + 1) return fallback(tt, id, true);
		const t = 8 + 2 * (tt - get(start));
		const first = Math.floor(t) - 6;
		let x = 0,
			y = 0,
			z = 0;
		for (let j = first; j <= first + 12; j++) {
			let weight = 1;
			for (let k = first; k <= first + 12; k++) if (j !== k) weight *= (t - k) / (j - k);
			const offset = start + 1 + id * 51 + j * 3;
			x += get(offset) * weight;
			y += get(offset + 1) * weight;
			z += get(offset + 2) * weight;
		}
		return {
			ra: ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360,
			dec: (Math.atan2(z, Math.hypot(x, y)) * 180) / Math.PI,
			distance: Math.hypot(x, y, z)
		};
	};
}
