// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planetCenteredTT as relative, orbitalDistancesTT as ranges, heliocentricTT } from '../index.mjs';
const load = (name) => JSON.parse(readFileSync(new URL('fixtures/' + name, import.meta.url), 'utf8'));
const rows = load('orbits45.json');
const earth = 14,
	outer = [7, 8],
	ids = [2, 3, 4, 5, 6, 7, 8, 9, 14];
const km = 149597870.7,
	mps = (km * 1000) / 86400;
// Ceilings for the worst epoch, set from the Phase 44 all-pairs errors.
const limits = { km: 0.8, mps: 0.003, derivativeMps: 0.0005 };
const subtract = (a, b) => a.map((x, i) => x - b[i]);
const error = (a, b) => Math.hypot(...subtract(a, b));
const reference = (row, id) => {
	const s = id ? row.states.find((r) => r[0] === id) : Array(9).fill(0);
	return { position: s.slice(1, 4), velocity: s.slice(4, 7) };
};
function below(actual, limit, label) {
	assert.ok(actual < limit, `${label}: ${actual} is not below ${limit}`);
}

test('the outer planet fixture holds 40 complete new epochs', () => {
	const seen = new Set(['orbits42.json', 'orbits44.json', 'orbits44b.json'].flatMap(load).map((r) => r.tt));
	assert.equal(rows.length, 40);
	for (const { tt, states } of rows) {
		assert.ok(tt >= 2415020.5 && tt < 2488434.5 && !seen.has(tt), 'epoch ' + tt);
		seen.add(tt);
		assert.deepEqual(
			states.map((r) => r[0]).sort((a, b) => a - b),
			ids
		);
		assert.ok(
			states.every((r) => r.length === 9 && r.every(Number.isFinite)),
			'states ' + tt
		);
	}
});

test('Uranus and Neptune match JPL from the Sun and from every planet', () => {
	for (const row of rows)
		for (const id of outer) {
			const own = reference(row, id);
			for (const center of [0, ...ids]) {
				if (center === id) continue;
				const other = reference(row, center),
					s = relative(row.tt, id, center),
					position = subtract(own.position, other.position),
					label = [row.tt, id, 'from', center].join(' ');
				below(km * error(s.position, position), limits.km, label + ' km');
				below(mps * error(s.velocity, subtract(own.velocity, other.velocity)), limits.mps, label + ' m/s');
				below(km * Math.abs(s.distance - Math.hypot(...position)), limits.km, label + ' range');
			}
		}
});

test('outer planet velocities are the derivatives of their positions and match JPL', () => {
	// A five-point stencil. A binary step keeps the shifted Julian dates exact.
	const h = 1 / 64;
	for (const row of rows)
		for (const id of outer)
			for (const center of [0, earth]) {
				const at = (k) => relative(row.tt + k * h, id, center).position;
				const [a, b, c, d] = [-2, -1, 1, 2].map(at);
				const derivative = a.map((x, i) => (x - 8 * b[i] + 8 * c[i] - d[i]) / (12 * h));
				const label = [row.tt, id, 'from', center].join(' ');
				below(
					mps * error(derivative, relative(row.tt, id, center).velocity),
					limits.derivativeMps,
					label + ' derivative'
				);
				const expected = subtract(reference(row, id).velocity, reference(row, center).velocity);
				below(mps * error(derivative, expected), limits.mps, label + ' JPL derivative');
			}
});

test('outer planet vectors reverse exactly', () => {
	for (const { tt } of rows)
		for (const id of outer)
			for (const center of [0, ...ids]) {
				if (center === id) continue;
				const s = relative(tt, id, center),
					back = relative(tt, center, id),
					label = [tt, id, center].join(' ');
				for (const key of ['position', 'velocity'])
					for (let i = 0; i < 3; i++) assert.equal(s[key][i] + back[key][i], 0, label + ' ' + key);
				assert.equal(s.distance, back.distance, label);
				assert.equal(s.distanceSpeed, back.distanceSpeed, label);
			}
});

test('the moving ecliptic keeps the outer planet distances', () => {
	for (const { tt } of rows)
		for (const id of outer) {
			const moving = Math.hypot(...heliocentricTT(tt, id).position);
			below(km * Math.abs(moving - relative(tt, id, 0).distance), 1e-5, `distance ${tt} ${id}`);
		}
});

test('outer orbit bounds bracket the distance in either order', () => {
	for (const { tt } of rows)
		for (const [id, center] of [
			[7, earth],
			[8, earth],
			[7, 8]
		]) {
			const a = ranges(tt, id, center, { mass: 'horizons' }),
				b = ranges(tt, center, id, { mass: 'horizons' }),
				label = [tt, id, center].join(' ');
			assert.ok(Object.values(a).every(Number.isFinite), label);
			assert.ok(a.minimum <= a.current && a.current <= a.maximum, 'bounds ' + label);
			assert.equal(a.current, relative(tt, id, center).distance);
			for (const key of ['minimum', 'maximum']) below(Math.abs(a[key] - b[key]), 1e-11, key + ' ' + label);
		}
});
