// SPDX-License-Identifier: GPL-3.0-only
// How far house cusps can move when Delta T or the recorded time is uncertain.
// Cusps turn with the Earth, so they follow UT1. TT only enters through precession and nutation.

const daySeconds = 86400;
/** Earth rotation in degrees per UT1 second. */
const rotationRate = (360 * 1.00273781191135448) / daySeconds;
/** Largest step of the sweep in seconds. Each step is also sampled in the middle. */
const stepSeconds = 120;
/** Steps are halved down to about this length where an angle turns, jumps or moves unevenly. */
const finestSeconds = 0.1;
/** Limits in degrees that decide where to halve a step. */
const largestBend = 0.05;
const turnTolerance = 1e-7;
/** A larger change within one step is a jump to the opposite point. */
const halfTurn = 179;

export interface HouseAngles {
	asc: number;
	mc: number;
	vertex: number;
	cusps: number[];
	systemUsed: string;
}
/** Houses for a fixed site and system, for example from historicalHousesUT. */
export type HousesAt<T extends HouseAngles = HouseAngles> = (jdUT1: number, deltaTSeconds: number) => T;

export interface HouseUncertaintyInput {
	jdUT1: number;
	deltaTSeconds: number;
	deltaTUncertaintySeconds: number;
	/** Error of the recorded time in seconds. Default 0. */
	clockUncertaintySeconds?: number;
	/**
	 * The scale in which the time is known. Use 'UT1' for a time read from the Sun, the stars
	 * or a clock set by them, and 'TT' for a computed time, such as the peak of an eclipse.
	 */
	known: 'UT1' | 'TT';
}
/**
 * Largest movement in degrees to either side of the nominal angle. Both are at least 0.
 * A jump to the opposite point counts as 180 to both sides. The vertex can do this in the tropics
 * and the ascendant on the polar circles.
 */
export interface AngleRange {
	minus: number;
	plus: number;
}
export interface HouseUncertainty<T extends HouseAngles = HouseAngles> {
	nominal: T;
	/** Largest rotation of the Earth to either side, in degrees. */
	rotationDegrees: number;
	/** A range is null if the angle is undefined somewhere in the interval. */
	asc: AngleRange | null;
	mc: AngleRange | null;
	vertex: AngleRange | null;
	cusps: (AngleRange | null)[];
	/** True if some times in the interval use another house system, such as a polar fallback. */
	systemChanged: boolean;
}

const anglesOf = (x: HouseAngles): number[] => [x.asc, x.mc, x.vertex, ...x.cusps];

// Signed change in [-180, 180).
function change(from: number, to: number): number {
	return ((((to - from + 180) % 360) + 360) % 360) - 180;
}

interface Sample {
	/** Fraction of the largest shift, from 0 to 1. */
	distance: number;
	angles: number[];
}

// True if three evenly spaced angles are too far from a line, or if the parabola through them
// has a turning point that lies clearly beyond all three.
function isCoarse(from: number, middle: number, to: number): boolean {
	const a = change(from, middle);
	const b = change(middle, to);
	const bend = b - a;
	if (!(Math.abs(bend) < largestBend)) return true;
	if (Math.abs(a + b) >= 2 * Math.abs(bend)) return false;
	const turn = -((a + b) ** 2) / (8 * bend);
	return turn > Math.max(-a, 0, b) + turnTolerance || turn < Math.min(-a, 0, b) - turnTolerance;
}

function checkUncertainty(name: string, seconds: number): void {
	if (!Number.isFinite(seconds) || seconds < 0) {
		throw RangeError(`Invalid ${name}: expected a finite number of at least 0`);
	}
}

/**
 * Sweeps the houses over the interval of possible times and returns the range of every angle.
 *
 * With a known UT1, a Delta T error moves only TT. With a known TT, it moves UT1 by the
 * same amount the other way, which turns the houses. The two errors are added linearly.
 * Ranges scale with the input: pass one standard error for a one-sigma range.
 *
 * @throws RangeError for invalid input or if the time is uncertain by more than half a day
 * either way. Errors from the houses function pass through, also inside the interval.
 */
