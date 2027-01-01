// SPDX-License-Identifier: GPL-3.0-only
export interface Site {
	lat: number;
	lon: number;
	height?: number;
}
export interface Direction {
	ra: number;
	dec: number;
}
export interface Star extends Direction {
	pmRa?: number;
	pmDec?: number;
	radialVelocity?: number;
	parallax?: number;
}
export interface CatalogRow extends Star {
	name: string;
	mag: number;
	/** Unambiguous HIP, HD, HR, Bayer and Flamsteed designations. */
	aliases?: readonly string[];
}
export interface Equatorial extends Direction {
	distance: number;
}
export interface Ecliptic {
	lon: number;
	lat: number;
	distance: number;
	speed: number;
	latSpeed: number;
	distanceSpeed: number;
}
export interface State {
	(t: number, id: number, eq: true): Equatorial;
	(t: number, id: number, eq?: false): Ecliptic;
}
export type Equator = (t: number, id: number, eq: true) => Equatorial;
export type Scalar = (x: number) => number;
export type Disc = Direction & { semidiameter: number; altitude: number };
export type Frame = { tt: number; sidereal: number };
export type MassOptions = { mass?: 'system' | 'horizons' };
export type TwilightOptions = { depression?: number; minAltitude?: number };
export type Clock = (jd: number, lon: number) => Frame;
