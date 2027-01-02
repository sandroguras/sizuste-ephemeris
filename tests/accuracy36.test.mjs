// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { limbLongitudeTT, preciseLongitudeTT } from '../index.mjs';
const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const rows = read('./fixtures/limb36.json');
const previous = read('./fixtures/limb35.json');
const near = rows.filter((r) => !r[8] && r[6] > 1 && r[6] <= 3);
const report = read('../benchmarks/limb36.json');
const difference = (a, b) => (((a - b + 540) % 360) - 180) * 3600;

test('Phase 36 holds out every remaining conjunction at a distinct off-grid epoch', () => {
	assert.deepEqual(
		rows.slice(0, previous.length),
		previous.map((r) => [...r.slice(0, 8), 1])
	);
	const bytes = readFileSync(new URL('../data/windows30.bin', import.meta.url));
	const fresh = rows.slice(previous.length);
	let index = 0;
	for (let i = 8; i < bytes.length; i += 208) {
		const id = bytes.readUInt32LE(i),
			center = bytes.readDoubleLE(i + 4);
		if (previous.some((r) => r[0] === id && Math.abs(center - r[1]) <= 6)) continue;
		const r = fresh[index++];
		assert.equal(r[8], 0);
		assert.equal(r[0], id);
		assert(Math.abs(r[1] - center) < 0.75);
		assert.equal((r[1] * 2048) % 2, 1);
	}
	assert.equal(index, fresh.length);
	assert.equal(index, 1717);
	assert.equal(near.length, 285);
});

test('limb reader matches unrounded near-limb planet-center samples on both sets', () => {
	for (const [id, t, , , longitude, speed, radius] of rows) {
		if (radius <= 1 || radius > 3) continue;
		const actual = limbLongitudeTT(t, id);
		assert(Math.abs(difference(actual.lon, longitude)) < 0.000003);
		assert(Math.abs(actual.speed - speed) * 3600 < 0.00002);
	}
});

test('frozen Horizons positions and rates reproduce the measured advantage over Swiss', () => {
	const direct = read('./fixtures/horizons36.json');
	assert.equal(direct.length, near.length);
	const errors = { position: [], speed: [] };
	direct.forEach(([id, t, , , , , a, b, c, d, e], i) => {
		assert.deepEqual([id, t], near[i].slice(0, 2));
		const actual = limbLongitudeTT(t, id);
		errors.position.push(Math.abs(difference(actual.lon, c)));
		errors.speed.push(Math.abs(actual.speed * 3600 - ((8 * difference(d, b) - difference(e, a)) * 256) / 12));
	});
	for (const [quantity, values] of Object.entries(errors)) {
		values.sort((a, b) => a - b);
		const summary = report.horizonsObserver[quantity];
		for (const [key, idx] of [
			['median', 142],
			['p95', 270],
			['max', 284]
		]) {
			assert(Math.abs(summary.limb[key] - values[idx]) < 1e-8);
			assert(values[idx] < summary.swiss[key]);
		}
	}
});

test('outside selected windows and on invalid inputs the base reader decides', () => {
	for (const t of [2400000, 2500000])
		for (let id = 2; id <= 9; id++) assert.deepEqual(limbLongitudeTT(t, id), preciseLongitudeTT(t, id));
	for (const [t, id] of [
		[2451545, 2],
		[NaN, 2],
		[2400000, 1],
		[2400000, 10]
	])
		assert.throws(() => limbLongitudeTT(t, id), RangeError);
});
