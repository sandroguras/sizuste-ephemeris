import type { Ecliptic, Direction, Equatorial, State, Scalar } from './contracts.mjs';
import { nearest } from './footprint41.mjs';
import { minimum } from './minimum.mjs';
// SPDX-License-Identifier: GPL-3.0-only
// All event times are Julian days TT. The state callback supplies apparent geocentric positions.
const first = 2415020.5,
	last = 2488434.5,
	rad = Math.PI / 180,
	au = 149597870.7;
export const radii = Object.freeze([0, 1737.4, 2439.7, 6051.8, 3389.5, 69911, 58232, 25362, 24622, 1188.3]);
const wrap = (x: number) => (x > 180 ? x - 360 : x < -180 ? x + 360 : x);
function validate(a: number, b: number, start: number, end: number) {
	if (
		![a, b].every((x) => Number.isInteger(x) && x >= 0 && x <= 9) ||
		a === b ||
		![start, end].every(Number.isFinite) ||
		start < first ||
		end > last ||
		end <= start
	)
		throw RangeError('Invalid event search');
}
// Return the first representable epoch on the new side of a crossing.
function root(f: Scalar, a: number, b: number, x = f(a), y = f(b)) {
	if (x === 0) return a;
	if (y === 0) return b;
	if (!(x * y < 0)) throw RangeError('Unbracketed event');
	for (let i = 0; i < 54; i++) {
		const w = -x / (y - x);
		const t = a + (b - a) * (w > 0.05 && w < 0.95 ? w : 0.5);
		if (t === a || t === b) break;
		const z = f(t);
		if (z === 0) return t;
		if (z * x > 0) {
			a = t;
			x = z;
		} else {
			b = t;
			y = z;
		}
	}
	return b;
}
export function searchConjunctions(state: State, a: number, b: number, start: number, end: number) {
	validate(a, b, start, end);
	return crossings(state, a, b, start, end);
}
function crossings(state: State, a: number, b: number, start: number, end: number) {
	const lunar = a === 1 || b === 1;
	const sample = (t: number) => {
		const p = state(t, a),
			q = state(t, b);
		return { t, d: wrap(p.lon - q.lon), v: p.speed - q.speed };
	};
	const events: { jdTT: number; longitude: number; separation: number; relativeSpeed: number }[] = [];
	function segment(l: ReturnType<typeof sample>, r: ReturnType<typeof sample>) {
		if (l.d * r.d > 0 || Math.abs(r.d - l.d) > 180) return;
		const jdTT = root((t) => sample(t).d, l.t, r.t, l.d, r.d);
		if (jdTT < start || jdTT >= end || events.at(-1)?.jdTT === jdTT) return;
		const p = state(jdTT, a),
			q = state(jdTT, b);
		events.push({ jdTT, longitude: p.lon, separation: Math.abs(p.lat - q.lat), relativeSpeed: p.speed - q.speed });
	}
	// Anchor the grid so splitting a window at a returned root retains
	// exactly the same bracket in each search.
	const step = lunar ? 5 : 1;
	let left = sample(start < first ? start : first + Math.floor((start - first) / step) * step);
	while (left.t < end) {
		const right = sample(Math.min(Math.max(last, end), left.t + step));
		// Split at a relative station to retain two crossings inside one step.
		if (!lunar && left.v * right.v < 0) {
			const middle = sample(root((t) => sample(t).v, left.t, right.t, left.v, right.v));
			segment(left, middle);
			segment(middle, right);
		} else segment(left, right);
		left = right;
	}
	return events;
}
function vector(p: Equatorial) {
	const a = p.ra * rad,
		b = p.dec * rad,
		r = p.distance * au;
	return [r * Math.cos(b) * Math.cos(a), r * Math.cos(b) * Math.sin(a), r * Math.sin(b)];
}
function shadow(state: State, id: number, t: number, radius: number) {
	const m = vector(state(t, 1, true)),
		p = vector(state(t, id, true));
	const axis = m.map((v, i) => v - p[i]),
		length = Math.hypot(...axis);
	const u = axis.map((x) => x / length);
	const s = -m.reduce((v, x, i) => v + x * u[i], 0);
	const off = m.map((x, i) => x + s * u[i]),
		d = Math.hypot(...off);
	// The cone tangent plane with maximum clearance separates the two
	// bodies at contact. Inside the polar radius the axis already pierces
	// Earth, so both limb functions are strictly negative for these targets.
	const clearance = (r: number) => {
		const sine = (radii[1] + r) / length;
		const cosine = Math.sqrt(1 - sine * sine);
		if (d < 6356) return d - 6356 - (radii[1] + s * sine) / cosine;
		return nearest([off[0], off[1], off[2]], [u[0], u[1], u[2]], s, radii[1] / cosine, sine / cosine).gap;
	};
	return {
		d,
		margin: () => clearance(radius),
		inner: () => clearance(-radius),
		gamma: ((off[2] < 0 ? -1 : 1) * d) / 6378.137
	};
}
export function searchOccultations(state: State, id: number, start: number, end: number) {
	validate(1, id, start, end);
	if (id < 2) throw RangeError('Expected a planet');
	return passes(state, id, radii[id], start, end);
}
// A distant point source uses the same projected lunar limb. The secondary
// slot only dispatches the star callback and carries no planetary radius.
export function searchStarOccultations(
	moon: State,
	star: (t: number) => Direction & { lon: number; lat: number },
	start: number,
	end: number
) {
	validate(1, 2, start, end);
	function state(t: number, id: number, eq: true): Equatorial;
	function state(t: number, id: number, eq?: false): Ecliptic;
	function state(t: number, id: number, eq = false) {
		if (id === 1) return eq ? moon(t, 1, true) : moon(t, 1);
		return { ...star(t), distance: 1e15, speed: 0, latSpeed: 0, distanceSpeed: 0 };
	}
	return passes(state, 2, 0, start, end);
}
function passes(state: State, id: number, radius: number, start: number, end: number) {
	const events = [];
	const at = (t: number) => shadow(state, id, t, radius);
	// Point-source conjunctions can fall just outside the date bounds even
	// when maximum lies inside. Stellar and lunar tables include guard samples.
	const pad = radius === 0 ? 0.3 : 0;
	for (const c of crossings(state, 1, id, Math.max(first - pad, start - 0.3), Math.min(last + pad, end + 0.3))) {
		if (c.separation > 2) continue;
		const t = c.jdTT;
		let jdTT = minimum((x) => at(x).d, t - 0.25, t + 0.25);
		const edge = (x: number) => at(x).margin();
		const gap = edge(jdTT);
		// Near a graze, closest axial approach can fall outside the overlap
		// because the projected Earth is oblate. Keep an interior root bracket.
		if (gap > 0) {
			if (gap > 50) continue;
			jdTT = minimum(edge, jdTT - 0.05, jdTT + 0.05);
			if (edge(jdTT) > 0) continue;
		}
		if (jdTT < start || jdTT >= end) continue;
		const q = at(jdTT);
		events.push({
			jdTT,
			type: q.inner() <= 0 ? 'total' : 'partial',
			gamma: q.gamma,
			beginTT: root(edge, jdTT - 0.35, jdTT),
			endTT: root(edge, jdTT, jdTT + 0.35)
		});
	}
	return events;
}

