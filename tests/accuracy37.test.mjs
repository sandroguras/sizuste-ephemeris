// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { boundaryLongitudeTT, preciseLongitudeTT } from '../index.mjs';
const read = (file) => readFileSync(new URL('../' + file, import.meta.url));
const rows = JSON.parse(read('tests/fixtures/boundary37.json'));
const limb = read('data/limb36.bin'),
	edge = read('data/edge37.bin');
const gap = (x, y) => (((x - y + 540) % 360) - 180) * 3600;
test('all predicted crossings have three off-grid held-out pairs, disjoint from calibration', () => {
	const fit = JSON.parse(read('tests/fixtures/calibration37.json'));
	const keys = new Set(fit.map(([body, t]) => body + '/' + t.toFixed(7)));
	assert.equal(rows.length, 4920);
	assert.equal(new Set(rows.map(([body, t]) => body + '/' + t)).size, rows.length);
	for (const [id, t, , lon] of rows) {
		assert(!keys.has(id + '/' + t.toFixed(7)));
		assert(!Number.isInteger(t * 4));
		assert(lon >= 0 && lon < 360);
	}
	let n = 0,
		fade = 2700;
	for (let j = 8, i = 8; j < edge.length; j += 16, i += 276) {
		const t = limb.readDoubleLE(i + 4),
			id = limb.readUInt32LE(i);
		for (const side of [-1, 1]) {
			const [body, time, group] = rows[fade++];
			assert.equal(body, id);
			assert.equal(group, 'transition');
			assert((time - t) * side > 1.5 && (time - t) * side < 2);
		}
		const start = edge.readFloatLE(j + 8),
			end = edge.readFloatLE(j + 12);
		if (start === end) continue;
		for (const switchTime of [start, end]) {
			for (const seconds of [5, 30, 120]) {
				const [a, b] = rows.slice(n, n + 2);
				n += 2;
				assert.equal(a[0], id);
				assert.equal(b[0], id);
				assert.equal(a[2], 'inside');
				assert.equal(b[2], 'outside');
				assert(a[1] - t > start && a[1] - t < end);
				assert(b[1] - t < start || b[1] - t > end);
				assert(Math.abs((a[1] + b[1]) / 2 - t - switchTime) < 1e-8);
				assert(Math.abs(Math.abs(a[1] - b[1]) * 43200 - seconds) < 2);
			}
		}
	}
	assert.equal(n, 2700);
	assert.equal(fade, rows.length);
});
test('observer longitude and signed change across each switch match held-out Horizons samples', () => {
	const errors = rows.map(([id, t, group, lon]) => {
		const value = boundaryLongitudeTT(t, id);
		assert(Number.isFinite(value.speed));
		const error = gap(value.lon, lon);
		assert(Math.abs(error) < (group === 'transition' ? 0.026 : 0.0013));
		return error;
	});
	for (let i = 0; i < 2700; i += 2) assert(Math.abs(errors[i] - errors[i + 1]) < 0.0014);
});
test('boundary pack preserves the precise reader away from conjunctions', () => {
	for (const t of [2400000, 2500000])
		for (let id = 2; id <= 9; id++) assert.deepEqual(boundaryLongitudeTT(t, id), preciseLongitudeTT(t, id));
	for (const [t, id] of [
		[2451545, 2],
		[NaN, 2],
		[2400000, 1],
		[2400000, 10]
	])
		assert.throws(() => boundaryLongitudeTT(t, id), RangeError);
});
