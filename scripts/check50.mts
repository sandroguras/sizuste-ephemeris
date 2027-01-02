// SPDX-License-Identifier: GPL-3.0-only
// Compare the current outer planets with frozen 0.49.0 on the 96 Phase 50 dates.
// 0.49.0 has the same runtime as 0.48.0. This measures errors and fits nothing.
// The saved 0.49.0 and 0.50.0 results are historical, so nothing here writes them.
// Use --runtime <checkout> to recompute either with a checkout of that release.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { audit, inspect, live, loadRows, loadRuntime, metrics, priorEpochs, validate, verify } from './check49.mts';
import type { Audit, Metric, Row } from './check49.mts';

export const versions = { baseline: '0.49.0', current: '0.50.0' } as const;
const paths = {
	baseline: new URL('../benchmarks/baseline50.json', import.meta.url),
	current: new URL('../benchmarks/audit50.json', import.meta.url),
	historical: new URL('../benchmarks/audit49.json', import.meta.url)
};
export const loadAudit = (name: keyof typeof paths): Audit => JSON.parse(readFileSync(paths[name], 'utf8')) as Audit;
export const freshRows = (): Row[] => loadRows('orbits50.json');
export const earlierEpochs = () => priorEpochs(50);

const stats = ['median', 'p95', 'max'] as const;
/** Each of these must beat the baseline in median, p95 and maximum. */
const improvements: readonly (readonly [planet: string, metric: Metric])[] = [
	['Saturn', 'position'],
	['Pluto', 'minimum'],
	['Pluto', 'maximum']
];
/** Neptune's Earth-relative distance bounds, km. Phase 49 missed this at 33.61 km. */
export const neptuneLimit = 30;

export type Goal = { goal: string; actual: number; limit: number; pass: boolean };
function planet(a: Audit, name: string) {
	const found = a.planets.find((p) => p.name === name);
	assert.ok(found, 'Missing ' + name);
	return found;
}
/** The targets, fixed before any 0.50.0 result was available. Every one must pass. */
export function goals(baseline: Audit, current: Audit): Goal[] {
	const below = (goal: string, actual: number, limit: number): Goal => ({ goal, actual, limit, pass: actual < limit });
	return [
		...improvements.flatMap(([name, metric]) =>
			stats.map((stat) =>
				below(`${name} ${metric} ${stat}`, planet(current, name)[metric][stat], planet(baseline, name)[metric][stat])
			)
		),
		...(['minimum', 'maximum'] as const).map((metric) =>
			below(`Neptune ${metric} max`, planet(current, 'Neptune')[metric].max, neptuneLimit)
		)
	];
}
/** Every statistic worse than the baseline by any amount, including ones with no target. */
export function regressions(baseline: Audit, current: Audit) {
	return current.planets.flatMap((p) =>
		metrics.flatMap((metric) =>
			stats.flatMap((stat) => {
				const before = planet(baseline, p.name)[metric][stat],
					after = p[metric][stat];
				return after > before ? [{ statistic: `${p.name} ${metric} ${stat}`, before, after }] : [];
			})
		)
	);
}
/** Stop a 0.49.0 runtime from being judged as the current one. */
export function assertChanged(baseline: Audit, current: Audit): void {
	assert.ok(
		JSON.stringify(current.planets) !== JSON.stringify(baseline.planets),
		'The runtime still gives the 0.49.0 results'
	);
}

if (import.meta.main) {
	const rows = freshRows();
	validate(rows, earlierEpochs());
	inspect(loadAudit('baseline'), rows, versions.baseline);
	inspect(loadAudit('current'), rows, versions.current);
	const runtime = await loadRuntime();
	if (runtime) {
		// The checkout names its own release. Both saved audits must come from that release.
		const path = resolve(process.argv[process.argv.indexOf('--runtime') + 1], 'package.json'),
			{ version } = JSON.parse(readFileSync(path, 'utf8')) as { version: string };
		if (version === versions.baseline) {
			// Accept a baseline runtime only if it reproduces the historical audit.
			verify(loadAudit('historical'), audit(loadRows(), runtime));
			verify(loadAudit('baseline'), audit(rows, runtime, version));
		} else {
			assert.equal(version, versions.current, 'No saved audit for ' + version);
			verify(loadAudit('current'), audit(rows, runtime, version));
		}
		console.log(`Saved ${version} audit reproduced`);
	} else {
		// The saved 0.50.0 audit is historical. The targets still apply to the runtime in this checkout.
		const baseline = loadAudit('baseline'),
			current = audit(rows, live, 'checkout');
		assertChanged(baseline, current);
		console.table(
			Object.fromEntries(
				current.planets.flatMap((p) =>
					metrics.map((metric) => {
						const old = planet(baseline, p.name)[metric];
						return [
							`${p.name}/${metric}`,
							{ ...p[metric], oldMedian: old.median, oldP95: old.p95, oldMax: old.max, oldWorstTT: old.worstTT }
						];
					})
				)
			)
		);
		const worse = regressions(baseline, current);
		console.log(`${worse.length} of ${current.planets.length * metrics.length * stats.length} statistics are worse`);
		if (worse.length) console.table(worse);
		const results = goals(baseline, current);
		console.table(results);
		// 0.49.0 already meets the Neptune limit on the fresh dates, so also report the dates where
		// it failed. They were known while the model was fitted, hence no target.
		for (const metric of ['minimum', 'maximum'] as const) {
			const { max, worstTT } = planet(audit(loadRows(), live, 'checkout'), 'Neptune')[metric];
			console.log(
				`Neptune ${metric} max on the Phase 49 dates: ${max} km at TT ${worstTT}, ` +
					(max < neptuneLimit ? 'within' : 'MISSES') +
					` ${neptuneLimit} km`
			);
		}
		const misses = results.filter((r) => !r.pass).map((r) => `${r.goal}: ${r.actual} is not below ${r.limit}`);
		assert.deepEqual(misses, [], 'Missed targets');
	}
}
