// SPDX-License-Identifier: GPL-3.0-only
// Extreme distances between two confocal Kepler ellipses, with both anomalies
// free. For a fixed point, the nearest and farthest points of an ellipse each
// lie in a known quadrant and are the only root there, so the two-angle problem
// reduces to one periodic function. Its sampled values and exact slopes seed a
// damped Newton iteration in both eccentric anomalies.
import type { OrbitState, Vector3 } from './orbit-frame.mjs';

/** Smallest and largest separation of two orbits, AU. */
export interface EllipseExtrema {
	minimum: number;
	maximum: number;
}

/** Points are center + major cos E + minor sin E. */
interface Ellipse {
	center: Vector3;
	major: Vector3;
	minor: Vector3;
	/** Squared center-to-focus distance. */
	focal: number;
	eccentricity: number;
}

/** 1 for the minimum, -1 for the maximum. */
type Sense = 1 | -1;

const TAU = 2 * Math.PI;
const QUARTER = Math.PI / 2;

const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: readonly number[], b: readonly number[]): Vector3 => [
	a[1] * b[2] - a[2] * b[1],
	a[2] * b[0] - a[0] * b[2],
	a[0] * b[1] - a[1] * b[0]
];
const scale = (a: readonly number[], k: number): Vector3 => [a[0] * k, a[1] * k, a[2] * k];
const isVector = (v: unknown) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);

function ellipse(state: OrbitState, mu: number): Ellipse {
	if (!Number.isFinite(mu) || mu <= 0) throw RangeError('Invalid gravitational parameter');
	if (!state || !isVector(state.position) || !isVector(state.velocity)) throw RangeError('Invalid orbit state');
	const { position: r, velocity: v } = state;
	const radius = Math.sqrt(dot(r, r));
	const h = cross(r, v),
		h2 = dot(h, h);
	const inverse = 2 / radius - dot(v, v) / mu;
	// h² / (mu a) is 1 - e². Rounding noise stands in for zero on parabolic
	// and straight-line orbits, so those need a small positive threshold.
	if (!(radius > 0 && inverse > 0 && (h2 * inverse) / mu > 1e-14)) throw RangeError('Orbit is not an ellipse');
	const a = 1 / inverse,
		b = Math.sqrt((h2 * a) / mu);
	const normal = scale(h, 1 / Math.sqrt(h2));
	const w = cross(v, h);
	const ecc: Vector3 = [w[0] / mu - r[0] / radius, w[1] / mu - r[1] / radius, w[2] / mu - r[2] / radius];
	const e = Math.sqrt(dot(ecc, ecc));
	if (!(Number.isFinite(a) && b > 0 && e < 1)) throw RangeError('Orbit is not an ellipse');
	// Below 1e-8 the axes differ by less than rounding, so any in-plane
	// direction serves. Removing the normal part keeps rounding noise in a
	// short eccentricity vector from tilting the plane.
	const axis = e < 1e-8 ? r : ecc;
	const tilt = dot(axis, normal);
	const flat: Vector3 = [axis[0] - tilt * normal[0], axis[1] - tilt * normal[1], axis[2] - tilt * normal[2]];
	const p = scale(flat, 1 / Math.sqrt(dot(flat, flat)));
	return {
		center: scale(ecc, -a),
		major: scale(p, a),
		minor: scale(cross(normal, p), b),
		focal: (a * e) ** 2,
		eccentricity: e
	};
}

/** Eccentric anomaly on q of the point nearest to, or farthest from, p at u. */
function partner(p: Ellipse, q: Ellipse, u: number, sense: Sense): number {
	const cu = Math.cos(u),
		su = Math.sin(u);
	const x = p.center[0] + p.major[0] * cu + p.minor[0] * su - q.center[0],
		y = p.center[1] + p.major[1] * cu + p.minor[1] * su - q.center[1],
		z = p.center[2] + p.major[2] * cu + p.minor[2] * su - q.center[2];
	const along = x * q.major[0] + y * q.major[1] + z * q.major[2];
	const across = x * q.minor[0] + y * q.minor[1] + z * q.minor[2];
	// By symmetry, solve in the first quadrant, then reflect. The residual is
	// nonpositive at 0 and nonnegative at a right angle, with one root inside.
	const ax = Math.abs(along),
		by = Math.abs(across),
		bend = sense * q.focal;
	let lo = 0,
		hi = QUARTER;
	// Start inside: the ends are false roots for points on an axis.
	let angle = Math.min(Math.max(Math.atan2(by, ax), 1e-3), QUARTER - 1e-3);
	for (let i = 0; i < 50; i++) {
		const c = Math.cos(angle),
			s = Math.sin(angle);
		const residual = ax * s - by * c - bend * s * c;
		if (residual === 0) break;
		if (residual < 0) lo = angle;
		else hi = angle;
		let next = angle - residual / (ax * c + by * s - bend * (c * c - s * s));
		if (!(next > lo && next < hi)) next = (lo + hi) / 2;
		const step = Math.abs(next - angle);
		angle = next;
		if (step < 1e-9) break;
	}
	if (along < 0) angle = Math.PI - angle;
	if (across < 0) angle = -angle;
	return sense > 0 ? angle : angle > 0 ? angle - Math.PI : angle + Math.PI;
}

/** Half the squared distance, its gradient (u, v) and Hessian (uu, uv, vv). */
type Local = [value: number, gu: number, gv: number, huu: number, huv: number, hvv: number];

