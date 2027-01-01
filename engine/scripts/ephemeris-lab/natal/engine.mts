import { series, applyCenter, toTT } from '../longitude.mjs';
import { houses, norm, siderealDegrees } from './houses.mjs';
type Longitude = { lon: number; speed: number };
export interface NatalData {
	start: number;
	end: number;
	blocks: number;
	n: number;
	width: number;
	overlap: number;
	names: string[];
	scale: number[][];
	orders: number[][];
	sizes: number[];
	precise: number[];
	patchCount: number;
	pageSize?: number;
	pages?: { offset: number; length: number; patchCount: number }[];
	centers: Record<number, Parameters<typeof applyCenter>[1]>;
	leaps: number[];
	historical: number[];
}
const rad = Math.PI / 180;

// Expand only populated byte planes and undo the finite differences.
function unpack({ blocks, n, scale, orders, sizes, precise }: NatalData, bytes: Uint8Array, seeds?: DataView) {
	if (bytes.length !== blocks * sizes.reduce((a, b) => a + b, 0)) throw RangeError('Invalid natal data');
	const coefficients = new Float64Array(n * blocks * scale.length);
	const residual = new Int32Array(blocks);
	let offset = 0,
		seed = 0;
	for (let k = 0; k < n; k++)
		for (let channel = 0; channel < scale.length; channel++) {
			const size = sizes[k * scale.length + channel];
			if (!size) continue;
			for (let j = 0; j < blocks; j++) {
				let word = 0;
				for (let b = size - 1; b >= 0; b--) word = (word << 8) | bytes[offset + b * blocks + j];
				const shift = 32 - size * 8;
				residual[j] = (word << shift) >> shift;
			}
			offset += size * blocks;
			for (let pass = 0; pass < orders[channel][k]; pass++) {
				if (seeds) residual[0] += seeds.getInt32(seed++ * 4, true);
				for (let j = 1; j < blocks; j++) residual[j] += residual[j - 1];
			}
			for (let j = 0; j < blocks; j++)
				coefficients[(channel * blocks + j) * n + k] = residual[j] / scale[channel][k];
		}
	for (const row of precise) for (let k = 1; k < n; k++) coefficients[row * n + k] /= 16;
	return coefficients;
}

// Mean lunar elements in the ecliptic of date. Project the mean apogee
// from the inclined lunar plane before taking ecliptic longitude.
function lunar(t: number, lilith: boolean) {
	const node = 125.04455501 + t * (-1934.1361849 + t * (0.0020762 + t * (1 / 467410 - t / 60616000)));
	if (!lilith) return node;
	const apogee = 263.3532465 + t * (4069.0137287 + t * (-0.01032 + t * (-1 / 80053 + t / 18999000)));
	const u = (apogee - node) * rad;
	return node + Math.atan2(Math.sin(u) * Math.cos(5.145396 * rad), Math.cos(u)) / rad;
}
function lahiri(t: number) {
	return 23.8571 + (t * (5028.796195 + t * (1.1054348 - 0.00007964 * t))) / 3600;
}

