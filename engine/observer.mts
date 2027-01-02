import type { Site, Equatorial, Equator, Frame, Clock } from './contracts.mjs';
// SPDX-License-Identifier: GPL-3.0-only
// Equatorial angles, azimuth (north through east) and altitude are degrees.
const rad = Math.PI / 180,
	au = 149597870.7;
const norm = (x: number) => ((x % 360) + 360) % 360;
const polarRatio = 1 - 1 / 298.257223563;
// Mean radii in km, with the nominal solar radius.
const radii = [695700, 1737.4, 2439.7, 6051.8, 3389.5, 69911, 58232, 25362, 24622, 1188.3];

function site({ lat, lon, height = 0 }: Site = { lat: NaN, lon: NaN }) {
	if (
		![lat, lon, height].every(Number.isFinite) ||
		Math.abs(lat) > 90 ||
		Math.abs(lon) > 180 ||
		height < -500 ||
		height > 10000
	)
		throw RangeError('Invalid observer coordinates');
	const c = Math.cos(lat * rad),
		s = Math.sin(lat * rad);
	const n = 6378.137 / Math.hypot(c, polarRatio * s);
	return { lon, c, s, rho: (n + height / 1000) * c, z: (n * polarRatio ** 2 + height / 1000) * s };
}

// WGS84 observer in a frame rotating with the local meridian. An infinite
// distance marks a point source without diurnal parallax or a visible disc.
function project(frame: Frame, body: Equatorial, where: ReturnType<typeof site>, id: number) {
	const point = body.distance === Infinity;
	const { c, s } = where,
		rho = point ? 0 : where.rho,
		z = point ? 0 : where.z;
	const angle = (frame.sidereal - body.ra) * rad,
		dec = body.dec * rad;
	const radius = point ? 1 : body.distance * au;
	const x = radius * Math.cos(dec) * Math.cos(angle) - rho;
	const east = -radius * Math.cos(dec) * Math.sin(angle);
	const pole = radius * Math.sin(dec) - z;
	const north = pole * c - x * s,
		up = x * c + pole * s;
	const range = Math.hypot(x, east, pole);
	const hourAngle = Math.atan2(-east, x) / rad;
	return {
		ra: norm(frame.sidereal - hourAngle),
		dec: Math.atan2(pole, Math.hypot(x, east)) / rad,
		distance: point ? Infinity : range / au,
		hourAngle,
		azimuth: Math.hypot(east, north) < range * 1e-14 ? null : norm(Math.atan2(east, north) / rad),
		altitude: Math.atan2(up, Math.hypot(east, north)) / rad,
		semidiameter: point ? 0 : Math.asin(radii[id] / range) / rad
	};
}

export function createObserver(skyFrame: Clock, positionTT: Equator) {
	function evaluator(id: number, observer: Site) {
		if (!Number.isInteger(id) || id < 0 || id >= radii.length) throw RangeError('Invalid body');
		const where = site(observer);
		return (jd: number) => {
			const frame = skyFrame(jd, where.lon);
			return project(frame, positionTT(frame.tt, id, true), where, id);
		};
	}
	function horizontalPosition(jd: number, id: number, observer: Site) {
		return evaluator(id, observer)(jd);
	}
	function horizonEvents(
		start: number,
		end: number,
		id: number,
		observer: Site,
		{ horizon = 0, refraction = 34 / 60, limb = id <= 1 ? 'upper' : 'center', twilight = id === 0 } = {}
	) {
		if (
			![start, end, horizon, refraction].every(Number.isFinite) ||
			end <= start ||
			end - start > 32 ||
			Math.abs(horizon) > 90 ||
			refraction < 0 ||
			refraction > 2 ||
			!['upper', 'center', 'lower'].includes(limb) ||
			typeof twilight !== 'boolean' ||
			(twilight && id !== 0)
		)
			throw RangeError('Invalid horizon search');
		const at = evaluator(id, observer),
			events = [];
		const edge = limb === 'upper' ? 1 : limb === 'lower' ? -1 : 0;
		const tracks: [string, string, (p: ReturnType<typeof project>) => number][] = [
			['rise', 'set', (p) => p.altitude + edge * p.semidiameter + refraction - horizon],
			['transit', 'lowerTransit', (p) => Math.sin(p.hourAngle * rad)]
		];
		if (twilight)
			for (const [name, depth] of [
				['civil', 6],
				['nautical', 12],
				['astronomical', 18]
			] as const)
				tracks.push([name + 'Dawn', name + 'Dusk', (p) => p.altitude + depth]);
		const steps = Math.ceil((end - start) * 96);
		const samples = Array.from({ length: steps + 1 }, (_, i) => {
			const t = i === steps ? end : start + ((end - start) * i) / steps;
			return { t, p: at(t) };
		});
		// Probe slopes just inside the window to catch extrema in the first
		// or last sampling interval, including searches shorter than 15 minutes.
		const inset = Math.min(1 / 86400, (end - start) / 4);
		if (start + inset > start && end - inset < end) {
			samples.splice(1, 0, { t: start + inset, p: at(start + inset) });
			samples.splice(-1, 0, { t: end - inset, p: at(end - inset) });
		}
		for (const [ascending, descending, fn] of tracks) {
			const values = samples.map(({ t, p }) => ({ t, y: fn(p) }));
			// Insert extrema before finding roots so a short polar arc can have
			// two crossings even when adjacent quarter-hour samples share a sign.
			const extra = [];
			for (let i = 1; i < values.length - 1; i++) {
				const [left, middle, right] = [values[i - 1], values[i], values[i + 1]];
				const sign = Math.sign(middle.y - left.y);
				if (!sign || sign * (right.y - middle.y) >= 0 || sign * middle.y > 0) continue;
				let a = left.t,
					b = right.t;
				for (let n = 0; n < 28; n++) {
					const u = a + (b - a) / 3,
						v = b - (b - a) / 3;
					if (sign * fn(at(u)) > sign * fn(at(v))) b = v;
					else a = u;
				}
				const t = (a + b) / 2;
				extra.push({ t, y: fn(at(t)) });
			}
			values.push(...extra);
			values.sort((a, b) => a.t - b.t);
			for (let i = 1; i < values.length; i++) {
				const left = values[i - 1],
					right = values[i];
				if (left.y === right.y || right.y === 0 || left.y * right.y > 0) continue;
				let a = left.t,
					b = right.t;
				if (left.y === 0) b = a;
				for (let j = 0; j < 32 && a < b; j++) {
					const mid = (a + b) / 2;
					if (mid === a || mid === b) break;
					const y = fn(at(mid));
					if (y === 0) {
						a = b = mid;
						break;
					}
					if (y * left.y > 0) a = mid;
					else b = mid;
				}
				// The last representable instant before a crossing belongs to
				// the next window if a caller splits the search at this result.
				const jd = a;
				if (jd >= end) continue;
				const point = at(jd);
				events.push({
					jd,
					type: right.y > left.y ? ascending : descending,
					altitude: point.altitude,
					azimuth: point.azimuth
				});
			}
		}
		return events.sort((a, b) => a.jd - b.jd);
	}
	return { horizontalPosition, horizonEvents };
}

