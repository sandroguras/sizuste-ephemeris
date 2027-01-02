// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {
	extendedChartUT,
	extendedMinorTT,
	futureHousesUT,
	futureLongitudeTT,
	historicalHousesUT,
	historicalLongitudeTT,
	preciseLongitudeTT
} from '../index.mjs';

const ranges = [
	{ start: 2378527.5, end: 2415020.5, houses: historicalHousesUT, luminary: historicalLongitudeTT },
	{ start: 2488434.5, end: 2524228.5, houses: futureHousesUT, luminary: futureLongitudeTT }
];
const names = [
	'sun',
	'moon',
	'mercury',
	'venus',
	'mars',
	'jupiter',
	'saturn',
	'uranus',
	'neptune',
	'pluto',
	'ceres',
	'pallas',
	'juno',
	'vesta',
	'chiron'
];
const minorIds = [1, 2, 3, 4, 2060];
const norm = (x) => ((x % 360) + 360) % 360;
const difference = (a, b) => norm(a - b + 180) - 180;
const sin = (x) => Math.sin((x * Math.PI) / 180);
const dates = ({ start, end }, count) =>
	Array.from({ length: count }, (_, i) => start + 10 + ((end - start - 20) * i) / (count - 1));

test('extended charts combine the matching houses and longitude sources', () => {
	for (const range of ranges) {
		for (const jd of dates(range, 7)) {
			const deltaT = 123.4;
			const chart = extendedChartUT(jd, deltaT, 41.7, 44.8, 'koch');
			const jdTT = jd + deltaT / 86400;
			assert.deepEqual(Object.keys(chart).sort(), ['bodies', 'houses', 'jdTT']);
			assert.equal(chart.jdTT, jdTT);
			assert.deepEqual(chart.houses, range.houses(jd, deltaT, 41.7, 44.8, 'koch'));
			assert.deepEqual(
				chart.bodies.map((b) => b.name),
				names
			);
			chart.bodies.forEach((b, i) => {
				const source =
					i < 2
						? range.luminary(jdTT, i)
						: i < 10
							? preciseLongitudeTT(jdTT, i)
							: extendedMinorTT(jdTT, minorIds[i - 10]);
				assert.deepEqual(Object.keys(b).sort(), ['house', 'lon', 'name', 'retrograde', 'speed']);
				assert.equal(b.lon, source.lon, b.name);
				assert.equal(b.speed, source.speed, b.name);
				assert.equal(b.retrograde, b.speed < 0, b.name);
				assert.ok(b.lon >= 0 && b.lon < 360, b.name);
			});
		}
	}
});

test('the Sun agrees with an independent low-precision solar theory', () => {
	for (const range of ranges) {
		for (const jd of dates(range, 200)) {
			const { jdTT, bodies } = extendedChartUT(jd, 60, 0, 0);
			const t = (jdTT - 2451545) / 36525;
			const mean = 280.46646 + t * (36000.76983 + 0.0003032 * t);
			const anomaly = 357.52911 + t * (35999.05029 - 0.0001537 * t);
			const centre =
				(1.914602 - t * (0.004817 + 0.000014 * t)) * sin(anomaly) +
				(0.019993 - 0.000101 * t) * sin(2 * anomaly) +
				0.000289 * sin(3 * anomaly);
			const expected = mean + centre - 0.00569 - 0.00478 * sin(125.04 - 1934.136 * t);
			assert.ok(Math.abs(difference(bodies[0].lon, expected)) < 0.02, `JD ${jdTT}`);
		}
	}
});

test('speeds and retrograde flags match the change in longitude', () => {
	const h = 0.01;
	const retrograde = new Set();
	for (const range of ranges) {
		for (const jd of dates(range, 60)) {
			const at = (t) => extendedChartUT(t, 0, 10, 20).bodies;
			const before = at(jd - h);
			const after = at(jd + h);
			at(jd).forEach((b, i) => {
				const speed = difference(after[i].lon, before[i].lon) / (2 * h);
				assert.ok(Math.abs(speed - b.speed) < 1e-3, `${b.name} ${jd}: ${speed}, ${b.speed}`);
				if (b.retrograde) retrograde.add(b.name);
			});
		}
	}
	assert.ok(!retrograde.has('sun') && !retrograde.has('moon'));
	assert.ok(retrograde.has('saturn') && retrograde.has('chiron'));
});

test('Delta T moves the bodies and UT1 turns the houses', () => {
	for (const range of ranges) {
		const jd = range.start + 1000;
		const a = extendedChartUT(jd, 0, 41.7, 44.8);
		// A quarter day is exact in binary, so both charts have the same TT.
		const b = extendedChartUT(jd - 0.25, 21600, 41.7, 44.8);
		assert.equal(a.jdTT, b.jdTT);
		const states = (chart) => chart.bodies.map(({ name, lon, speed }) => ({ name, lon, speed }));
		assert.deepEqual(states(a), states(b));
		assert.ok(Math.abs(difference(a.houses.mc, b.houses.mc)) > 60);
		assert.notDeepEqual(
			a.bodies.map((x) => x.house),
			b.bodies.map((x) => x.house)
		);
	}
});