/** Fills `out`, negated for the maximum so that both cases minimize. */
function evaluate(p: Ellipse, q: Ellipse, u: number, v: number, sense: Sense, out: Local): void {
	const cu = Math.cos(u),
		su = Math.sin(u),
		cv = Math.cos(v),
		sv = Math.sin(v);
	let value = 0,
		gu = 0,
		gv = 0,
		huu = 0,
		huv = 0,
		hvv = 0;
	for (let i = 0; i < 3; i++) {
		const pc = p.major[i] * cu + p.minor[i] * su,
			qc = q.major[i] * cv + q.minor[i] * sv;
		const pu = p.minor[i] * cu - p.major[i] * su,
			qv = q.minor[i] * cv - q.major[i] * sv;
		const d = p.center[i] - q.center[i] + pc - qc;
		value += d * d;
		gu += d * pu;
		gv -= d * qv;
		huu += pu * pu - d * pc;
		huv -= pu * qv;
		hvv += qv * qv + d * qc;
	}
	out[0] = (sense * value) / 2;
	out[1] = sense * gu;
	out[2] = sense * gv;
	out[3] = sense * huu;
	out[4] = sense * huv;
	out[5] = sense * hvv;
}

/** Descends from (u, v) and returns the signed half squared distance reached. */
function refine(p: Ellipse, q: Ellipse, u: number, v: number, sense: Sense): number {
	let here: Local = [0, 0, 0, 0, 0, 0],
		trial: Local = [0, 0, 0, 0, 0, 0];
	evaluate(p, q, u, v, sense, here);
	for (let i = 0; i < 40; i++) {
		const [value, gu, gv, a, b, c] = here;
		const mean = (a + c) / 2,
			spread = Math.hypot((a - c) / 2, b),
			small = mean - spread;
		// Shift a flat or downward-curving Hessian to a positive one. Coplanar
		// circles have a whole valley of equal minima.
		const floor = 1e-13 * (Math.abs(mean) + spread);
		const shift = small > floor ? 0 : floor + 2 * Math.max(0, -small);
		const det = (small + shift) * (mean + spread + shift);
		if (!(det > 0)) break;
		let du = (b * gv - (c + shift) * gu) / det,
			dv = (b * gu - (a + shift) * gv) / det;
		let size = Math.hypot(du, dv);
		if (size > 0.3) {
			du *= 0.3 / size;
			dv *= 0.3 / size;
			size = 0.3;
		}
		if (!(size > 1e-15)) break;
		let accepted = false;
		for (let j = 0; j < 12 && !accepted; j++) {
			evaluate(p, q, u + du, v + dv, sense, trial);
			accepted = trial[0] < value;
			if (!accepted) {
				du /= 2;
				dv /= 2;
			}
		}
		if (!accepted) break;
		u += du;
		v += dv;
		[here, trial] = [trial, here];
		if (size < 1e-10) break;
	}
	return here[0];
}

function extremum(p: Ellipse, q: Ellipse, count: number, sense: Sense): number {
	const step = TAU / count;
	const local: Local = [0, 0, 0, 0, 0, 0];
	let best = Infinity;
	const start = (u: number, v: number) => {
		best = Math.min(best, refine(p, q, u, v, sense));
	};
	let lowest = Infinity,
		lowestU = 0,
		lowestV = 0;
	let lastValue = 0,
		lastSlope = 0,
		lastV = 0,
		lastSide = false;
	for (let i = 0; i <= count; i++) {
		const u = i * step,
			v = partner(p, q, u, sense);
		evaluate(p, q, u, v, sense, local);
		// v is already optimal, so the partial derivative in u is the total one.
		const value = local[0],
			slope = local[1] * step;
		const side = sense > 0 ? v > 0 : Math.abs(v) < QUARTER;
		if (value < lowest) {
			lowest = value;
			lowestU = u;
			lowestV = v;
		}
		if (i > 0) {
			// Interior minimum of the cubic matching both values and slopes.
			// It always exists when the slope turns from negative to positive.
			const rise = value - lastValue;
			const A = 3 * (lastSlope + slope - 2 * rise),
				B = 3 * rise - 2 * lastSlope - slope;
			const root = Math.sqrt(B * B - A * lastSlope);
			const t = B >= 0 ? -lastSlope / (B + root) : (root - B) / A;
			if (t >= 0 && t <= 1) {
				const at = u + (t - 1) * step;
				start(at, partner(p, q, at, sense));
			}
			// The partner can jump only across this axis. The cubic may then
			// join two branches, so follow each from its own end.
			if (side !== lastSide) {
				start(u - step, lastV);
				start(u, v);
			}
		}
		lastValue = value;
		lastSlope = slope;
		lastV = v;
		lastSide = side;
	}
	start(lowestU, lowestV);
	return Math.sqrt(2 * Math.abs(best));
}

/**
 * Minimum and maximum distance between two frozen osculating ellipses that
 * share a focus, over all pairs of anomalies.
 * @param a State relative to the focus, AU and AU per day.
 * @param b State in the same frame.
 * @param muA Gravitational parameter of the first orbit, AU³/day².
 * @param muB Gravitational parameter of the second orbit, AU³/day².
 * @throws RangeError for malformed states and for orbits that are not ellipses.
 */
export function ellipseExtrema(a: OrbitState, b: OrbitState, muA: number, muB: number): EllipseExtrema {
	let p = ellipse(a, muA),
		q = ellipse(b, muB);
	// Two circular orbits reach both bounds on the common line of nodes.
	if (Math.max(p.eccentricity, q.eccentricity) < 1e-14) {
		const r = Math.hypot(...p.major),
			s = Math.hypot(...q.major);
		return { minimum: Math.abs(r - s), maximum: r + s };
	}
	// Sampling the more eccentric orbit leaves the smoother function of u.
	if (p.eccentricity < q.eccentricity) [p, q] = [q, p];
	const count = p.eccentricity > 0.4 ? 192 : 64;
	return { minimum: extremum(p, q, count, 1), maximum: extremum(p, q, count, -1) };
}
