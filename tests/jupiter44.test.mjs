// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planetCenteredTT as relative, orbitalDistancesTT as ranges, heliocentricTT } from '../index.mjs';
const load = (name) => JSON.parse(readFileSync(new URL('fixtures/' + name, import.meta.url), 'utf8'));
const rows = load('orbits44.json');
const jupiter = 5,
	earth = 14,
	ids = [2, 3, 4, 5, 6, 7, 8, 9, 14];
const km = 149597870.7,
	mps = (km * 1000) / 86400;
// Regression limits for the worst epoch.
const limits = { km: 0.08, mps: 0.002, pairKm: 0.8, pairMps: 0.006, derivativeMps: 0.0005 };
const error = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]));
const reference = (row, id) => {
	const s = id ? row.states.find((r) => r[0] === id) : Array(9).fill(0);
	return { position: s.slice(1, 4), velocity: s.slice(4, 7) };
};
const subtract = (a, b) => a.map((x, i) => x - b[i]);
function below(actual, limit, label) {
	assert.ok(actual < limit, `${label}: ${actual} is not below ${limit}`);
}

test('the Jupiter fixture holds 48 complete epochs unseen in Phase 42', () => {
	const seen = new Set(load('orbits42.json').map((r) => r.tt));
	assert.equal(rows.length, 48);
	for (const { tt, states } of rows) {
		assert.ok(tt >= 2415020.5 && tt < 2488434.5 && !seen.has(tt), 'epoch ' + tt);
		seen.add(tt);
		assert.deepEqual(
			states.map((r) => r[0]).sort((a, b) => a - b),
			ids
		);
		assert.ok(states.flat().every(Number.isFinite), 'states ' + tt);
	}
});

test('Jupiter matches JPL from the Sun and from every planet', () => {
	for (const row of rows) {
		const own = reference(row, jupiter);
		for (const center of [0, ...ids]) {
			if (center === jupiter) continue;
			const other = reference(row, center),
				s = relative(row.tt, jupiter, center),
				label = row.tt + ' from ' + center;
			const position = subtract(own.position, other.position);
			below(km * error(s.position, position), center ? limits.pairKm : limits.km, label + ' km');
			below(
				mps * error(s.velocity, subtract(own.velocity, other.velocity)),
				center ? limits.pairMps : limits.mps,
				label + ' m/s'
			);
			below(km * Math.abs(s.distance - Math.hypot(...position)), limits.pairKm, label + ' range');
		}
	}
});

test('Jupiter velocity is the derivative of its position and matches JPL', () => {
	// A five-point stencil. A binary step keeps the shifted Julian dates exact.
	const h = 1 / 64;
	for (const row of rows) {
		const at = (k) => relative(row.tt + k * h, jupiter, 0).position;
		const [a, b, c, d] = [-2, -1, 1, 2].map(at);
		const derivative = a.map((x, i) => (x - 8 * b[i] + 8 * c[i] - d[i]) / (12 * h));
		below(
			mps * error(derivative, relative(row.tt, jupiter, 0).velocity),
			limits.derivativeMps,
			row.tt + ' derivative'
		);
		below(mps * error(derivative, reference(row, jupiter).velocity), limits.mps, row.tt + ' JPL derivative');
	}
});

test('the moving ecliptic keeps the Jupiter distance', () => {
	for (const { tt } of rows) {
		const moving = Math.hypot(...heliocentricTT(tt, jupiter).position);
		below(km * Math.abs(moving - relative(tt, jupiter, 0).distance), 1e-5, 'distance ' + tt);
	}
});

test('Earth and Jupiter orbit bounds bracket the distance in either order', () => {
	for (const row of rows) {
		const a = ranges(row.tt, jupiter, earth, { mass: 'horizons' }),
			b = ranges(row.tt, earth, jupiter, { mass: 'horizons' });
		assert.ok(a.minimum <= a.current && a.current <= a.maximum, 'bounds ' + row.tt);
		assert.equal(a.current, relative(row.tt, jupiter, earth).distance);
		for (const key of ['minimum', 'maximum']) assert.ok(Math.abs(a[key] - b[key]) < 1e-11, key + ' ' + row.tt);
	}
});
