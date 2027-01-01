// Compile against the package exports, including the browser entry point.
import {
	positionTT,
	localOccultationUT,
	orbitalElementsTT,
	buildChart,
	buildVedicChart,
	type Site
} from 'sizuste-ephemeris';
import { skyFrame } from 'sizuste-ephemeris/browser';
import { makeMotion } from 'sizuste-ephemeris/motion';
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
import { timedGauquelinUT } from 'sizuste-ephemeris';
const sector: number | null = timedGauquelinUT(2451545, 1, site, 3);
// @ts-expect-error Geometric methods use gauquelinUT.
timedGauquelinUT(2451545, 1, site, 0);