test('houses from 0 Aries are the signs, including both sides of each cusp', () => {
	for (const range of ranges) {
		const sun = (jd) => extendedChartUT(jd, 0, 41.7, 44.8, 'aries').bodies[0];
		for (const jd of dates(range, 40)) {
			for (const b of extendedChartUT(jd, 0, 41.7, 44.8, 'aries').bodies) {
				assert.equal(b.house, Math.floor(b.lon / 30) + 1, b.name);
			}
		}
		const seen = new Set();
		for (let day = 0; day < 366; day++) {
			let low = range.start + 100 + day;
			let high = low + 1;
			const first = sun(low).house;
			if (sun(high).house === first) continue;
			// Narrow the crossing to adjacent Julian dates.
			for (;;) {
				const middle = (low + high) / 2;
				if (middle === low || middle === high) break;
				if (sun(middle).house === first) low = middle;
				else high = middle;
			}
			const next = (first % 12) + 1;
			const cusp = (next - 1) * 30;
			assert.equal(sun(high).house, next);
			const left = difference(sun(low).lon, cusp);
			const right = difference(sun(high).lon, cusp);
			assert.ok(left < 0 && left > -1e-6, `before ${cusp}: ${left}`);
			assert.ok(right >= 0 && right < 1e-6, `after ${cusp}: ${right}`);
			seen.add(next);
		}
		assert.equal(seen.size, 12);
	}
});

test('polar houses are assigned only where the cusps go round once', () => {
	const found = { forward: 0, backward: 0, ambiguous: 0 };
	for (const range of ranges) {
		for (const system of ['placidus', 'topocentric', 'regiomontanus', 'campanus']) {
			for (const lat of [-80, 50, 80]) {
				for (let hour = 0; hour < 24; hour++) {
					const label = `${system} ${lat} ${hour}`;
					const chart = extendedChartUT(range.start + 2000 + hour / 24, 0, lat, 0, system);
					const { cusps } = chart.houses;
					// The widths in one direction add up to one turn only for a proper division.
					const widths = (sign) => cusps.map((c, i) => norm(sign * (cusps[(i + 1) % 12] - c)));
					const single = (sign) => Math.abs(widths(sign).reduce((a, b) => a + b, 0) - 360) < 1e-6;
					const sign = single(1) ? 1 : single(-1) ? -1 : 0;
					found[sign === 1 ? 'forward' : sign ? 'backward' : 'ambiguous']++;
					for (const b of chart.bodies) {
						if (!sign) {
							assert.equal(b.house, null, `${label} ${b.name}`);
							continue;
						}
						assert.ok(Number.isInteger(b.house) && b.house >= 1 && b.house <= 12, `${label} ${b.name}`);
						const depth = norm(sign * (b.lon - cusps[b.house - 1]));
						assert.ok(depth < widths(sign)[b.house - 1], `${label} ${b.name}`);
					}
				}
			}
		}
	}
	assert.ok(found.forward > 0 && found.backward > 0 && found.ambiguous > 0, JSON.stringify(found));
});

test('Placidus is the default and reports its polar fallback', () => {
	const jd = ranges[0].start + 500;
	assert.deepEqual(extendedChartUT(jd, 10, 50, 0), extendedChartUT(jd, 10, 50, 0, 'placidus'));
	assert.equal(extendedChartUT(jd, 10, 50, 0).houses.systemUsed, 'placidus');
	assert.equal(extendedChartUT(jd, 10, 75, 0).houses.systemUsed, 'porphyry');
});

test('extended charts use half-open UT1 and TT ranges', () => {
	for (const { start, end } of ranges) {
		for (const [jd, deltaT] of [
			[start, 0],
			[start + 1, -86400],
			[end - 1e-6, 0],
			[end - 1e-6, -200]
		]) {
			const { bodies } = extendedChartUT(jd, deltaT, 0, 0);
			assert.ok(bodies.every((b) => Number.isFinite(b.lon) && Number.isFinite(b.speed)));
		}
		for (const [jd, deltaT] of [
			[start - 1e-6, 0],
			[start - 1e-6, 200],
			[start, -1],
			[end, 0],
			[end, -200],
			[end - 1e-6, 1]
		]) {
			assert.throws(() => extendedChartUT(jd, deltaT, 0, 0), RangeError, `${jd}, ${deltaT}`);
		}
	}
	// UT1 and TT in different intervals.
	const span = (ranges[1].start - ranges[0].start) * 86400;
	assert.throws(() => extendedChartUT(ranges[0].start, span, 0, 0), RangeError);
	assert.throws(() => extendedChartUT(ranges[1].start, -span, 0, 0), RangeError);
	assert.throws(() => extendedChartUT(2451545, 64, 0, 0), RangeError);
});

test('extended charts reject invalid input', () => {
	const jd = ranges[1].start + 100;
	for (const value of [undefined, null, NaN, Infinity, '100']) {
		assert.throws(() => extendedChartUT(value, 0, 0, 0), RangeError, `date ${value}`);
		assert.throws(() => extendedChartUT(jd, value, 0, 0), RangeError, `Delta T ${value}`);
	}
	for (const [lat, lon] of [
		[90, 0],
		[NaN, 0],
		[0, 180.1],
		[0, NaN]
	]) {
		assert.throws(() => extendedChartUT(jd, 0, lat, lon), RangeError, `${lat}, ${lon}`);
	}
	assert.throws(() => extendedChartUT(jd, 0, 0, 0, 'unknown'), RangeError);
});
