// SPDX-License-Identifier: GPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as sz from '../index.mjs';
import { createNatal } from '../scripts/ephemeris-lab/natal/engine.mjs';
import { paginate } from '../scripts/ephemeris-lab/natal/pages.mjs';
const fixture = (name) => JSON.parse(readFileSync('tests/fixtures/' + name + '.json'));
function close(a, b, eps = 1e-9) {
	assert.ok(Math.abs(a - b) < eps, a + ' vs ' + b);
}
function angle(a, b) {
	close(Math.sin(((a - b) * Math.PI) / 360), 0);
}
test('paged and compact coefficients produce identical states for every natal channel and block', () => {
	const meta = JSON.parse(readFileSync('data/natal.json')),
		bytes = readFileSync('data/natal.bin');
	const compact = createNatal(meta, bytes);
	const [info, converted] = paginate(meta, bytes);
	const paged = createNatal(info, converted);
	for (let i = 0; i < meta.blocks; i++) {
		const jd = Math.min(meta.end - 0.0001, Math.max(meta.start, meta.start + (i - 1) * meta.width + 0.125));
		for (const name of meta.names)
			assert.deepEqual(paged.bodyPosition(jd, name, 'tropical'), compact.bodyPosition(jd, name, 'tropical'));
	}
	for (const jd of [meta.start, meta.end - 0.0001, 2451545])
		assert.deepEqual(paged.skyFrame(jd, 90), compact.skyFrame(jd, 90));
});
test('apparent solar time agrees with Horizons and ERFA, including the date line', () => {
	for (const [t, g, e] of fixture('solar-time')) {
		close(sz.siderealTimeUT(t), g);
		close(sz.equationOfTime(t), e, 0.00045);
		for (const lon of [-180, 0, 179.99]) {
			const m = t + lon / 360;
			close(sz.apparentToMean(sz.meanToApparent(m, lon), lon), m);
		}
	}
	assert.throws(() => sz.meanToApparent(2451545, 181), RangeError);
	assert.throws(() => sz.equationOfTime(NaN), RangeError);
});
test('ERFA spherical state and local horizon rotations', () => {
	for (const [v, e, w, m, lat, az, alt] of fixture('rotations')) {
		const result = sz.rotateSky(v, e);
		result.forEach((x, i) => close(x, w[i]));
		sz.rotateSky(result, -e).forEach((x, i) => (i ? close(x, v[i]) : angle(x, v[i])));
		const [a, b] = sz.toHorizon(v[0], v[1], m, lat);
		angle(a, az);
		close(b, alt);
		const [ra, dec] = sz.fromHorizon(a, b, m, lat);
		angle(ra, v[0]);
		close(dec, v[1]);
	}
	assert.throws(() => sz.rotateSky([90, 90, 1], 0), RangeError);
	assert.throws(() => sz.toHorizon(0, 0, 0, 91), RangeError);
});
test('dry optical refraction versus ERFA from 15 to 89 degrees and inverse at horizon', () => {
	for (const [pressure, celsius, height, a, r] of fixture('refraction')) {
		const air = sz.atmosphere({ pressure, celsius, height });
		close(air.bending(a), r, 0.18 / 3600);
	}
	const air = sz.atmosphere();
	for (const alt of [0, 0.01, 0.1, 1, 10, 45, 89, 90]) close(air.apparent(air.geometric(alt)), alt);
	assert.equal(air.apparent(-2), null);
	assert.equal(sz.atmosphere({ pressure: 0 }).bending(0), 0);
	assert.throws(() => sz.atmosphere({ height: 20000 }), RangeError);
});
test('Horizons longitude and node crossings, including wrap', () => {
	for (const [kind, t, x, r] of fixture('crossings')) {
		const actual = kind === 'node' ? sz.nextMoonNodeTT(t).jdTT : sz.nextLongitudeTT(t, kind === 'sun' ? 0 : 1, x);
		close(actual, r, (kind === 'node' ? 0.3 : kind === 'sun' ? 0.05 : 0.012) / 86400);
	}
	assert.equal(sz.nextMoonNodeTT(2488434.49999999), null);
	assert.equal(sz.nextLongitudeTT(2488434.49999999, 0, 70), null);
	assert.throws(() => sz.nextLongitudeTT(2451545, 4, 0), RangeError);
});
test('heliocentric crossings bracket the start in both directions', () => {
	for (const id of [2, 3, 4, 5, 6, 7, 8, 9, 14]) {
		const t = 2451545;
		const state = sz.heliocentricTT(t + 1, id).position;
		const goal = (Math.atan2(state[1], state[0]) * 180) / Math.PI;
		close(sz.heliocentricCrossingTT(t, id, goal), t + 1, 1e-6);
		close(sz.heliocentricCrossingTT(t + 2, id, goal, -1), t + 1, 1e-6);
	}
	assert.throws(() => sz.heliocentricCrossingTT(2451545, 1, 0), RangeError);
});
test('planetary disk geometry against Horizons directions and distances', () => {
	for (const [t, id, e, p, d] of fixture('disks')) {
		const v = sz.phenomenaTT(t, id);
		close(v.elongation, e, 0.008 / 3600);
		close(v.phaseAngle, p, 0.016 / 3600);
		close(v.diameter, d, 0.00015 / 3600);
		close(v.illuminated, sz.illumination(sz.positionTT(t, 0), sz.positionTT(t, id)));
	}
});
test('perigee and apogee extrema follow Horizons range-rate signs', () => {
	for (const [start, t, kind] of fixture('apsides')) {
		const actual = sz.nextLunarApsisTT(start);
		assert.equal(actual.kind, kind);
		close(actual.jdTT, t, 7 / 86400);
		const next = sz.nextLunarApsisTT(actual.jdTT);
		assert.notEqual(next.kind, kind);
	}
	assert.equal(sz.nextLunarApsisTT(2488434.499999999), null);
});
