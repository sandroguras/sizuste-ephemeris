// SPDX-License-Identifier: GPL-3.0-only
// Saturn's clustered terms must give the same sum as its terms evaluated one by one. With an
// all-zero track table, the orbit function returns the center model alone. Chunks of seven terms
// are too small to form a cluster. centers54.test.mjs compares every center with Math.sin and Math.cos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeHeliocentric } from '../scripts/ephemeris-lab/longitude.mjs';
const json = (name) => JSON.parse(readFileSync(new URL('../data/' + name, import.meta.url), 'utf8'));
const natal = json('natal.json'),
	meta = json('orbits.json');
const km = 149597870.7,
	zeros = new Uint8Array(meta.nutationOffset + 73431 * 4),
	{ mean, terms } = meta.centers[6];
const center = (model) => makeHeliocentric(natal, { ...meta, centers: { 6: model } }, zeros).fixed;
const fast = center({ mean, terms });
const plain = (mean, terms) => {
	const parts = [];
	for (let i = 0; i < terms.length; i += 7)
		parts.push(center({ mean: i ? [0, 0, 0] : mean, terms: terms.slice(i, i + 7) }));
	return (tt) => {
		const sum = { position: [0, 0, 0], velocity: [0, 0, 0] };
		for (const part of parts) {
			const state = part(tt, 6);
			for (const key of ['position', 'velocity']) state[key].forEach((v, i) => (sum[key][i] += v));
		}
		return sum;
	};
};
const exact = plain(mean, terms);
const start = natal.start,
	end = natal.end;
function worst(a, b, dates) {
	const out = { position: 0, velocity: 0 };
	for (const tt of dates) {
		const p = a(tt, 6),
			q = b(tt, 6);
		for (const key of ['position', 'velocity'])
			out[key] = Math.max(out[key], km * Math.hypot(...p[key].map((v, i) => v - q[key][i])));
	}
	return out;
}
const dates = [];
for (let i = 0; i <= 20000; i++) dates.push(start + ((end - start) * i) / 20000);
for (const edge of [start, 2451545, end])
	for (let k = -40; k <= 40; k++) {
		const tt = edge + Math.sign(k) * 2 ** (Math.abs(k) / 2 - 20);
		if (tt >= start && tt <= end) dates.push(tt);
	}

test('the Saturn center still holds the tight frequency cluster', () => {
	assert.equal(terms.length, 109);
	const rates = terms.map((t) => t[0]).filter((w) => w > 0.3939577 && w < 0.3939584);
	assert.equal(rates.length, 28);
});

test('the fast Saturn center equals the plain sum over the whole range', () => {
	const { position, velocity } = worst(fast, exact, dates);
	assert.ok(position < 2e-9, `position ${position} km`);
	assert.ok(velocity < 2e-9, `velocity ${velocity} km/day`);
});

test('the comparison detects a cluster term that is off by ten micrometers', () => {
	const shifted = structuredClone(terms),
		row = shifted.find((t) => t[0] > 0.3939577 && t[0] < 0.3939584);
	row[1] += 1e-8;
	assert.ok(worst(center({ mean, terms: shifted }), exact, dates).position > 9e-9);
});
