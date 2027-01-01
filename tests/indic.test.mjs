// SPDX-License-Identifier: GPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
	ayanamshaTT,
	housesUT,
	julianTT,
	panchangaTT,
	panchangaDay,
	panchangaTransitions,
	siderealPositionTT,
	buildChart
} from '../index.mjs';
import { systems, norm } from '../scripts/ephemeris-lab/natal/houses.mjs';
import { transitions } from '../sidereal.mjs';
const fixture = (name) => JSON.parse(readFileSync('tests/fixtures/' + name + '.json'));
function close(x, y, limit = 0.000003) {
	const error = Math.abs(norm(x - y + 180) - 180) * 3600;
	assert.ok(error < limit, error + ' arcseconds');
}
test('ERFA true axes and vector geometry, including southern latitudes', () => {
	for (const [jd, lat, lon, tt, l, rows] of fixture('house-geometry')) {
		assert.equal(julianTT(jd), tt);
		close(ayanamshaTT(tt), l);
		for (const [system, ref] of Object.entries(rows)) {
			const actual = housesUT(jd, lat, lon, system);
			ref.forEach((v, i) => close(actual.cusps[i], v));
		}
	}
});
test('fifteen chart systems, sidereal whole signs, fallback and invalid inputs', () => {
	assert.equal(systems.length, 15);
	for (const system of systems) {
		const input = { jdUT: 2451545, lat: 37, lon: -33 };
		const chart = buildChart({
			...input,
			timeKnown: true,
			settings: { houseSystem: system, node: 'mean', zodiac: 'tropical' }
		});
		assert.equal(chart.houseSystemUsed, system);
		const a = housesUT(2451545, 37, -33, system, 'lahiri');
		a.cusps.forEach((x, i) => close(x, a.cusps[(i + 6) % 12] + 180));
		if (system === 'whole-sign') assert.equal(a.cusps[0], 30 * Math.floor(a.asc / 30));
	}
	assert.equal(housesUT(2451545, 70, 0).systemUsed, 'porphyry');
	for (const args of [
		[2451545, 90, 0],
		[2451545, 0, 181],
		[2451545, 0, 0, 'unknown']
	])
		assert.throws(() => housesUT(...args), RangeError);
});
test('ayanamsha anchors and apparent stellar zero point', () => {
	for (const [t, rows] of fixture('offsets'))
		for (const [name, ref] of Object.entries(rows)) close(ayanamshaTT(t, name), ref);
	close(ayanamshaTT(2435553.5), 23.25 + 0.658 / 3600);
	close(ayanamshaTT(2451545, 'true-chitra'), 23.83615005206);
	assert.throws(() => ayanamshaTT(2451545, 'unknown'), RangeError);
	assert.throws(() => ayanamshaTT(2488434.5), RangeError);
});
test('JPL apparent longitudes with Lahiri and signed speed', () => {
	for (const [t, l, s, m] of fixture('sidereal')) {
		close(ayanamshaTT(t), l);
		close(siderealPositionTT(t, 0).lon, s, 0.0025);
		close(siderealPositionTT(t, 1).lon, m, 0.007);
	}
	for (let i = 0; i < 10; i++) {
		const at = (t) => siderealPositionTT(t, i);
		const rate = (norm(at(2451545.001).lon - at(2451544.999).lon + 180) - 180) / 0.002;
		assert.ok(Math.abs(at(2451545).speed - rate) < 0.0001);
	}
});
test('2024 TT transitions and half-open searches', () => {
	const all = panchangaTransitions(2460310.5, 2460676.5);
	for (const [kind, expected] of Object.entries(fixture('panchanga'))) {
		const actual = all.filter((x) => x.kind === kind);
		assert.equal(actual.length, expected.length);
		expected.forEach((t, i) => {
			assert.ok(Math.abs(t - actual[i].jdTT) * 86400 < 0.01);
			assert.equal(panchangaTT(t + 0.00001)[kind], actual[i].index);
		});
	}
	const a = 2460310.5,
		b = a + 5,
		c = all[3].jdTT;
	assert.deepEqual([...panchangaTransitions(a, c), ...panchangaTransitions(c, b)], panchangaTransitions(a, b));
	assert.throws(() => panchangaTransitions(b, a), RangeError);
	const wrap = transitions((t) => [0, 357 + (t - a) * 12], a, a + 0.5);
	assert.deepEqual(
		wrap.map((e) => e.index),
		[1, 1, 1, 1]
	);
});
test('local Monday dawn, fixed UTC offset, polar night', () => {
	const p = panchangaDay(2460310.5, 5.5, { lat: 28, lon: 77 });
	assert.equal(p.vara, 1);
	assert.equal(p.tithi, 20);
	assert.equal(p.karanaName, 'Taitila');
	assert.equal(panchangaDay(2460310.5, 1, { lat: 80, lon: 15 }), null);
	assert.throws(() => panchangaDay(2460310, 1, { lat: 0, lon: 0 }), RangeError);
});