export function houseUncertainty<T extends HouseAngles>(
	houses: HousesAt<T>,
	{ jdUT1, deltaTSeconds, deltaTUncertaintySeconds, clockUncertaintySeconds = 0, known }: HouseUncertaintyInput
): HouseUncertainty<T> {
	if (!Number.isFinite(jdUT1)) throw RangeError('Invalid jdUT1: expected a finite number');
	if (!Number.isFinite(deltaTSeconds)) throw RangeError('Invalid deltaTSeconds: expected a finite number');
	checkUncertainty('deltaTUncertaintySeconds', deltaTUncertaintySeconds);
	checkUncertainty('clockUncertaintySeconds', clockUncertaintySeconds);
	if (known !== 'UT1' && known !== 'TT') throw RangeError("Invalid known: expected 'UT1' or 'TT'");
	const shift = clockUncertaintySeconds + (known === 'TT' ? deltaTUncertaintySeconds : 0);
	if (shift > daySeconds / 2) throw RangeError('Time is uncertain by more than half a day either way');

	const nominal = houses(jdUT1, deltaTSeconds);
	const start = anglesOf(nominal);
	const ranges: (AngleRange | null)[] = start.map((x) => (Number.isFinite(x) ? { minus: 0, plus: 0 } : null));
	let systemChanged = false;

	const steps = Math.max(1, Math.ceil(shift / stepSeconds));
	// Delta T error of a sweep: a constant plus a slope times the fraction of the UT1 shift.
	// For a known TT the error opposes the shift. Otherwise the two are independent.
	const e = deltaTUncertaintySeconds;
	const sweeps =
		known === 'TT'
			? [{ constant: 0, slope: -e }]
			: [
					{ constant: 0, slope: 0 },
					{ constant: -e, slope: 0 },
					{ constant: e, slope: 0 }
				];
	for (const { constant, slope } of sweeps) {
		for (const direction of [-1, 1]) {
			const at = (distance: number): Sample => {
				const part = direction * distance;
				const sample = houses(jdUT1 + (part * shift) / daySeconds, deltaTSeconds + constant + slope * part);
				if (sample.systemUsed !== nominal.systemUsed) systemChanged = true;
				return { distance, angles: anglesOf(sample) };
			};
			// Changes are summed from the nominal angle outward, so that large ranges do not wrap.
			let previous = start;
			const moved = start.map(() => 0);
			const opposite = start.map(() => false);
			const visit = ({ angles }: Sample): void => {
				for (let k = 0; k < start.length; k++) {
					const range = ranges[k];
					if (!range) continue;
					const angle = angles[k];
					if (angle === undefined || !Number.isFinite(angle)) {
						ranges[k] = null;
						continue;
					}
					let step = change(previous[k]!, angle);
					if (Math.abs(step) > halfTurn) {
						// The opposite point has taken over. The jump has no direction, so it counts both ways.
						step -= Math.sign(step) * 180;
						opposite[k] = !opposite[k];
					}
					moved[k]! += step;
					const jump = opposite[k] ? 180 : 0;
					range.minus = Math.max(range.minus, jump - moved[k]!);
					range.plus = Math.max(range.plus, jump + moved[k]!);
				}
				previous = angles;
			};
			// Visits everything after `from` up to `to` in order, with more samples where needed.
			const sweep = (from: Sample, to: Sample): void => {
				const middle = at((from.distance + to.distance) / 2);
				const wide = (to.distance - from.distance) * shift > finestSeconds;
				if (wide && ranges.some((range, k) => range && isCoarse(from.angles[k]!, middle.angles[k]!, to.angles[k]!))) {
					sweep(from, middle);
					sweep(middle, to);
				} else {
					visit(middle);
					visit(to);
				}
			};
			let last = at(0);
			visit(last);
			for (let i = 1; shift > 0 && i <= steps; i++) {
				const next = at(i / steps);
				sweep(last, next);
				last = next;
			}
		}
	}
	const [asc = null, mc = null, vertex = null, ...cusps] = ranges;
	return { nominal, rotationDegrees: shift * rotationRate, asc, mc, vertex, cusps, systemChanged };
}
