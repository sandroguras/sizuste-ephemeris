// SPDX-License-Identifier: GPL-3.0-only
// Fixed J2000 ecliptic positions and velocities. Only the moving-frame
// public API projects these back into the true ecliptic of date.
export type Vector3 = [x: number, y: number, z: number];

/** Inclusive TT Julian day range. */
export interface DateRange {
	start: number;
	end: number;
}

/** Angular frequency (rad/day), then cosine and sine amplitudes per axis (km). */
export type CenterTerm = readonly [
	frequency: number,
	cosX: number,
	cosY: number,
	cosZ: number,
	sinX: number,
	sinY: number,
	sinZ: number
];

/** Planet center relative to its system barycenter, J2000 ecliptic, km. */
export interface CenterModel {
	mean: Readonly<Vector3>;
	terms: readonly CenterTerm[];
	/** Four-day offset, with cosine then sine series for each axis. */
	block?: { rate: number; coeff: readonly number[] };
	/** Further four-day offsets at other rates, in the layout of block. */
	blocks?: readonly { rate: number; coeff: readonly number[] }[];
	/** Neptune's two-day offsets in the same quadrature layout. */
	waves?: readonly { rate: number; coeff: readonly number[] }[];
}

/** Center models by body ID. Bodies without a correction are absent. */
export type CenterModels = Readonly<Record<number, CenterModel | undefined>>;

/** One body's byte-plane Chebyshev table in orbits.bin. */
export interface OrbitTrack {
	// Saturn and Pluto do the same. Keep the published comment, which the API snapshot pins.
	/** Neptune stores the system difference before either center correction. */
	relativeTo?: 7;
	/** Segment length in days. */
	width: number;
	/** Coefficients per segment. */
	n: number;
	blocks: number;
	/** Bytes per coefficient, by degree. */
	sizes: readonly number[];
	/** Byte offset of the track. */
	offset: number;
}

/** Contents of orbits.json. */
export interface FixedOrbitMetadata {
	frame: 'J2000';
	start: number;
	/** Tracks by body ID: 2–9 and 14 for Earth. */
	tracks: Readonly<Record<number, OrbitTrack>>;
	centers: CenterModels;
	nutationOffset: number;
}

export interface SeriesValue {
	value: number;
	slope: number;
}

export type SeriesEvaluator = (coeff: ArrayLike<number>, index: number, n: number, x: number) => SeriesValue;

/** Offset in km and velocity in km per day. */
export interface Displacement {
	x: number;
	y: number;
	z: number;
	vx: number;
	vy: number;
	vz: number;
}

export type DisplacementEvaluator = (model: CenterModel, time: number, rate: number) => Displacement;

/** Three-component position in AU and velocity in AU per TT day. */
export interface OrbitState {
	position: number[];
	velocity: number[];
}

export type OrbitFunction = (jdTT: number, id: number) => OrbitState;

/** Moving-ecliptic states, with the fixed J2000 states under `fixed`. */
export interface FixedOrbitFunction extends OrbitFunction {
	fixed: OrbitFunction;
}

