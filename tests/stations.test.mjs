import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { findStations, positionTT } from '../index.mjs';
import fixtures from './fixtures/stations.json' with { type: 'json' };
import { stationFit } from '../scripts/ephemeris-lab/station-fit.mjs';
test('original JPL five-point station benchmark, TT seconds', () => {
	const errors = fixtures
		.map(({ id, jd, speed, acceleration, quadratic, cubic }) => {
			const events = findStations(positionTT, id, jd - 0.1, jd + 0.1);
			assert.equal(events.length, 1);
			let x = 0;
			for (let i = 0; i < 6; i++)
				x -=
					(speed + x * (acceleration + x * (quadratic + x * cubic))) /
					(acceleration + x * (2 * quadratic + 3 * x * cubic));
			return Math.abs(events[0].jd - jd - x) * 86400;
		})
		.sort((a, b) => a - b);
	assert.equal(errors.length, 64);
	const median = (errors[31] + errors[32]) / 2;
	assert(median < 8.7251 && errors[60] < 135 && errors[63] < 210);
});
test('station transitions preserve direction and agree with the derivative of longitude', () => {
	const bytes = readFileSync(new URL('../data/stations.bin', import.meta.url));
	assert.throws(() => stationFit(bytes.subarray(1)), RangeError);
	for (let k = 0; k < bytes.length; k += 31) {
		const id = bytes[k] - 128,
			t = bytes.readUInt32LE(k + 1) / 2;
		const events = findStations(positionTT, id, t - 1.25, t + 1.25);
		assert.equal(events.length, 1);
		assert(Math.abs(events[0].jd - t) < 0.625);
		for (const offset of [-1.125, -0.875, -0.625, 0, 0.625, 0.875, 1.125]) {
			const jd = t + offset,
				a = jd - 0.00001,
				b = jd + 0.00001;
			const v = positionTT(jd, id, true);
			const rate = (((positionTT(b, id).lon - positionTT(a, id).lon + 540) % 360) - 180) / (b - a);
			assert(Math.abs(rate - v.speed) < 1e-6);
			assert.equal(v.retrograde, v.speed < 0);
			assert(Number.isFinite(v.ra) && Number.isFinite(v.dec));
		}
	}
});
