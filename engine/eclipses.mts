import type { Equatorial, State, Equator } from './contracts.mjs';
import { minimum } from './minimum.mjs';
// SPDX-License-Identifier: GPL-3.0-only
// Distances in kilometres, epochs in TT. Fundamental plane normal to the shadow axis.
const rad = Math.PI / 180,
	AU = 149597870.7,
	earth = 6378.137,
	sun = 696000;
const moon = 0.2725076 * earth,
	core = 0.272281 * earth,
	polar = 1 - 1 / 298.257223563;
const epoch = 2451550.09765,
	month = 29.530588853;
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const minus = (a: number[], b: number[], k = 1) => a.map((x, i) => x - k * b[i]);
function vector(p: Equatorial) {
	const r = p.distance * AU,
		a = p.ra * rad,
		d = p.dec * rad;
	return [r * Math.cos(d) * Math.cos(a), r * Math.cos(d) * Math.sin(a), r * Math.sin(d)];
}
type Shadow = ReturnType<typeof shadow>;
function shadow(state: Equator, t: number, solar: boolean) {
	const s = vector(state(t, 0, true)),
		m = vector(state(t, 1, true));
	const axis = solar ? minus(m, s) : s.map((x) => -x);
	const length = Math.hypot(...axis),
		unit = axis.map((x) => x / length);
	const along = dot(m, unit),
		offset = minus(m, unit, along);
	const distance = Math.hypot(...offset);
	const gamma = ((offset[2] < 0 ? -1 : 1) * distance) / earth;
	return { unit, offset, length, along, distance, gamma };
}
function shadowRadii({ along, length }: Shadow) {
	// Danjon enlargement of the mean projected terrestrial radius.
	const radius = earth * ((1 + polar) / 2 + 1 / 85);
	const outer = radius + (along * (sun + radius)) / length;
	const inner = radius - (along * (sun - radius)) / length;
	return { inner, outer };
}
function lunarType(q: Shadow) {
	const { distance } = q;
	const { inner, outer } = shadowRadii(q);
	if (distance > outer + moon) return null;
	return distance > inner + moon ? 'penumbral' : distance + moon > inner ? 'partial' : 'total';
}
function surface({ unit, offset, length, along, distance }: Shadow) {
	// Solve the shadow line / WGS84 ellipsoid quadratic towards the Moon.
	const e = 1 / (polar * polar) - 1;
	const a = 1 + e * unit[2] ** 2,
		b = e * unit[2] * offset[2],
		c = distance ** 2 + e * offset[2] ** 2 - earth ** 2;
	const disc = b * b - a * c;
	const depth = (b + Math.sqrt(Math.max(0, disc))) / a;
	const scaled = Math.sqrt(Math.max(0, earth ** 2 - disc / a));
	const gap = scaled === 0 ? -earth : distance * (1 - earth / scaled);
	return { gap, radius: core - ((-along - depth) * (sun - core)) / length };
}
function solarType(at: (x: number) => Shadow, t: number, q: Shadow) {
	const { gap, radius } = surface(q);
	if (gap > moon - (q.along * (sun + moon)) / q.length) return null;
	if (gap > Math.abs(radius)) return 'partial';
	if (gap > 0) return radius > 0 ? 'total' : 'annular';
	// For borderline central eclipses test both path ends and the largest
	// signed core radius along the track. A sign change means a hybrid.
	if (radius > 40) return 'total';
	if (radius < -10) return 'annular';
	const path = (x: number) => surface(at(x));
	const ends = [-1, 1].map((sign) => {
		let a = t,
			b = t + sign * 0.25;
		for (let i = 0; i < 28; i++) {
			const mid = (a + b) / 2;
			if (path(mid).gap > 0) b = mid;
			else a = mid;
		}
		return a;
	});
	const peak = minimum((x) => -path(x).radius, ends[0], ends[1]);
	if (path(peak).radius <= 0) return 'annular';
	return ends.some((x) => path(x).radius < 0) ? 'hybrid' : 'total';
}
export function searchEclipses(state: State, start: number, end: number, kind: 'solar' | 'lunar' | 'both' = 'both') {
	if (
		!Number.isFinite(start) ||
		!Number.isFinite(end) ||
		start < 2415020.5 ||
		end > 2488434.5 ||
		end <= start ||
		!['solar', 'lunar', 'both'].includes(kind)
	)
		throw RangeError('Invalid eclipse search');
	const events: {
		kind: 'solar' | 'lunar';
		type: 'partial' | 'total' | 'annular' | 'hybrid' | 'penumbral';
		jdTT: number;
		gamma: number;
	}[] = [];
	for (let n = Math.ceil((2 * (start - 2 - epoch)) / month); n <= (2 * (end + 2 - epoch)) / month; n++) {
		const solar = n % 2 === 0,
			name = solar ? 'solar' : 'lunar';
		if (kind !== 'both' && kind !== name) continue;
		let t = Math.max(2415020.5, Math.min(2488434.5, epoch + (n * month) / 2));
		for (let j = 0; j < 5; j++) {
			const m = state(t, 1),
				s = state(t, 0);
			const phase = ((m.lon - s.lon + (solar ? 540 : 360)) % 360) - 180;
			t -= phase / (m.speed - s.speed);
			if (t < 2415019.9 || t > 2488435.1) break;
		}
		if (t < start - 0.3 || t > end + 0.3 || Math.abs(state(t, 1).lat) > 2) continue;
		const at = (x: number) => shadow(state, x, solar);
		const jdTT = minimum((x) => at(x).distance, t - 0.2, t + 0.2);
		if (jdTT < start || jdTT >= end) continue;
		const q = at(jdTT);
		const type = solar ? solarType(at, jdTT, q) : lunarType(q);
		if (type) events.push({ kind: name, type, jdTT, gamma: q.gamma });
	}
	return events;
}

