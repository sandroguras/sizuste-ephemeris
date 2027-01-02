// Compile against the package exports, including the browser entry point.
import {
	positionTT,
	planetCenteredTT,
	orbitalDistancesTT,
	houseCodes,
	findGlobalOccultationsTT,
	occultationWhereTT,
	type OccultationFootprint,
	siderealModes,
	housesUT,
	ayanamshaTT,
	coordinatesTT,
	localOccultationUT,
	orbitalElementsTT,
	buildChart,
	buildVedicChart,
	type Site
} from 'sizuste';
import { skyFrame } from 'sizuste/browser';
import { makeMotion } from 'sizuste/motion';
const site: Site = { lat: 35, lon: -90 };
const altitude: number | undefined = localOccultationUT(2451545, site, 'Spica')?.peak.altitude;
const period: number = orbitalElementsTT(2451545, 8, { mass: 'horizons' }).period;
const ra: number = positionTT(2451545, 0, true).ra;
const tt: number = skyFrame(2451545).tt;
type Inputs = [
	Parameters<typeof buildChart>[0],
	Parameters<typeof buildVedicChart>[0],
	Parameters<typeof makeMotion>[0]
];
// @ts-expect-error Equatorial coordinates require an explicit request.
positionTT(2451545, 0).ra;
// @ts-expect-error A location needs both coordinates.
localOccultationUT(2451545, { lat: 12 }, 4);
// @ts-expect-error Unsupported mass convention.
orbitalElementsTT(2451545, 8, { mass: 'other' });
import { timedGauquelinUT } from 'sizuste';
const sector: number | null = timedGauquelinUT(2451545, 1, site, 3);
// @ts-expect-error Geometric methods use gauquelinUT.
timedGauquelinUT(2451545, 1, site, 0);
import { visibilityUT, heliacalVisibilityUT, type VisibilityOptions } from 'sizuste';
const observing: VisibilityOptions = { extinction: 0.25 };
const visible: boolean = visibilityUT(2451545, 'Sirius', site, observing).visible;
const first: number | undefined = heliacalVisibilityUT(2451545, 3, site, 'dawn')?.jdUT;
// @ts-expect-error A custom source needs its visual magnitude.
visibilityUT(2451545, { ra: 1, dec: 1 }, site);
import { solarPathUT, solarMapUT, type SolarPath } from 'sizuste';
const track: SolarPath | null = solarPathUT(2460409.26, 2, { limbs: 'traditional' });
const coverage: number | undefined = solarMapUT(2460409.26, [site])[0]?.maximumVisible?.obscuration;
// @ts-expect-error Unknown limb conventions are not supported.
solarPathUT(2460409.26, 2, { limbs: 'other' });
import { lookupStar, asteroidTT } from 'sizuste';
const canonical: string = lookupStar('HIP 32349').key;
const floraDistance: number = asteroidTT(2451545, 8).distance;
// @ts-expect-error Catalog numbers need a namespace, e.g. HIP 32349.
lookupStar(32349);

const vx: number = coordinatesTT(2451545, 4, { form: 'cartesian', velocity: true }).vx;
const alpha: number = coordinatesTT(2451545, 4, { frame: 'equatorial', angle: 'radians' }).ra;
timedGauquelinUT(2451545, 'Spica', site, 3);
// @ts-expect-error Cartesian vectors have no angular unit.
coordinatesTT(2451545, 4, { form: 'cartesian', angle: 'degrees' });
// @ts-expect-error Rates must be explicitly requested.
coordinatesTT(2451545, 4).lonSpeed;
import { historicalLongitudeTT, historicalTT } from 'sizuste';
import { createHistory } from 'sizuste/history';
const epoch = historicalTT(1850, 1, 1, 0, 7, 2);
const historicSpeed: number = historicalLongitudeTT(epoch.jdTT, 1).speed;
const loadHistory: typeof createHistory = createHistory;
// @ts-expect-error A UT1 date needs explicit time-scale inputs.
historicalTT(1850, 1, 1, 0);
import { historicalHousesUT, historicalStationsTT, futureStationsTT, futureLongitudeTT } from 'sizuste';
const historicCusp: number = historicalHousesUT(2400000, 5, 40, 20).cusps[0];
const stationDirection: boolean = historicalStationsTT(2, 2400000, 2400365)[0].retrograde;
const futureSpeed: number = futureLongitudeTT(futureStationsTT(2, 2500000, 2500365)[0].jdTT, 2).speed;
import { extendedChartUT, extendedMinorTT, preciseLongitudeTT, futureHousesUT } from 'sizuste';
const extendedHouse: number | null = extendedChartUT(2500000, 100, 40, 20).bodies[1].house;
const extendedMinorSpeed: number = extendedMinorTT(2400000, 2060).speed;
const preciseSpeed: number = preciseLongitudeTT(2500000, 2).speed;
const futureCusp: number = futureHousesUT(2500000, 100, 40, 20).cusps[1];
import { extendedChartWithAspectsUT, extendedNodeTT, extendedAspects, type ExtendedAspect } from 'sizuste';
const nodeSpeed: number = extendedNodeTT(2400000, 'mean').speed;
const aspects: ExtendedAspect[] = extendedAspects(
	extendedChartWithAspectsUT(2400000, 5, 40, 20, { node: false }).bodies
);

