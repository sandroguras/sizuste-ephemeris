// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { dailyLongitudeTT, historicalStationsTT, futureStationsTT } from '../index.mjs';
import rows from './fixtures/rates29.json' with { type: 'json' };
test('daily tables reproduce off-grid JPL derivatives and station times', () => {
	const speeds = [],
		seconds = [];
	for (const [id, event, t, ...lon] of rows) {
		const [a, b, , d, e] = lon.map((v) => ((v - lon[2] + 540) % 360) - 180);
		const first = (a - 8 * b + 8 * d - e) / 12;
		if (!event) {
			speeds.push(Math.abs(dailyLongitudeTT(t, id).speed - first * 8) * 3600);
			continue;
		}
		const found = (t < 2415020.5 ? historicalStationsTT : futureStationsTT)(id, t - 1, t + 1);
		assert.equal(found.length, 1);
		const second = (-a + 16 * b + 16 * d - e) / 12;
		const third = (-a + 2 * b - 2 * d + e) / 2;
		const fourth = a - 4 * b - 4 * d + e;
		let x = 0;
		for (let i = 0; i < 5; i++)
			x -=
				(first + x * (second + x * (third / 2 + (x * fourth) / 6))) / (second + x * (third + (x * fourth) / 2));
		assert(Math.abs(x) < 2);
		assert.equal(found[0].retrograde, second < 0);
		seconds.push(Math.abs(found[0].jdTT - (t + x / 8)) * 86400);
	}
	for (const [values, median, p95, max] of [
		[speeds, 0.001, 0.02, 0.18],
		[seconds, 8, 120, 230]
	]) {
		values.sort((a, b) => a - b);
		assert.equal(values.length, 256);
		assert(values[128] < median && values[243] < p95 && values.at(-1) < max);
	}
});
test('the two optional grids cannot bridge the core range', () => {
	assert.throws(() => dailyLongitudeTT(2451545, 2), RangeError);
	assert.throws(() => dailyLongitudeTT(2400000, 1), RangeError);
	assert.throws(() => futureStationsTT(2, 2400000, 2400010), RangeError);
	assert.throws(() => historicalStationsTT(2, 2400000, 2500000), RangeError);
});
