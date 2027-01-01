import type { Site, Direction } from './contracts.mjs';
// SPDX-License-Identifier: GPL-3.0-only
import { toHorizon } from './sky.mjs';
const rad = Math.PI / 180;
// Geometric visibility criterion. For each local mean solar date solve for
// a chosen depression of the geocentric Sun, then check stellar altitude.
export function heliacalSearch(
	{
		sun,
		star,
		gast
	}: { sun: (t: number) => Direction; star: (t: number) => Direction; gast: (t: number, lon?: number) => number },
	start: number,
	site: Site,
	event: 'dawn' | 'dusk',
	{ depression = 10, minAltitude = 3 } = {}
) {
	const { lon, lat } = site;
	if (
		![start, lon, lat, depression, minAltitude].every(Number.isFinite) ||
		Math.abs(lon) > 180 ||
		Math.abs(lat) >= 90 ||
		depression < 0 ||
		depression > 24 ||
		minAltitude < 0 ||
		minAltitude >= 90 ||
		!['dawn', 'dusk'].includes(event) ||
		start < 2415022.5 ||
		start >= 2488060.5
	)
		throw RangeError('Invalid twilight search');
	const morning = event === 'dawn',
		base = Math.floor(start + lon / 360) - lon / 360;
	const sin = Math.sin(lat * rad),
		cos = Math.cos(lat * rad);
	function sample(noon: number) {
		let t = noon + (morning ? -0.25 : 0.25);
		for (let i = 0; i < 6; i++) {
			const { ra, dec } = sun(t);
			const u = (-Math.sin(rad * depression) - sin * Math.sin(rad * dec)) / (cos * Math.cos(rad * dec));
			if (Math.abs(u) >= 1) return null;
			const target = ra + (Math.acos(u) / rad) * (morning ? -1 : 1);
			const delta = (((target - gast(t) - lon + 900) % 360) - 180) / 360.985647;
			t += delta;
			if (Math.abs(delta) < 1e-8) break;
		}
		const m = gast(t) + lon;
		const p = star(t);
		const altitude = toHorizon(p.ra, p.dec, m, lat)[1];
		return { jdUT: t, altitude, meetsThreshold: altitude >= minAltitude };
	}
	let previous = sample(base - 1);
	for (let i = 0; i <= 371; i++) {
		const current = sample(base + i);
		if (
			previous &&
			current &&
			previous.meetsThreshold !== current.meetsThreshold &&
			current.meetsThreshold === morning
		) {
			const best = morning ? current : previous;
			if (best.jdUT >= start && best.jdUT < start + 370) return best;
		}
		previous = current;
	}
	return null;
}
