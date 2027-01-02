// SPDX-License-Identifier: GPL-3.0-only
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import assert from 'node:assert/strict';
import Swiss from 'swisseph-wasm';
import { solveContact38 } from '../engine/contacts38.mts';
import { localSolarContactsTT } from '../index.mjs';

const { gate } = parseArgs({ options: { gate: { type: 'boolean', default: false } } }).values;
const AU = 149597870.7;
/** Radii in km, indexed by Swiss body number. */
const RADII = [695700, 1737.4, 2439.7, 6051.8, 3389.5, 69911, 58232, 25362, 24622, 1188.3] as const;
// Topocentric Swiss files, J2000, no nutation, no deflection, no aberration, equatorial, ICRS.
const FLAGS = 2 + 32 + 64 + 512 + 1024 + 2048 + 131072 + 32768;

const swiss = new Swiss() as unknown as {
	initSwissEph(): Promise<void>;
	set_topo(lon: number, lat: number, height: number): void;
	SweModule: { ccall: (...args: unknown[]) => number };
	calc(t: number, id: number, flags: number): { longitude: number; latitude: number; distance: number };
};
await swiss.initSwissEph();
const module = swiss.SweModule,
	original = module.ccall;
let verifiedCalls = 0;
module.ccall = function (...args) {
	const flags = original.apply(this, args);
	if (args[0] === 'swe_calc') {
		assert(flags >= 0 && (flags & 7) === 2 && (flags & 32768) !== 0, 'Swiss file fallback');
		verifiedCalls++;
	}
	return flags;
};

const RADIANS = Math.PI / 180;
function position(t: number, id: number) {
	const before = verifiedCalls;
	const { longitude, latitude, distance } = swiss.calc(t, id, FLAGS);
	assert(verifiedCalls > before, 'Swiss flags were not checked');
	assert([longitude, latitude, distance].every(Number.isFinite) && distance > 0, `Invalid Swiss ${id} at ${t}`);
	return { ra: longitude * RADIANS, dec: latitude * RADIANS, radius: Math.asin(RADII[id] / (AU * distance)) };
}
/** Squared separation in solar radii and the planet to Sun ratio of angular radii. */
function swissGeometry(t: number, id: number): readonly [number, number] {
	const sun = position(t, 0),
		planet = position(t, id);
	const haversine =
		Math.sin((planet.dec - sun.dec) / 2) ** 2 +
		Math.cos(sun.dec) * Math.cos(planet.dec) * Math.sin((planet.ra - sun.ra) / 2) ** 2;
	const separation = 2 * Math.asin(Math.min(1, Math.sqrt(haversine)));
	return [(separation / sun.radius) ** 2, planet.radius / sun.radius];
}

type Row = {
	id: number;
	center: number;
	site: { lat: number; lon: number; height: number };
	times: (number | null)[];
};
for (const [name, count] of [
	['local39', 426],
	['horizons39', 46]
] as const) {
	const rows: Row[] = JSON.parse(readFileSync(`tests/fixtures/${name}.json`, 'utf8'));
	assert.equal(rows.length, count);
	const errors: { id: number; lat: number; sizuste: number; swiss: number }[] = [];
	let events = 0,
		partial = 0;
	for (const { id, center, site, times } of rows) {
		assert.equal(times.length, 4);
		swiss.set_topo(site.lon, site.lat, site.height);
		const result = solveContact38(id, center, 'transit', (t) => swissGeometry(t, id));
		const matches = localSolarContactsTT(center - 1, center + 1, site, id);
		assert.equal(matches.length, Number(times[0] !== null));
		if (times[0] !== null) {
			events++;
			if (times[1] === null) partial++;
		}
		for (const [i, key] of (['c1', 'c2', 'c3', 'c4'] as const).entries()) {
			const ref = times[i],
				a = matches[0]?.[key] ?? null,
				b = result?.[key] ?? null;
			if (ref === null) {
				assert.equal(a, null);
				assert.equal(b, null);
				continue;
			}
			assert(a !== null && b !== null && Number.isFinite(ref), 'Missing contact at ' + center);
			errors.push({ id, lat: site.lat, sizuste: Math.abs(a - ref) * 86400, swiss: Math.abs(b - ref) * 86400 });
		}
	}
	function score(sample: typeof errors) {
		function stats(key: 'sizuste' | 'swiss') {
			const a = sample.map((e) => e[key]).sort((a, b) => a - b);
			const n = a.length;
			return { median: (a[(n - 1) >> 1] + a[n >> 1]) / 2, p95: a[Math.ceil(0.95 * n) - 1], max: a[n - 1] };
		}
		const sizuste = stats('sizuste'),
			swiss = stats('swiss');
		if (gate) {
			assert(sizuste.median < swiss.median && sizuste.p95 < swiss.p95 && sizuste.max < swiss.max);
			assert(sizuste.max < 0.01);
		}
		return { contacts: sample.length, sizuste, swiss };
	}
	const report = {
		units: 'seconds',
		windows: rows.length,
		events,
		partial,
		all: score(errors),
		mercury: score(errors.filter((e) => e.id === 2)),
		venus: score(errors.filter((e) => e.id === 3)),
		sites: [...new Set(rows.map((r) => r.site.lat))].map((lat) => ({
			lat,
			...score(errors.filter((e) => e.lat === lat))
		}))
	};
	console.log(report);
	if (!gate) writeFileSync(`benchmarks/${name}.json`, JSON.stringify(report, null, 2) + '\n');
}
