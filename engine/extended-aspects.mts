// SPDX-License-Identifier: GPL-3.0-only
// Aspects between tropical ecliptic longitudes. No ephemeris data is needed.

export interface AspectPoint {
	name: string;
	/** Tropical ecliptic longitude in degrees. Any finite value; whole turns are ignored. */
	lon: number;
	/** Longitude rate in degrees per day. */
	speed: number;
}

export type MajorAspect = 'conjunction' | 'sextile' | 'square' | 'trine' | 'opposition';
export type MinorAspect = 'semisextile' | 'semisquare' | 'quintile' | 'sesquiquadrate' | 'biquintile' | 'quincunx';
export type ExtendedAspectType = MajorAspect | MinorAspect;
export type AspectMotion = 'applying' | 'separating' | 'exact' | 'stationary';

export interface ExtendedAspectOptions {
	/** Widest orb in degrees, 0 to 180 inclusive, per aspect. Aspects not named keep their default. */
	orbs?: Readonly<Partial<Record<ExtendedAspectType, number>>>;
	/** Also look for the six minor aspects. Default false; minor orbs have no effect without it. */
	minor?: boolean;
}

export interface ExtendedAspect {
	/** The point that comes first in the input. */
	a: string;
	b: string;
	type: ExtendedAspectType;
	/** Exact angle of the aspect in degrees. */
	angle: number;
	/** Signed shortest way, in degrees, from the nearest exact position of `b` to its actual one. */
	residual: number;
	/** Absolute value of `residual`. */
	orb: number;
	/** `exact` takes precedence; `stationary` means the two speeds are equal. */
	motion: AspectMotion;
}

interface Definition {
	type: ExtendedAspectType;
	angle: number;
	orb: number;
	minor: boolean;
}

// In order of angle, so that the smaller angle wins a tie.
const definitions: readonly Definition[] = [
	{ type: 'conjunction', angle: 0, orb: 8, minor: false },
	{ type: 'semisextile', angle: 30, orb: 2, minor: true },
	{ type: 'semisquare', angle: 45, orb: 2, minor: true },
	{ type: 'sextile', angle: 60, orb: 5, minor: false },
	{ type: 'quintile', angle: 72, orb: 2, minor: true },
	{ type: 'square', angle: 90, orb: 7, minor: false },
	{ type: 'trine', angle: 120, orb: 7, minor: false },
	{ type: 'sesquiquadrate', angle: 135, orb: 2, minor: true },
	{ type: 'biquintile', angle: 144, orb: 2, minor: true },
	{ type: 'quincunx', angle: 150, orb: 3, minor: true },
	{ type: 'opposition', angle: 180, orb: 8, minor: false }
];

/** Absorbs floating-point noise in exactness and at the edge of an orb, in degrees. */
const tolerance = 1e-10;

/** Shortest signed way from one longitude to another, -180 to 180 inclusive. */
function shortest(from: number, to: number): number {
	const d = ((to % 360) - (from % 360)) % 360;
	if (d > 180) return d - 360;
	if (d < -180) return d + 360;
	return d + 0; // -0 becomes 0
}

function checkPoints(points: readonly AspectPoint[]): void {
	if (!Array.isArray(points)) throw RangeError('Invalid points: expected an array');
	const names = new Set<string>();
	for (const point of points as readonly AspectPoint[]) {
		if (typeof point !== 'object' || point === null) throw RangeError('Invalid point: expected an object');
		const { name, lon, speed } = point;
		if (typeof name !== 'string' || name === '')
			throw RangeError('Invalid point name: expected a non-empty string');
		if (names.has(name)) throw RangeError(`Duplicate point name: ${name}`);
		if (!Number.isFinite(lon)) throw RangeError(`Invalid longitude for ${name}: expected a finite number`);
		if (!Number.isFinite(speed)) throw RangeError(`Invalid speed for ${name}: expected a finite number`);
		names.add(name);
	}
}

function activeDefinitions(options: ExtendedAspectOptions): Definition[] {
	if (typeof options !== 'object' || options === null) throw RangeError('Invalid options: expected an object');
	const { orbs = {}, minor = false } = options;
	if (typeof minor !== 'boolean') throw RangeError('Invalid minor: expected a boolean');
	if (typeof orbs !== 'object' || orbs === null) throw RangeError('Invalid orbs: expected an object');
	for (const [type, orb] of Object.entries(orbs)) {
		if (!definitions.some((d) => d.type === type)) throw RangeError(`Unknown aspect: ${type}`);
		if (orb !== undefined && !(Number.isFinite(orb) && orb >= 0 && orb <= 180))
			throw RangeError(`Invalid orb for ${type}: expected 0 to 180 degrees`);
	}
	return definitions.filter((d) => minor || !d.minor).map((d) => ({ ...d, orb: orbs[d.type] ?? d.orb }));
}

const isNodePair = (a: string, b: string): boolean =>
	(a === 'north-node' && b === 'south-node') || (a === 'south-node' && b === 'north-node');

function motionOf(residual: number, relativeSpeed: number): AspectMotion {
	if (Math.abs(residual) <= tolerance) return 'exact';
	if (relativeSpeed === 0) return 'stationary';
	return residual > 0 === relativeSpeed > 0 ? 'separating' : 'applying';
}

/**
 * Aspects between every pair of points, at most one per pair: the closest of those within orb.
 *
 * Pairs follow the input order: first with each later point, then second, and so on.
 * Orb limits are inclusive. Motion is read from the current speeds, so it does not foresee a station.
 * `north-node` and `south-node` are never paired with each other, as they are opposite by definition.
 *
 * @throws RangeError for invalid points, repeated names or invalid options.
 */
export function extendedAspects(points: readonly AspectPoint[], options: ExtendedAspectOptions = {}): ExtendedAspect[] {
	checkPoints(points);
	const active = activeDefinitions(options);
	const out: ExtendedAspect[] = [];
	points.forEach((a, i) => {
		for (const b of points.slice(i + 1)) {
			if (isNodePair(a.name, b.name)) continue;
			const delta = shortest(a.lon, b.lon);
			const side = delta < 0 ? -1 : 1;
			let best: ExtendedAspect | undefined;
			for (const { type, angle, orb: limit } of active) {
				const residual = delta - side * angle;
				const orb = Math.abs(residual);
				if (orb > limit + tolerance || (best && orb >= best.orb)) continue;
				best = {
					a: a.name,
					b: b.name,
					type,
					angle,
					residual,
					orb,
					motion: motionOf(residual, b.speed - a.speed)
				};
			}
			if (best) out.push(best);
		}
	});
	return out;
}
