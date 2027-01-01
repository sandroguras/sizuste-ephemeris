// SPDX-License-Identifier: GPL-3.0-only
import { stationFit } from './scripts/ephemeris-lab/station-fit.mjs';
import { readFileSync } from 'node:fs';
import { initEphemeris, skyFrame } from './data/standalone.mjs';
import { makeMotion, makeHeliocentric, toTT } from './scripts/ephemeris-lab/longitude.mjs';

export { skyFrame, buildChart, buildVedicChart, bodyPosition, houseData } from './data/standalone.mjs';
export { illumination } from './scripts/ephemeris-lab/longitude.mjs';
export { findStations } from './scripts/ephemeris-lab/stations.mjs';

const read = (file) => readFileSync(new URL('./data/' + file, import.meta.url));
const metadata = (file) => JSON.parse(read(file + '.json'));
const natal = metadata('natal');
initEphemeris(natal, read('natal.bin'));

export const bodies = Object.freeze(natal.names.slice(0, 10));
export const julianTT = (jdUT) => toTT(natal, jdUT);

// Keep the larger state and orbit tables off the natal chart path.
let state, orbit;
export function positionTT(jdTT, id, equatorial = false) {
	state ??= makeMotion(metadata('series'), read('series.bin'), stationFit(read('stations.bin')));
	return state(jdTT, id, equatorial);
}
export function heliocentricTT(jdTT, id) {
	orbit ??= makeHeliocentric(metadata('series'), metadata('orbits'), read('orbits.bin'));
	return orbit(jdTT, id);
}

import { createObserver } from './observer.mjs';
export const { horizontalPosition, horizonEvents } = createObserver(skyFrame, positionTT);

import { searchEclipses } from './eclipses.mjs';
export function findEclipses(startTT, endTT, kind) {
	return searchEclipses(positionTT, startTT, endTT, kind);
}
import { searchConjunctions, searchOccultations, searchMutualOccultations } from './events.mjs';
export function findConjunctions(a, b, startTT, endTT) {
	return searchConjunctions(positionTT, a, b, startTT, endTT);
}
export function findOccultations(id, startTT, endTT) {
	return searchOccultations(positionTT, id, startTT, endTT);
}
export function findMutualOccultations(a, b, startTT, endTT) {
	return searchMutualOccultations(positionTT, a, b, startTT, endTT);
}

import { asteroidModel, asteroids, stellarModel, propagateStar } from './stellar.mjs';
import { searchStarOccultations } from './events.mjs';
export { asteroids, propagateStar };
const minor = new Map();
export function asteroidTT(t, id) {
	if (!Number.isInteger(id) || !Object.hasOwn(asteroids, id)) throw RangeError('Unsupported asteroid number');
	if (!minor.has(id)) minor.set(id, asteroidModel(id, read('minor-' + id + '.bin')));
	return minor.get(id)(t);
}
let catalog, apparent;
const byName = new Map();
export function starCatalog() {
	if (!catalog)
		catalog = Object.freeze(
			Object.fromEntries(Object.entries(metadata('stars')).map(([k, v]) => [k, Object.freeze(v)]))
		);
	return catalog;
}
function resolveStar(key) {
	if (typeof key === 'object' && key !== null) return key;
	if (typeof key !== 'string') throw RangeError('Unknown star');
	const rows = starCatalog();
	if (Object.hasOwn(rows, key)) return rows[key];
	if (!byName.size)
		for (const row of Object.values(rows)) {
			const name = row.name.toLowerCase();
			byName.set(name, byName.has(name) ? null : row);
		}
	const found = byName.get(key.toLowerCase());
	if (!found) throw RangeError('Unknown or ambiguous star');
	return found;
}
export function fixedStarTT(t, key) {
	apparent ??= stellarModel(read('stellar.bin'));
	return apparent(t, resolveStar(key));
}
export function findStarOccultations(key, start, end) {
	const row = resolveStar(key);
	apparent ??= stellarModel(read('stellar.bin'));
	return searchStarOccultations(positionTT, (t) => apparent(t, row, true), start, end);
}

import { createSidereal } from './sidereal.mjs';
export { ayanamshas } from './sidereal.mjs';
let indic;
const optionalMethod =
	(name) =>
	(...args) => {
		indic ??= createSidereal(read('orientation.bin'), { positionTT, julianTT, fixedStarTT, horizonEvents });
		return indic[name](...args);
	};
export const housesUT = optionalMethod('housesUT');
export const ayanamshaTT = optionalMethod('ayanamshaTT');
export const siderealPositionTT = optionalMethod('siderealPositionTT');
export const panchangaTT = optionalMethod('panchangaTT');
export const panchangaDay = optionalMethod('panchangaDay');
export const panchangaTransitions = optionalMethod('panchangaTransitions');
