// SPDX-License-Identifier: GPL-3.0-only
// Swiss Ephemeris 2.10.03 (swisseph-wasm 0.1.0) in the three forms that blind54.mjs compares.
// Two WASM instances are used, so the one without satellite files cannot see them.
//
//   stock       swe_calc, planet files only. Jupiter to Pluto are system barycenters.
//   satellites  swe_calc with SEFLG_CENTER_BODY and sepm9599 to sepm9999 from .cache/lab. Planet centers.
//   native      swe_orbit_max_min_true_distance. Distances only, from system barycenters and the
//               Earth-Moon barycenter. It has no option for planet centers.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import Swiss from 'swisseph-wasm';

const SWIEPH = 2,
	HELCTR = 8,
	CENTER_BODY = 1048576;
// EQUATORIAL, SWIEPH, TRUEPOS, J2000, NONUT, SPEED, XYZ, ICRS as in check42.mts, and HELCTR.
const flags = 2048 | SWIEPH | 16 | 32 | 64 | 256 | 4096 | 131072 | HELCTR;
// The satellite files are third-party data and are not in this repository.
const files = {
	'sepm9599.se1': '8564f569c9c8b61ef1ec883342f7ed0a05c13d74fbde5283a52c78fa2c001fa2',
	'sepm9699.se1': '4d770e5b16763f6ff90f0ec23a303c3f0ecf467415d102bdd6ef51cdc76509c1',
	'sepm9799.se1': 'fb49e1f361ac3ba6414fe75ca5da36151c294f4137a67b66485f40ce705b5164',
	'sepm9899.se1': 'e1388f9cfe838a64b77bd4a2df682811297be11d33a11c0aba6d72924fbe7ce0',
	'sepm9999.se1': '86ca943a643f81507f9e85f0e836ae9c344bb6d912e5e2bc5e97fb751e8835cc'
};
// Ask for equatorial ICRS and rotate here, so that J2000 obliquity conventions cannot differ.
const obliquity = ((84381.448 / 3600) * Math.PI) / 180,
	cs = Math.cos(obliquity),
	sn = Math.sin(obliquity);
const rotate = (x, y, z) => [x, cs * y + sn * z, cs * z - sn * y];
export const outer = (id) => id >= 5 && id <= 9;

async function instance(withSatellites) {
	const swiss = new Swiss();
	await swiss.initSwissEph();
	if (withSatellites) {
		const { FS } = swiss.SweModule;
		FS.mkdir('/sweph/sat');
		for (const [name, expected] of Object.entries(files)) {
			const data = readFileSync(new URL('../.cache/lab/' + name, import.meta.url));
			assert.equal(createHash('sha256').update(data).digest('hex'), expected, name + ' differs');
			FS.writeFile('/sweph/sat/' + name, data);
		}
	}
	const raw = (tt, id) => swiss.calc(tt, id, flags | (withSatellites && outer(id) ? CENTER_BODY : 0));
	return {
		swiss,
		raw,
		state(tt, id) {
			const s = raw(tt, id);
			return {
				position: rotate(s.longitude, s.latitude, s.distance),
				velocity: rotate(s.longitudeSpeed, s.latitudeSpeed, s.distanceSpeed)
			};
		}
	};
}

export async function loadSwiss(withSatellites) {
	const stock = await instance(false),
		satellites = withSatellites ? await instance(true) : undefined;
	return {
		version: stock.swiss.version(),
		stock,
		satellites,
		native(tt, id) {
			const r = stock.swiss.orbit_max_min_true_distance(tt, id, SWIEPH);
			assert.ok(r, `Swiss distance failed ${tt} ${id}`);
			return { minimum: r.minDistance, maximum: r.maxDistance };
		},
		/** Run `fn` while checking that no call fell back to Moshier or ignored CENTER_BODY. */
		guarded(fn) {
			const undo = [stock, satellites].filter(Boolean).map(({ swiss }) => {
				const module = swiss.SweModule,
					original = module.ccall;
				module.ccall = function (...args) {
					const result = original.apply(this, args);
					if (args[0] === 'swe_calc') {
						assert.ok(result >= 0 && (result & 7) === SWIEPH, 'Swiss file fallback');
						assert.equal(result & CENTER_BODY, args[3][2] & CENTER_BODY, 'Swiss center flag');
					}
					return result;
				};
				return () => (module.ccall = original);
			});
			try {
				return fn();
			} finally {
				for (const f of undo) f();
			}
		}
	};
}
