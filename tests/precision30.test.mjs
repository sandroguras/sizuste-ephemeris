// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import stations from './fixtures/stations30.json' with { type: 'json' };
import rates from './fixtures/rates29.json' with { type: 'json' };
import solar from './fixtures/velocity30.json' with { type: 'json' };
import { historicalStationsTT, futureStationsTT, preciseLongitudeTT } from '../index.mjs';

test('independent three-day survey and daily search agree on every station and direction', () => {
	const errors = [];
	assert.equal(stations.length, 3605);
	for (const [find, start, end] of [
		[historicalStationsTT, 2378527.5, 2415020.5],
		[futureStationsTT, 2488434.5, 2524228.5]
	]) {
		for (let id = 2; id <= 9; id++) {
			const ref = stations.filter(([body, t]) => body === id && t >= start && t < end);
			const found = find(id, start, end);
			assert.equal(found.length, ref.length);
			found.forEach((s, i) => {
				assert.equal(s.retrograde, ref[i][2]);
				errors.push(Math.abs(s.jdTT - ref[i][1]) * 86400);
			});
		}
	}
	errors.sort((a, b) => a - b);
	assert.equal(errors.length, stations.length);
	assert(errors[1802] < 1.6 && errors[3424] < 75 && errors.at(-1) < 215);
});
test('solar windows preserve the original velocity accuracy and cover new off-grid epochs', () => {
	const errors = (rows) =>
		rows
			.map(([id, t, ...lon]) => {
				const [a, b, , d, e] = lon.map((v) => ((v - lon[2] + 540) % 360) - 180);
				return Math.abs(preciseLongitudeTT(t, id).speed - ((a - 8 * b + 8 * d - e) * 2) / 3) * 3600;
			})
			.sort((a, b) => a - b);
	const a = errors(rates.filter((r) => !r[1]).map(([id, , ...row]) => [id, ...row]));
	const b = errors(solar);
	assert.equal(a.length, 256);
	assert.equal(b.length, 321);
	assert(a[128] < 0.001 && a.at(-1) < 0.03);
	assert(b[160] < 0.001 && b[304] < 0.034 && b.at(-1) < 5.3);
});
