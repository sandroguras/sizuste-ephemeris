import type { AdvancedSettings, Aspect, Element, Mode, Point } from '../../src/lib/astro/types.js';
export type {
	AdvancedSettings,
	AsteroidId,
	BodyId,
	Chart,
	ChartInput,
	ChartSettings,
	HouseSystem,
	Point
} from '../../src/lib/astro/types.js';
export declare function findAspects(points: Point[], advanced?: AdvancedSettings): Aspect[];
export declare const elementOf: (sign: number) => Element;
export declare const modeOf: (sign: number) => Mode;
export declare const norm360: (x: number) => number;
