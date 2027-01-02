// SPDX-License-Identifier: GPL-3.0-only
// Internal: house membership by ecliptic longitude. No data or Node API is needed.

/**
 * Direction of the cusps along the ecliptic: 1, or -1 where Campanus and Regiomontanus
 * run backwards near the poles. Null if they do not go round exactly once.
 */
export function cuspDirection(cusps: readonly number[]): 1 | -1 | null {
	let rises = 0;
	let falls = 0;
	cusps.forEach((start, i) => {
		const end = cusps[(i + 1) % 12];
		if (end > start) rises++;
		else if (end < start) falls++;
	});
	// A single turn crosses 0 degrees once.
	if (falls === 1) return 1;
	if (rises === 1) return -1;
	return null;
}

/** A cusp belongs to the house it starts. Direct comparisons keep the boundaries exact. */
export function houseAt(lon: number, cusps: readonly number[], direction: 1 | -1 | null): number | null {
	if (direction === null) return null;
	for (let i = 0; i < 12; i++) {
		const start = cusps[i];
		const end = cusps[(i + 1) % 12];
		if (start === end) continue;
		const started = direction === 1 ? lon >= start : lon <= start;
		const before = direction === 1 ? lon < end : lon > end;
		const wraps = direction === 1 ? end < start : end > start;
		if (wraps ? started || before : started && before) return i + 1;
	}
	return null;
}
