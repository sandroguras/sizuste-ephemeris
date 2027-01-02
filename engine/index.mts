import type { MotionState, EquatorialMotionState, SeriesMetadata } from './scripts/ephemeris-lab/longitude.mjs';
import type { FixedOrbitFunction, FixedOrbitMetadata } from './orbit-frame.mjs';
import type { NatalData } from './scripts/ephemeris-lab/natal/engine.mjs';
export type { Site, Star, MassOptions, TwilightOptions } from './contracts.mjs';
import type { CatalogRow, Site, Star, MassOptions, TwilightOptions } from './contracts.mjs';
// SPDX-License-Identifier: GPL-3.0-only
import { stationFit } from './scripts/ephemeris-lab/station-fit.mjs';
import { readTable as read } from './packs.mjs';
import { initEphemeris, skyFrame, buildChart } from './data/standalone.mjs';
import { makeMotion, makeHeliocentric, toTT } from './scripts/ephemeris-lab/longitude.mjs';

export { skyFrame, buildChart, buildVedicChart, bodyPosition, houseData } from './data/standalone.mjs';
export { illumination } from './scripts/ephemeris-lab/longitude.mjs';
export { findStations } from './scripts/ephemeris-lab/stations.mjs';

type Tables = {
	natal: NatalData;
	series: SeriesMetadata;
	orbits: FixedOrbitMetadata;
	stars: Record<string, CatalogRow>;
};
const metadata = <K extends keyof Tables>(file: K): Tables[K] => JSON.parse(read(file + '.json').toString());
const natal = metadata('natal');
initEphemeris(natal, read('natal.bin'));

export const bodies = Object.freeze(natal.names.slice(0, 10));
export const julianTT = (jdUT: number) => toTT(natal, jdUT);

// Keep the larger state and orbit tables off the natal chart path.
let state: ReturnType<typeof makeMotion>, orbit: FixedOrbitFunction;
export function positionTT(jdTT: number, id: number, equatorial?: false): MotionState;
export function positionTT(jdTT: number, id: number, equatorial: true): EquatorialMotionState;
export function positionTT(jdTT: number, id: number, equatorial: boolean): MotionState | EquatorialMotionState;
export function positionTT(jdTT: number, id: number, equatorial = false) {
	state ??= makeMotion(metadata('series'), read('series.bin'), stationFit(read('stations.bin')));
	return state(jdTT, id, equatorial);
}
function orbitTable() {
	orbit ??= makeHeliocentric(natal, metadata('orbits'), read('orbits.bin'));
	return orbit;
}
export function heliocentricTT(jdTT: number, id: number) {
	return orbitTable()(jdTT, id);
}

import { createObserver } from './observer.mjs';
export const { horizontalPosition, horizonEvents } = createObserver(skyFrame, positionTT);

import { searchEclipses } from './eclipses.mjs';
export function findEclipses(startTT: number, endTT: number, kind?: 'solar' | 'lunar' | 'both') {
	return searchEclipses(positionTT, startTT, endTT, kind);
}
import { searchConjunctions, searchOccultations, searchMutualOccultations } from './events.mjs';
export function findConjunctions(a: number, b: number, startTT: number, endTT: number) {
	return searchConjunctions(positionTT, a, b, startTT, endTT);
}
export function findOccultations(id: number, startTT: number, endTT: number) {
	return searchOccultations(positionTT, id, startTT, endTT);
}
export function findMutualOccultations(a: number, b: number, startTT: number, endTT: number) {
	return searchMutualOccultations(positionTT, a, b, startTT, endTT);
}

