// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
	planetCenteredTT as relative,
	orbitalDistancesTT as ranges,
	orbitalElementsTT as elements,
	heliocentricTT
} from '../index.mjs';
const load = (name) => JSON.parse(readFileSync(new URL('fixtures/' + name, import.meta.url), 'utf8'));
const rows = load('orbits46.json');
const uranus = 7,
	earth = 14,
	ids = [2, 3, 4, 5, 6, 7, 8, 9, 14];
const km = 149597870.7,
	mps = (km * 1000) / 86400,
	options = { mass: 'horizons' };
// Ceilings for the worst epoch. Phase 45 peaked at 0.041 km and 0.0015 m/s from the Sun,
// and at 2437 km for the Earth bounds. Other pairs keep the Phase 45 test limits.
const limits = {
	km: 0.06,
	mps: 0.002,
	pairKm: 0.8,
	pairMps: 0.003,
	boundKm: 4000,
	derivativeMps: 0.0005,
	stepKm: 0.002
};
const subtract = (a, b) => a.map((x, i) => x - b[i]);
const error = (a, b) => Math.hypot(...subtract(a, b));
const reference = (row, id) => {
	const s = id ? row.states.find((r) => r[0] === id) : Array(9).fill(0);
	return { position: s.slice(1, 4), velocity: s.slice(4, 7) };
};
function below(actual, limit, label) {
	assert.ok(actual < limit, `${label}: ${actual} is not below ${limit}`);
}

test('the Uranus fixture holds 40 complete new epochs', () => {
	const prior = ['orbits42.json', 'orbits44.json', 'orbits44b.json', 'orbits45.json', 'orbits45b.json'];
	const seen = new Set(prior.flatMap(load).map((r) => r.tt));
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

test('Uranus matches JPL from the Sun and from every planet', () => {
	for (const row of rows) {
		const own = reference(row, uranus);
		for (const center of [0, ...ids]) {
			if (center === uranus) continue;
			const other = reference(row, center),
				s = relative(row.tt, uranus, center),
				position = subtract(own.position, other.position),
				label = row.tt + ' from ' + center;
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

test('Uranus velocity is the derivative of its position and matches JPL', () => {
	// A five-point stencil. A binary step keeps the shifted Julian dates exact.
	const h = 1 / 64;
	for (const row of rows) {
		const at = (k) => relative(row.tt + k * h, uranus, 0).position;
		const [a, b, c, d] = [-2, -1, 1, 2].map(at);
		const derivative = a.map((x, i) => (x - 8 * b[i] + 8 * c[i] - d[i]) / (12 * h));
		below(
			mps * error(derivative, relative(row.tt, uranus, 0).velocity),
			limits.derivativeMps,
			row.tt + ' derivative'
		);
		below(mps * error(derivative, reference(row, uranus).velocity), limits.mps, row.tt + ' JPL derivative');
	}
});

test('integrating the velocity propagates Uranus across one day', () => {
	// Simpson's rule, stepping toward the middle of the supported range.
	// Resolve short curvature peaks near the four-day block edges at the same 2 m tolerance.
	const n = 128;
	for (const { tt } of rows) {
		const h = (tt < 2451545 ? 1 : -1) / n;
		const states = Array.from({ length: n + 1 }, (_, k) => relative(tt + k * h, uranus, 0));
		const end = states[0].position.map((x, axis) =>
			states.reduce((sum, s, k) => {
				const weight = k === 0 || k === n ? 1 : k % 2 ? 4 : 2;
				return sum + (weight * h * s.velocity[axis]) / 3;
			}, x)
		);
		below(km * error(end, states[n].position), limits.stepKm, 'step ' + tt);
	}
});

test('Uranus orbit bounds match JPL and bracket the distance in either order', () => {
	for (const row of rows) {
		const { tt } = row;
		const a = ranges(tt, uranus, earth, options),
			b = ranges(tt, earth, uranus, options);
		assert.ok(Object.values(a).every(Number.isFinite), 'finite ' + tt);
		assert.ok(a.minimum <= a.current && a.current <= a.maximum, 'bounds ' + tt);
		assert.equal(a.current, relative(tt, uranus, earth).distance);
		const pair = row.pairs.find(([p, q]) => (p === earth && q === uranus) || (p === uranus && q === earth));
		assert.ok(pair, 'pair ' + tt);
		for (const [key, expected] of [
			['minimum', pair[2]],
			['maximum', pair[3]]
		]) {
			below(Math.abs(a[key] - b[key]), 1e-11, key + ' order ' + tt);
			below(km * Math.abs(a[key] - expected), limits.boundKm, key + ' JPL ' + tt);
		}
	}
});

test('every public orbit function uses the same Uranus state', () => {
	for (const { tt } of rows) {
		const s = relative(tt, uranus, 0),
			r = ranges(tt, uranus, 0, options),
			e = elements(tt, uranus, options);
		below(km * Math.abs(Math.hypot(...heliocentricTT(tt, uranus).position) - s.distance), 1e-5, 'distance ' + tt);
		assert.equal(r.current, s.distance);
		below(Math.abs(e.perihelion - r.minimum), 1e-11, 'perihelion ' + tt);
		below(Math.abs(e.aphelion - r.maximum), 1e-11, 'aphelion ' + tt);
	}
});

test('cached Uranus states stay private and independent of call order', () => {
	const read = (tt) => [
		relative(tt, uranus, 0),
		relative(tt, uranus, earth),
		relative(tt, 8, uranus),
		ranges(tt, uranus, earth, options)
	];
	const first = rows.map(({ tt }) => structuredClone(read(tt)));
	for (let i = rows.length - 1; i >= 0; i--) {
		const { tt } = rows[i];
		// Fill the one-epoch cache in another order, then damage every returned vector.
		const back = relative(tt, earth, uranus);
		for (const s of [back, ...read(tt).slice(0, 3)]) {
			s.position.fill(NaN);
			s.velocity.fill(NaN);
		}
		assert.deepEqual(read(tt), first[i], 'repeat ' + tt);
		// Alternating epochs must not reuse a stale state.
		const j = (i + 1) % rows.length;
		assert.deepEqual(read(rows[j].tt), first[j], 'switch ' + rows[j].tt);
		assert.deepEqual(read(tt), first[i], 'return ' + tt);
	}
});
