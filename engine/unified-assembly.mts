// SPDX-License-Identifier: GPL-3.0-only
// Internal: input checks and chart assembly shared by buildUnifiedChart and createUnifiedChart.
// Aspects, signs and groups come from the standard chart source through data/chart-core.mjs.
import {
	elementOf,
	findAspects,
	modeOf,
	norm360,
	type AdvancedSettings,
	type AsteroidId,
	type BodyId,
	type Chart,
	type ChartInput,
	type ChartSettings,
	type HouseSystem,
	type Point
} from './data/chart-core.mjs';
import { cuspDirection, houseAt } from './house-membership.mjs';
import { systems } from './scripts/ephemeris-lab/natal/houses.mjs';

export type ChartPeriod = 'historical' | 'standard' | 'future';

/** House systems of the extended periods that the standard chart lacks. */
export type ExtendedHouseSystem =
	| 'carter'
	| 'pullen-sd'
	| 'pullen-sr'
	| 'azimuthal'
	| 'krusinski'
	| 'apc'
	| 'sunshine'
	| 'sunshine-makransky';
export type UnifiedHouseSystem = HouseSystem | ExtendedHouseSystem;

export interface UnifiedChartSettings extends Omit<ChartSettings, 'houseSystem'> {
	/** From 1900 to 2100 only a `HouseSystem` is supported. */
	houseSystem: UnifiedHouseSystem;
}

export interface UnifiedChartInput extends Omit<ChartInput, 'settings'> {
	settings: UnifiedChartSettings;
	/**
	 * TT minus UT1 in seconds. Required outside 1900 to 2100, where `jdUT` is UT1.
	 * Rejected from 1900 to 2100, where the built-in clock applies.
	 */
	deltaTSeconds?: number;
	/** Declination of the Sun in degrees. Needed for the two Sunshine house systems only. */
	solarDeclination?: number;
}

export interface UnifiedChart extends Omit<Chart, 'input' | 'houseSystemUsed'> {
	/** A copy of the input. */
	input: UnifiedChartInput;
	houseSystemUsed: UnifiedHouseSystem | null;
	period: ChartPeriod;
	jdTT: number;
	/** The supplied TT minus UT1, or TT minus UT from the built-in clock. */
	deltaTSeconds: number;
	/** Standard bodies that this period cannot supply. */
	unavailable: BodyId[];
}

export type UnifiedChartErrorCode =
	| 'INVALID_INPUT'
	| 'UNSUPPORTED_DATE'
	| 'DELTA_T_REQUIRED'
	| 'DELTA_T_NOT_ALLOWED'
	| 'INVALID_DELTA_T'
	| 'UNSUPPORTED_TT'
	| 'INVALID_SITE'
	| 'UNSUPPORTED_SETTING';

/** Input that cannot give a chart. `code` is stable, the message is not. */
export class UnifiedChartError extends RangeError {
	readonly code: UnifiedChartErrorCode;
	constructor(code: UnifiedChartErrorCode, message: string) {
		super(message);
		this.name = 'UnifiedChartError';
		this.code = code;
	}
}

const periods: readonly (readonly [period: ChartPeriod, start: number, end: number])[] = [
	['historical', 2378527.5, 2415020.5],
	['standard', 2415020.5, 2488434.5],
	['future', 2488434.5, 2524228.5]
];
const extraSystems: readonly string[] = [
	'carter',
	'pullen-sd',
	'pullen-sr',
	'azimuthal',
	'krusinski',
	'apc',
	'sunshine',
	'sunshine-makransky'
] satisfies ExtendedHouseSystem[];

function findPeriod(jdUT: number) {
	const found = Number.isFinite(jdUT) && periods.find(([, start, end]) => jdUT >= start && jdUT < end);
	if (!found)
		throw new UnifiedChartError(
			'UNSUPPORTED_DATE',
			'Unsupported UT date: expected a Julian day from 1800-02-01 to 2198-12-31'
		);
	return found;
}

/**
 * The period that serves a UT Julian day: 'historical' from 2378527.5, 'standard' from
 * 2415020.5 and 'future' from 2488434.5 until 2524228.5, which is excluded.
 * Only 'standard' dates have a built-in Delta T.
 *
 * @throws UnifiedChartError for any other value.
 */
export function chartPeriod(jdUT: number): ChartPeriod {
	return findPeriod(jdUT)[0];
}

export interface StandardRequest {
	period: 'standard';
	input: UnifiedChartInput & ChartInput;
}
export interface ExtendedRequest {
	period: 'historical' | 'future';
	input: UnifiedChartInput;
	jdTT: number;
	deltaTSeconds: number;
	/** Step in days for the speeds of the angles. Negative in the last minute of a period. */
	angleStep: number;
}

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null;

