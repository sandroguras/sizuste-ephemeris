// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { localSolarContactsTT } from '../index.mjs';

const rows = JSON.parse(readFileSync(new URL('./fixtures/local39.json', import.meta.url), 'utf8'));
test('local transits agree with direct DE440 roots including grazing contacts and near misses', () => {
	const sites = new Map(rows.map(({ site }) => [site.lat, site]));
	assert.equal(sites.size, 6);
	for (const site of sites.values()) {
		const wanted = rows
			.filter((r) => r.site.lat === site.lat && r.times[0] !== null)
			.sort((a, b) => a.center - b.center);
		const actual = localSolarContactsTT(2378527.5, 2524228.5, site);
		assert.equal(actual.length, wanted.length);
		for (const [i, event] of actual.entries()) {
			const { center, id, times } = wanted[i];
			assert.equal(event.id, id);
			assert.equal(event.center, center);
			assert.equal(event.kind, 'transit');
			for (const [j, key] of ['c1', 'c2', 'c3', 'c4'].entries()) {
				if (times[j] === null) assert.equal(event[key], null);
				else
					assert.ok(
						Math.abs(event[key] - times[j]) * 86400 < 0.01,
						[site.lat, center, key, event[key], times[j]].join(' ')
					);
			}
		}
	}
});
