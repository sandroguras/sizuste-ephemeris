// SPDX-License-Identifier: GPL-3.0-only
// The Phase 54 Jupiter center and track. Limits are about 1.3 to 2 times the errors measured after
// the model was frozen, so they catch a regression and are not accuracy targets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { orbitalDistancesTT, planetCenteredTT } from '../index.mjs';

const url = (path) => new URL('../' + path, import.meta.url);
const text = readFileSync(url('data/orbits.json'), 'utf8'),
	meta = JSON.parse(text),
	bytes = readFileSync(url('data/orbits.bin'));
const first = 2415020.5,
	end = 2488434.5,
	km = 149597870.7,
	mmps = (km * 1e6) / 86400;
const norm = (v) => Math.hypot(...v);
const state = (t) => planetCenteredTT(t, 5, 0);
function below(actual, limit, label) {
	assert.ok(actual < limit, `${label}: ${actual} is not below ${limit}`);
}

test('the Jupiter model keeps the pack compact', () => {
	const { terms, block, waves } = meta.centers[5],
		{ relativeTo, width, n, blocks, sizes } = meta.tracks[5];
	assert.equal(terms.length, 72);
	assert.equal(block ?? waves, undefined);
	assert.deepEqual([relativeTo, width, n], [7, 168, 11]);
	below(3 * blocks * sizes.reduce((a, b) => a + b, 0), 70000, 'track bytes');
	below(JSON.stringify(meta.centers[5]).length, 6000, 'center bytes');
	assert.ok(text.length <= 47083, 'metadata budget');
	// Close lines may not grow into large canceling amplitudes.
	below(Math.max(...terms.flatMap((r) => r.slice(1).map(Math.abs))), 200, 'largest amplitude km');
});

for (const name of ['orbits49.json', 'orbits50.json'])
	test('Jupiter stays close to JPL on ' + name, () => {
		for (const { tt, states, pairs } of JSON.parse(readFileSync(url('tests/fixtures/' + name), 'utf8'))) {
			const own = states.find((r) => r[0] === 5),
				pair = pairs.find(([a, b]) => Math.min(a, b) === 5 && Math.max(a, b) === 14),
				s = state(tt),
				r = orbitalDistancesTT(tt, 5, 14, { mass: 'horizons' });
			below(1000 * km * norm(s.position.map((x, i) => x - own[i + 1])), 16, tt + ' position m');
			below(mmps * norm(s.velocity.map((x, i) => x - own[i + 4])), 0.25, tt + ' velocity mm/s');
			below(km * Math.abs(r.minimum - pair[2]), 45, tt + ' minimum km');
			below(km * Math.abs(r.maximum - pair[3]), 45, tt + ' maximum km');
		}
	});

/** Independent decoder and recurrence for one stored segment: km and km/day. */
function segment(track, block, x) {
	const stride = 3 * track.blocks,
		radius = track.width / 2 + 1,
		out = [0, 0, 0, 0, 0, 0];
	let at = track.offset,
		[t0, t1, d0, d1] = [1, x, 0, 1];
	for (let k = 0; k < track.n; k++) {
		const size = track.sizes[k];
		if (k > 1) [t0, t1, d0, d1] = [t1, 2 * x * t1 - t0, d1, 2 * t1 + 2 * x * d1 - d0];
		const [T, D] = k ? [t1, d1] : [1, 0];
		for (let axis = 0; axis < 3; axis++) {
			const j = at + axis * track.blocks + block;
			let value = 0;
			for (let b = 0; b < size; b++) value += bytes[j + b * stride] * 256 ** b;
			if (bytes[j + (size - 1) * stride] >= 128) value -= 256 ** size;
			out[axis] += (value / 1e7) * T;
			out[axis + 3] += ((value / 1e7) * D) / radius;
		}
		at += size * stride;
	}
	return out;
}

test('neighboring Jupiter segments agree where they overlap', () => {
	const track = meta.tracks[5],
		radius = track.width / 2 + 1;
	for (let i = 0; i + 1 < track.blocks; i++)
		for (const day of [-1, 0, 1]) {
			const a = segment(track, i, (track.width / 2 + day) / radius),
				b = segment(track, i + 1, (day - track.width / 2) / radius),
				d = a.map((x, k) => x - b[k]);
			below(norm(d.slice(0, 3)), 0.001, `segment ${i} km`);
			below(norm(d.slice(3)) / 86.4, 1e-5, `segment ${i} m/s`);
		}
});

test('Jupiter is smooth across every boundary of both tracks it uses', () => {
	const h = 1 / 64,
		dates = new Set();
	for (const { width, blocks } of [meta.tracks[5], meta.tracks[7]])
		for (let i = 1; i < blocks; i++) {
			const t = meta.start + i * width;
			if (t > first + 1.1 && t < end - 1.1) dates.add(t);
		}
	assert.ok(dates.size > 1200);
	for (const t of dates)
		for (const c of [t - 1, t - 0.5, t, t + 0.5, t + 1]) {
			const [a, b, x, y] = [-2, -1, 1, 2].map((k) => state(c + k * h).position);
			const error = state(c).velocity.map((v, i) => (a[i] - 8 * b[i] + 8 * x[i] - y[i]) / (12 * h) - v);
			below(mmps * norm(error), 0.05, c + ' derivative mm/s');
		}
});

test('Jupiter works up to both ends of the range', () => {
	for (const t of [first, end - 2 ** -20]) assert.ok(state(t).position.every(Number.isFinite));
	for (const t of [first - 2 ** -20, end]) assert.throws(() => state(t), RangeError);
});
