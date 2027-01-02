// SPDX-License-Identifier: GPL-3.0-only
// Historical Delta T = TT - UT1 with an uncertainty, from -1999 to the end of 2018.
//
// To 2004: polynomials by Espenak and Meeus, NASA/TP-2006-214141, equations 11 to 22, based on
// Morrison and Stephenson (2004). After 2004 they are only a prediction, which is left out.
// From 2005: observed values from the Earth orientation data of the IERS and USNO.
import { ttToUT1 } from './time-scales.mjs';

/** The NASA model of 2006, continued with observed values from 2005 to 2018. */
export type DeltaTModel = '2006';

export interface DeltaTEstimate {
	deltaTSeconds: number;
	uncertaintySeconds: number;
}
export interface HistoricalDeltaT extends DeltaTEstimate {
	/**
	 * The origin of uncertaintySeconds. 'published-error' is one standard error given by NASA.
	 * 'model-spread' is an envelope around the differences between analyses. We fitted it by hand,
	 * so it is neither a published error nor a standard deviation.
	 */
	uncertaintyKind: 'published-error' | 'model-spread';
	/** The standard error given by NASA. After about 600 analyses differ by more than this. */
	publishedErrorSeconds: number;
}
export interface DeltaTOptions {
	/** Only '2006', the default. Any other value throws. */
	model?: DeltaTModel;
	/**
	 * Tidal acceleration of the Moon in arcseconds per century squared. Delta T before 1955
	 * depends on it, because it comes from eclipses and occultations. The default is the value
	 * behind the model, -26, and changes nothing.
	 */
	lunarAcceleration?: number;
}

// Polynomial from the constant up.
const horner = (coefficients: readonly number[], x: number): number =>
	coefficients.reduceRight((sum, c) => sum * x + c, 0);

// First year, origin of the time argument, years per unit, coefficients from the constant up.
type Segment = readonly [number, number, number, readonly number[]];
const segments: readonly Segment[] = [
	[1986, 2000, 1, [63.86, 0.3345, -0.060374, 0.0017275, 0.000651814, 0.00002373599]],
	[1961, 1975, 1, [45.45, 1.067, -1 / 260, -1 / 718]],
	[1941, 1950, 1, [29.07, 0.407, -1 / 233, 1 / 2547]],
	[1920, 1920, 1, [21.2, 0.84493, -0.0761, 0.0020936]],
	[1900, 1900, 1, [-2.79, 1.494119, -0.0598939, 0.0061966, -0.000197]],
	[1860, 1860, 1, [7.62, 0.5737, -0.251754, 0.01680668, -0.0004473624, 1 / 233174]],
	[1800, 1800, 1, [13.72, -0.332447, 0.0068612, 0.0041116, -0.00037436, 0.0000121272, -0.0000001699, 0.000000000875]],
	[1700, 1700, 1, [8.83, 0.1603, -0.0059285, 0.00013336, -1 / 1174000]],
	[1600, 1600, 1, [120, -0.9808, -0.01532, 1 / 7129]],
	[500, 1000, 100, [1574.2, -556.01, 71.23472, 0.319781, -0.8503463, -0.005050998, 0.0083572073]],
	[-500, 0, 100, [10583.6, -1014.41, 33.78311, -5.952053, -0.1798452, 0.022174192, 0.0090316521]],
	[-Infinity, 1820, 100, [-20, 0, 32]]
];

// Observed TT - UT1 every 180 days from JD 2453204.5 to 2458424.5. Linear interpolation leaves
// out the seasonal variation, a few hundredths of a second. The last interval is continued for
// 60 days to the end of 2018.
const observedFrom = 2453371.5; // 2005-01-01
const firstRow = 2453204.5;
const rowDays = 180;
const observed = [
	64.643, 64.695, 64.792, 64.851, 64.995, 65.148, 65.342, 65.455, 65.626, 65.773, 65.947, 66.058, 66.242, 66.314, 66.471,
	66.578, 66.762, 66.88, 67.11, 67.242, 67.464, 67.598, 67.83, 68.031, 68.345, 68.525, 68.777, 68.909, 69.086, 69.166
];

/** -1999-01-01 in the Julian calendar, UT1. */
const firstDate = 990923.5;
/** 2019-01-01, excluded. */
const endDate = 2458484.5;
const modelAcceleration = -26;

type Table = readonly (readonly [number, number])[];

// Upper limit for the differences of this model from Swiss Ephemeris 2.10 and from the USNO and
// IERS series. Fitted by hand to scripts/spread52.mts. This is our choice, not a published error.
// From 1800 to 1830 the largest difference is 5.3 s.
const spread: Table = [
	[-Infinity, 200],
	[1375, 200],
	[1600, 40],
	[1660, 15],
	[1700, 13],
	[1720, 11],
	[1740, 8],
	[1800, 6],
	[1830, 6],
	[1850, 4],
	[1900, 2.5],
	[1920, 1],
	[1966, 0.8],
	[1975, 0.3],
	[2020, 0.15]
];

