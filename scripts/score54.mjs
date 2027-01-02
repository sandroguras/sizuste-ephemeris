// SPDX-License-Identifier: GPL-3.0-only
// Scoring for blind54.mjs. No file access and no engine. Statistics follow check49.mts.
import assert from 'node:assert/strict';

export const earth = 14;
export const planets = [
	[2, 'Mercury'],
	[3, 'Venus'],
	[earth, 'Earth'],
	[4, 'Mars'],
	[5, 'Jupiter'],
	[6, 'Saturn'],
	[7, 'Uranus'],
	[8, 'Neptune'],
	[9, 'Pluto']
];
/** Heliocentric position and velocity, then the Earth-relative bounds of the two frozen ellipses. */
export const units = { position: 'm', velocity: 'mm/s', minimum: 'km', maximum: 'km' };
export const metrics = Object.keys(units);
export const stats = ['median', 'p95', 'max'];
/** Largest differences allowed between math libraries, from check49. */
export const tolerances = { position: 0.01, velocity: 1e-6, minimum: 0.002, maximum: 0.002 };
const km = 149597870.7,
	scale = { position: km * 1000, velocity: (km * 1e6) / 86400, minimum: km, maximum: km };
const distance = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]));

export function summary(samples) {
	assert.ok(samples.length > 0 && samples.every((s) => Number.isFinite(s.error)), 'Invalid samples');
	const sorted = samples.toSorted((a, b) => a.error - b.error),
		n = sorted.length,
		worst = sorted[n - 1];
	return {
		median: (sorted[Math.floor((n - 1) / 2)].error + sorted[Math.floor(n / 2)].error) / 2,
		p95: sorted[Math.ceil(n * 0.95) - 1].error,
		max: worst.error,
		worstTT: worst.tt
	};
}

/**
 * Errors of one engine against one reference, by planet and metric.
 * `engine.state(tt, id)` and `engine.bounds(tt, id)` may be omitted if it has none.
 * `reference` has rows { tt, states: Map(id -> {position, velocity}), bounds: Map(id -> {minimum, maximum}) }.
 */
export function score(engine, reference) {
	const samples = {};
	const add = (name, metric, tt, error) =>
		((samples[name] ??= {})[metric] ??= []).push({ tt, error: scale[metric] * error });
	for (const { tt, states, bounds } of reference)
		for (const [id, name] of planets) {
			if (engine.state) {
				const s = engine.state(tt, id),
					r = states.get(id);
				add(name, 'position', tt, distance(s.position, r.position));
				add(name, 'velocity', tt, distance(s.velocity, r.velocity));
			}
			if (engine.bounds && id !== earth) {
				const b = engine.bounds(tt, id),
					r = bounds.get(id);
				add(name, 'minimum', tt, Math.abs(b.minimum - r.minimum));
				add(name, 'maximum', tt, Math.abs(b.maximum - r.maximum));
			}
		}
	return samples;
}

export const summarize = (samples) =>
	Object.fromEntries(
		Object.entries(samples).map(([name, m]) => [
			name,
			Object.fromEntries(Object.entries(m).map(([k, v]) => [k, summary(v)]))
		])
	);

/** Where `ours` is worse than `theirs`, both as statistics and date by date. Ties are not losses. */
export function losses(ours, theirs) {
	const statistics = [],
		dates = [];
	for (const [name, byMetric] of Object.entries(theirs))
		for (const [metric, other] of Object.entries(byMetric)) {
			const mine = ours[name]?.[metric];
			assert.ok(mine && mine.length === other.length, `Unpaired ${name} ${metric}`);
			const a = summary(mine),
				b = summary(other);
			for (const stat of stats)
				if (a[stat] > b[stat])
					statistics.push({
						name,
						metric,
						stat,
						ours: a[stat],
						theirs: b[stat],
						unit: units[metric],
						rounding: a[stat] - b[stat] <= tolerances[metric]
					});
			const lost = mine
				.map((m, i) => {
					assert.equal(m.tt, other[i].tt, 'Unpaired dates');
					return { tt: m.tt, ours: m.error, theirs: other[i].error };
				})
				.filter((r) => r.ours > r.theirs);
			const worst = lost.length
				? lost.reduce((x, y) => (y.ours - y.theirs > x.ours - x.theirs ? y : x))
				: null;
			dates.push({ name, metric, lost: lost.length, of: mine.length, worst, unit: units[metric] });
		}
	return { statistics, dates };
}

/** Differences between two summaries beyond the tolerances, as text. */
export function differences(saved, now) {
	return Object.entries(now).flatMap(([name, m]) =>
		Object.entries(m).flatMap(([metric, s]) =>
			stats.flatMap((stat) => {
				const old = saved[name]?.[metric]?.[stat];
				return Math.abs(s[stat] - old) <= tolerances[metric]
					? []
					: [`${name} ${metric} ${stat}: saved ${old}, computed ${s[stat]}`];
			})
		)
	);
}

/** The planets refitted in Phase 54. */
export const refitted = ['Jupiter', 'Uranus'];
/** Refitted planets must beat the older release in every statistic. The others must be no worse. */
export function regressions(before, now) {
	return Object.entries(before).flatMap(([name, m]) =>
		Object.entries(m).flatMap(([metric, old]) =>
			stats.flatMap((stat) => {
				const a = now[name]?.[metric]?.[stat],
					pass = refitted.includes(name) ? a < old[stat] : a <= old[stat] + tolerances[metric];
				return pass ? [] : [`${name} ${metric} ${stat}: ${a} against ${old[stat]}`];
			})
		)
	);
}
