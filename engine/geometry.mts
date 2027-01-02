import type { Site, Disc } from './contracts.mjs';
// SPDX-License-Identifier: GPL-3.0-only
import { housesAt, norm } from './scripts/ephemeris-lab/natal/houses.mjs';
import { extraCusps, extraSystems } from './houses40.mjs';
import { rotateSky } from './sky.mjs';
import { minimum } from './minimum.mjs';
const rad = Math.PI / 180;
export function semiArcSector(hour: number, dec: number, lat: number) {
	if (![hour, dec, lat].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(dec) > 90)
		throw RangeError('Invalid sector direction');
	const q = -Math.tan(lat * rad) * Math.tan(dec * rad);
	if (Math.abs(q) >= 1 || Math.abs(lat) === 90 || Math.abs(dec) === 90) return null;
	const day = Math.acos(q) / rad;
	const h = norm(hour + day) - day;
	return 1 + (h <= day ? (9 * (h + day)) / day : 18 + (9 * (h - day)) / (180 - day));
}
export function sectorAt(
	theta: number,
	eps: number,
	lat: number,
	point: { lon: number; lat: number },
	method: number
) {
	if (method !== 0 && method !== 1) throw RangeError('Expected geometric sector method 0 or 1');
	const [ra, dec] = rotateSky([point.lon, method === 1 ? 0 : point.lat, 1], -eps);
	return semiArcSector(theta - ra, dec, lat);
}
// In Pullen SR the short and long quadrants are proportional to
// (r,1,r) and (r^3,r^4,r^3). Solve for the reciprocal ratio on [0,1].
function shortRatio(q: number) {
	let a = 0,
		b = 1;
	for (let i = 0; i < 50; i++) {
		const x = (a + b) / 2;
		if ((180 - q) * x ** 3 * (x + 2) < q * (1 + 2 * x)) a = x;
		else b = x;
	}
	return (a + b) / 2;
}
export function precisionHouses(
	theta: number,
	lat: number,
	system: string,
	eps: number,
	shift: number,
	solarDeclination?: number
) {
	if (extraSystems.includes(system)) {
		const h = housesAt(theta, lat, 'porphyry', eps, shift);
		const cusps = extraCusps(system, theta, lat, eps, norm(h.asc + shift), norm(h.mc + shift), solarDeclination);
		if (!cusps) return h;
		return { ...h, systemUsed: system, cusps: cusps.map((x) => norm(x - shift)) };
	}
	if (!['carter', 'pullen-sd', 'pullen-sr'].includes(system)) return housesAt(theta, lat, system, eps, shift);
	const h = housesAt(theta, lat, 'porphyry', eps, shift);
	h.systemUsed = system;
	if (system === 'carter') {
		const ce = Math.cos(eps * rad),
			asc = (h.asc + shift) * rad;
		const a = Math.atan2(Math.sin(asc) * ce, Math.cos(asc));
		h.cusps = h.cusps.map((_, i) => {
			const x = a + (i * Math.PI) / 6;
			return norm(Math.atan2(Math.sin(x), ce * Math.cos(x)) / rad - shift);
		});
		return h;
	}
	const span = norm(h.asc - h.mc);
	const ratio = system === 'pullen-sr' ? shortRatio(Math.min(span, 180 - span)) : 0;
	for (const start of [0, 3, 6, 9]) {
		const a = h.cusps[start],
			b = h.cusps[(start + 3) % 12],
			q = norm(b - a);
		const width =
			system === 'pullen-sd'
				? Math.min(q / 2, 30 + (q - 90) / 4)
				: q <= 90
					? q / (2 + ratio)
					: (q * ratio) / (1 + 2 * ratio);
		h.cusps[start + 1] = norm(a + width);
		h.cusps[start + 2] = norm(b - width);
	}
	return h;
}
// Local smooth-limb events. The supplied epoch is near geocentric
// conjunction. Minimize each limb gap separately to resolve grazing cases.
export function localOverlap(
	at: (t: number, id: number, site: Site) => Disc,
	seed: number,
	site: Site,
	target = 0
) {
	if (
		!Number.isFinite(seed) ||
		seed < 2415021 ||
		seed >= 2488434 ||
		!Number.isInteger(target) ||
		target === 1 ||
		target < 0 ||
		target > 9
	)
		throw RangeError('Invalid conjunction');
	const cache = new Map<
		number,
		{
			jdUT: number;
			separation: number;
			altitude: number;
			aboveHorizon: boolean;
			outer: number;
			inner: number;
			larger: boolean;
		}
	>();
	function sample(t: number) {
		if (cache.has(t)) return cache.get(t)!;
		const a = at(t, 1, site),
			b = at(t, target, site);
		const u = a.dec * rad,
			v = b.dec * rad,
			d = (a.ra - b.ra) * rad;
		const separation =
			Math.atan2(
				Math.hypot(Math.cos(u) * Math.sin(d), Math.sin(u) * Math.cos(v) - Math.cos(u) * Math.sin(v) * Math.cos(d)),
				Math.sin(u) * Math.sin(v) + Math.cos(u) * Math.cos(v) * Math.cos(d)
			) / rad;
		const p = {
			jdUT: t,
			separation,
			altitude: b.altitude,
			aboveHorizon: b.altitude + b.semidiameter > 0,
			outer: separation - a.semidiameter - b.semidiameter,
			inner: separation - Math.abs(a.semidiameter - b.semidiameter),
			larger: a.semidiameter > b.semidiameter
		};
		cache.set(t, p);
		return p;
	}
	const left = seed - 0.4,
		right = seed + 0.4;
	function contacts(key: 'inner' | 'outer') {
		const gap = (t: number) => sample(t)[key];
		const pivot = minimum(gap, left, right);
		if (gap(pivot) > 0) return null;
		function root(a: number, b: number) {
			if (gap(a) < 0) throw RangeError('Supply an epoch closer to conjunction');
			for (let i = 0; i < 32 && Math.abs(a - b) > 1e-9; i++) {
				const mid = (a + b) / 2;
				if (gap(mid) > 0) a = mid;
				else b = mid;
			}
			return sample((a + b) / 2);
		}
		return [root(left, pivot), root(right, pivot)];
	}
	const outer = contacts('outer');
	if (!outer) return null;
	const inner = contacts('inner');
	const peak = sample(minimum((t) => sample(t).separation, outer[0].jdUT, outer[1].jdUT));
	return {
		kind: !inner ? 'partial' : peak.larger ? 'total' : 'annular',
		peak,
		c1: outer[0],
		c2: inner?.[0] ?? null,
		c3: inner?.[1] ?? null,
		c4: outer[1]
	} as const;
}

