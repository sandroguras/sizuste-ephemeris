// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import test from 'node:test';
import { localOccultationUT, localStarOccultationUT, localEclipseUT, timedGauquelinUT } from '../index.mjs';
import events from './fixtures/local-occultations.json' with { type: 'json' };
import sectors from './fixtures/timed-sectors.json' with { type: 'json' };

test('local occultation contacts and geometric misses at five sites', () => {
	const totals = { planet: 0, star: 0 };
	for (const [key, t, lat, lon, ref] of events) {
		const site = { lat, lon };
		const e = localOccultationUT(t, site, key);
		assert.equal(!!e, !!ref.length);
		if (!e) continue;
		const group = typeof key === 'number' ? 'planet' : 'star';
		totals[group]++;
		assert.ok(e.c1.jdUT < e.peak.jdUT && e.peak.jdUT < e.c4.jdUT);
		for (const [i, c] of [e.c1, e.c4].entries()) {
			assert.ok(Math.abs(c.jdUT - ref[i]) * 86400 < 0.1);
			assert.equal(typeof c.aboveHorizon, 'boolean');
		}
		if (group === 'planet') assert.deepEqual(localEclipseUT(t, site, key), e);
		else
			assert.deepEqual(localStarOccultationUT(t, site, key), {
				disappearance: e.c1,
				closest: e.peak,
				reappearance: e.c4
			});
	}
	assert.deepEqual(totals, { planet: 175, star: 132 });
	assert.throws(() => localOccultationUT(2451545, { lat: 0, lon: 0 }, 1), RangeError);
});
test('timed sectors use bracketing rise and set events with the selected limb', () => {
	assert.equal(sectors.length, 480);
	for (const [t, id, lat, lon, m, ref] of sectors) {
		const value = timedGauquelinUT(t, id, { lat, lon }, m);
		assert.ok(value >= 1 && value < 37);
		assert.ok(Math.abs(((value - ref + 54) % 36) - 18) < 1e-6);
	}
	const site = { lat: 35, lon: -90 };
	assert.equal(timedGauquelinUT(2451545, 0, site, 3, 0), timedGauquelinUT(2451545, 0, site, 2));
	assert.equal(timedGauquelinUT(2460483, 0, { lat: 80, lon: 0 }), null);
	for (const m of [0, 1, 6, NaN]) assert.throws(() => timedGauquelinUT(2451545, 1, site, m), RangeError);
});
