// SPDX-License-Identifier: GPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as s from '../index.mjs';
const jd = 2451545;
const near = (a, b) => assert(Math.abs(((a - b + 540) % 360) - 180) < 1e-8);
test('the numbered catalog preserves the original names and resolves each origin', () => {
	assert.equal(s.siderealModes.length, 47);
	assert.equal(new Set(s.ayanamshas).size, 50);
	for (const [id, key] of s.siderealModes.entries()) {
		for (const t of [2415020.5, jd, 2488434.49]) {
			const shift = s.ayanamshaTT(t, key);
			assert(shift >= 0 && shift < 360);
			assert.equal(s.ayanamshaTT(t, id), shift);
		}
		const p = s.siderealPositionTT(jd, 0, id);
		near(p.lon, s.positionTT(jd, 0).lon - s.ayanamshaTT(jd, id));
		assert(Number.isFinite(p.speed));
	}
	for (const bad of [-1, 0.2, 47, 255, NaN, 'constructor', '__proto__'])
		assert.throws(() => s.ayanamshaTT(jd, bad), RangeError);
});
test('rotating anchors track apparent stars and distinct galactic directions', () => {
	for (const t of [2420000, 2451545, 2479000]) {
		near(s.ayanamshaTT(t, 35), s.fixedStarTT(t, 'Shaula').lon - 240);
		near(s.ayanamshaTT(t, 39), s.fixedStarTT(t, 'Asellus Australis').lon - 103.49264221625);
		near(s.ayanamshaTT(t, 32) - s.ayanamshaTT(t, 33), 20 / 3);
		near(s.ayanamshaTT(t, 17) - s.ayanamshaTT(t, 40), 30);
	}
	near(s.ayanamshaTT(jd, 3) - s.ayanamshaTT(jd, 4), 21.01444 - 18.66096);
});
test('all house codes work through UT, rates and sidereal projection', () => {
	assert.equal(new Set(Object.values(s.houseCodes)).size, 24);
	for (const system of Object.values(s.houseCodes)) {
		const a = s.housesWithSpeedUT(jd, 42, 25, system);
		assert.equal(a.systemUsed, system);
		assert.equal(a.cuspSpeeds.length, system === 'gauquelin' ? 36 : 12);
		assert(a.cuspSpeeds.every(Number.isFinite));
		assert(s.houseName(system));
	}
	const tt = s.julianTT(jd),
		d = s.positionTT(tt, 0, true).dec;
	const sun = s.housesUT(jd, 42, 25, 'sunshine', 35);
	const alt = s.housesUT(jd, 42, 25, 'sunshine-makransky');
	sun.cusps.forEach((v, i) => near(v, alt.cusps[i] - s.ayanamshaTT(tt, 35)));
	assert.equal(s.futureHousesUT(2500000, 100, 40, 20, 'sunshine', d).systemUsed, 'sunshine');
	assert.equal(s.historicalHousesUT(2400000, 5, 40, 20, 'sunshine', d).systemUsed, 'sunshine');
	assert.throws(() => s.extendedChartUT(2400000, 5, 40, 20, 'gauquelin'), RangeError);
});
test('extended charts pass the supplied solar declination to Sunshine', () => {
	const a = s.extendedChartWithAspectsUT(2400000, 5, 40, 20, { system: 'sunshine', solarDeclination: 12 });
	const b = s.historicalHousesUT(2400000, 5, 40, 20, 'sunshine', 12);
	assert.deepEqual(a.houses.cusps, b.cusps);
});