// Published house codes, including the two equal-house aliases.
export const houseCodes = Object.freeze({
	A: 'equal',
	B: 'alcabitius',
	C: 'campanus',
	D: 'equal-mc',
	E: 'equal',
	F: 'carter',
	G: 'gauquelin',
	H: 'azimuthal',
	I: 'sunshine',
	i: 'sunshine-makransky',
	K: 'koch',
	L: 'pullen-sd',
	M: 'morinus',
	N: 'aries',
	O: 'porphyry',
	P: 'placidus',
	Q: 'pullen-sr',
	R: 'regiomontanus',
	S: 'sripati',
	T: 'topocentric',
	U: 'krusinski',
	V: 'vehlow',
	W: 'whole-sign',
	X: 'meridian',
	Y: 'apc'
} as const);
const labels: Record<string, string> = {
	azimuthal: 'Azimuthal',
	krusinski: 'Krusinski',
	apc: 'APC',
	sunshine: 'Sunshine',
	'sunshine-makransky': 'Sunshine (Makransky)',
	gauquelin: 'Gauquelin',
	placidus: 'Placidus',
	'whole-sign': 'Whole Sign',
	koch: 'Koch',
	equal: 'Equal',
	porphyry: 'Porphyry',
	regiomontanus: 'Regiomontanus',
	campanus: 'Campanus',
	aries: 'Equal from 0° Aries',
	vehlow: 'Vehlow',
	'equal-mc': 'Equal from Midheaven',
	meridian: 'Meridian',
	morinus: 'Morinus',
	sripati: 'Sripati',
	alcabitius: 'Alcabitius',
	topocentric: 'Topocentric',
	carter: 'Carter',
	'pullen-sd': 'Pullen (Sinusoidal Delta)',
	'pullen-sr': 'Pullen (Sinusoidal Ratio)'
};
export function houseName(system: string) {
	if (typeof system !== 'string' || !Object.hasOwn(labels, system)) throw RangeError('Unknown house system');
	return labels[system];
}
export function housesARMC(
	armc: number,
	lat: number,
	obliquity: number,
	system = 'placidus',
	shift = 0,
	solarDeclination?: number
) {
	if (!Number.isFinite(armc) || !Number.isFinite(obliquity) || obliquity < 0 || obliquity >= 90)
		throw RangeError('Invalid house input');
	return precisionHouses(norm(armc), lat, system, obliquity, shift, solarDeclination);
}