export * from './coordinates.mjs';
export { historicalTT, type HistoricalTT } from './historical-time.mjs';
// The house factories of chronology.mjs stay out: historicalHousesUT and futureHousesUT read the tables.
export {
	astronomicalYear,
	calendarFromJD,
	calendarToJD,
	convertCalendar,
	eraYear,
	historicalDeltaT,
	historicalDeltaTFromTT,
	historicalInstant,
	houseUncertainty,
	tdbMinusTT,
	tdbToTT,
	ttToTDB,
	ttToUT1,
	ut1ToTT,
	type AngleRange,
	type Calendar,
	type CalendarDate,
	type CalendarMoment,
	type DeltaTEstimate,
	type DeltaTModel,
	type DeltaTOptions,
	type Era,
	type HistoricalDeltaT,
	type HistoricalInstant,
	type HouseAngles,
	type HousesAt,
	type HouseUncertainty,
	type HouseUncertaintyInput
} from './chronology.mjs';
import { createFutureHouses } from './future-houses.mjs';
import { createSolarWindow } from './solar-window.mjs';
import { createHistory, createFuture, createDaily, createExtendedMinor } from './history.mjs';
import { createHistoricalHouses } from './historical-houses.mjs';
import { extendedStations } from './extended-stations.mjs';
export type { ExtendedStation } from './extended-stations.mjs';
let futureModel: ReturnType<typeof createFuture> | undefined;
let oldHouses: ReturnType<typeof createHistoricalHouses> | undefined;
export function historicalHousesUT(...args: Parameters<ReturnType<typeof createHistoricalHouses>>) {
	return (oldHouses ??= createHistoricalHouses(read('orientation29.bin')))(...args);
}
export function futureLongitudeTT(jdTT: number, id: number) {
	return (futureModel ??= createFuture(read('future29.bin')))(jdTT, id);
}
let dailyPast: ReturnType<typeof createDaily> | undefined;
let dailyFuture: ReturnType<typeof createDaily> | undefined;
export function dailyLongitudeTT(jdTT: number, id: number) {
	if (jdTT >= 2378527.5 && jdTT < 2415020.5)
		return (dailyPast ??= createDaily(read('past-daily29.bin'), 'past'))(jdTT, id);
	if (jdTT >= 2488434.5 && jdTT < 2524228.5)
		return (dailyFuture ??= createDaily(read('future-daily29.bin'), 'future'))(jdTT, id);
	throw RangeError('Unsupported daily date');
}
export function historicalStationsTT(id: number, startTT: number, endTT: number) {
	if (startTT < 2378527.5 || endTT > 2415020.5) throw RangeError('Unsupported history interval');
	return extendedStations(dailyLongitudeTT, id, startTT, endTT);
}
export function futureStationsTT(id: number, startTT: number, endTT: number) {
	if (startTT < 2488434.5 || endTT > 2524228.5) throw RangeError('Unsupported future interval');
	return extendedStations(dailyLongitudeTT, id, startTT, endTT);
}
let futureHouses: ReturnType<typeof createFutureHouses> | undefined;
export function futureHousesUT(...args: Parameters<ReturnType<typeof createFutureHouses>>) {
	return (futureHouses ??= createFutureHouses(read('rotation30.bin')))(...args);
}
let minorPast: ReturnType<typeof createExtendedMinor> | undefined;
let minorFuture: ReturnType<typeof createExtendedMinor> | undefined;
export function extendedMinorTT(jdTT: number, id: number) {
	if (jdTT >= 2378527.5 && jdTT < 2415020.5)
		return (minorPast ??= createExtendedMinor(read('past-minor30.bin'), 'past'))(jdTT, id);
	if (jdTT >= 2488434.5 && jdTT < 2524228.5)
		return (minorFuture ??= createExtendedMinor(read('future-minor30.bin'), 'future'))(jdTT, id);
	throw RangeError('Unsupported extended minor date');
}
let preciseModel: ReturnType<typeof createSolarWindow> | undefined;
export function preciseLongitudeTT(jdTT: number, id: number) {
	return (preciseModel ??= createSolarWindow(read('windows30.bin'), dailyLongitudeTT))(jdTT, id);
}
import { createEarlyHouses, createEarlyLongitudes, createEarlyNodes } from './early53.mjs';
let earlyModel: ReturnType<typeof createSolarWindow> | undefined;
let earlyNodes: ReturnType<typeof createEarlyNodes> | undefined;
let earlyHouses: ReturnType<typeof createEarlyHouses> | undefined;
/** Sun (0) to Pluto (9) for 1600-01-01 to 1800-02-01, refined near the Sun. */
export function earlyLongitudeTT(jdTT: number, id: number) {
	return (earlyModel ??= createSolarWindow(
		read('early-windows53.bin'),
		createEarlyLongitudes(read('early-longitude53.bin'))
	))(jdTT, id);
}
export function earlyNodeTT(jdTT: number, kind: 'true' | 'mean' = 'true') {
	return (earlyNodes ??= createEarlyNodes(read('early-nodes53.bin')))(jdTT, kind);
}
export function earlyHousesUT(...args: Parameters<ReturnType<typeof createEarlyHouses>>) {
	return (earlyHouses ??= createEarlyHouses(read('early-rotation53.bin')))(...args);
}
export function earlyStationsTT(id: number, startTT: number, endTT: number) {
	if (startTT < 2305447.5 || endTT > 2378527.5) throw RangeError('Unsupported early interval');
	return extendedStations(earlyLongitudeTT, id, startTT, endTT);
}
let historicalModel: ReturnType<typeof createHistory> | undefined;
/** Optional historical longitude and daily rate. This does not extend positionTT. */
export function historicalLongitudeTT(jdTT: number, id: number) {
	return (historicalModel ??= createHistory(read('history28.bin')))(jdTT, id);
}
import { unpackMinor } from './minor-codec.mjs';
import { packs } from './packs.mjs';
import { asteroidModel, asteroids, stellarModel, propagateStar } from './stellar.mjs';
import { searchStarOccultations } from './events.mjs';
export { asteroids, propagateStar };
const minor = new Map<number, ReturnType<typeof asteroidModel>>();
export function asteroidTT(t: number, id: number) {
	if (!Number.isInteger(id) || !Object.hasOwn(asteroids, id)) throw RangeError('Unsupported asteroid number');
	if (!minor.has(id)) {
		const file = 'minor-' + id + '.bin';
		const bytes = read(file);
		minor.set(
			id,
			asteroidModel(id, packs.minor26.includes(file) && bytes.length !== 36724 * 20 ? unpackMinor(bytes) : bytes)
		);
	}
	return minor.get(id)!(t);
}
let catalog: Readonly<Record<string, Readonly<CatalogRow>>>, apparent: ReturnType<typeof stellarModel>;
import { createLookup } from './catalog.mjs';
let starKey: ReturnType<typeof createLookup>;
export function starCatalog() {
	if (!catalog)
		catalog = Object.freeze(
			Object.fromEntries(
				Object.entries(metadata('stars')).map(([k, v]) => {
					if (v.aliases) Object.freeze(v.aliases);
					return [k, Object.freeze(v)];
				})
			)
		);
	return catalog;
}
/** Resolve a name, HYG/HIP/HD/HR number, Bayer or Flamsteed designation. */
export function lookupStar(query: string): Readonly<{ key: string; row: Readonly<CatalogRow> }> {
	if (typeof query !== 'string') throw RangeError('Unknown star');
	const rows = starCatalog();
	starKey ??= createLookup(rows);
	const key = starKey(query);
	if (key === null) throw RangeError('Unknown or ambiguous star');
	return Object.freeze({ key, row: rows[key] });
}
function resolveStar(key: string): Readonly<CatalogRow>;
function resolveStar(key: Star | string): Star;
function resolveStar(key: Star | string) {
	if (typeof key === 'object' && key !== null) return key;
	return lookupStar(key).row;
}
export function fixedStarTT(t: number, key: Star | string) {
	apparent ??= stellarModel(read('stellar.bin'));
	return apparent(t, resolveStar(key));
}
export function findStarOccultations(key: Star | string, start: number, end: number) {
	const row = resolveStar(key);
	apparent ??= stellarModel(read('stellar.bin'));
	return searchStarOccultations(positionTT, (t) => apparent(t, row, true), start, end);
}

