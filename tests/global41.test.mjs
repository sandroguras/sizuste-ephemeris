// SPDX-License-Identifier: GPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	findGlobalOccultationsTT as search,
	occultationWhereTT as where,
	findStarOccultations,
	starCatalog
} from '../index.mjs';
import rows from './fixtures/global41.json' with { type: 'json' };
import stars from './fixtures/stellar-occultations.json' with { type: 'json' };

test('two decades of global planetary occultations agree with Horizons scan', () => {
	let count = 0,
		central = 0;
	for (let id = 2; id <= 9; id++) {
		const events = search(id, 2455197.5, 2462502.5);
		const wanted = rows.filter((row) => row[0] === id);
		assert.equal(events.length, wanted.length);
		for (const [i, event] of events.entries()) {
			const [, peak, begin, end, location] = wanted[i];
			const { jdTT, beginTT, endTT, footprint } = event;
			assert(Math.abs(jdTT - peak) * 86400 < 0.1);
			assert(Math.abs(beginTT - begin) * 86400 < 0.2 && Math.abs(endTT - end) * 86400 < 0.2);
			assert.equal(footprint.boundary.length, 72);
			assert.equal(Boolean(footprint.center), Boolean(location));
			assert(Number.isFinite(footprint.closest.lat + footprint.closest.lon));
			if (location) {
				central++;
				const { lat, lon } = footprint.center;
				const delta = ((lon - location[1] + 540) % 360) - 180;
				assert(Math.hypot(lat - location[0], delta * Math.cos((lat * Math.PI) / 180)) < 0.004);
			}
			for (const [t, inside] of [
				[beginTT - 1 / 86400, false],
				[beginTT + 1 / 86400, true],
				[endTT - 1 / 86400, true],
				[endTT + 1 / 86400, false]
			]) {
				assert.equal(Boolean(where(t, id)), inside);
			}
			count++;
		}
	}
	assert.equal(count, 321);
	assert.equal(central, 260);
});
test('stellar search uses the same frame as the footprint for all 305 reference events', () => {
	let count = 0;
	for (const name of new Set(stars.map((r) => r[0]))) {
		const actual = search(name, 2451544.5, 2462502.5, { samples: 12 });
		const expected = findStarOccultations(name, 2451544.5, 2462502.5);
		assert.equal(actual.length, expected.length);
		for (const [i, e] of actual.entries()) {
			assert.equal(e.jdTT, expected[i].jdTT);
			assert.deepEqual(e.footprint, where(e.jdTT, name, { samples: 12 }));
			count++;
		}
	}
	assert.equal(count, 305);
	const row = Object.values(starCatalog()).find((s) => s.name === 'Spica');
	assert(row);
	assert.deepEqual(search(row, 2456100, 2456200), search('Spica', 2456100, 2456200));
});
test('peak intervals are half-open and Earth rotation changes longitude only', () => {
	const [e] = search(2, 2455862, 2455863);
	assert.equal(search(2, e.jdTT - 1, e.jdTT).length, 0);
	assert.equal(search(2, e.jdTT, e.jdTT + 0.1).length, 1);
	const a = where(e.jdTT, 2, { deltaTSeconds: 60 }).center;
	const b = where(e.jdTT, 2, { deltaTSeconds: 120 }).center;
	assert(Math.abs(a.lat - b.lat) < 1e-8);
	assert(Math.abs(b.lon - a.lon - 0.2506845) < 1e-6);
	assert.equal(where(e.jdTT + 2, 2), null);
	for (const id of [0, 1, 2.5, 10, NaN, 'constructor']) assert.throws(() => where(e.jdTT, id), RangeError);
	for (const options of [{ samples: 0 }, { samples: 721 }, { samples: 13.5 }, { deltaTSeconds: NaN }])
		assert.throws(() => search(2, 2455860, 2455861, options), RangeError);
	assert.throws(() => where(NaN, 2), RangeError);
});
