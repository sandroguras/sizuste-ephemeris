// SPDX-License-Identifier: GPL-3.0-only
// 0.49.0 missed Neptune's 30 km distance goal on the Phase 49 dates but meets it on the fresh
// Phase 50 dates, so the live runtime must also be held to it here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { live, loadRows, priorEpochs, residuals, summary, validate } from '../scripts/check49.mts';

const neptune = 8,
	limit = 30;
const rows = loadRows('orbits49.json');

// Without this, a shortened or replaced fixture could hide the failing dates.
test('the Phase 49 dates are complete', () => validate(rows, priorEpochs(49)));

for (const metric of ['minimum', 'maximum'])
	test(`Neptune's ${metric} Earth distance stays within ${limit} km on the Phase 49 dates`, () => {
		const { max, worstTT } = summary(
			rows.map((row) => ({ tt: row.tt, error: residuals(row, neptune, live)[metric] }))
		);
		assert.ok(max < limit, `${metric}: ${max} km at TT ${worstTT} is not below ${limit} km`);
	});