// A rise starts sector 1 and a set starts sector 19. Interpolate in UT
// between consecutive crossings, including arcs across midnight.
export type TimedMethod = 2 | 3 | 4 | 5;
export function timedSector(
	observer: ReturnType<typeof createObserver>,
	jd: number,
	id: number,
	where: Site,
	method: TimedMethod,
	refraction = 34 / 60
) {
	if (
		!Number.isFinite(jd) ||
		jd < 2415021.75 ||
		jd >= 2488433.25 ||
		![2, 3, 4, 5].includes(method) ||
		!Number.isFinite(refraction) ||
		refraction < 0 ||
		refraction > 2
	)
		throw RangeError('Invalid timed sector input');
	const limb = method >= 4 ? 'upper' : 'center';
	const offset = method % 2 ? refraction : 0;
	const center = observer.horizontalPosition(jd, id, where);
	// Reserve a margin for changes in declination, parallax and refraction.
	if (Math.abs(where.lat) + Math.abs(center.dec) > 77) {
		// At high latitudes look for brief polar arcs using the extrema-aware solver.
		// One day covers a sidereal rotation and keeps stars inside their TT table.
		const span = center.distance === Infinity ? 1 : 1.25;
		const events = observer
			.horizonEvents(jd - span, jd + span, id, where, { limb, refraction: offset, twilight: false })
			.filter((e) => e.type === 'rise' || e.type === 'set');
		const before = events.findLast((e) => e.jd <= jd),
			after = events.find((e) => e.jd > jd);
		if (!before || !after || before.type === after.type) return null;
		return (before.type === 'rise' ? 1 : 19) + (18 * (jd - before.jd)) / (after.jd - before.jd);
	}
	function height(t: number) {
		const p = observer.horizontalPosition(t, id, where);
		return p.altitude + offset + (limb === 'upper' ? p.semidiameter : 0);
	}
	const h = center.altitude + offset + (limb === 'upper' ? center.semidiameter : 0);
	if (h === 0) return height(jd + 1 / 86400) > 0 ? 1 : 19;
	function crossing(sign: number) {
		let a = jd,
			fa = h;
		// At low latitudes the daily arcs exceed two hours for the supported bodies.
		for (let i = 1; i <= 15; i++) {
			let b = jd + (sign * i) / 12,
				fb = height(b);
			if (fa * fb <= 0) {
				for (let n = 0; n < 36; n++) {
					const x = n < 7 ? a + ((b - a) * fa) / (fa - fb) : (a + b) / 2;
					const fx = height(x);
					if (Math.abs(fx) < 1e-8 || Math.abs(b - a) < 1e-9) return x;
					if (fx * fa > 0) {
						a = x;
						fa = fx;
					} else {
						b = x;
						fb = fx;
					}
				}
				return (a + b) / 2;
			}
			a = b;
			fa = fb;
		}
		return null;
	}
	const start = crossing(-1),
		end = crossing(1);
	if (start === null || end === null) return null;
	return (h > 0 ? 1 : 19) + (18 * (jd - start)) / (end - start);
}