const au = 149597870.7;
const arcsec = Math.PI / 648000;
const rx = ([x, y, z]: readonly number[], a: number): Vector3 => [
	x,
	y * Math.cos(a) - z * Math.sin(a),
	y * Math.sin(a) + z * Math.cos(a)
];
const rz = ([x, y, z]: readonly number[], a: number): Vector3 => [
	x * Math.cos(a) - y * Math.sin(a),
	x * Math.sin(a) + y * Math.cos(a),
	z
];
// USNO Circular 179 eq. 2.6, days.
function correction(tt: number): number {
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
function decode({ n, blocks, sizes, offset }: OrbitTrack, bytes: Uint8Array): Float64Array {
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
function ofDate(v: readonly number[], tt: number, data: DataView): Vector3 {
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
/**
 * Values and slopes in normalized time for all three axes of one segment. The
 * axes share the Chebyshev polynomials. Small terms are summed first.
 */
function segment(coeff: Float64Array, n: number, blocks: number, b: number, x: number): OrbitState {
	const i = b * n,
		j = i + blocks * n,
		k = j + blocks * n;
	let px = 0,
		py = 0,
		pz = 0,
		vx = 0,
		vy = 0,
		vz = 0;
	let t0 = 1,
		t1 = x,
		d0 = 0,
		d1 = 1;
	const twice = 2 * x;
	for (let m = 2; m < n; m++) {
		const t = twice * t1 - t0,
			d = 2 * t1 + twice * d1 - d0;
		t0 = t1;
		t1 = t;
		d0 = d1;
		d1 = d;
		px += coeff[i + m] * t;
		py += coeff[j + m] * t;
		pz += coeff[k + m] * t;
		vx += coeff[i + m] * d;
		vy += coeff[j + m] * d;
		vz += coeff[k + m] * d;
	}
	return {
		position: [
			px + coeff[i + 1] * x + coeff[i],
			py + coeff[j + 1] * x + coeff[j],
			pz + coeff[k + 1] * x + coeff[k]
		],
		velocity: [vx + coeff[i + 1], vy + coeff[j + 1], vz + coeff[k + 1]]
	};
}
/** Center terms in flat form, with one tight frequency cluster split off if there is one. */
interface CenterPlan {
	/** Seven numbers per term outside the cluster, in CenterTerm order. */
	terms: Float64Array;
	mean: Readonly<Vector3>;
	/** Carrier frequency of the cluster, rad/day. */
	carrier: number;
	/** Cosine then sine envelope for x, y, z, as six values per power of time. Null without a cluster. */
	envelope: Float64Array | null;
}
// TDB days from J2000 that the cluster bound covers, beyond both range ends.
const planDays = 36900;
// Radians. Keeps the count of half turns in planned() below 2^20.
const maxPhase = 3e6;
/**
 * Terms within 0.02 rad of a shared carrier over the whole range become one
 * carrier times a polynomial. Truncating each envelope after degree five leaves
 * less than sum(amplitude) * 0.02^6 / 720, under 1e-13 of the cluster amplitude.
 * Only a cluster of eight or more terms pays for the polynomial. Today that is
 * Saturn's. Without one, the terms keep their stored order.
 * Null if a line is too fast for the phase reduction in planned().
 */
function planCenter({ mean, terms }: CenterModel): CenterPlan | null {
	if (!terms.every(([rate]) => Math.abs(rate) * planDays < maxPhase)) return null;
	const sorted = [...terms].sort((a, b) => a[0] - b[0]);
	const spread = 0.04 / planDays;
	let first = 0,
		count = 0;
	for (let i = 0, j = 0; j < sorted.length; j++) {
		while (sorted[j][0] - sorted[i][0] > spread) i++;
		if (j - i + 1 > count) {
			first = i;
			count = j - i + 1;
		}
	}
	if (count < 8) return { terms: Float64Array.from(terms.flat()), mean, carrier: 0, envelope: null };
	const cluster = sorted.splice(first, count);
	const carrier = (cluster[0][0] + cluster[count - 1][0]) / 2;
	const envelope = new Float64Array(36);
	for (const term of cluster) {
		const delta = term[0] - carrier;
		for (let axis = 0; axis < 3; axis++) {
			let c = term[axis + 1],
				s = term[axis + 4];
			for (let k = 0; k < 6; k++) {
				envelope[6 * k + axis] += c;
				envelope[6 * k + axis + 3] += s;
				const scale = delta / (k + 1),
					next = s * scale;
				s = -c * scale;
				c = next;
			}
		}
	}
	return { terms: Float64Array.from(sorted.flat()), mean, carrier, envelope };
}
/**
 * Same sum as the plain term loop. Each phase is reduced once to [-pi/2, pi/2],
 * where Taylor polynomials give sine and cosine within 2e-17 before rounding.
 * The high part of pi has 33 bits, so its product with n is exact for n below
 * 2^20, which maxPhase ensures. The fastest released line, in Uranus, stays below 2^18.
 */
function planned({ terms, mean, carrier, envelope: e }: CenterPlan, time: number): Displacement {
	let [x, y, z] = mean;
	let vx = 0,
		vy = 0,
		vz = 0;
	for (let i = 0; i < terms.length; i += 7) {
		const w = terms[i],
			a = w * time,
			n = Math.floor(a * 0.3183098861837907 + 0.5),
			r = a - n * 3.1415926534682512 - n * 1.2154201013012384e-10,
			q = r * r,
			sign = 1 - 2 * (n & 1);
		let s = q / 51090942171709440000 - 1 / 121645100408832000;
		s = s * q + 1 / 355687428096000;
		s = s * q - 1 / 1307674368000;
		s = s * q + 1 / 6227020800;
		s = s * q - 1 / 39916800;
		s = s * q + 1 / 362880;
		s = s * q - 1 / 5040;
		s = s * q + 1 / 120;
		s = s * q - 1 / 6;
		s = sign * (r + r * q * s);
		let c = q / 2432902008176640000 - 1 / 6402373705728000;
		c = c * q + 1 / 20922789888000;
		c = c * q - 1 / 87178291200;
		c = c * q + 1 / 479001600;
		c = c * q - 1 / 3628800;
		c = c * q + 1 / 40320;
		c = c * q - 1 / 720;
		c = c * q + 1 / 24;
		c = c * q - 1 / 2;
		c = sign * (1 + q * c);
		const cx = terms[i + 1],
			cy = terms[i + 2],
			cz = terms[i + 3],
			sx = terms[i + 4],
			sy = terms[i + 5],
			sz = terms[i + 6];
		x += cx * c + sx * s;
		y += cy * c + sy * s;
		z += cz * c + sz * s;
		vx += w * (sx * c - cx * s);
		vy += w * (sy * c - cy * s);
		vz += w * (sz * c - cz * s);
	}
	if (!e) return { x, y, z, vx, vy, vz };
	const c = Math.cos(carrier * time),
		s = Math.sin(carrier * time);
	const value = (j: number) =>
		e[j] + time * (e[j + 6] + time * (e[j + 12] + time * (e[j + 18] + time * (e[j + 24] + time * e[j + 30]))));
	const slope = (j: number) =>
		e[j + 6] + time * (2 * e[j + 12] + time * (3 * e[j + 18] + time * (4 * e[j + 24] + time * 5 * e[j + 30])));
	const px = value(0),
		py = value(1),
		pz = value(2),
		qx = value(3),
		qy = value(4),
		qz = value(5);
	return {
		x: x + c * px + s * qx,
		y: y + c * py + s * qy,
		z: z + c * pz + s * qz,
		vx: vx + c * (slope(0) + carrier * qx) + s * (slope(3) - carrier * px),
		vy: vy + c * (slope(1) + carrier * qy) + s * (slope(4) - carrier * py),
		vz: vz + c * (slope(2) + carrier * qz) + s * (slope(5) - carrier * pz)
	};
}
export function fixedOrbits(
	{ start, end }: DateRange,
	meta: FixedOrbitMetadata,
	bytes: Uint8Array,
	series: SeriesEvaluator,
	displacement: DisplacementEvaluator
): FixedOrbitFunction {
	if (bytes.length !== meta.nutationOffset + 73431 * 4) throw RangeError('Invalid orbit table');
	const nut = new DataView(bytes.buffer, bytes.byteOffset + meta.nutationOffset);
	const cache: Float64Array[] = [];
	const plans: (CenterPlan | null)[] = [];
	function evaluate(id: number, days: number): OrbitState {
		const track = meta.tracks[id];
		const coeff = (cache[id] ??= decode(track, bytes));
		const { n, width, blocks } = track;

		const i = Math.floor(days / width);
		const radius = width / 2 + 1;
		const x = days - (i + 0.5) * width;
		const p = segment(coeff, n, blocks, i, (days - (i + 0.5) * width) / radius);
		const side = Math.sign(x),
			u = (Math.abs(x) - width / 2 + 1) / 2;
		if (u > 0 && i + side >= 0 && i + side < blocks) {
			const q = segment(coeff, n, blocks, i + side, (days - (i + side + 0.5) * width) / radius),
				w = u * u * (3 - 2 * u),
				slope = radius * side * 3 * u * (1 - u);
			for (let axis = 0; axis < 3; axis++) {
				const jump = q.position[axis] - p.position[axis];
				p.velocity[axis] += w * (q.velocity[axis] - p.velocity[axis]) + slope * jump;
				p.position[axis] += w * jump;
			}
		}
		for (let axis = 0; axis < 3; axis++) p.velocity[axis] /= radius;
		return p;
	}
	// Most outer planets share the Uranus track. Keep its last state, and never
	// hand out the stored arrays.
	let sharedId = NaN,
		sharedDays = NaN,
		shared: OrbitState | undefined;
	function system(id: number, days: number): OrbitState {
		if (!shared || sharedId !== id || sharedDays !== days) {
			shared = evaluate(id, days);
			sharedId = id;
			sharedDays = days;
		}
		return shared;
	}
	function track(id: number, days: number): OrbitState {
		if (id === 7) {
			const { position, velocity } = system(id, days);
			return { position: position.slice(), velocity: velocity.slice() };
		}
		const state = evaluate(id, days);
		const base = meta.tracks[id].relativeTo;
		if (base !== undefined) {
			const { position, velocity } = system(base, days);
			for (let axis = 0; axis < 3; axis++) {
				state.position[axis] += position[axis];
				state.velocity[axis] += velocity[axis];
			}
		}
		return state;
	}
	function fixed(tt: number, id: number): OrbitState {
		if (!Number.isFinite(tt) || tt < start || tt > end || !Number.isInteger(id) || !Object.hasOwn(meta.tracks, id))
			throw RangeError('Unsupported orbit');
		const delta = correction(tt);
		const days = tt - meta.start + delta;
		const { position, velocity } = track(id, days);
		const center = meta.centers[id];
		if (center) {
			const time = tt - 2451545 + delta;
			if (plans[id] === undefined) plans[id] = planCenter(center);
			const plan = plans[id];
			// The plain sum serves models or dates outside the proven range of the fast one.
			const q = plan && Math.abs(time) <= planDays ? planned(plan, time) : displacement(center, time, 1);
			if (center.block || center.waves) {
				// Use the phase at the left TDB endpoint. The series derivative
				// is with respect to normalized time, so scale it by 2/width.
				const width = center.waves ? 2 : 4;
				const start = width * Math.floor((time + 36538.5) / width) - 36538.5;
				const x = ((time - start) * 2) / width - 1;
				const count = center.waves?.length ?? 1 + (center.blocks?.length ?? 0);
				for (let k = 0; k < count; k++) {
					const wave = center.waves ? center.waves[k] : k ? center.blocks?.[k - 1] : center.block;
					if (!wave) continue;
					const { rate, coeff } = wave;
					const n = coeff.length / 6;
					const c = Math.cos(start * rate),
						s = Math.sin(start * rate);
					for (let axis = 0; axis < 3; axis++) {
						const a = series(coeff, axis * n, n, x);
						const b = series(coeff, (axis + 3) * n, n, x);
						position[axis] += c * a.value + s * b.value;
						velocity[axis] += ((c * a.slope + s * b.slope) * 2) / width;
					}
				}
			}
			position[0] += q.x;
			position[1] += q.y;
			position[2] += q.z;
			velocity[0] += q.vx;
			velocity[1] += q.vy;
			velocity[2] += q.vz;
		}
		return { position: position.map((x) => x / au), velocity: velocity.map((x) => x / au) };
	}
	function moving(t: number, id: number): OrbitState {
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
