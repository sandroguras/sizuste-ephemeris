// SPDX-License-Identifier: GPL-3.0-only
// Stations of Mercury through Pluto from a longitude reader with a limited range.

/** A reader from createHistory or createFuture. */
export type LongitudeReader = (jdTT: number, id: number) => { lon: number; speed: number };

export interface ExtendedStation {
	/** TT Julian date. */
	jdTT: number;
	/** Longitude at the station, degrees [0, 360). */
	lon: number;
	/** Direction after the station. */
	retrograde: boolean;
}

/** The largest double below x, for |x| >= 1. */
const before = (x: number): number => x - Math.max(Math.abs(x), 1) * 2 ** -53;

/**
 * Find the direction changes of a planet in [startTT, endTT).
 *
 * The body ID runs from 2 (Mercury) to 9 (Pluto). Brackets lie on a fixed grid of
 * civil midnights, not on the requested dates. The same station therefore gets the
 * same date in every search, and adjacent ranges neither repeat nor lose one.
 *
 * @throws RangeError for invalid arguments, a range that the reader does not
 * cover, or a reader result that is not finite.
 */
export function extendedStations(at: LongitudeReader, id: number, startTT: number, endTT: number): ExtendedStation[] {
	if (
		typeof at !== 'function' ||
		!Number.isInteger(id) ||
		id < 2 ||
		id > 9 ||
		!Number.isFinite(startTT) ||
		!Number.isFinite(endTT) ||
		startTT >= endTT
	) {
		throw RangeError('Invalid station search');
	}
	const speedAt = (jd: number): number => {
		const { speed } = at(jd, id);
		if (!Number.isFinite(speed)) throw RangeError('Invalid planet speed');
		return speed;
	};
	const supported = (jd: number): boolean => {
		try {
			at(jd, id);
			return true;
		} catch (error) {
			if (error instanceof RangeError) return false;
			throw error;
		}
	};

	// Both ends must be covered. The end itself is excluded and can be unsupported.
	const last = before(endTT);
	speedAt(startTT);
	speedAt(last);

	// Start one cell early, because a station can fall exactly on a grid date.
	const grid = Math.floor(startTT - 0.5) + 0.5;
	let next = grid + 1;
	let left = startTT;
	if (supported(grid - 1)) {
		left = grid - 1;
		next = grid;
	} else if (supported(grid)) left = grid;

	const stations: ExtendedStation[] = [];
	const speed = speedAt(left);
	// At the first supported date, a zero speed takes its direction from what follows.
	let retrograde = speed < 0 || (speed === 0 && speedAt(Math.min(next, last)) > 0);
	while (left < endTT) {
		let right = next;
		// The grid date after the end can be the excluded end of the reader's range.
		if (right >= endTT && !supported(right)) {
			right = before(right);
			if (right > last && !supported(right)) right = last;
		}
		if (right <= left) break;
		const after = speedAt(right) < 0;
		if (after !== retrograde) {
			let lo = left;
			let hi = right;
			// Bisect down to adjacent doubles.
			for (;;) {
				const mid = lo + (hi - lo) / 2;
				if (mid <= lo || mid >= hi) break;
				if (speedAt(mid) < 0 === retrograde) lo = mid;
				else hi = mid;
			}
			if (hi >= startTT && hi < endTT) {
				const { lon } = at(hi, id);
				if (!Number.isFinite(lon)) throw RangeError('Invalid planet longitude');
				stations.push({
					jdTT: hi,
					lon: lon >= 0 && lon < 360 ? lon : ((lon % 360) + 360) % 360,
					retrograde: after
				});
			}
		}
		retrograde = after;
		left = right;
		next += 1;
	}
	return stations;
}
