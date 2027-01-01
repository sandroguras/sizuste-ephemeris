// SPDX-License-Identifier: GPL-3.0-only
interface StationRow {
	/** Central TT Julian day. */
	day: number;
	/** Byte offset of the coefficients. */
	at: number;
}

export interface LongitudeState {
	/** Degrees. */
	lon: number;
	/** Degrees per day. */
	speed: number;
}

/** Adjusts `state` in place when `jdTT` is near a fitted station. */
export type StationRefinement = (state: LongitudeState, jdTT: number, id: number) => void;

// A record contains a tagged body, twice the central TT Julian day, and
// seven coefficients in ascending powers of the day offset. The constant
// is in 1e-7 degrees, the remaining coefficients use 1e-10 degrees.
export function stationFit(bytes: Uint8Array): StationRefinement {
	const stride = 31;
	if (bytes.length !== 3660 * stride) throw RangeError('Invalid station table length');
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const ranges = Array.from({ length: 10 }, (): StationRow[] => []);
	for (let offset = 0; offset < bytes.length; offset += stride) {
		const body = bytes[offset] - 128,
			day = view.getUint32(offset + 1, true) / 2;
		if (body < 2 || body > 9 || day < 2415020.5 || day >= 2488434.5) throw RangeError('Invalid station record');
		ranges[body].push({ day, at: offset + 5 });
	}
	for (const rows of ranges) rows.sort((a, b) => a.day - b.day);
	return (state, jd, id) => {
		const rows = ranges[id];
		let lo = 0,
			hi = rows.length;
		while (lo < hi) {
			const m = (lo + hi) >>> 1;
			if (rows[m].day < jd - 1.125) lo = m + 1;
			else hi = m;
		}
		if (lo === rows.length) return;
		const { day, at } = rows[lo],
			x = jd - day;
		if (Math.abs(x) >= 1.125) return;
		let lon = view.getInt16(at + 24, true) / 1e10,
			speed = 0;
		for (let i = 5; i >= 0; i--) {
			speed = speed * x + lon;
			lon = lon * x + (i === 0 ? view.getUint32(at, true) / 1e7 : view.getInt32(at + 4 * i, true) / 1e10);
		}
		// Smoothly return to the long-range state over the outer half day.
		const s = Math.min(1, 2 * (1.125 - Math.abs(x))),
			weight = s * s * (3 - 2 * s);
		const delta = ((lon - state.lon + 540) % 360) - 180;
		state.lon += weight * delta;
		state.speed += weight * (speed - state.speed) - 12 * Math.sign(x) * s * (1 - s) * delta;
	};
}
