// SPDX-License-Identifier: GPL-3.0-only
// Saturn, Uranus, Neptune and Pluto across every Chebyshev segment boundary, and at the range ends.
// Random comparison dates can miss a bad segment join. Widths and offsets come from orbits.json, so
// these tests follow the tracks when they are repacked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planetCenteredTT } from '../index.mjs';
const url = (name) => new URL('../data/' + name, import.meta.url);
const meta = JSON.parse(readFileSync(url('orbits.json'), 'utf8')),
	bytes = readFileSync(url('orbits.bin'));
const outer = [6, 7, 8, 9],
	first = 2415020.5,
	end = 2488434.5,
	last = end - 2 ** -20;
const km = 149597870.7,
	mps = (km * 1000) / 86400;
const norm = (v) => Math.hypot(...v);

/** Independent decoder for the km coefficients, as axis by segment by degree. */
function decode({ n, blocks, sizes, offset }, data) {
	const stride = 3 * blocks,
		coeff = Array.from({ length: stride }, () => new Float64Array(n));
	for (let k = 0; k < n; k++) {
		for (let j = 0; j < stride; j++) {
			let value = 0;
			for (let b = 0; b < sizes[k]; b++) value += data[offset + b * stride + j] * 256 ** b;
			if (data[offset + (sizes[k] - 1) * stride + j] >= 128) value -= 256 ** sizes[k];
			coeff[j][k] = value / 1e7;
		}
		offset += sizes[k] * stride;
	}
	return coeff;
}
/** Chebyshev value and derivative by the forward recurrence. */
function chebyshev(c, x) {
	let [t0, t1, d0, d1] = [1, x, 0, 1],
		value = c[0] + c[1] * x,
		slope = c[1];
	for (let k = 2; k < c.length; k++) {
		[t0, t1, d0, d1] = [t1, 2 * x * t1 - t0, d1, 2 * t1 + 2 * x * d1 - d0];
		value += c[k] * t1;
		slope += c[k] * d1;
	}
	return [value, slope];
}
/** Largest disagreement between neighboring segments in their two-day overlap, in km and m/s. */
function mismatch(track, data) {
	const coeff = decode(track, data),
		{ width, blocks } = track,
		radius = width / 2 + 1,
		worst = { km: 0, mps: 0 };
	for (let i = 0; i + 1 < blocks; i++)
		for (const day of [-1, 0, 1]) {
			const d = [0, 1, 2].map((axis) => {
				const a = chebyshev(coeff[axis * blocks + i], (width / 2 + day) / radius),
					b = chebyshev(coeff[axis * blocks + i + 1], (day - width / 2) / radius);
				return [b[0] - a[0], (b[1] - a[1]) / radius];
			});
			worst.km = Math.max(worst.km, norm(d.map((x) => x[0])));
			worst.mps = Math.max(worst.mps, norm(d.map((x) => x[1])) / 86.4);
		}
	return worst;
}
const state = (tt, id) => planetCenteredTT(tt, id, 0);

/** Interior segment boundaries of a body, including those of the track it is stored against. */
function boundaries(id) {
	const own = meta.tracks[id],
		dates = new Set();
	for (const { width, blocks } of [own, ...(own.relativeTo === undefined ? [] : [meta.tracks[own.relativeTo]])])
		for (let i = 1; i < blocks; i++) {
			const t = meta.start + i * width;
			if (t > first + 1 && t < end - 1) dates.add(t);
		}
	return [...dates].sort((a, b) => a - b);
}
const label = (id, t) => `body ${id} at JD ${t}`;
function below(actual, limit, text) {
	assert.ok(actual < limit, `${text}: ${actual} is not below ${limit}`);
}

test('orbit tracks fill the binary exactly and cover the supported dates', () => {
	const tracks = Object.values(meta.tracks).sort((a, b) => a.offset - b.offset);
	let at = 0;
	for (const { offset, sizes, n, blocks, width } of tracks) {
		assert.equal(offset, at, 'track offset');
		assert.equal(sizes.length, n);
		at += 3 * blocks * sizes.reduce((a, b) => a + b, 0);
		assert.ok(meta.start < first && meta.start + width * blocks > end, 'track range');
	}
	assert.equal(meta.nutationOffset, at);
});

// The runtime blends neighbors over two days, which hides a bad join from a plain continuity test.
// Compare the stored segments directly. Saturn, Uranus and Pluto in 0.49.0 exceed these limits.
const joint = { km: 0.001, mps: 1e-5 };
for (const id of outer)
	test(`neighboring segments of body ${id} agree where they overlap`, () => {
		const worst = mismatch(meta.tracks[id], bytes);
		for (const unit of ['km', 'mps']) below(worst[unit], joint[unit], `body ${id} ${unit}`);
	});

test('the overlap comparison detects one displaced segment', () => {
	const track = meta.tracks[6],
		copy = Buffer.from(bytes);
	// Byte 3 of a constant term is worth 1.68 km.
	const at = track.offset + 3 * 3 * track.blocks + Math.floor(track.blocks / 2);
	copy[at] = copy[at] === 255 ? 254 : copy[at] + 1;
	assert.ok(mismatch(track, copy).km > 1);
});

for (const id of outer)
	test(`body ${id} is smooth across every segment boundary`, () => {
		const h = 2 ** -10,
			H = 1 / 32,
			dates = boundaries(id);
		assert.ok(dates.length > 300);
		for (const t of dates) {
			// The blend starts and ends one day either side of the boundary.
			for (const c of [t - 1, t, t + 1]) {
				const [a, b, x, y] = [-3, -1, 1, 3].map((k) => state(c + k * h, id));
				// Remove the motion expected over the gap, leaving only a jump.
				const position = x.position.map((p, i) => p - b.position[i] - h * (x.velocity[i] + b.velocity[i])),
					velocity = x.velocity.map((v, i) => v - b.velocity[i] - (y.velocity[i] - a.velocity[i]) / 3);
				below(km * norm(position), 1e-4, label(id, c) + ' position jump km');
				below(mps * norm(velocity), 1e-5, label(id, c) + ' velocity jump m/s');
			}
			for (const c of [t - 0.5, t, t + 0.5]) {
				const [a, b, x, y] = [-2, -1, 1, 2].map((k) => state(c + k * H, id).position);
				const error = state(c, id).velocity.map((v, i) => (a[i] - 8 * b[i] + 8 * x[i] - y[i]) / (12 * H) - v);
				below(mps * norm(error), 2e-5, label(id, c) + ' derivative m/s');
			}
		}
	});

test('outer planets stay consistent up to both ends of the range', () => {
	const weights = [-25, 48, -36, 16, -3];
	for (const id of outer) {
		for (const [edge, h] of [
			[first, 1 / 32],
			[last, -1 / 32]
		]) {
			const p = weights.map((_, k) => state(edge + k * h, id).position);
			const error = state(edge, id).velocity.map(
				(v, i) => weights.reduce((sum, w, k) => sum + w * p[k][i], 0) / (12 * h) - v
			);
			below(mps * norm(error), 1e-4, label(id, edge) + ' derivative m/s');
		}
		for (const t of [first - 2 ** -20, end]) assert.throws(() => state(t, id), RangeError, label(id, t));
	}
});
