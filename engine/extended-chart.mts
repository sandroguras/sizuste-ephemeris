// SPDX-License-Identifier: GPL-3.0-only
// Tropical chart snapshots for 1800-02-01 to 1900-01-01 and 2101-01-01 to 2199-01-01.
// index.mts re-exports this module. The imports are used only inside functions, so the cycle is safe.
import {
	extendedNodeTT,
	extendedMinorTT,
	futureHousesUT,
	futureLongitudeTT,
	historicalHousesUT,
	historicalLongitudeTT,
	preciseLongitudeTT
} from './index.mjs';

export interface ExtendedChartBody {
	name: string;
	/** Tropical ecliptic longitude in degrees [0, 360). */
	lon: number;
	/** Longitude rate in degrees per day. */
	speed: number;
	retrograde: boolean;
	/** House 1 to 12, or null if the cusps do not divide the ecliptic into 12 separate houses. */
	house: number | null;
}

export interface ExtendedChart {
	jdTT: number;
	houses: ReturnType<typeof historicalHousesUT>;
	bodies: ExtendedChartBody[];
}

const past = { start: 2378527.5, end: 2415020.5 };
const future = { start: 2488434.5, end: 2524228.5 };

const planets = ['mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
const minors: readonly (readonly [name: string, id: number])[] = [
	['ceres', 1],
	['pallas', 2],
	['juno', 3],
	['vesta', 4],
	['chiron', 2060]
];

/**
 * Direction of the cusps along the ecliptic: 1, or -1 where Campanus and Regiomontanus
 * run backwards near the poles. Null if they do not go round exactly once.
 */
function cuspDirection(cusps: readonly number[]): 1 | -1 | null {
	let rises = 0;
	let falls = 0;
	cusps.forEach((start, i) => {
		const end = cusps[(i + 1) % 12];
		if (end > start) rises++;
		else if (end < start) falls++;
	});
	// A single turn crosses 0 degrees once.
	if (falls === 1) return 1;
	if (rises === 1) return -1;
	return null;
}

/** A cusp belongs to the house it starts. Direct comparisons keep the boundaries exact. */
function houseAt(lon: number, cusps: readonly number[], direction: 1 | -1 | null): number | null {
	if (direction === null) return null;
	for (let i = 0; i < 12; i++) {
		const start = cusps[i];
		const end = cusps[(i + 1) % 12];
		if (start === end) continue;
		const started = direction === 1 ? lon >= start : lon <= start;
		const before = direction === 1 ? lon < end : lon > end;
		const wraps = direction === 1 ? end < start : end > start;
		if (wraps ? started || before : started && before) return i + 1;
	}
	return null;
}

/**
 * Tropical longitudes, rates and houses of 15 bodies.
 *
 * Takes a UT1 Julian date, Delta T = TT - UT1 in seconds, and geographic latitude and
 * east longitude in degrees. The UT1 and TT dates must both be in
 * [2378527.5, 2415020.5) or both in [2488434.5, 2524228.5).
 * Houses are assigned by ecliptic longitude. `houses.systemUsed` names the system
 * actually used, which can differ from the requested one at polar latitudes.
 *
 * @throws RangeError for an unsupported date, Delta T, site or house system.
 */
export function extendedChartUT(
	jdUT1: number,
	deltaTSeconds: number,
	lat: number,
	lon: number,
	system = 'placidus',
	solarDeclination?: number
): ExtendedChart {
	if (!Number.isFinite(jdUT1)) throw RangeError('Unsupported UT1 date');
	if (!Number.isFinite(deltaTSeconds)) throw RangeError('Invalid deltaTSeconds: expected a finite number');
	const range = [past, future].find(({ start, end }) => jdUT1 >= start && jdUT1 < end);
	if (!range) throw RangeError('Unsupported UT1 date');
	const jdTT = jdUT1 + deltaTSeconds / 86400;
	if (jdTT < range.start || jdTT >= range.end) throw RangeError('Unsupported TT date');

	const housesUT = range === past ? historicalHousesUT : futureHousesUT;
	const luminaryTT = range === past ? historicalLongitudeTT : futureLongitudeTT;
	if (system === 'gauquelin') throw RangeError('Use the house reader for 36 Gauquelin sectors');
	const houses = housesUT(jdUT1, deltaTSeconds, lat, lon, system, solarDeclination);
	const direction = cuspDirection(houses.cusps);
	const body = (name: string, state: { lon: number; speed: number }): ExtendedChartBody => ({
		name,
		lon: state.lon,
		speed: state.speed,
		retrograde: state.speed < 0,
		house: houseAt(state.lon, houses.cusps, direction)
	});

	return {
		jdTT,
		houses,
		bodies: [
			body('sun', luminaryTT(jdTT, 0)),
			body('moon', luminaryTT(jdTT, 1)),
			...planets.map((name, i) => body(name, preciseLongitudeTT(jdTT, i + 2))),
			...minors.map(([name, id]) => body(name, extendedMinorTT(jdTT, id)))
		]
	};
}

import { extendedAspects, type ExtendedAspectOptions } from './extended-aspects.mjs';
export interface ExtendedChartOptions {
	system?: string;
	solarDeclination?: number;
	node?: 'true' | 'mean' | false;
	aspects?: ExtendedAspectOptions;
}
export function extendedChartWithAspectsUT(
	jdUT1: number,
	deltaTSeconds: number,
	lat: number,
	lon: number,
	options: ExtendedChartOptions = {}
) {
	const chart = extendedChartUT(jdUT1, deltaTSeconds, lat, lon, options.system, options.solarDeclination);
	if (options.node !== false) {
		const north = extendedNodeTT(chart.jdTT, options.node);
		const { cusps } = chart.houses;
		const direction = cuspDirection(cusps);
		for (const [name, longitude] of [
			['north-node', north.lon],
			['south-node', (north.lon + 180) % 360]
		] as const) {
			chart.bodies.push({
				name,
				lon: longitude,
				speed: north.speed,
				retrograde: north.speed < 0,
				house: houseAt(longitude, cusps, direction)
			});
		}
	}
	return { ...chart, aspects: extendedAspects(chart.bodies, options.aspects) };
}
