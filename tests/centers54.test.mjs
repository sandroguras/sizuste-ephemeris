// SPDX-License-Identifier: GPL-3.0-only
// The fast evaluation of each planet center must equal the plain sum of its terms, computed here
// with Math.sin and Math.cos. With an all-zero track table and no waveform, the orbit function
// returns the center sum alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeHeliocentric } from '../scripts/ephemeris-lab/longitude.mjs';
const json = (name) => JSON.parse(readFileSync(new URL('../data/' + name, import.meta.url), 'utf8'));
const natal = json('natal.json'),
	meta = json('orbits.json');
const au = 149597870.7,
	zeros = new Uint8Array(meta.nutationOffset + 73431 * 4),
	{ start, end } = natal;
const engine = (id, { mean, terms }) => {
	const { fixed } = makeHeliocentric(natal, { ...meta, centers: { [id]: { mean, terms } } }, zeros);
	return (tt) => {
		const { position, velocity } = fixed(tt, id);
		return [...position, ...velocity].map((v) => v * au);
	};
};
/** TDB minus TT in days, as in the engine. */
function correction(tt) {
	const t = (tt - 2451545) / 36525,
		s = Math.sin;
	return (
		(1657 * s(628.3076 * t + 6.2401) + 22 * s(575.3385 * t + 4.297) + 14 * s(1256.6152 * t + 6.1969) +
			5 * s(606.9777 * t + 4.0212) + 5 * s(52.9691 * t + 0.4444) + 2 * s(21.3299 * t + 5.5431) +
			10 * t * s(628.3076 * t + 4.249)) / 86400e6
	);
}
const plain = ({ mean, terms }) => (tt) => {
	const time = tt - 2451545 + correction(tt),
		out = [...mean, 0, 0, 0];
	for (const [w, ...a] of terms) {
		const c = Math.cos(w * time),
			s = Math.sin(w * time);
		for (let k = 0; k < 3; k++) {
			out[k] += a[k] * c + a[k + 3] * s;
			out[k + 3] += w * (a[k + 3] * c - a[k] * s);
		}
	}
	return out;
};
/** Largest difference in km and km/day. */
function worst(a, b, dates) {
	const out = [0, 0];
	for (const tt of dates) {
		const p = a(tt),
			q = b(tt),
			d = p.map((v, i) => v - q[i]);
		assert.ok(d.every(Number.isFinite));
		out[0] = Math.max(out[0], Math.hypot(...d.slice(0, 3)));
		out[1] = Math.max(out[1], Math.hypot(...d.slice(3)));
	}
	return out;
}
const dates = [];
for (let i = 0; i <= 10000; i++) dates.push(start + ((end - start) * i) / 10000);
// Dates crowding both ends and J2000, where every phase is small.
for (const edge of [start, 2451545, end])
	for (let k = -40; k <= 40; k++) {
		const tt = edge + Math.sign(k) * 2 ** (Math.abs(k) / 2 - 20);
		if (tt >= start && tt <= end) dates.push(tt);
	}

for (const [name, id] of Object.entries({ Jupiter: 5, Saturn: 6, Uranus: 7, Neptune: 8, Pluto: 9 }))
	test(`the fast ${name} center equals the plain sum over the whole range`, () => {
		const model = meta.centers[id],
			[position, velocity] = worst(engine(id, model), plain(model), dates);
		// Two micrometers, and two micrometers per day.
		assert.ok(position < 2e-9, `position ${position} km`);
		assert.ok(velocity < 2e-9, `velocity ${velocity} km/day`);
	});

// The archived Phase 44 Neptune center holds lines of up to 1e11 rad/day, far outside the range
// where the fast phase reduction is exact.
test('centers with very fast lines fall back to the plain sum', () => {
	const archived = JSON.parse(readFileSync(new URL('fixtures/outer44.json', import.meta.url), 'utf8'))[8];
	for (const model of [archived, { mean: [0, 0, 0], terms: [[-1e6, 1, 2, 3, 4, 5, 6]] }]) {
		const [position, velocity] = worst(engine(8, model), plain(model), dates),
			speed = Math.max(...model.terms.map(([w, ...a]) => Math.abs(w) * Math.hypot(...a)));
		assert.ok(position < 2e-9, `position ${position} km`);
		assert.ok(velocity < 2e-9 + 1e-14 * speed, `velocity ${velocity} km/day`);
	}
});

// 80 rad/day is four times the fastest released line and just below the fallback.
test('the fast sum is accurate up to the limit of its range', () => {
	const model = { mean: [0, 0, 0], terms: [[80, 1, 0, 0.5, 0, 1, 0.5], [-80, 0, 1, 0, 1, 0, 0]] },
		[position, velocity] = worst(engine(8, model), plain(model), dates);
	assert.ok(position < 2e-14, `position ${position} km`);
	assert.ok(velocity < 2e-12, `velocity ${velocity} km/day`);
});

test('the comparison detects one term that is off by ten micrometers', () => {
	for (const [id, inside] of [
		[6, (w) => w > 0.3939577 && w < 0.3939584],
		[7, (w) => w > 1]
	]) {
		const changed = structuredClone(meta.centers[id]);
		changed.terms.find((t) => inside(t[0]))[1] += 1e-8;
		assert.ok(worst(engine(id, changed), plain(meta.centers[id]), dates)[0] > 9e-9);
	}
});

test('a center without terms is its mean', () => {
	assert.deepEqual(engine(5, { mean: [1, 2, 3], terms: [] })(2451545).map((v) => Math.round(v * 1e6) / 1e6), [1, 2, 3, 0, 0, 0]);
});
