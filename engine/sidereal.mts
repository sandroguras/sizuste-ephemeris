import type { Site, State, Scalar, Star } from './contracts.mjs';
// SPDX-License-Identifier: GPL-3.0-only
import { precisionHouses, sectorAt } from './geometry.mjs';
import { norm } from './scripts/ephemeris-lab/natal/houses.mjs';
import { interpolate } from './stellar.mjs';
import { epochs, galactic, siderealModes } from './origins40.mjs';
export { siderealModes };
const start = 2415020.5,
	end = 2488434.5;
const century = (t: number) => (t - 2451545) / 36525;
// P03 general precession in longitude, degrees.
function precession(t: number) {
	const x = century(t);
	return (x * (5028.796195 + x * (1.1054348 + x * (0.00007964 + x * (-0.000023857 - 0.0000000383 * x))))) / 3600;
}
function meanObliquity(x: number) {
	return (
		(84381.406 + x * (-46.836769 + x * (-0.0001831 + x * (0.0020034 + x * (-0.000000576 - 0.0000000434 * x))))) /
		3600
	);
}
const anchors: Record<string, [number, number, boolean?]> = {
	...epochs,
	lahiri: [2435553.5, 23.25 + 0.658 / 3600, true],
	icrc: [2435553.5, 23.25, true],
	'fagan-bradley': [2433282.42345905, 24 + 2 / 60 + 31.36 / 3600],
	krishnamurti: [2415020.5, 22.363889],
	j2000: [2451545, 0],
	b1950: [2433282.42345905, 0]
};
export type SiderealOrigin =
	string | number | { epochTT: number; offset: number } | { star: string; longitude: number };