// Published errors from 1200 on. Linear interpolation between them is our choice.
const errors: Table = [
	[1200, 0.8 * 6.2 ** 2],
	[1300, 20],
	[1600, 20],
	[1700, 5],
	[1750, 2],
	[1800, 1],
	[1900, 0.1],
	[2020, 0.1]
];

// Julian years from 2000. They stay within three weeks of both calendars.
const yearOf = (jdUT1: number): number => 2000 + (jdUT1 - 2451545) / 365.25;

function lookup(table: Table, year: number): number {
	const i = table.findIndex(([y]) => year < y);
	const [y0, e0] = table[i - 1]!;
	const [y1, e1] = table[i]!;
	return y0 === -Infinity ? e0 : e0 + ((e1 - e0) * (year - y0)) / (y1 - y0);
}

function publishedError(year: number): number {
	if (year < 1200) {
		// Morrison and Stephenson (2004), for -1000 to 1200.
		const byAge = 0.8 * ((year - 1820) / 100) ** 2;
		if (year >= -1000) return byAge;
		// Huber (2000) for dates before the observations, counted from -500.
		const n = -500 - year;
		const drift = 0.36525 * n * Math.sqrt(((n * 0.058) / 3) * (1 + n / 2500));
		return Math.max(byAge, drift);
	}
	return lookup(errors, year);
}

function modelAt(jdUT1: number): number {
	if (jdUT1 >= observedFrom) {
		const x = (jdUT1 - firstRow) / rowDays;
		const i = Math.min(Math.floor(x), observed.length - 2);
		return observed[i]! + (observed[i + 1]! - observed[i]!) * (x - i);
	}
	const year = yearOf(jdUT1);
	const [, origin, unit, coefficients] = segments.find(([start]) => year >= start)!;
	return horner(coefficients, (year - origin) / unit);
}

function prepare({ model = '2006', lunarAcceleration = modelAcceleration }: DeltaTOptions) {
	if (model !== '2006') throw RangeError("Invalid model: expected '2006'");
	if (!Number.isFinite(lunarAcceleration)) {
		throw RangeError('Invalid lunarAcceleration: expected a finite number');
	}
	// NASA gives -0.000012932 (year - 1955)^2 for a change of 0.142. The minus sign is from the
	// web page and matches the eclipse catalog. The printed equation 26 lacks it. From 1955 on
	// Delta T comes from atomic time and does not depend on the Moon.
	const scale = (-0.000012932 * (lunarAcceleration - modelAcceleration)) / 0.142;
	return (jdUT1: number): number => {
		const year = yearOf(jdUT1);
		return modelAt(jdUT1) + (year < 1955 ? scale * (year - 1955) ** 2 : 0);
	};
}

/**
 * Estimates Delta T and its uncertainty at a UT1 Julian date from 990923.5, which is
 * -1999-01-01 in the Julian calendar, to 2019-01-01, excluded.
 *
 * The uncertainty is not a strict limit, and uncertaintyKind tells what it is. Before -720
 * there are no observations and the value is an extrapolated parabola.
 *
 * @throws RangeError outside that range or for invalid options.
 */
export function historicalDeltaT(jdUT1: number, options: DeltaTOptions = {}): HistoricalDeltaT {
	const deltaT = prepare(options);
	if (!Number.isFinite(jdUT1) || jdUT1 < firstDate || jdUT1 >= endDate) throw RangeError('Unsupported UT1 date');
	const year = yearOf(jdUT1);
	const publishedErrorSeconds = publishedError(year);
	const envelope = lookup(spread, year);
	const published = publishedErrorSeconds >= envelope;
	return {
		deltaTSeconds: deltaT(jdUT1),
		uncertaintySeconds: published ? publishedErrorSeconds : envelope,
		uncertaintyKind: published ? 'published-error' : 'model-spread',
		publishedErrorSeconds
	};
}

/** The same estimate for a TT Julian date. The supported range still applies to UT1. */
export function historicalDeltaTFromTT(jdTT: number, options: DeltaTOptions = {}): HistoricalDeltaT {
	const deltaT = prepare(options);
	if (!Number.isFinite(jdTT)) throw RangeError('Unsupported UT1 date');
	// Delta T changes by less than 1e-6 of the elapsed time, so this converges at once.
	let jdUT1 = jdTT;
	for (let i = 0; i < 3; i++) jdUT1 = ttToUT1(jdTT, deltaT(jdUT1));
	return historicalDeltaT(jdUT1, options);
}