// Geocentric overlap of the apparent disks of two planets. A minimum of
// angular separation may occur even when their longitudes never cross.
export function searchMutualOccultations(state: State, a: number, b: number, start: number, end: number) {
	validate(a, b, start, end);
	if (a < 2 || b < 2) throw RangeError('Expected two planets');
	const at = (t: number) => {
		const p = state(t, a),
			q = state(t, b);
		const h = Math.hypot(
			Math.sin(((p.lat - q.lat) * rad) / 2),
			Math.sqrt(Math.cos(p.lat * rad) * Math.cos(q.lat * rad)) * Math.sin(((p.lon - q.lon) * rad) / 2)
		);
		const separation = (2 * Math.asin(Math.min(1, h))) / rad;
		const r = Math.asin(radii[a] / (p.distance * au)) / rad,
			s = Math.asin(radii[b] / (q.distance * au)) / rad;
		return { separation, margin: separation - r - s, foreground: p.distance < q.distance ? a : b };
	};
	const events = [];
	const step = 0.5;
	const anchor = Math.round(start / step) * step;
	let left = at(anchor - step),
		middle = at(anchor);
	for (let t = anchor; t <= end + step / 2; t += step) {
		const right = at(t + step);
		if (middle.separation <= left.separation && middle.separation < right.separation) {
			const jdTT = minimum((x) => at(x).separation, t - step, t + step);
			if (jdTT >= start && jdTT < end) {
				const p = at(jdTT);
				if (p.margin < 0) {
					const contact = (sign: number) => {
						const edge = (t: number) => at(t).margin;
						for (let h = 0.01; h <= 8; h *= 2) {
							const x = Math.max(first - 1, Math.min(last + 1, jdTT + sign * h));
							if (edge(x) > 0) return root(edge, Math.min(x, jdTT), Math.max(x, jdTT));
						}
						return null;
					};
					events.push({
						jdTT,
						separation: p.separation,
						foreground: p.foreground,
						beginTT: contact(-1),
						endTT: contact(1)
					});
				}
			}
		}
		left = middle;
		middle = right;
	}
	return events;
}

