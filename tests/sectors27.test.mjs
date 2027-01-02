// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import test from 'node:test';
import { fixedStarTT, julianTT, lookupStar, siderealTimeUT, timedGauquelinUT, toHorizon } from '../index.mjs';

const site = { lat: 35, lon: -90 };
const t0 = 2451545;
const second = 1 / 86400;

// Altitude computed without the observer used by the sector code.
function altitude(jd, star, { lat, lon }) {
	const { ra, dec } = fixedStarTT(julianTT(jd), star);
	return toHorizon(ra, dec, siderealTimeUT(jd, lon), lat)[1];
}
function crossings(star, where, offset, start, end) {
	const f = (t) => altitude(t, star, where) + offset;
	const found = [];
	const n = Math.ceil((end - start) * 96);
	for (let i = 0; i < n; i++) {
		let a = start + ((end - start) * i) / n,
			b = start + ((end - start) * (i + 1)) / n;
		const rising = f(b) > 0;
		if (f(a) > 0 === rising) continue;
		for (let k = 0; k < 40; k++) {
			const mid = (a + b) / 2;
			if (f(mid) > 0 === rising) b = mid;
			else a = mid;
		}
		found.push({ jd: (a + b) / 2, rising });
	}
	return found;
}

test('star sectors match directly computed horizon crossings', () => {
	// The last two sites use the high-latitude event search.
	for (const [star, where] of [
		['Spica', site],
		['Sirius', { lat: -33, lon: 151 }],
		['Spica', { lat: 70, lon: 25 }],
		['Vega', { lat: 45, lon: 10 }]
	])
		for (const [method, refraction, offset] of [
			[2, undefined, 0],
			[3, undefined, 34 / 60],
			[3, 1.5, 1.5],
			[4, undefined, 0],
			[5, undefined, 34 / 60]
		]) {
			const events = crossings(star, where, offset, t0 - 1.1, t0 + 2.1);
			for (let i = 0; i < 8; i++) {
				const jd = t0 + i / 8;
				const before = events.findLast((e) => e.jd <= jd),
					after = events.find((e) => e.jd > jd);
				const expected = (before.rising ? 1 : 19) + (18 * (jd - before.jd)) / (after.jd - before.jd);
				const value = timedGauquelinUT(jd, star, where, method, refraction);
				assert.ok(Math.abs(value - expected) < 1e-5, `${star} ${where.lat} ${method}: ${value} ${expected}`);
			}
		}
});

test('sectors change where the direct altitude crosses the horizon', () => {
	for (const [method, offset] of [
		[2, 0],
		[3, 34 / 60]
	]) {
		const events = crossings('Spica', site, offset, t0, t0 + 1.1);
		assert.ok(events.some((e) => e.rising) && events.some((e) => !e.rising));
		for (const { jd, rising } of events) {
			assert.ok(Math.abs(altitude(jd, 'Spica', site) + offset) < 1e-6);
			const before = timedGauquelinUT(jd - second, 'Spica', site, method);
			const after = timedGauquelinUT(jd + second, 'Spica', site, method);
			assert.ok(Math.abs(before - (rising ? 37 : 19)) < 0.002 && before < (rising ? 37 : 19));
			assert.ok(Math.abs(after - (rising ? 1 : 19)) < 0.002 && after > (rising ? 1 : 19));
		}
	}
});

test('names, designations, catalog keys and star data agree', () => {
	const { key, row } = lookupStar('Spica');
	const { ra, dec, pmRa, pmDec, parallax, radialVelocity } = row;
	const expected = timedGauquelinUT(t0, 'Spica', site);
	assert.ok(expected >= 1 && expected < 37);
	for (const target of [
		key,
		'HIP 65474',
		'67 Virginis',
		'Alpha Vir',
		row,
		{ ra, dec, pmRa, pmDec, parallax, radialVelocity }
	])
		assert.equal(timedGauquelinUT(t0, target, site), expected);
	assert.equal(typeof timedGauquelinUT(t0, { ra: 10, dec: 5 }, site), 'number');
});

test('stars have no limb offset or diurnal parallax', () => {
	for (const where of [site, { lat: 70, lon: 25 }]) {
		const at = (method, height = 0, refraction) =>
			timedGauquelinUT(t0, 'Spica', { ...where, height }, method, refraction);
		assert.equal(at(4), at(2));
		assert.equal(at(5), at(3));
		assert.equal(at(3, 0, 0), at(2));
		assert.notEqual(at(3), at(2));
		assert.equal(at(2, 3000), at(2));
	}
});

test('stars that do not rise and set return null', () => {
	for (const method of [2, 3, 4, 5]) {
		for (const lat of [90, -90])
			for (const star of ['Spica', 'Sirius', 'Vega'])
				assert.equal(timedGauquelinUT(t0, star, { lat, lon: 0 }, method), null);
		assert.equal(timedGauquelinUT(t0, 'Vega', { lat: 60, lon: 0 }, method), null);
		assert.equal(timedGauquelinUT(t0, 'Sirius', { lat: 80, lon: 0 }, method), null);
	}
});

test('star sectors cover the full date range and reject invalid input', () => {
	for (const where of [site, { lat: 70, lon: 25 }])
		for (const jd of [2415021.75, 2488433.249]) {
			const value = timedGauquelinUT(jd, 'Spica', where);
			assert.ok(value >= 1 && value < 37);
		}
	for (const jd of [NaN, 2415021.7, 2488433.25]) assert.throws(() => timedGauquelinUT(jd, 'Spica', site), RangeError);
	for (const target of ['Unknown star', '', null, undefined, { ra: 0, dec: 91 }, { ra: NaN, dec: 0 }])
		assert.throws(() => timedGauquelinUT(t0, target, site), RangeError);
	for (const method of [0, 1, 6, NaN]) assert.throws(() => timedGauquelinUT(t0, 'Spica', site, method), RangeError);
	for (const refraction of [-1, 3, NaN])
		assert.throws(() => timedGauquelinUT(t0, 'Spica', site, 3, refraction), RangeError);
	assert.throws(() => timedGauquelinUT(t0, 'Spica', { lat: 91, lon: 0 }), RangeError);
});