import { createSidereal } from './sidereal.mjs';
export { houseCodes, houseName, housesARMC } from './geometry.mjs';
export const housesWithSpeedUT = (...args: Parameters<Sidereal['housesWithSpeedUT']>) =>
	sidereal().housesWithSpeedUT(...args);
export { ayanamshas, siderealModes, type SiderealOrigin } from './sidereal.mjs';
type Sidereal = ReturnType<typeof createSidereal>;
let indic: Sidereal;
function sidereal() {
	return (indic ??= createSidereal(read('orientation.bin'), { positionTT, julianTT, fixedStarTT, starDirectionTT:fixedStarTT, horizonEvents }));
}
export const housesUT = (...args: Parameters<Sidereal['housesUT']>) => sidereal().housesUT(...args);
export const ayanamshaTT = (...args: Parameters<Sidereal['ayanamshaTT']>) => sidereal().ayanamshaTT(...args);
export const siderealPositionTT = (...args: Parameters<Sidereal['siderealPositionTT']>) =>
	sidereal().siderealPositionTT(...args);
export const panchangaTT = (...args: Parameters<Sidereal['panchangaTT']>) => sidereal().panchangaTT(...args);
export const panchangaDay = (...args: Parameters<Sidereal['panchangaDay']>) => sidereal().panchangaDay(...args);
export const panchangaTransitions = (...args: Parameters<Sidereal['panchangaTransitions']>) =>
	sidereal().panchangaTransitions(...args);