// Near the minimum, rounding in the shadow vectors can swamp the change
// in distance over the last few milliseconds. Fit squared distance around
// the bracketed minimum with an exactly representable ~10.5 second step.
function lunarPeak(at: (tt: number) => Shadow, seed: number) {
	const t = minimum((x) => at(x).distance, seed - 0.3, seed + 0.3);
	const h = 1 / 8192;
	if (Math.abs(t - seed) > 0.25 + h) return t;
	const c = at(t).distance ** 2;
	const left = at(t - h).distance ** 2 - c;
	const right = at(t + h).distance ** 2 - c;
	if (left < 0 || right < 0 || left + right === 0) return t;
	return t + (h * (left - right)) / (2 * (left + right));
}

// Seed within six hours of greatest eclipse. Contact times are global TT.
// Local visibility is evaluated separately, even when the peak is hidden.
export function lunarContacts(state: Equator, seed: number) {
	if (!Number.isFinite(seed) || seed < 2415021 || seed > 2488434) throw RangeError('Invalid lunar eclipse seed');
	const at = (t: number) => shadow(state, t, false);
	const peak = lunarPeak(at, seed);
	const q = at(peak);
	if (q.along <= 0 || Math.abs(peak - seed) > 0.25) return null;
	const type = lunarType(q);
	if (!type) return null;
	const times: { peak: number; p1?: number; p4?: number; u1?: number; u2?: number; u3?: number; u4?: number } = {
		peak
	};
	for (const [label, limb, edge, sign] of [
		['p1', 'outer', moon, -1],
		['p4', 'outer', moon, 1],
		['u1', 'inner', moon, -1],
		['u4', 'inner', moon, 1],
		['u2', 'inner', -moon, -1],
		['u3', 'inner', -moon, 1]
	] as const) {
		const gap = (s: Shadow) => s.distance - shadowRadii(s)[limb] - edge;
		if (gap(q) > 0) continue;
		let a = peak,
			b = peak + sign * 0.22;
		if (gap(at(b)) <= 0) throw RangeError('Unbracketed lunar contact');
		for (let i = 0; i < 30; i++) {
			const mid = (a + b) / 2;
			if (gap(at(mid)) <= 0) a = mid;
			else b = mid;
		}
		times[label] = (a + b) / 2;
	}
	return { type, times } as const;
}
