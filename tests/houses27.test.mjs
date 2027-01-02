import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	housesARMC,
	houseName,
	housesUT,
	housesWithSpeedUT,
	ayanamshaTT,
	fixedStarTT,
	siderealPositionTT
} from '../index.mjs';
import grid from './fixtures/house-geometry.json' with { type: 'json' };
import angles from './fixtures/armc27.json' with { type: 'json' };
const delta = (a, b) => ((a - b + 540) % 360) - 180;
test('ARMC geometry matches independent plane intersections for all eleven fixture systems', () => {
	for (const [jd, lat, , , , rows] of grid) {
		const [theta, eps] = angles[jd];
		for (const [key, expected] of Object.entries(rows)) {
			assert.ok(houseName(key).length);
			const actual = housesARMC(theta + 360, lat, eps, key).cusps;
			expected.forEach((ref, i) => assert.ok(Math.abs(delta(actual[i], ref)) < 1e-9, key));
		}
	}
	assert.equal(housesARMC(0, 75, 23.4).systemUsed, 'porphyry');
	assert.throws(() => houseName('constructor'), RangeError);
	assert.throws(() => housesARMC(0, 40, NaN), RangeError);
});
test('Cusp speeds unwrap longitude, preserve whole signs and flag jumps', () => {
	const t = 2451545,
		h = 1 / 8192;
	for (const key of ['equal', 'placidus', 'whole-sign', 'carter', 'pullen-sr', 'pullen-sd']) {
		const at = (jd) => housesUT(jd, 42, 44, key, 'lahiri');
		const s = housesWithSpeedUT(t, 42, 44, key, 'lahiri');
		assert.deepEqual(s.cusps, at(t).cusps);
		const a = at(t - h),
			b = at(t + h);
		s.cuspSpeeds.forEach((v, i) =>
			assert.ok(v !== null && Math.abs(v - delta(b.cusps[i], a.cusps[i]) / (2 * h)) < 0.001)
		);
	}
	let left = t,
		right = t + 0.02;
	const asc = (jd) => housesUT(jd, 0, 0, 'whole-sign').cusps[0];
	while (asc(left) === asc(right)) right += 0.02;
	for (let i = 0; i < 32; i++) {
		const mid = (left + right) / 2;
		if (asc(left) === asc(mid)) left = mid;
		else right = mid;
	}
	assert.ok(housesWithSpeedUT(left, 0, 0, 'whole-sign').cuspSpeeds.every((x) => x === null));
});
test('True stellar and apparent epoch origins use the specified longitude', () => {
	const t = 2451545;
	for (const [star, longitude] of [
		['Regulus', 150],
		['Antares', 225],
		['Spica', 180]
	]) {
		const a = ayanamshaTT(t, { star, longitude });
		assert.ok(Math.abs(delta(fixedStarTT(t, star).lon - a, longitude)) < 1e-10);
		assert.equal(a, ayanamshaTT(t, star === 'Spica' ? 'true-chitra' : 'true-' + star.toLowerCase()));
	}
	const mode = { epochTT: 2435553.5, offset: 23.25 };
	assert.ok(Math.abs(delta(ayanamshaTT(t, mode), ayanamshaTT(t, 'icrc'))) < 1e-11);
	assert.ok(Number.isFinite(siderealPositionTT(t, 1, mode).speed));
	assert.throws(() => ayanamshaTT(t, { epochTT: NaN, offset: 1 }), RangeError);
});