export { rotateSky, toHorizon, fromHorizon, atmosphere } from './sky.mjs';
export const equationOfTime = (...args: Parameters<Sidereal['equationOfTime']>) => sidereal().equationOfTime(...args);
export const siderealTimeUT = (...args: Parameters<Sidereal['siderealTimeUT']>) => sidereal().siderealTimeUT(...args);
export const meanToApparent = (...args: Parameters<Sidereal['meanToApparent']>) => sidereal().meanToApparent(...args);
export const apparentToMean = (...args: Parameters<Sidereal['apparentToMean']>) => sidereal().apparentToMean(...args);
import { nextLongitude, nextNode, phenomena } from './events.mjs';
export function nextLongitudeTT(start: number, id: number, target: number) {
	if (id !== 0 && id !== 1) throw RangeError('Expected Sun or Moon');
	return nextLongitude((t) => positionTT(t, id), start, target, id === 0 ? 365.25 : 27.32);
}
export const nextMoonNodeTT = (t: number) => nextNode(positionTT, t);
export const phenomenaTT = (t: number, id: number) => phenomena(positionTT, t, id);
const periods: Record<number, number> = {
	2: 88,
	3: 225,
	4: 687,
	5: 4333,
	6: 10759,
	7: 30687,
	8: 60190,
	9: 90560,
	14: 365.25
};
export function heliocentricCrossingTT(start: number, id: number, target: number, direction = 1) {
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
export const nextLunarApsisTT = (t: number) => nextLunarApsis(positionTT, t);

import { localOverlap } from './geometry.mjs';
export { semiArcSector } from './geometry.mjs';
export const gauquelinUT = (...args: Parameters<Sidereal['gauquelinUT']>) => sidereal().gauquelinUT(...args);
import { solarDirections } from './limbs.mjs';
let solarState: ReturnType<typeof solarDirections>, solar: ReturnType<typeof createObserver>;
const solarClock = (jd: number, lon: number) => ({ tt: julianTT(jd), sidereal: siderealTimeUT(jd, lon) });
const solarTable = () => (solarState ??= solarDirections(read('limbs.bin'), positionTT));
const solarObserver = () => (solar ??= createObserver(solarClock, solarTable()));
// One interface for stellar and planetary contacts. A null result is a geometric miss.
// Keep contacts below the horizon so callers can distinguish a hidden event.
export function localOccultationUT(seed: number, site: Site, target: number | Star | string) {
	if (typeof target === 'number') {
		if (!Number.isInteger(target) || target < 2 || target > 9) throw RangeError('Expected planet or star');
		return localOverlap(precisionObserver.horizontalPosition, seed, site, target);
	}
	const row = resolveStar(target);
	return localOverlap(
		(jd, id, where) => {
			if (id === 1) return precisionObserver.horizontalPosition(jd, id, where);
			const { ra, dec } = fixedStarTT(julianTT(jd), row);
			const altitude = toHorizon(ra, dec, siderealTimeUT(jd, where.lon), where.lat)[1];
			return { ra, dec, altitude, semidiameter: 0 };
		},
		seed,
		site
	);
}
const precisionObserver = createObserver(
	(jd, lon) => ({ tt: julianTT(jd), sidereal: siderealTimeUT(jd, lon) }),
	positionTT
);
export function localEclipseUT(seed: number, site: Site, target = 0) {
	if (target !== 0) return localOccultationUT(seed, site, target);
	return localOverlap(solarObserver().horizontalPosition, seed, site);
}
import { solarPath, obscuration, type PathOptions } from './path.mjs';
export type { GroundPoint, PathSample, SolarPath, PathOptions } from './path.mjs';
// Seed within six hours of greatest eclipse. Longitudes are east in [-180, 180],
// so split the polyline where neighbouring samples cross the antimeridian.
export function solarPathUT(seedUT: number, stepMinutes = 2, options?: PathOptions) {
	return solarPath(solarTable(), solarClock, seedUT, stepMinutes, options);
}
// Results follow the input order. A null entry is a geometric miss.
export function solarMapUT(seedUT: number, sites: readonly Site[]) {
	const { horizontalPosition, horizonEvents } = solarObserver();
	return sites.map((site) => {
		const event = localEclipseUT(seedUT, site);
		if (!event) return null;
		const { kind, peak, c1, c2, c3, c4 } = event;
		const covered = (t: number) => obscuration(horizontalPosition(t, 1, site), horizontalPosition(t, 0, site));
		const risen = (t: number) => {
			const { altitude, semidiameter } = horizontalPosition(t, 0, site);
			return altitude + semidiameter + 34 / 60 >= 0;
		};
		// Split the event at sunrise and sunset, including brief polar arcs.
		const crossings =
			c4.jdUT > c1.jdUT
				? horizonEvents(c1.jdUT, c4.jdUT, 0, site, { twilight: false })
						.filter((e) => e.type === 'rise' || e.type === 'set')
						.map((e) => e.jd)
				: [];
		const edges = [c1.jdUT, ...crossings, c4.jdUT];
		const visible = edges
			.slice(1)
			.map((end, i) => ({ start: edges[i], end }))
			.filter(({ start, end }) => risen((start + end) / 2));
		const seconds = (a: number, b: number) =>
			visible.reduce((sum, v) => sum + Math.max(0, Math.min(b, v.end) - Math.max(a, v.start)), 0) * 86400;
		// With the peak hidden, the deepest visible phase is at the nearest
		// sunrise or sunset because separation grows away from the peak.
		const best = visible
			.map((v) => Math.max(v.start, Math.min(v.end, peak.jdUT)))
			.sort((a, b) => Math.abs(a - peak.jdUT) - Math.abs(b - peak.jdUT))[0];
		const horizon: 'visible' | 'partial' | 'hidden' = !visible.length
			? 'hidden'
			: visible.length === edges.length - 1
				? 'visible'
				: 'partial';
		return {
			site,
			kind,
			peak: {
				jdUT: peak.jdUT,
				altitude: peak.altitude,
				obscuration: covered(peak.jdUT),
				visible: risen(peak.jdUT)
			},
			maximumVisible: best === undefined ? null : { jdUT: best, obscuration: covered(best) },
			durationSeconds: (c4.jdUT - c1.jdUT) * 86400,
			visibleSeconds: seconds(c1.jdUT, c4.jdUT),
			centralSeconds: c2 && c3 ? (c3.jdUT - c2.jdUT) * 86400 : 0,
			visibleCentralSeconds: c2 && c3 ? seconds(c2.jdUT, c3.jdUT) : 0,
			// Within two arcseconds of a limb tangency the lunar profile can
			// decide whether contact, totality or annularity occurs.
			grazing: Math.min(Math.abs(peak.outer), Math.abs(peak.inner)) < 2 / 3600,
			horizon
		};
	});
}
import { elementsFromFixed } from './elements.mjs';
export function orbitalElementsTT(t: number, id: number, options?: MassOptions) {
	if (t >= 2488434.5) throw RangeError('Unsupported orbit');
	const { position, velocity } = orbitTable().fixed(t, id);
	return elementsFromFixed(position, velocity, id, options);
}
import { visualMagnitude } from './photometry.mjs';
export const magnitudeTT = (t: number, id: number) => visualMagnitude(positionTT, t, id);
import { heliacalSearch } from './twilight.mjs';
import { toHorizon } from './sky.mjs';
export function heliacalUT(
	start: number,
	key: Star | string,
	site: Site,
	event: 'dawn' | 'dusk',
	options?: TwilightOptions
) {
	const row = resolveStar(key);
	return heliacalSearch(
		{
			sun: (t: number) => positionTT(julianTT(t), 0, true),
			star: (t: number) => fixedStarTT(julianTT(t), row),
			gast: siderealTimeUT
		},
		start,
		site,
		event,
		options
	);
}
export function localStarOccultationUT(seed: number, site: Site, key: Star | string) {
	const event = localOccultationUT(seed, site, key);
	return event ? { disappearance: event.c1, closest: event.peak, reappearance: event.c4 } : null;
}

import { lunarContacts } from './eclipses.mjs';
let lunarState: ReturnType<typeof solarDirections>;
export function lunarContactsTT(seed: number) {
	lunarState ??= solarDirections(read('lunar.bin'), positionTT);
	return lunarContacts(lunarState, seed);
}
function universalTime(tt: number) {
	let jd = tt;
	for (let i = 0; i < 4; i++) jd += tt - julianTT(jd);
	return jd;
}
export function localLunarEclipseUT(seed: number, site: Site) {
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
		.horizonEvents(contacts[0].jdUT, contacts.at(-1)!.jdUT, 1, site)
		.filter((e) => e.type === 'rise' || e.type === 'set');
	return { type: event.type, contacts, crossings, visible: contacts.some((c) => c.visible) || crossings.length > 0 };
}

import { timedSector, type TimedMethod } from './observer.mjs';
/** Accepts a body ID, a catalog key, name or designation, or J2000 star data. */
export function timedGauquelinUT(
	jd: number,
	target: number | Star | string,
	site: Site,
	method: TimedMethod = 2,
	refraction?: number
) {
	if (typeof target === 'number') return timedSector(precisionObserver, jd, target, site, method, refraction);
	const row = resolveStar(target);
	const observer = createObserver(solarClock, (tt) => {
		const { ra, dec } = fixedStarTT(tt, row);
		return { ra, dec, distance: Infinity };
	});
	// The ID only selects a disc radius, which point sources do not use.
	return timedSector(observer, jd, 2, site, method, refraction);
}

import { visibilityModel, type VisibilityOptions, type VisibilityTarget } from './visibility.mjs';
export { visibilityLimit, type VisibilityOptions, type VisibilityTarget } from './visibility.mjs';
function observing(target: VisibilityTarget, site: Site, options: VisibilityOptions) {
	const row = typeof target === 'string' ? resolveStar(target) : target;
	if (
		typeof row === 'number'
			? !Number.isInteger(row) || row < 2 || row > 9
			: !row || !('mag' in row) || !Number.isFinite(row.mag)
	)
		throw RangeError('Expected a planet or star with a visual magnitude');
	return visibilityModel(
		site,
		options,
		(t) => positionTT(julianTT(t), 0, true),
		(t) => {
			const tt = julianTT(t);
			if (typeof row === 'number') return { ...positionTT(tt, row, true), mag: magnitudeTT(tt, row) };
			return { ...fixedStarTT(tt, row), mag: Number(row.mag) };
		},
		siderealTimeUT
	);
}
export function visibilityUT(jdUT: number, target: VisibilityTarget, site: Site, options: VisibilityOptions = {}) {
	return observing(target, site, options).sample(jdUT);
}
export function heliacalVisibilityUT(
	start: number,
	target: VisibilityTarget,
	site: Site,
	event: 'dawn' | 'dusk',
	options: VisibilityOptions = {}
) {
	return observing(target, site, options).search(start, event, typeof target === 'object');
}
import { createExtendedNodes } from './extended-nodes.mjs';
export * from './extended-aspects.mjs';
let nodePast: ReturnType<typeof createExtendedNodes> | undefined;
let nodeFuture: ReturnType<typeof createExtendedNodes> | undefined;
export function extendedNodeTT(jdTT: number, kind: 'true' | 'mean' = 'true') {
	if (jdTT >= 2378527.5 && jdTT < 2415020.5)
		return (nodePast ??= createExtendedNodes(read('past-nodes31.bin'), 'past'))(jdTT, kind);
	if (jdTT >= 2488434.5 && jdTT < 2524228.5)
		return (nodeFuture ??= createExtendedNodes(read('future-nodes31.bin'), 'future'))(jdTT, kind);
	throw RangeError('Unsupported extended node date');
}
export {
	extendedChartWithAspectsUT,
	type ExtendedChartOptions,
	extendedChartUT,
	type ExtendedChart,
	type ExtendedChartBody
} from './extended-chart.mjs';
import {
	extendedChart,
	prepareChart,
	standardChart,
	type UnifiedChart,
	type UnifiedChartInput
} from './unified-assembly.mjs';
export {
	chartCoverage,
	chartPeriod,
	UnifiedChartError,
	type ChartCoverage,
	type ChartPeriod,
	type ExtendedHouseSystem,
	type UnifiedChart,
	type UnifiedChartErrorCode,
	type UnifiedChartInput,
	type UnifiedChartSettings,
	type UnifiedHouseSystem
} from './unified-assembly.mjs';
/**
 * One chart call for 1600-01-01 to 2199-01-01, end excluded. Dates from 1900 to 2100 give the
 * result of buildChart. Other dates need `deltaTSeconds` and read their optional tables on demand.
 *
 * @throws UnifiedChartError for invalid input, before any optional table is read.
 */
export function buildUnifiedChart(input: UnifiedChartInput): UnifiedChart {
	const request = prepareChart(input);
	if (request.period === 'standard') return standardChart(request, { buildChart, skyFrame });
	if (request.period === 'early')
		return extendedChart(request, {
			luminary: earlyLongitudeTT,
			planet: earlyLongitudeTT,
			node: earlyNodeTT,
			houses: earlyHousesUT
		});
	const past = request.period === 'historical';
	return extendedChart(request, {
		luminary: past ? historicalLongitudeTT : futureLongitudeTT,
		planet: preciseLongitudeTT,
		minor: extendedMinorTT,
		node: extendedNodeTT,
		houses: past ? historicalHousesUT : futureHousesUT
	});
}

import { createBoundaryReader, createLimbReader } from './limb.mjs';
let limbModel: ReturnType<typeof createLimbReader> | undefined;
/** Optional planet-center solar bending model, with preciseLongitudeTT outside fitted intervals. */
export function limbLongitudeTT(jdTT: number, id: number) {
	return (limbModel ??= createLimbReader(read('limb36.bin'), preciseLongitudeTT))(jdTT, id);
}

let boundaryModel: ReturnType<typeof createBoundaryReader> | undefined;
/** Horizons observer convention. Speed is one-sided at solar-disk switches. */
export function boundaryLongitudeTT(jdTT: number, id: number) {
	return (boundaryModel ??= createBoundaryReader(read('limb36.bin'), read('edge37.bin'), preciseLongitudeTT))(jdTT, id);
}

import { createContactReader38, type Contact38 } from './contacts38.mjs';
export type { Contact38 as SolarContact } from './contacts38.mjs';
let contactReader: ReturnType<typeof createContactReader38> | undefined;
/** Geocentric astrometric solar transits and occultations starting in [startTT, endTT). */
export function solarContactsTT(startTT: number, endTT: number, id?: number, scale = 1): Contact38[] {
	return (contactReader ??= createContactReader38(read('contacts38.bin')))(startTT, endTT, id, scale);
}

import { createLocalReader39, type Site39 } from './local39.mjs';
export type { Site39 as SolarSite } from './local39.mjs';
let localReader39: ReturnType<typeof createLocalReader39> | undefined;
/** WGS84 geometric transit contacts in TT, including contacts below the horizon. */
export function localSolarContactsTT(startTT: number, endTT: number, site: Site39, id?: number): Contact38[] {
	return (localReader39 ??= createLocalReader39(read('local39.bin')))(startTT, endTT, site, id);
}

import { footprint41 } from './footprint41.mjs';
import { radii as occultationRadii } from './events.mjs';
export type { Footprint as OccultationFootprint, FootprintPoint } from './footprint41.mjs';
export interface GlobalOccultationOptions {
	/** Number of outer cone rays, from 12 to 720. */
	samples?: number;
	/** Override TT minus UT1 for geographic projection, in seconds. */
	deltaTSeconds?: number;
}
function projection41({ samples = 72, deltaTSeconds }: GlobalOccultationOptions) {
	if (!Number.isInteger(samples) || samples < 12 || samples > 720)
		throw RangeError('Expected 12 to 720 boundary samples');
	if (deltaTSeconds !== undefined && !Number.isFinite(deltaTSeconds)) throw RangeError('Invalid Delta T');
	return { samples, deltaTSeconds };
}
function project41(t: number, target: number | Star, options: ReturnType<typeof projection41>) {
	if (!(t >= 2415020.5 && t < 2488434.5)) throw RangeError('Unsupported TT date');
	const planet = typeof target === 'number';
	// Match the stellar search's lunar frame, including its small frame rotation.
	if (!planet) apparent ??= stellarModel(read('stellar.bin'));
	const body = planet ? positionTT(t, target, true) : { ...apparent(t, target, true), distance: 1e15 };
	const { samples, deltaTSeconds } = options;
	let ut = t - (deltaTSeconds ?? 0) / 86400;
	if (deltaTSeconds === undefined) for (let i = 0; i < 3; i++) ut += t - julianTT(Math.max(2415020.5, ut));
	if (!(ut >= 2415020.5 && ut < 2488434.5)) throw RangeError('Unsupported UT date');
	const gast = sidereal().greenwichAt(ut, t);
	return footprint41(positionTT(t, 1, true), body, planet ? occultationRadii[target] : 0, gast, samples);
}
function occulted41(target: number | Star | string) {
	if (typeof target !== 'number') return resolveStar(target);
	if (!Number.isInteger(target) || target < 2 || target > 9) throw RangeError('Expected a planet or star');
	return target;
}
/** Instantaneous geometric footprint, or null where the outer cone misses Earth. */
export function occultationWhereTT(
	t: number,
	target: number | Star | string,
	options: GlobalOccultationOptions = {}
) {
	return project41(t, occulted41(target), projection41(options));
}
/** Search by peak in [startTT,endTT). Includes grazes without an axis intersection. */
export function findGlobalOccultationsTT(
	target: number | Star | string,
	startTT: number,
	endTT: number,
	options: GlobalOccultationOptions = {}
) {
	const cfg = projection41(options),
		body = occulted41(target);
	const events =
		typeof body === 'number' ? findOccultations(body, startTT, endTT) : findStarOccultations(body, startTT, endTT);
	return events.map((event) => {
		const footprint = project41(event.jdTT, body, cfg);
		if (!footprint) throw RangeError('Inconsistent occultation projection');
		return { ...event, footprint };
	});
}

import { relativeState, extrema } from './relative42.mjs';
/** Simultaneous geometric target minus center, fixed J2000 ecliptic, AU and AU/day. */
export function planetCenteredTT(t: number, id: number, center: number) {
	return relativeState(orbitTable().fixed, t, id, center);
}
/** Distances in AU. The two frozen osculating ellipses vary independently in phase. */
export function orbitalDistancesTT(t: number, id: number, center = 0, options: MassOptions = {}) {
	return extrema(orbitTable().fixed, t, id, center, options);
}