// Monotone apparent solar/lunar and geometric heliocentric longitude.
// Advance in steps shorter than half a revolution, even at perihelion.
export function nextLongitude(
	at: (t: number) => { lon: number; speed: number },
	start: number,
	target: number,
	period: number,
	direction = 1
) {
	if (
		!Number.isFinite(start) ||
		start < first ||
		start >= last ||
		!Number.isFinite(target) ||
		![1, -1].includes(direction)
	)
		throw RangeError('Invalid crossing');
	const goal = ((target % 360) + 360) % 360;
	let t = start,
		p = at(t),
		remain = ((goal - p.lon) * direction + 360) % 360;
	if (remain < 1e-8) remain = 360;
	while (true) {
		const next = direction > 0 ? Math.min(last - 1e-9, t + 0.2 * period) : Math.max(first, t - 0.2 * period);
		if (t === next) return null;
		const q = at(next);
		const travel = direction * wrap(q.lon - p.lon);
		if (travel >= remain) {
			let a = t,
				b = next,
				x = a + ((b - a) * remain) / travel;
			for (let j = 0; j < 48; j++) {
				const v = at(x),
					error = wrap(v.lon - goal);
				if (Math.abs(error) < 1e-10 || Math.abs(b - a) < 1e-9) return x;
				if (error * direction < 0) a = x;
				else b = x;
				const guess = x - error / v.speed;
				if (guess === x) return x;
				x = (guess - a) * (guess - b) < 0 ? guess : (a + b) / 2;
			}
			throw Error('Crossing failed to converge');
		}
		remain -= travel;
		t = next;
		p = q;
	}
}
export function nextNode(state: State, start: number) {
	if (!Number.isFinite(start) || start < first || start >= last) throw RangeError('Invalid node date');
	let a = start,
		p = state(a, 1);
	if (Math.abs(p.lat) < 1e-8) {
		a += 1e-6;
		if (a >= last) return null;
		p = state(a, 1);
	}
	while (a < last - 1e-9) {
		let b = Math.min(a + 6, last - 1e-9);
		const q = state(b, 1);
		if (p.lat * q.lat <= 0) {
			let t = a + ((b - a) * p.lat) / (p.lat - q.lat);
			for (let j = 0; j < 48; j++) {
				const v = state(t, 1),
					guess = t - v.lat / v.latSpeed;
				if (guess === t || Math.abs(v.lat) < 1e-10 || b - a < 1e-9)
					return { jdTT: t, lon: v.lon, ascending: v.latSpeed > 0 };
				if (p.lat * v.lat > 0) a = t;
				else b = t;
				t = guess > a && guess < b ? guess : (a + b) / 2;
			}
			throw Error('Node failed to converge');
		}
		a = b;
		p = q;
	}
	return null;
}
export function phenomena(state: State, t: number, id: number) {
	if (!Number.isInteger(id) || id < 1 || id > 9 || !Number.isFinite(t) || t < first || t >= last)
		throw RangeError('Invalid planet or time');
	const sun = state(t, 0),
		p = state(t, id);
	const a = sun.lat * rad,
		b = p.lat * rad,
		d = (sun.lon - p.lon) * rad;
	const cos = Math.sin(a) * Math.sin(b) + Math.cos(a) * Math.cos(b) * Math.cos(d);
	const sin = Math.hypot(
		Math.cos(a) * Math.sin(d),
		Math.sin(a) * Math.cos(b) - Math.cos(a) * Math.sin(b) * Math.cos(d)
	);
	const phase = Math.atan2(sun.distance * sin, p.distance - sun.distance * cos);
	return {
		elongation: Math.atan2(sin, cos) / rad,
		phaseAngle: phase / rad,
		illuminated: (1 + Math.cos(phase)) / 2,
		diameter: (2 * Math.asin(radii[id] / (au * p.distance))) / rad
	};
}

// Geocentric extrema of the apparent Earth–Moon distance, not the
// instantaneous osculating ellipse. Bracket velocities, then refine.
export function nextLunarApsis(state: State, start: number) {
	if (!Number.isFinite(start) || start < first || start >= last) throw RangeError('Invalid apsis date');
	let a = start + 1e-8;
	if (a >= last) return null;
	let left = state(a, 1).distanceSpeed;
	while (a < last - 1e-9) {
		let b = Math.min(last - 1e-9, a + 3),
			right = state(b, 1).distanceSpeed;
		if (left * right <= 0) {
			const kind = left < 0 ? 'perigee' : 'apogee';
			for (let i = 0; i < 40 && b - a > 1e-9; i++) {
				const mid = i < 6 ? a + ((b - a) * left) / (left - right) : (a + b) / 2;
				const speed = state(mid, 1).distanceSpeed;
				if (mid === a || mid === b || speed === 0) {
					a = b = mid;
					break;
				}
				if (speed * left > 0) {
					a = mid;
					left = speed;
				} else {
					b = mid;
					right = speed;
				}
			}
			const jdTT = (a + b) / 2;
			return { jdTT, kind, distance: state(jdTT, 1).distance };
		}
		a = b;
		left = right;
	}
	return null;
}
