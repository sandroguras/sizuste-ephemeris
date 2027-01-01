import test from 'node:test';
import assert from 'node:assert/strict';
import * as s from '../index.mjs';
import { visibilityModel } from '../visibility.mjs';

test('V band, relative air mass and threshold respond to conditions', () => {
	const v = s.visibilityLimit(30, -10);
	assert(Math.abs(v.airMass - 1.994293) < 1e-6);
	assert(Math.abs(v.skyBrightness - 17.9661) < 1e-5);
	assert.equal(s.visibilityLimit(90, -18).loss, 0);
	assert(s.visibilityLimit(30, -10, { extinction: 0.4 }).limitingMagnitude < v.limitingMagnitude);
	assert(s.visibilityLimit(30, -10, { nightSky: 17 }).limitingMagnitude < v.limitingMagnitude);
	assert.equal(s.visibilityLimit(30, -10, { observerGain: 1 }).limitingMagnitude, v.limitingMagnitude + 1);
	for (const x of [-1, NaN, Infinity]) assert.throws(() => s.visibilityLimit(30, -10, { extinction: x }), RangeError);
	assert.throws(() => s.visibilityLimit(30, -4), RangeError);
});

test('instantaneous photometry and horizon masks', () => {
	const site = { lat: 40, lon: -75 };
	const jd = 2457613.901388889;
	const result = s.visibilityUT(jd, 'Sirius', site);
	assert(Math.abs(result.altitude - 3.972) < 0.001);
	assert.equal(result.visible, false);
	assert(result.fluxRatio < 1);
	assert.throws(() => s.visibilityUT(NaN, 3, site), RangeError);
	assert(s.visibilityUT(jd, 'Sirius', site, { observerGain: 1 }).visible);
	assert(!s.visibilityUT(jd, 'Sirius', site, { observerGain: 1, minAltitude: 5 }).visible);
	assert.equal(s.visibilityUT(jd + 0.5, 'Sirius', site).margin, null);
	for (const key of [1, 14, NaN, { ra: 1, dec: 1 }]) assert.throws(() => s.visibilityUT(jd, key, site), RangeError);
	assert.throws(() => s.heliacalVisibilityUT(jd, 3, site, 'night'), RangeError);
	assert.equal(s.heliacalVisibilityUT(jd, 3, { lat: 89, lon: 0 }, 'dawn'), null);
});

test('fast scan reproduces exhaustive daily sampling for 96 searches including missing events', () => {
	const start = 2460676.5;
	for (const lat of [-45, -32, 0, 30, 40, 45])
		for (const key of [2, 3, 4, 5, 6, 'Sirius', 'Spica', 'Regulus']) {
			const site = { lat, lon: 31 };
			const star =
				typeof key === 'string' ? Object.values(s.starCatalog()).find((row) => row.name === key) : null;
			const dense = visibilityModel(
				site,
				{},
				(t) => s.positionTT(s.julianTT(t), 0, true),
				(t) => {
					const tt = s.julianTT(t);
					return star
						? { ...s.fixedStarTT(tt, star), mag: star.mag }
						: { ...s.positionTT(tt, key, true), mag: s.magnitudeTT(tt, key) };
				},
				s.siderealTimeUT
			);
			for (const event of ['dawn', 'dusk']) {
				const actual = s.heliacalVisibilityUT(start, key, site, event);
				assert.deepEqual(actual, dense.search(start, event, true));
				if (actual) {
					assert(actual.visible && actual.margin >= 0);
					assert.deepEqual(actual, s.visibilityUT(actual.jdUT, key, site));
				}
			}
		}
});
