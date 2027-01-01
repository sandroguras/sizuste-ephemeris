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
