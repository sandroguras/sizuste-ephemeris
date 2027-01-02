// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { orbitalElementsTT, lunarContactsTT, localLunarEclipseUT, julianTT } from '../index.mjs';
import angles from './fixtures/angles.json' with { type: 'json' };
import lunar from './fixtures/lunar-contacts.json' with { type: 'json' };
import sites from './fixtures/lunar-sites.json' with { type: 'json' };

test('JPL angular elements, apsidal distances and periods under the Horizons mass convention', () => {
	assert.equal(angles.length, 486);
	for (const [t, id, ...row] of angles) {
		const p = orbitalElementsTT(t, id, { mass: 'horizons' });
		[p.ascendingNode, p.argumentOfPerihelion, p.trueAnomaly, p.meanAnomaly].forEach((v, k) => {
			assert.ok(Math.abs(((v - row[k] + 540) % 360) - 180) * 3600 < 6);
		});
		assert.ok(Math.abs(p.perihelion - row[4]) < 0.00002);
		assert.ok(Math.abs(p.aphelion - row[5]) < 0.00003);
		assert.ok(Math.abs(p.period - row[6]) < 0.04);
	}
	assert.deepEqual(orbitalElementsTT(2451545, 5), orbitalElementsTT(2451545, 5, { mass: 'system' }));
	assert.throws(() => orbitalElementsTT(2451545, 5, { mass: 'other' }), RangeError);
});

test('all modeled lunar contacts over 1900–2100 match DE440s', () => {
	let n = 0;
	for (const ref of lunar) {
		const { times, type } = lunarContactsTT(Math.round(ref.peak * 4) / 4);
		assert.equal(type, ref.u2 ? 'total' : ref.u1 ? 'partial' : 'penumbral');
		assert.deepEqual(Object.keys(times).sort(), Object.keys(ref).sort());
		for (const [name, t] of Object.entries(times)) {
			assert.ok(Math.abs(t - ref[name]) * 86400 < 0.013);
			if (name !== 'peak') n++;
		}
	}
	assert.equal(n, 1826);
	assert.equal(lunarContactsTT(2460409.25), null);
	for (const seed of [NaN, 2415020, 2488435]) assert.throws(() => lunarContactsTT(seed), RangeError);
});

test('local altitudes and visibility match ERFA projections at five sites', () => {
	const events = new Map();
	for (const [t, lat, lon, phase, , alt, visible] of sites) {
		const key = [t, lat, lon].join(',');
		if (!events.has(key)) events.set(key, localLunarEclipseUT(t - 69.184 / 86400, { lat, lon }));
		const c = events.get(key).contacts.find((p) => p.phase === phase);
		assert.equal(c.visible, visible);
		assert.ok(Math.abs(c.altitude - alt) * 3600 < 0.03);
		assert.ok(Math.abs(julianTT(c.jdUT) - c.jdTT) < 1e-9);
	}
	assert.equal(events.size, 120);
});
test('a hidden peak can have visible phases before moonset or after moonrise', () => {
	const at = (lon) => localLunarEclipseUT(2459891.96, { lat: 35, lon });
	assert.equal(at(0).visible, false);
	assert.equal(at(-120).visible, true);
	for (const [lon, type] of [
		[75, 'rise'],
		[-90, 'set']
	]) {
		const { crossings, contacts, visible } = at(lon);
		assert.ok(visible);
		assert.equal(crossings[0].type, type);
		assert.ok(contacts[0].jdUT < crossings[0].jd && crossings[0].jd < contacts.at(-1).jdUT);
		assert.notEqual(contacts[0].visible, contacts.at(-1).visible);
	}
	assert.throws(() => at(181), RangeError);
	assert.equal(localLunarEclipseUT(2460409.25, { lat: 0, lon: 0 }), null);
});

test('lunar peak remains stable across seeds for the March 2024 penumbral eclipse', () => {
	const peak = 2460394.801410177;
	const times = [-0.15, -0.075, 0, 0.09, 0.17].map((dt) => lunarContactsTT(peak + dt).times.peak);
	// Allow two representable Julian day increments at this date.
	assert.ok((Math.max(...times) - Math.min(...times)) * 86400 < 0.0001);
});
