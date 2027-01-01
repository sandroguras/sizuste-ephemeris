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
function orbitTable() {
	orbit ??= makeHeliocentric(metadata('series'), metadata('orbits'), read('orbits.bin'));
	return orbit;
}
export function heliocentricTT(jdTT, id) {
	return orbitTable()(jdTT, id);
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
export { rotateSky, toHorizon, fromHorizon, atmosphere } from './sky.mjs';
export const equationOfTime = optionalMethod('equationOfTime');
export const siderealTimeUT = optionalMethod('siderealTimeUT');
export const meanToApparent = optionalMethod('meanToApparent');
export const apparentToMean = optionalMethod('apparentToMean');
import { nextLongitude, nextNode, phenomena } from './events.mjs';
export function nextLongitudeTT(start, id, target) {
	if (id !== 0 && id !== 1) throw RangeError('Expected Sun or Moon');
	return nextLongitude((t) => positionTT(t, id), start, target, id === 0 ? 365.25 : 27.32);
}
export const nextMoonNodeTT = (t) => nextNode(positionTT, t);
export const phenomenaTT = (t, id) => phenomena(positionTT, t, id);
const periods = { 2: 88, 3: 225, 4: 687, 5: 4333, 6: 10759, 7: 30687, 8: 60190, 9: 90560, 14: 365.25 };
export function heliocentricCrossingTT(start, id, target, direction = 1) {
	if (!Number.isInteger(id) || !Object.hasOwn(periods, id)) throw RangeError('Invalid orbit');
	return nextLongitude(
		(t) => {
			const {
				position: [x, y],
				velocity: [dx, dy]
			} = heliocentricTT(t, id);
			return {
				lon: ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360,
				speed: (((x * dy - y * dx) / (x * x + y * y)) * 180) / Math.PI
			};
		},
		start,
		target,
		periods[id],
		direction
	);
}
import { nextLunarApsis } from './events.mjs';
export const nextLunarApsisTT = (t) => nextLunarApsis(positionTT, t);

import { localOverlap } from './geometry.mjs';
export { semiArcSector } from './geometry.mjs';
export const gauquelinUT = optionalMethod('gauquelinUT');
import { solarDirections } from './limbs.mjs';
let solar;
export function localEclipseUT(seed, site, target = 0) {
	if (target !== 0) return localOverlap(horizontalPosition, seed, site, target);
	solar ??= createObserver(
		(jd, lon) => ({ tt: julianTT(jd), sidereal: siderealTimeUT(jd, lon) }),
		solarDirections(read('limbs.bin'), positionTT)
	).horizontalPosition;
	return localOverlap(solar, seed, site);
}
import { elementsFromFixed } from './elements.mjs';
export function orbitalElementsTT(t, id, options) {
	if (t >= 2488434.5) throw RangeError('Unsupported orbit');
	const { position, velocity } = orbitTable().fixed(t, id);
	return elementsFromFixed(position, velocity, id, options);
}
import { visualMagnitude } from './photometry.mjs';
export const magnitudeTT = (t, id) => visualMagnitude(positionTT, t, id);
import { heliacalSearch } from './twilight.mjs';
import { toHorizon } from './sky.mjs';
export function heliacalUT(start, key, site, event, options) {
	const row = resolveStar(key);
	return heliacalSearch(
		{
			sun: (t) => positionTT(julianTT(t), 0, true),
			star: (t) => fixedStarTT(julianTT(t), row),
			gast: siderealTimeUT
		},
		start,
		site,
		event,
		options
	);
}
export function localStarOccultationUT(seed, site, key) {
	const row = resolveStar(key);
	const at = (jd, id, where) => {
		if (id === 1) return horizontalPosition(jd, id, where);
		const { ra, dec } = fixedStarTT(julianTT(jd), row);
		const altitude = toHorizon(ra, dec, siderealTimeUT(jd, where.lon), where.lat)[1];
		return { ra, dec, altitude, semidiameter: 0 };
	};
	const event = localOverlap(at, seed, site);
	return event ? { disappearance: event.c1, closest: event.peak, reappearance: event.c4 } : null;
}

import { lunarContacts } from './eclipses.mjs';
let lunarState;
export function lunarContactsTT(seed) {
	lunarState ??= solarDirections(read('lunar.bin'), positionTT);
	return lunarContacts(lunarState, seed);
}
function universalTime(tt) {
	let jd = tt;
	for (let i = 0; i < 4; i++) jd += tt - julianTT(jd);
	return jd;
}
export function localLunarEclipseUT(seed, site) {
	if (!Number.isFinite(seed)) throw RangeError('Invalid lunar eclipse seed');
	const event = lunarContactsTT(julianTT(seed));
	if (!event) return null;
	const observer = createObserver((jd, lon) => ({ tt: julianTT(jd), sidereal: siderealTimeUT(jd, lon) }), lunarState);
	const contacts = Object.entries(event.times)
		.sort((a, b) => a[1] - b[1])
		.map(([phase, jdTT]) => {
			const jdUT = universalTime(jdTT);
			const { altitude, azimuth, semidiameter } = observer.horizontalPosition(jdUT, 1, site);
			return { phase, jdTT, jdUT, altitude, azimuth, visible: altitude + semidiameter + 34 / 60 >= 0 };
		});
	const crossings = observer
		.horizonEvents(contacts[0].jdUT, contacts.at(-1).jdUT, 1, site)
		.filter((e) => e.type === 'rise' || e.type === 'set');
	return { type: event.type, contacts, crossings, visible: contacts.some((c) => c.visible) || crossings.length > 0 };
}
