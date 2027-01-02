// SPDX-License-Identifier: GPL-3.0-only
// The Phase 54 model on dates known during development, against 0.50.0. Not a blind test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { inspect, loadRows, verify } from '../scripts/check49.mts';
import { loadAudit } from '../scripts/check50.mts';
import { dateSets, failures, label, loadKnown, measure } from '../scripts/check54.mts';

const known = loadKnown(),
	now = measure();

test('the saved errors are complete and include the published 0.50.0 audit', () => {
	for (const set of dateSets) {
		inspect(known.before[set], loadRows(set + '.json'), '0.50.0');
		inspect(known.after[set], loadRows(set + '.json'), label);
	}
	assert.deepEqual(known.before.orbits50, loadAudit('current'));
});

for (const set of dateSets)
	test(`the current runtime reproduces the saved errors and regresses nowhere on ${set}`, () => {
		verify(known.after[set], now[set]);
		assert.deepEqual(failures(known.before[set], now[set]), []);
	});

test('the comparison rejects an unchanged Jupiter or Uranus and any worse planet', () => {
	const { orbits50: old } = known.before;
	const same = failures(old, old);
	assert.equal(same.length, 24);
	for (const name of ['Jupiter', 'Uranus']) assert.equal(same.filter((x) => x.startsWith(name)).length, 12);
	for (const [i, metric, stat, amount] of [
		[1, 'position', 'max', 0.02],
		[2, 'velocity', 'median', 0],
		[2, 'minimum', 'max', 0],
		[3, 'minimum', 'p95', 0.003],
		[4, 'maximum', 'max', NaN]
	]) {
		const copy = structuredClone(now.orbits50);
		copy.planets[i][metric][stat] = old.planets[i][metric][stat] + amount;
		const found = failures(old, copy);
		assert.equal(found.length, 1);
		assert.ok(found[0].startsWith(`${old.planets[i].name} ${metric} ${stat}`), found[0]);
	}
});