export function expand(meta: NatalData, bytes: Uint8Array) {
	const split = bytes.length - meta.patchCount * 15 * 8;
	const length = meta.blocks * meta.sizes.reduce((a, b) => a + b, 0);
	const count = Math.ceil(length / 32);
	const flags = bytes.subarray(0, count);
	let packed = count,
		raw = count + 4 * flags.reduce((a, b) => a + b, 0);
	const expanded = new Uint8Array(count * 32);
	for (let i = 0; i < count; i++) {
		if (flags[i]) {
			for (let k = 0; k < 4; k++) {
				const mask = bytes[packed++];
				for (let j = 0; j < 8; j++) expanded[i * 32 + k * 8 + j] = -((mask >> j) & 1);
			}
		} else {
			expanded.set(bytes.subarray(raw, raw + 32), i * 32);
			raw += 32;
		}
	}
	if (raw !== split) throw RangeError('Invalid natal data');
	return expanded.subarray(0, length);
}
function decode(meta: NatalData, bytes: Uint8Array, seeds?: DataView) {
	const coeff = unpack(meta, expand(meta, bytes), seeds);
	const split = bytes.length - meta.patchCount * 120;
	const data = new DataView(bytes.buffer, bytes.byteOffset + split, bytes.length - split);
	const patches = new Map<number, Float64Array>();
	for (let i = 0; i < meta.patchCount; i++) {
		const row = new Float64Array(15);
		for (let j = 0; j < 15; j++) row[j] = data.getFloat64((15 * i + j) * 8, true);
		patches.set(row[0], row);
	}
	return { coeff, patches, stride: meta.blocks };
}
export function createNatal(meta: NatalData, bytes: Uint8Array) {
	const { start, end, blocks, n, width, overlap, names, centers } = meta;
	const pages: ReturnType<typeof decode>[] = [];
	const size = meta.pageSize || blocks;
	if (!meta.pages) pages.push(decode(meta, bytes));
	function open(i: number) {
		const p = meta.pages![i];
		const seedLength = meta.orders.flat().reduce((a, b) => a + b, 0) * 4;
		const seeds = new DataView(bytes.buffer, bytes.byteOffset + p.offset, seedLength);
		const precise = meta.precise
			.filter((k) => Math.floor((k % blocks) / size) === i)
			.map((k) => Math.floor(k / blocks) * p.length + (k % blocks) - i * size);
		const part = bytes.subarray(p.offset + seedLength, meta.pages![i + 1]?.offset ?? bytes.length);
		return (pages[i] = decode({ ...meta, blocks: p.length, precise, patchCount: p.patchCount }, part, seeds));
	}
	const radius = width / 2 + overlap;
	function segment(channel: number, block: number, days: number) {
		const i = Math.floor(block / size);
		const { coeff, patches, stride } = pages[i] ?? open(i);
		const index = channel * stride + block - i * size,
			x = days / radius;
		const v = series(coeff, index * n, n, x);
		const patch = channel < 10 ? patches.get(index) : null;
		if (patch) {
			const den = series(patch, 1, 7, x);
			if (den.value >= 10000) {
				const num = series(patch, 8, 7, x);
				const ratio = num.value / den.value;
				v.value += ratio / 3600;
				v.slope += (num.slope - ratio * den.slope) / den.value / 3600;
			}
		}
		return { lon: v.value, speed: v.slope / radius };
	}
	let last:
		| { tt: number; t: number; at: (n: number) => Longitude; nutation: Longitude; epsilon: number; ayan: number }
		| undefined;
	function frame(tt: number) {
		if (last?.tt === tt) return last;
		if (!(tt >= start - 1 && tt <= end + 1)) throw RangeError('Outside natal series');
		const position = 1 + (tt - start) / width,
			block = Math.floor(position);
		const days = (position - block - 0.5) * width;
		const side = days < 0 ? -1 : 1;
		const u = (Math.abs(days) - width / 2 + overlap) / (2 * overlap);
		function at(channel: number) {
			const a = segment(channel, block, days);
			if (u > 0 && block + side < blocks) {
				const b = segment(channel, block + side, days - side * width);
				const delta = norm(b.lon - a.lon + 180) - 180;
				const w = u * u * (3 - 2 * u);
				a.lon += w * delta;
				a.speed += w * (b.speed - a.speed) + (side * 3 * u * (1 - u) * delta) / overlap;
			}
			return a;
		}
		const t = (tt - 2451545) / 36525;
		last = { tt, t, at, nutation: at(20), epsilon: at(21).lon, ayan: lahiri(t) };
		return last;
	}
	function bodyTT(tt: number, body: string, zodiac = 'tropical') {
		const f = frame(tt);
		const id = names.indexOf(body);
		let p: Longitude & Partial<{ lat: number; latSpeed: number; distance: number; distanceSpeed: number }>;
		if (body === 'mean-node' || body === 'mean-lilith') {
			const apogee = body === 'mean-lilith';
			const step = 0.01 / 36525;
			p = {
				lon: lunar(f.t, apogee),
				speed: (norm(lunar(f.t + step, apogee) - lunar(f.t - step, apogee) + 180) - 180) / 0.02
			};
		} else {
			if (id < 0) throw RangeError('Unknown body');
			p = f.at(id < 10 ? id : id + 12);
			if (centers[id]) {
				const lat = f.at(id + 5),
					range = f.at(id + 10);
				p.lat = lat.lon;
				p.latSpeed = lat.speed;
				p.distance = range.lon;
				p.distanceSpeed = range.speed;
				applyCenter(p as Parameters<typeof applyCenter>[0], centers[id], tt);
			}
		}
		if (zodiac === 'sidereal-lahiri')
			return { lon: norm(p.lon - f.ayan), speed: p.speed - (5028.796195 + 2.2108696 * f.t) / 3600 / 36525 };
		return { lon: norm(p.lon + f.nutation.lon), speed: p.speed + f.nutation.speed };
	}
	function houseData(jd: number, lat: number, lon: number, system: string, zodiac?: string) {
		// buildChart samples angle speeds one minute past the supplied time.
		if (!(jd >= start && jd < end + 1 / 1440)) throw RangeError('Outside natal range');
		const f = frame(jd < end ? toTT(meta, jd) : jd + 69.184 / 86400);
		return houses(
			jd,
			lat,
			lon,
			system,
			f.epsilon,
			f.nutation.lon,
			zodiac === 'sidereal-lahiri' ? f.ayan + f.nutation.lon : 0
		);
	}
	function skyFrame(jd: number, lon = 0) {
		if (!Number.isFinite(jd) || !Number.isFinite(lon) || Math.abs(lon) > 180)
			throw RangeError('Invalid time or longitude');
		const tt = toTT(meta, jd);
		const f = frame(tt);
		return {
			tt,
			obliquity: f.epsilon,
			nutation: f.nutation.lon,
			sidereal: siderealDegrees(jd, lon, f.epsilon, f.nutation.lon)
		};
	}
	return {
		skyFrame,
		bodyTT,
		bodyPosition: (jd: number, body: string, zodiac?: string) => bodyTT(toTT(meta, jd), body, zodiac),
		houseData
	};
}

let engine: ReturnType<typeof createNatal>;
export function initEphemeris(meta: NatalData, bytes: Uint8Array) {
	engine = createNatal(meta, bytes);
}
export function bodyPosition(jd: number, body: string, zodiac?: string) {
	return engine.bodyPosition(jd, body, zodiac);
}
export function houseData(jd: number, lat: number, lon: number, system: string, zodiac?: string) {
	return engine.houseData(jd, lat, lon, system, zodiac);
}
export function skyFrame(jd: number, longitude = 0) {
	return engine.skyFrame(jd, longitude);
}
