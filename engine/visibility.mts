// SPDX-License-Identifier: GPL-3.0-only
import type { Direction, Site, Star } from './contracts.mjs';
import { toHorizon } from './sky.mjs';

export interface VisibilityOptions {
	/** V-band loss in magnitudes per air mass at this site. */
	extinction?: number;
	/** Local moonless zenith in mag/arcsec². */
	nightSky?: number;
	/** Positive values allow fainter sources. */
	observerGain?: number;
	/** Geometric horizon mask in degrees. */
	minAltitude?: number;
}
export type VisibilityTarget = number | string | (Star & { mag: number });
const rad = Math.PI / 180;

function conditions({ extinction = 0.2, nightSky = 21.6, observerGain = 0, minAltitude = 0 }: VisibilityOptions) {
	if (
		![extinction, nightSky, observerGain, minAltitude].every(Number.isFinite) ||
		extinction < 0 ||
		extinction > 2 ||
		nightSky < 10 ||
		nightSky > 23 ||
		Math.abs(observerGain) > 3 ||
		minAltitude < 0 ||
		minAltitude >= 90
	)
		throw RangeError('Invalid observing conditions');
	return { extinction, nightSky, observerGain, minAltitude };
}

// Patat et al., Table 1, V band (5–15 degrees). Blend in flux to
// the caller's night floor by 18 degrees. No daylight extrapolation.
function threshold(altitude: number, depression: number, c: Required<VisibilityOptions>) {
	const x = Math.min(depression, 15) - 5;
	const twilight = 11.84 + x * (1.518 - 0.057 * x);
	const weight = Math.max(0, Math.min(1, (18 - depression) / 3));
	const skyBrightness = -2.5 * Math.log10(10 ** (-0.4 * c.nightSky) + weight * 10 ** (-0.4 * twilight));
	// Kasten–Young relative air mass, using geometric altitude as an approximation.
	const airMass = Math.max(1, 1 / (Math.sin(altitude * rad) + 0.50572 * (altitude + 6.07995) ** -1.6364));
	const loss = c.extinction * (airMass - 1);
	// The SQM naked-eye relation already includes zenith extinction.
	const limitingMagnitude = 7.93 - 5 * Math.log10(1 + 10 ** (4.316 - skyBrightness / 5)) + c.observerGain - loss;
	return { skyBrightness, airMass, loss, limitingMagnitude };
}
export function visibilityLimit(altitude: number, sunAltitude: number, options: VisibilityOptions = {}) {
	if (
		!Number.isFinite(altitude) ||
		altitude < 0 ||
		altitude > 90 ||
		!Number.isFinite(sunAltitude) ||
		sunAltitude > -5 ||
		sunAltitude < -90
	)
		throw RangeError('Expected a target above the horizon and Sun at or below -5 degrees');
	return threshold(altitude, -sunAltitude, conditions(options));
}
export function visibilityModel(
	site: Site,
	options: VisibilityOptions,
	sun: (t: number) => Direction,
	source: (t: number) => Direction & { mag: number },
	gast: (t: number) => number
) {
	const { lat, lon } = site;
	if (![lat, lon].every(Number.isFinite) || Math.abs(lat) >= 90 || Math.abs(lon) > 180)
		throw RangeError('Invalid observer');
	const c = conditions(options);
	function sample(jdUT: number) {
		if (!Number.isFinite(jdUT) || jdUT < 2415020.5 || jdUT >= 2488434.5)
			throw RangeError('Invalid visibility date');
		const m = gast(jdUT) + lon;
		const s = sun(jdUT);
		const sunAltitude = toHorizon(s.ra, s.dec, m, lat)[1];
		const p = source(jdUT);
		const [azimuth, altitude] = toHorizon(p.ra, p.dec, m, lat);
		if (!Number.isFinite(p.mag)) throw RangeError('Invalid magnitude');
		const geometry = { jdUT, sunAltitude, altitude, azimuth, magnitude: p.mag };
		if (altitude < 0 || sunAltitude > -5)
			return { ...geometry, visible: false, limit: null, margin: null, fluxRatio: null };
		const limit = threshold(altitude, -sunAltitude, c);
		const margin = limit.limitingMagnitude - p.mag;
		return {
			...geometry,
			limit,
			margin,
			fluxRatio: 10 ** (0.4 * margin),
			visible: altitude >= c.minAltitude && margin >= 0
		};
	}
	function search(start: number, event: 'dawn' | 'dusk', dense = false) {
		if (!Number.isFinite(start) || start < 2415022.5 || start >= 2488060.5 || !['dawn', 'dusk'].includes(event))
			throw RangeError('Invalid visibility search');
		const morning = event === 'dawn';
		const direction = morning ? -1 : 1;
		const noon = Math.floor(start + lon / 360) - lon / 360;
		const a = Math.sin(lat * rad),
			b = Math.cos(lat * rad);
		function atDepression(day: number, d: number) {
			let t = day + direction * 0.25;
			for (let i = 0; i < 8; i++) {
				const { ra, dec } = sun(t);
				const u = (-Math.sin(d * rad) - a * Math.sin(dec * rad)) / (b * Math.cos(dec * rad));
				if (Math.abs(u) >= 1) return null;
				const dt = (((ra + (direction * Math.acos(u)) / rad - gast(t) - lon + 900) % 360) - 180) / 360.985647;
				t += dt;
				if (Math.abs(dt) < 1e-8) return t;
			}
			return null;
		}
		function best(day: number) {
			let peak: ReturnType<typeof sample> | undefined;
			// A missing twilight breaks the sequence of comparable observing days.
			for (let i = 0; i <= 20; i++) {
				const t = atDepression(day, Math.max(5.0001, 5 + i * 0.5));
				if (t === null) return null;
				const v = sample(t);
				if (v.visible && (!peak || v.margin! > peak.margin!)) peak = v;
			}
			return peak;
		}
		// Between ±45° all 21 twilight angles exist throughout the year.
		// Classify obvious days at one epoch. Screen near-horizon cases with
		// fixed directions and generous altitude/brightness allowances. Always
		// recompute the entire grid at an event, and near the threshold.
		function visibleDay(day: number) {
			if (dense || Math.abs(lat) > 45) {
				const peak = best(day);
				return peak === null ? null : Boolean(peak);
			}
			const t = atDepression(day, 10);
			if (t === null) return null;
			const s = sun(t),
				p = source(t);
			if (!Number.isFinite(p.mag)) throw RangeError('Invalid magnitude');
			const m = gast(t) + lon;
			const alt = toHorizon(p.ra, p.dec, m, lat)[1];
			if (alt >= c.minAltitude && p.mag <= threshold(alt, 10, c).limitingMagnitude) return true;
			if (alt < -15) return false;
			const offset = a * Math.sin(s.dec * rad),
				scale = b * Math.cos(s.dec * rad);
			for (let i = 0; i <= 20; i++) {
				const d = 5 + i * 0.5;
				const hour = (direction * Math.acos((-Math.sin(d * rad) - offset) / scale)) / rad;
				const upper = Math.min(90, toHorizon(p.ra, p.dec, s.ra + hour, lat)[1] + 0.5);
				if (upper >= c.minAltitude && p.mag <= threshold(upper, d, c).limitingMagnitude + 0.5)
					return Boolean(best(day));
			}
			return false;
		}
		let previous = visibleDay(noon - 1);
		for (let i = 0; i <= 371; i++) {
			const current = visibleDay(noon + i);
			if (previous !== null && current !== null && previous !== current && current === morning) {
				const result = best(noon + i + (morning ? 0 : -1));
				if (result && result.jdUT >= start && result.jdUT < start + 370) return result;
			}
			previous = current;
		}
		return null;
	}
	return { sample, search };
}
