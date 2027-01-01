// SPDX-License-Identifier: GPL-3.0-only
// Fixed J2000 ecliptic positions and velocities. Only the moving-frame
// public API projects these back into the true ecliptic of date.
const au = 149597870.7;
const arcsec = Math.PI / 648000;
const rx = ([x, y, z], a) => [x, y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)];
const rz = ([x, y, z], a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), z];
// USNO Circular 179 eq. 2.6, days.
function correction(tt) {
	const t = (tt - 2451545) / 36525;
	return (
		(1657 * Math.sin(628.3076 * t + 6.2401) +
			22 * Math.sin(575.3385 * t + 4.297) +
			14 * Math.sin(1256.6152 * t + 6.1969) +
			5 * Math.sin(606.9777 * t + 4.0212) +
			5 * Math.sin(52.9691 * t + 0.4444) +
			2 * Math.sin(21.3299 * t + 5.5431) +
			10 * t * Math.sin(628.3076 * t + 4.249)) /
		86400e6
	);
}
function decode({ n, blocks, sizes, offset }, bytes) {
	const stride = 3 * blocks,
		coeff = new Float64Array(n * stride);
	for (let k = 0; k < n; k++) {
		const count = sizes[k];
		for (let j = 0; j < stride; j++) {
			let i = offset + j + (count - 1) * stride;
			let value = bytes[i];
			if (value >= 128) value -= 256;
			for (let b = 1; b < count; b++) value = value * 256 + bytes[(i -= stride)];
			coeff[j * n + k] = value / 1e7;
		}
		offset += count * stride;
	}
	return coeff;
}
function ofDate(v, tt, data) {
	const t = (tt - 2451545) / 36525;
	const zeta = t * (2306.2181 + t * (0.30188 + 0.017998 * t)) * arcsec;
	const z = t * (2306.2181 + t * (1.09468 + 0.018203 * t)) * arcsec;
	const a = t * (2004.3109 + t * (-0.42665 - 0.041833 * t)) * arcsec;
	const eps = (84381.448 + t * (-46.815 + t * (-0.00059 + 0.001813 * t))) * arcsec;
	const [x, y, h] = rz(rx(v, 84381.448 * arcsec), zeta);
	const mean = rx(rz([x * Math.cos(a) - h * Math.sin(a), y, h * Math.cos(a) + x * Math.sin(a)], z), -eps);
	const d = tt - 2415012.5,
		i = Math.floor(d) - 5;
	let nut = 0;
	for (let j = 0; j < 12; j++) {
		let w = 1;
		for (let k = 0; k < 12; k++) if (j !== k) w *= (d - i - k) / (j - k);
		nut += w * data.getInt32((i + j) * 4, true);
	}
	return rz(mean, (nut * arcsec) / 1e6);
}
export function fixedOrbits({ start, end }, meta, bytes, series, displacement) {
	if (bytes.length !== meta.nutationOffset + 73431 * 4) throw RangeError('Invalid orbit table');
	const nut = new DataView(bytes.buffer, bytes.byteOffset + meta.nutationOffset);
	const cache = [];
	function fixed(tt, id) {
		if (!Number.isFinite(tt) || tt < start || tt > end || !Number.isInteger(id) || !Object.hasOwn(meta.tracks, id))
			throw RangeError('Unsupported orbit');
		const track = meta.tracks[id];
		const coeff = (cache[id] ??= decode(track, bytes));
		const { n, width, blocks } = track;
		const delta = correction(tt);
		const days = tt - meta.start + delta;
		const i = Math.floor(days / width);
		const radius = width / 2 + 1;
		const x = days - (i + 0.5) * width;
		const position = [],
			velocity = [];
		for (let axis = 0; axis < 3; axis++) {
			const segment = (b) => series(coeff, (axis * blocks + b) * n, n, (days - (b + 0.5) * width) / radius);
			const p = segment(i);
			const side = Math.sign(x),
				u = (Math.abs(x) - width / 2 + 1) / 2;
			if (u > 0 && i + side >= 0 && i + side < blocks) {
				const q = segment(i + side),
					w = u * u * (3 - 2 * u);
				p.slope += w * (q.slope - p.slope) + radius * side * 3 * u * (1 - u) * (q.value - p.value);
				p.value += w * (q.value - p.value);
			}
			position.push(p.value);
			velocity.push(p.slope / radius);
		}
		const center = meta.centers[id];
		if (center) {
			const q = displacement(center, tt - 2451545 + delta, 1);
			position[0] += q.x;
			position[1] += q.y;
			position[2] += q.z;
			velocity[0] += q.vx;
			velocity[1] += q.vy;
			velocity[2] += q.vz;
		}
		return { position: position.map((x) => x / au), velocity: velocity.map((x) => x / au) };
	}
	function moving(t, id) {
		const { position: p, velocity: v } = fixed(t, id);
		const dt = 0.01,
			before = ofDate(p, t - dt, nut),
			after = ofDate(p, t + dt, nut);
		const rate = 1 + (correction(t + dt) - correction(t - dt)) / (2 * dt);
		const velocity = ofDate(v, t, nut).map((x, i) => x * rate + (after[i] - before[i]) / (2 * dt));
		return { position: ofDate(p, t, nut), velocity };
	}
	moving.fixed = fixed;
	return moving;
}