const sectors40: number[] = housesUT(2451545, 47, 28, houseCodes.G, 1).cusps;
const angle40: number = ayanamshaTT(2451545, siderealModes[35]);
const global41: OccultationFootprint | null = occultationWhereTT(2455862.59, 2);
const stellar41: number = findGlobalOccultationsTT('Spica', 2456100, 2456200, { samples: 36 })[0].jdTT;

const centerDistance: number = planetCenteredTT(2451545, 2, 5).distance;
const minimum: number = orbitalDistancesTT(2451545, 2, 5, { mass: 'horizons' }).minimum;
void [centerDistance, minimum];

import { buildUnifiedChart, chartPeriod, type UnifiedChart, type UnifiedChartInput } from 'sizuste';
import { createUnifiedChart, UnifiedChartError, type ChartDataFile, type UnifiedCharts } from 'sizuste/unified';
import * as standardEngine from 'sizuste/browser';
const request51: UnifiedChartInput = {
	jdUT: 2400000,
	deltaTSeconds: 5,
	lat: 40,
	lon: 20,
	timeKnown: true,
	settings: { zodiac: 'tropical', houseSystem: 'carter', node: 'mean' }
};
const chart51: UnifiedChart = buildUnifiedChart(request51);
const house51: number | null = chart51.points[0].house;
const period51: 'early' | 'historical' | 'standard' | 'future' = chartPeriod(2451545);
// A standard chart input needs no change.
const inputs51 = (input: Parameters<typeof buildChart>[0]): UnifiedChartInput => input;
const charts51: UnifiedCharts = createUnifiedChart({
	load: async (file: ChartDataFile) => new Uint8Array(file.length),
	standard: () => standardEngine
});
const pending51: Promise<UnifiedChart> = charts51.build(request51);
const code51 = (error: UnifiedChartError): boolean => error.code === 'DELTA_T_REQUIRED';
// @ts-expect-error Gauquelin sectors are not a 12-house system.
buildUnifiedChart({ ...request51, settings: { ...request51.settings, houseSystem: 'gauquelin' } });
// @ts-expect-error The standard engine is required.
createUnifiedChart({ load: async () => new Uint8Array() });
void [house51, period51, inputs51, pending51, code51];

import {
	astronomicalYear,
	calendarFromJD,
	convertCalendar,
	historicalDeltaT,
	historicalInstant,
	houseUncertainty,
	type AngleRange,
	type Calendar,
	type HistoricalInstant
} from 'sizuste';
import * as chronology from 'sizuste/chronology';
const calendar52: Calendar = 'julian';
const birth52: HistoricalInstant = historicalInstant(calendar52, 1850, 3, 3, 45000);
const range52 = houseUncertainty((ut, dt) => historicalHousesUT(ut, dt, 59.9, 30.3), {
	jdUT1: birth52.jdUT1,
	deltaTSeconds: birth52.deltaTSeconds,
	deltaTUncertaintySeconds: birth52.uncertaintySeconds,
	clockUncertaintySeconds: 600,
	known: 'UT1'
});
const ascendant52: AngleRange | null = range52.asc;
// The result keeps the type of the houses function.
const sun52: number = range52.nominal.cusps[0];
const year52: number = convertCalendar({ year: astronomicalYear(1, 'BCE'), month: 1, day: 1 }, 'julian', 'gregorian').year;
const seconds52: number = calendarFromJD('1582', 2299160.5).seconds;
const nasa52: number = historicalDeltaT(2400000, { model: '2006' }).publishedErrorSeconds;
// @ts-expect-error Only the NASA model of 2006 is included.
historicalDeltaT(2400000, { model: '2020' });
const kind52: 'published-error' | 'model-spread' | 'supplied' = birth52.uncertaintyKind;
// Both entry points share their types, and the portable one builds houses from bytes.
const same52: chronology.HistoricalInstant = birth52;
const houses52: chronology.HistoricalHouses = chronology.createHistoricalHouses(new Uint8Array(0));
// @ts-expect-error The calendar has no default.
chronology.calendarToJD(1850, 3, 3);
// @ts-expect-error State which time scale is known.
houseUncertainty(houses52, { jdUT1: 2400000, deltaTSeconds: 5, deltaTUncertaintySeconds: 1 });
void [ascendant52, sun52, year52, seconds52, nasa52, kind52, same52];

import { chartCoverage, earlyHousesUT, earlyLongitudeTT, earlyNodeTT, earlyStationsTT, type ChartCoverage } from 'sizuste';
import { chartCoverage as portable53 } from 'sizuste/unified';
import { createEarlyHouses, createEarlyLongitudes, createEarlyNodes } from 'sizuste/history';
const moon53: number = earlyLongitudeTT(2342032, 1).speed;
const node53: number = earlyNodeTT(2342032, 'mean').lon;
const cusp53: number = earlyHousesUT(2342032, 9, 40, 20).cusps[0];
const turn53: boolean = earlyStationsTT(2, 2342000, 2342365)[0].retrograde;
const coverage53: ChartCoverage | undefined = portable53.find((c) => c.period === 'early');
const hidden53: boolean = chartCoverage[0].unavailable.includes('chiron');
const factories53 = [createEarlyHouses, createEarlyLongitudes, createEarlyNodes];
// @ts-expect-error The list is read-only.
chartCoverage[0].unavailable.push('sun');
void [moon53, node53, cusp53, turn53, coverage53, hidden53, factories53];
