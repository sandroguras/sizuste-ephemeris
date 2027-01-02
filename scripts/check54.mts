// SPDX-License-Identifier: GPL-3.0-only
// Regression gate for the Phase 54 model on the Phase 49 and Phase 50 dates, against 0.50.0.
// Both date sets were known while the model was built, so this is no blind validation.
//   node scripts/check54.mts                       compare the current runtime with the saved errors
//   node scripts/check54.mts --runtime <checkout>  recompute the saved 0.50.0 errors with 0.50.0
// Add --write to save the errors of that runtime first.
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { audit, live, loadRows, loadRuntime, metrics, tolerances, verify } from './check49.mts';
import type { Audit } from './check49.mts';
import { loadAudit } from './check50.mts';

export const label = 'phase54';
/** Errors on the known dates: 0.50.0 before the change and the current model after it. */
export type Known = { before: Record<DateSet, Audit>; after: Record<DateSet, Audit> };
export const dateSets = ['orbits49', 'orbits50'] as const;
export type DateSet = (typeof dateSets)[number];
const path = new URL('../benchmarks/known54.json', import.meta.url),
	stats = ['median', 'p95', 'max'] as const;
export const loadKnown = (): Known => JSON.parse(readFileSync(path, 'utf8')) as Known;
export const measure = (runtime = live, version: string = label): Record<DateSet, Audit> => ({
	orbits49: audit(loadRows('orbits49.json'), runtime, version),
	orbits50: audit(loadRows('orbits50.json'), runtime, version)
});

const refitted = ['Jupiter', 'Uranus'];

/**
 * Jupiter and Uranus, which were refitted, must improve in every statistic. Every other planet must
 * be no worse, within the tolerances that the audits allow for rounding. Returns the failures.
 */
export function failures(before: Audit, after: Audit): string[] {
	assert.deepEqual(
		after.planets.map((p) => p.name),
		before.planets.map((p) => p.name)
	);
	return after.planets.flatMap((planet, i) =>
		metrics.flatMap((metric) =>
			stats.flatMap((stat) => {
				const old = before.planets[i][metric][stat],
					now = planet[metric][stat],
					pass = refitted.includes(planet.name) ? now < old : now <= old + tolerances[metric];
				return pass ? [] : [`${planet.name} ${metric} ${stat}: ${now} against ${old}`];
			})
		)
	);
}

if (import.meta.main) {
	const write = process.argv.includes('--write'),
		runtime = await loadRuntime(),
		side = runtime ? 'before' : 'after',
		result = runtime ? measure(runtime, '0.50.0') : measure();
	// Accept the older runtime only if it reproduces the published 0.50.0 audit.
	if (runtime) verify(loadAudit('current'), result.orbits50);
	if (write) writeFileSync(path, JSON.stringify({ ...loadKnown(), [side]: result }, null, 2) + '\n');
	const known = loadKnown();
	for (const set of dateSets) verify(known[side][set], result[set]);
	if (runtime) console.log('Saved 0.50.0 errors reproduced');
	else {
		const missed = dateSets.flatMap((set) => {
			console.log(set);
			console.table(
				Object.fromEntries(
					result[set].planets.flatMap((p, i) =>
						metrics.map((metric) => {
							const old = known.before[set].planets[i][metric];
							return [
								`${p.name}/${metric}`,
								{ ...p[metric], oldMedian: old.median, oldP95: old.p95, oldMax: old.max }
							];
						})
					)
				)
			);
			return failures(known.before[set], result[set]).map((text) => `${set} ${text}`);
		});
		assert.deepEqual(missed, [], 'Regressions');
	}
}
