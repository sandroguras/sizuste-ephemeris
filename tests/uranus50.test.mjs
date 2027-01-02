// SPDX-License-Identifier: GPL-3.0-only
// The 0.50.0 candidate lost some Uranus accuracy to v0.49.0. No statistic may be worse again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { audit, live, loadRows, metrics } from '../scripts/check49.mts';
import { freshRows, loadAudit } from '../scripts/check50.mts';
const uranus = (a) => a.planets.find((p) => p.name === 'Uranus');

for (const [dates, rows, before] of [
	['Phase 49', loadRows(), loadAudit('historical')],
	['Phase 50', freshRows(), loadAudit('baseline')]
])
	test(`Uranus is at least as accurate as v0.49.0 on the ${dates} dates`, () => {
		const now = uranus(audit(rows, live)),
			old = uranus(before);
		for (const metric of metrics)
			for (const stat of ['median', 'p95', 'max'])
				assert.ok(now[metric][stat] <= old[metric][stat], `${metric} ${stat}: ${now[metric][stat]} > ${old[metric][stat]}`);
	});