/** Copy the settings, so that a later change by the caller cannot reach a pending chart. */
function copySettings(settings: UnifiedChartSettings): UnifiedChartSettings {
	const { advanced } = settings;
	if (advanced === undefined) return { ...settings };
	if (
		!isObject(advanced) ||
		!Array.isArray(advanced.disabled) ||
		!Array.isArray(advanced.asteroids) ||
		!isObject(advanced.orbs)
	)
		throw new UnifiedChartError('UNSUPPORTED_SETTING', 'Invalid advanced settings');
	const copy: AdvancedSettings = {
		...advanced,
		disabled: [...advanced.disabled],
		orbs: { ...advanced.orbs },
		asteroids: [...advanced.asteroids]
	};
	return { ...settings, advanced: copy };
}

/** Check and copy an input before any data is loaded. */
export function prepareChart(source: UnifiedChartInput): StandardRequest | ExtendedRequest {
	if (!isObject(source) || !isObject(source.settings))
		throw new UnifiedChartError('INVALID_INPUT', 'Expected a chart input with settings');
	const input: UnifiedChartInput = { ...source, settings: copySettings(source.settings) };
	const { jdUT, deltaTSeconds, lat, lon, timeKnown, settings, solarDeclination } = input;
	const [period, start, end] = findPeriod(jdUT);
	if (typeof timeKnown !== 'boolean')
		throw new UnifiedChartError('INVALID_INPUT', 'Invalid timeKnown: expected a boolean');
	// Without a time there are no houses, so the site is not used.
	if (timeKnown && !(Number.isFinite(lat) && Math.abs(lat) < 90 && Number.isFinite(lon) && Math.abs(lon) <= 180))
		throw new UnifiedChartError('INVALID_SITE', 'Invalid site: expected latitude within 90 and longitude up to 180');

	const unsupported = (name: string, value: unknown) =>
		new UnifiedChartError('UNSUPPORTED_SETTING', `Unsupported ${name} for a ${period} date: ${String(value)}`);
	if (settings.node !== 'true' && settings.node !== 'mean') throw unsupported('node', settings.node);
	const extraSystem = extraSystems.includes(settings.houseSystem);
	if (!systems.includes(settings.houseSystem) && !(extraSystem && period !== 'standard'))
		throw unsupported('house system', settings.houseSystem);

	if (period === 'standard') {
		if (settings.zodiac !== 'tropical' && settings.zodiac !== 'sidereal-lahiri')
			throw unsupported('zodiac', settings.zodiac);
		if (deltaTSeconds !== undefined)
			throw new UnifiedChartError(
				'DELTA_T_NOT_ALLOWED',
				'Omit deltaTSeconds from 1900 to 2100: the built-in clock applies'
			);
		return { period, input: input as StandardRequest['input'] };
	}

	if (settings.zodiac !== 'tropical') throw unsupported('zodiac', settings.zodiac);
	if (
		timeKnown &&
		settings.houseSystem.startsWith('sunshine') &&
		!(solarDeclination !== undefined && Math.abs(solarDeclination) <= 90)
	)
		throw new UnifiedChartError('INVALID_INPUT', 'Sunshine houses need solarDeclination in degrees');
	if (deltaTSeconds === undefined)
		throw new UnifiedChartError(
			'DELTA_T_REQUIRED',
			'Supply deltaTSeconds, TT minus UT1, for dates outside 1900 to 2100'
		);
	if (!Number.isFinite(deltaTSeconds))
		throw new UnifiedChartError('INVALID_DELTA_T', 'Invalid deltaTSeconds: expected a finite number');
	const jdTT = jdUT + deltaTSeconds / 86400;
	if (jdTT < start || jdTT >= end)
		throw new UnifiedChartError('UNSUPPORTED_TT', `Unsupported TT date: UT1 and TT must both be ${period} dates`);
	const minute = 1 / 1440;
	// The TT of the second house calculation has its own rounding, so keep a margin of a second.
	const nearEnd = Math.max(jdUT, jdTT) + minute + 1 / 86400 >= end;
	return { period, input, jdTT, deltaTSeconds, angleStep: nearEnd ? -minute : minute };
}

interface Longitude {
	lon: number;
	speed: number;
}
interface Houses {
	asc: number;
	mc: number;
	vertex: number;
	cusps: number[];
	systemUsed: string;
}
export interface ChartSource {
	/** IDs 0 (Sun) to 9 (Pluto). */
	planet(id: number): Longitude;
	/** Minor planets 1, 2, 3, 4 and 2060. */
	minor(id: number): Longitude;
	/** Ascending lunar node of the requested kind. */
	node(): Longitude;
	/** Houses at the chart time plus an offset in days. */
	houses(offsetDays: number): Houses;
	angleStep: number;
}

const planets: readonly BodyId[] = [
	'sun',
	'moon',
	'mercury',
	'venus',
	'mars',
	'jupiter',
	'saturn',
	'uranus',
	'neptune',
	'pluto'
];
const asteroids: readonly (readonly [AsteroidId, number])[] = [
	['ceres', 1],
	['pallas', 2],
	['juno', 3],
	['vesta', 4]
];