const starOrigins: Record<string, [string, number]> = {
	'true-mula': ['Shaula', 240],
	sheoran: ['Asellus Australis', 103.49264221625],
	'true-regulus': ['Regulus', 150],
	'true-antares': ['Antares', 225],
	'true-chitra': ['Spica', 180],
	'true-revati': ['Revati', 359 + 50 / 60],
	'true-pushya': ['Asellus Australis', 106],
	'true-aldebaran': ['Aldebaran', 45]
};
export const ayanamshas = Object.freeze([
	...new Set([
		'lahiri',
		'icrc',
		'fagan-bradley',
		'krishnamurti',
		'j2000',
		'b1950',
		'true-regulus',
		'true-antares',
		'true-chitra',
		'true-revati',
		'true-pushya',
		'true-aldebaran',
		...siderealModes
	])
]);
const names = ['tithi', 'karana', 'nakshatra', 'yoga'];
const karanas = ['Bava', 'Balava', 'Kaulava', 'Taitila', 'Gara', 'Vanija', 'Vishti'];
function phases(s: number, m: number) {
	const d = norm(m - s);
	return [d / 12, d / 6, (norm(m) * 27) / 360, (norm(m + s) * 27) / 360];
}
// Each increasing phase crosses at most one integer in six hours.
// Keep the lower endpoint so adjacent searches share the same boundary.
export function transitions(at: (t: number) => [number, number], a: number, b: number) {
	if (!Number.isFinite(a) || !Number.isFinite(b) || a < start || b >= end || a >= b)
		throw RangeError('Invalid TT interval');
	const out = [];
	let left = phases(...at(a));
	while (a < b) {
		const c = Math.min(b, a + 0.25),
			right = phases(...at(c));
		for (let i = 0; i < 4; i++) {
			const target = Math.ceil(left[i]);

			const period = [30, 60, 27, 27][i];
			let lo = a,
				hi = c,
				x = left[i] - target,
				y = right[i] - target + (right[i] < left[i] ? period : 0);
			if (y <= 0 && x !== 0) continue;
			if (x === 0) hi = a;
			for (let j = 0; j < 36 && hi > lo; j++) {
				let t = j < 5 ? lo - (x * (hi - lo)) / (y - x) : (lo + hi) / 2;
				if (t <= lo || t >= hi) t = (hi + lo) / 2;
				if (t === lo || t === hi) break;
				const v = phases(...at(t))[i];
				const z = v - target + (v < left[i] - 1 ? period : 0);
				if (z < 0) {
					lo = t;
					x = z;
				} else {
					hi = t;
					y = z;
				}
			}
			out.push({ kind: names[i], jdTT: lo, index: (target % period) + 1 });
		}
		a = c;
		left = right;
	}
	return out.sort((u, v) => u.jdTT - v.jdTT);
}
export function createSidereal(
	bytes: Uint8Array,
	{
		positionTT,
		julianTT,
		fixedStarTT,
		starDirectionTT,
		horizonEvents
	}: {
		positionTT: State;
		julianTT: Scalar;
		fixedStarTT: (t: number, key: string) => { lon: number; lat: number };
		starDirectionTT?: (t: number, key: Star) => { lon: number; lat: number };
		horizonEvents: ReturnType<typeof import('./observer.mjs').createObserver>['horizonEvents'];
	}
) {
	if (bytes.byteLength !== 881172) throw RangeError('Invalid orientation table');
	const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	function orientation(t: number) {
		if (!Number.isFinite(t) || t < start - 0.01 || t >= end + 0.01) throw RangeError('Unsupported TT date');
		return interpolate(data, t - 2415012.5, 3).map((x) => x / 3.6e10);
	}
	const offsets = new Map(
		Object.entries(anchors).map(([key, [epoch, value, isTrue]]) => [
			key,
			value - precession(epoch) - (isTrue ? orientation(epoch)[0] : 0)
		])
	);
	function shift(t: number, mode: SiderealOrigin, dpsi: number) {
		if (typeof mode === 'number') {
			if (!Number.isInteger(mode) || mode < 0 || mode >= siderealModes.length)
				throw RangeError('Unknown ayanamsha');
			mode = siderealModes[mode];
		}
		if (mode === 'tropical') return 0;
		if (typeof mode !== 'string') {
			if (!mode || typeof mode !== 'object') throw RangeError('Unknown ayanamsha');
			if ('star' in mode) {
				if ('epochTT' in mode || typeof mode.star !== 'string' || !Number.isFinite(mode.longitude))
					throw RangeError('Invalid stellar anchor');
				return norm(fixedStarTT(t, mode.star).lon - mode.longitude);
			}
			const { epochTT, offset } = mode;
			if (!Number.isFinite(epochTT) || epochTT < start || epochTT >= end || !Number.isFinite(offset))
				throw RangeError('Invalid epoch anchor');
			return norm(offset + precession(t) - precession(epochTT) + dpsi - orientation(epochTT)[0]);
		}
		if (typeof mode === 'string' && Object.hasOwn(starOrigins, mode)) {
			const [star, origin] = starOrigins[mode];
			return norm(fixedStarTT(t, star).lon - origin);
		}
		if (!offsets.has(mode))
			return galactic(
				t,
				mode,
				mode === 'wilhelm' ? meanObliquity(century(t)) + orientation(t)[1] : 0,
				dpsi,
				starDirectionTT ??
					(() => {
						throw RangeError('Galactic Center requires a stellar direction provider');
					})
			);
		return norm(offsets.get(mode)! + precession(t) + dpsi);
	}
	function ayanamshaTT(t: number, mode: SiderealOrigin = 'lahiri') {
		if (t < start || t >= end) throw RangeError('Unsupported TT date');
		return shift(t, mode, orientation(t)[0]);
	}
	function orientationUT(jd: number, lon = 0, epochTT?: number) {
		if (!Number.isFinite(jd) || !Number.isFinite(lon) || Math.abs(lon) > 180)
			throw RangeError('Invalid house input');
		const t = epochTT ?? julianTT(jd),
			x = century(t);
		const [dp, de, eq] = orientation(t);
		const eps = meanObliquity(x) + de;
		const theta = norm(
			360 * (0.779057273264 + (jd % 1) + 0.00273781191135448 * (jd - 2451545)) +
				(0.014506 +
					x * (4612.156534 + x * (1.3915817 + x * (-0.00000044 + x * (-0.000029956 - 0.0000000368 * x))))) /
					3600 +
				eq +
				lon
		);
		return { theta, eps, t, dp };
	}
	function housesUT(jd: number, lat: number, lon: number, system = 'placidus', mode: SiderealOrigin = 'tropical') {
		const { theta, eps, t, dp } = orientationUT(jd, lon);
		const declination =
			system === 'sunshine' || system === 'sunshine-makransky' ? positionTT(t, 0, true).dec : undefined;
		return precisionHouses(theta, lat, system, eps, shift(t, mode, dp), declination);
	}
	function housesWithSpeedUT(
		jd: number,
		lat: number,
		lon: number,
		system = 'placidus',
		mode: SiderealOrigin = 'tropical'
	) {
		// A binary step avoids rounding the interval when adding it to a Julian day.
		const dt = 1 / 65536;
		const now = housesUT(jd, lat, lon, system, mode);
		const before = housesUT(jd - dt, lat, lon, system, mode),
			after = housesUT(jd + dt, lat, lon, system, mode);
		function rate(a: number, b: number, c: number) {
			const left = norm(b - a + 180) - 180,
				right = norm(c - b + 180) - 180;
			if (
				!Number.isFinite(left + right) ||
				Math.max(Math.abs(left), Math.abs(right)) > 1 ||
				Math.abs(left - right) > 0.001
			)
				return null;
			return (left + right) / (2 * dt);
		}
		return {
			...now,
			cuspSpeeds: now.cusps.map((v, i) => rate(before.cusps[i], v, after.cusps[i])),
			ascSpeed: rate(before.asc, now.asc, after.asc),
			mcSpeed: rate(before.mc, now.mc, after.mc),
			vertexSpeed: rate(before.vertex, now.vertex, after.vertex)
		};
	}
	function gauquelinUT(jd: number, body: number | string, site: Site, method = 0) {
		if (!Number.isFinite(site?.lon)) throw RangeError('Invalid sector site');
		const { theta, eps, t } = orientationUT(jd, site.lon);
		const point = typeof body === 'string' ? fixedStarTT(t, body) : positionTT(t, body);
		return sectorAt(theta, eps, site.lat, point, method);
	}
	function equationOfTime(jd: number) {
		const { theta, t } = orientationUT(jd);
		const ra = positionTT(t, 0, true).ra;
		return (norm(theta - ra - 360 * (jd % 1) + 180) - 180) * 240;
	}
	function meanToApparent(local: number, lon: number) {
		if (!Number.isFinite(lon) || Math.abs(lon) > 180) throw RangeError('Invalid longitude');
		return local + equationOfTime(local - lon / 360) / 86400;
	}
	function apparentToMean(local: number, lon: number) {
		let estimate = local;
		for (let i = 0; i < 5; i++) {
			const delta = local - meanToApparent(estimate, lon);
			if (!delta) break;
			estimate += delta;
		}
		return estimate;
	}
	function siderealPositionTT(t: number, id: number, mode: SiderealOrigin = 'lahiri') {
		const p = positionTT(t, id);
		const a = Math.max(start, t - 0.001),
			b = Math.min(end - 1e-9, t + 0.001);
		const rate = (norm(ayanamshaTT(b, mode) - ayanamshaTT(a, mode) + 180) - 180) / (b - a);
		const speed = p.speed - rate;
		return { ...p, lon: norm(p.lon - ayanamshaTT(t, mode)), speed, retrograde: speed < 0 };
	}
	function pair(t: number, mode: SiderealOrigin): [number, number] {
		const l = ayanamshaTT(t, mode);
		return [positionTT(t, 0).lon - l, positionTT(t, 1).lon - l];
	}
	function panchangaTT(t: number, mode: SiderealOrigin = 'lahiri') {
		const [d, k, n, y] = phases(...pair(t, mode));
		const i = Math.floor(k);
		return {
			tithi: Math.floor(d) + 1,
			paksha: d < 15 ? 'Shukla' : 'Krishna',
			karana: i + 1,
			karanaName:
				i === 0 ? 'Kimstughna' : i < 57 ? karanas[(i - 1) % 7] : ['Shakuni', 'Chatushpada', 'Naga'][i - 57],
			nakshatra: Math.floor(n) + 1,
			pada: (Math.floor(n * 4) % 4) + 1,
			yoga: Math.floor(y) + 1
		};
	}
	function panchangaDay(
		localMidnightJD: number,
		utcOffsetHours: number,
		site: Site,
		mode: SiderealOrigin = 'lahiri'
	) {
		if (
			!Number.isFinite(localMidnightJD) ||
			!Number.isInteger(localMidnightJD - 0.5) ||
			!Number.isFinite(utcOffsetHours) ||
			Math.abs(utcOffsetHours) > 14
		)
			throw RangeError('Expected local midnight and UTC offset');
		const a = localMidnightJD - utcOffsetHours / 24;
		const rise = horizonEvents(a, a + 1, 0, site, { twilight: false, refraction: 0, limb: 'center' }).find(
			(e) => e.type === 'rise'
		);
		if (!rise) return null;
		return {
			sunriseUT: rise.jd,
			vara: Math.floor(localMidnightJD + 1.5) % 7,
			...panchangaTT(julianTT(rise.jd), mode)
		};
	}
	return {
		nutationLongitudeTT: (t: number) => orientation(t)[0],
		gauquelinUT,
		equationOfTime,
		meanToApparent,
		apparentToMean,
		greenwichAt: (ut: number, tt: number) => orientationUT(ut, 0, tt).theta,
		siderealTimeUT: (jd: number, lon = 0) => orientationUT(jd, lon).theta,
		housesUT,
		housesWithSpeedUT,
		ayanamshaTT,
		siderealPositionTT,
		panchangaTT,
		panchangaDay,
		panchangaTransitions: (a: number, b: number, mode: SiderealOrigin = 'lahiri') =>
			transitions((t) => pair(t, mode), a, b)
	};
}