function point(id: BodyId, longitude: number, speed: number, retrograde = speed < 0): Point {
	// Normalizing twice can change the last bit and move a point across a cusp.
	const lon = longitude >= 0 && longitude < 360 ? longitude : norm360(longitude);
	return { id, lon, speed, retrograde, sign: Math.floor(lon / 30) % 12, house: null };
}

/** A chart by the rules of src/lib/astro/chart.ts, without Lilith. */
export function assembleChart(
	input: UnifiedChartInput,
	source: ChartSource
): Omit<UnifiedChart, 'period' | 'jdTT' | 'deltaTSeconds' | 'unavailable'> {
	const { settings, timeKnown } = input;
	const body = (id: BodyId, { lon, speed }: Longitude) => point(id, lon, speed);
	const points = [
		...planets.map((id, i) => body(id, source.planet(i))),
		body('node', source.node()),
		body('chiron', source.minor(2060))
	];
	for (const [id, number] of asteroids)
		if (settings.advanced?.asteroids.includes(id)) points.push(body(id, source.minor(number)));

	let cusps: number[] | null = null;
	let houseSystemUsed: UnifiedHouseSystem | null = null;
	if (timeKnown) {
		const houses = source.houses(0);
		cusps = houses.cusps;
		houseSystemUsed = houses.systemUsed as UnifiedHouseSystem;
		const [sun, moon] = points;
		// The Sun is above the horizon in the half of the zodiac behind the Ascendant.
		const day = norm360(sun.lon - houses.asc) > 180;
		const fortune = day ? houses.asc + moon.lon - sun.lon : houses.asc + sun.lon - moon.lon;
		const next = source.houses(source.angleStep);
		const rate = (from: number, to: number) => ((((to - from) % 360) + 540) % 360 - 180) / source.angleStep;
		const ascSpeed = rate(houses.asc, next.asc);
		const fortuneSpeed = day ? ascSpeed + moon.speed - sun.speed : ascSpeed + sun.speed - moon.speed;
		const asc = point('asc', houses.asc, ascSpeed, false);
		const mc = point('mc', houses.mc, rate(houses.mc, next.mc), false);
		points.push(
			point('fortune', fortune, fortuneSpeed, false),
			point('vertex', houses.vertex, rate(houses.vertex, next.vertex), false),
			asc,
			mc
		);
		const direction = cuspDirection(cusps);
		for (const p of points) p.house = houseAt(p.lon, cusps, direction);
		if (direction !== null) {
			asc.house = 1;
			// Cusp 10 is the MC in quadrant systems. Rounding must not move the MC to house 9.
			if (Math.abs(norm360(cusps[9] - houses.mc)) < 1e-9) mc.house = 10;
		}
	}

	const elements: Chart['elements'] = { fire: [], earth: [], air: [], water: [] };
	const modes: Chart['modes'] = { cardinal: [], fixed: [], mutable: [] };
	for (const { id, sign } of points) {
		elements[elementOf(sign)].push(id);
		modes[modeOf(sign)].push(id);
	}
	return {
		input,
		points,
		cusps,
		houseSystemUsed,
		aspects: findAspects(points, settings.advanced),
		elements,
		modes,
		moonUncertain: !timeKnown
	};
}

/** The initialized standard engine, for example the module `sizuste/browser`. */
export interface StandardEngine {
	buildChart(input: ChartInput): Chart;
	skyFrame(jdUT: number): { tt: number };
}

export function standardChart({ period, input }: StandardRequest, engine: StandardEngine): UnifiedChart {
	const chart = engine.buildChart(input);
	const jdTT = engine.skyFrame(input.jdUT).tt;
	return { ...chart, input, period, jdTT, deltaTSeconds: (jdTT - input.jdUT) * 86400, unavailable: [] };
}

type LongitudeReader = (jdTT: number, id: number) => Longitude;
export interface ExtendedReaders {
	/** Sun (0) and Moon (1). */
	luminary: LongitudeReader;
	/** Mercury (2) to Pluto (9). */
	planet: LongitudeReader;
	minor: LongitudeReader;
	node(jdTT: number, kind: 'true' | 'mean'): Longitude;
	/** Called only for charts with a known time. */
	houses(
		jdUT1: number,
		deltaTSeconds: number,
		lat: number,
		lon: number,
		system: string,
		solarDeclination?: number
	): Houses;
}

export function extendedChart(request: ExtendedRequest, readers: ExtendedReaders): UnifiedChart {
	const { period, input, jdTT, deltaTSeconds, angleStep } = request;
	const { jdUT, lat, lon, settings, solarDeclination } = input;
	const chart = assembleChart(input, {
		planet: (id) => (id < 2 ? readers.luminary : readers.planet)(jdTT, id),
		minor: (id) => readers.minor(jdTT, id),
		node: () => readers.node(jdTT, settings.node),
		houses: (offset) =>
			readers.houses(jdUT + offset, deltaTSeconds, lat, lon, settings.houseSystem, solarDeclination),
		angleStep
	});
	return { ...chart, period, jdTT, deltaTSeconds, unavailable: ['lilith'] };
}
