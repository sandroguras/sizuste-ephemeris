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
const rows = load('orbits47.json');
const earth = 14,
	outer = [7, 8],
	ids = [2, 3, 4, 5, 6, 7, 8, 9, 14];
const km = 149597870.7,
	mps = (km * 1000) / 86400,
	options = { mass: 'horizons' };
// The new grid exercises both planet centers and Earth-relative bounds.
const limits = {
	km: 0.01,
	mps: 0.0004,
	pairKm: 0.8,
	pairMps: 0.003,
	boundKm: { 7: 120, 8: 500 },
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

test('the Phase 47 fixture holds 40 complete new epochs', () => {
	const prior = ['42', '44', '44b', '45', '45b', '46', '46b'].map((name) => `orbits${name}.json`);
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

test('Uranus and Neptune match JPL on new dates from the Sun and from every planet', () => {
	for (const row of rows)
		for (const id of outer) {
			const own = reference(row, id);
			for (const center of [0, ...ids]) {
				if (center === id) continue;
				const other = reference(row, center),
					s = relative(row.tt, id, center),
					position = subtract(own.position, other.position),
					label = [row.tt, id, 'from', center].join(' ');
				const kmLimit = center ? limits.pairKm : limits.km;
				below(km * error(s.position, position), kmLimit, label + ' km');
				below(
					mps * error(s.velocity, subtract(own.velocity, other.velocity)),
					center ? limits.pairMps : limits.mps,
					label + ' m/s'
				);
				below(km * Math.abs(s.distance - Math.hypot(...position)), kmLimit, label + ' range');
			}
		}
});

test('both velocities are the derivatives of their positions and match JPL', () => {
	// A five-point stencil. A binary step keeps the shifted Julian dates exact.
	const h = 1 / 64;
	for (const row of rows)
		for (const id of outer) {
			const at = (k) => relative(row.tt + k * h, id, 0).position;
			const [a, b, c, d] = [-2, -1, 1, 2].map(at);
			const derivative = a.map((x, i) => (x - 8 * b[i] + 8 * c[i] - d[i]) / (12 * h));
			const label = row.tt + ' ' + id;
			below(
				mps * error(derivative, relative(row.tt, id, 0).velocity),
				limits.derivativeMps,
				label + ' derivative'
			);
			below(mps * error(derivative, reference(row, id).velocity), limits.mps, label + ' JPL derivative');
		}
});

test('integrating the velocity propagates both planets across one day', () => {
	// Simpson's rule, stepping toward the middle of the supported range.
	// Resolve short curvature peaks near the four-day block edges at the same 2 m tolerance.
	const n = 128;
	for (const { tt } of rows)
		for (const id of outer) {
			const h = (tt < 2451545 ? 1 : -1) / n;
			const states = Array.from({ length: n + 1 }, (_, k) => relative(tt + k * h, id, 0));
			const end = states[0].position.map((x, axis) =>
				states.reduce((sum, s, k) => {
					const weight = k === 0 || k === n ? 1 : k % 2 ? 4 : 2;
					return sum + (weight * h * s.velocity[axis]) / 3;
				}, x)
			);
			below(km * error(end, states[n].position), limits.stepKm, `step ${tt} ${id}`);
		}
});

test('orbit bounds bracket the distance in either order and match JPL from Earth', () => {
	for (const row of rows)
		for (const [id, center] of [
			[7, earth],
			[8, earth],
			[7, 8]
		]) {
			const { tt } = row,
				label = [tt, id, center].join(' ');
			const a = ranges(tt, id, center, options),
				b = ranges(tt, center, id, options);
			assert.ok(Object.values(a).every(Number.isFinite), 'finite ' + label);
			assert.ok(a.minimum <= a.current && a.current <= a.maximum, 'bounds ' + label);
			assert.equal(a.current, relative(tt, id, center).distance);
			for (const key of ['minimum', 'maximum']) below(Math.abs(a[key] - b[key]), 1e-11, `${key} order ${label}`);
			if (center !== earth) continue;
			const pair = row.pairs.find(([p, q]) => (p === earth && q === id) || (p === id && q === earth));
			assert.ok(pair, 'pair ' + label);
			below(km * Math.abs(a.minimum - pair[2]), limits.boundKm[id], 'minimum JPL ' + label);
			below(km * Math.abs(a.maximum - pair[3]), limits.boundKm[id], 'maximum JPL ' + label);
		}
});

test('every public orbit function uses the same outer planet state', () => {
	for (const { tt } of rows)
		for (const id of outer) {
			const s = relative(tt, id, 0),
				r = ranges(tt, id, 0, options),
				e = elements(tt, id, options),
				label = tt + ' ' + id;
			below(km * Math.abs(Math.hypot(...heliocentricTT(tt, id).position) - s.distance), 1e-5, 'distance ' + label);
			assert.equal(r.current, s.distance);
			below(Math.abs(e.perihelion - r.minimum), 1e-11, 'perihelion ' + label);
			below(Math.abs(e.aphelion - r.maximum), 1e-11, 'aphelion ' + label);
		}
});

test('cached outer states stay private and independent of call order', () => {
	const calls = [
		...outer.flatMap((id) => [
			(tt) => relative(tt, id, 0),
			(tt) => relative(tt, id, earth),
			(tt) => ranges(tt, id, earth, options)
		]),
		(tt) => relative(tt, 8, 7)
	];
	// Uranus fills the one-epoch cache first in one order, Neptune in the other.
	const forward = (tt) => calls.map((call) => call(tt));
	const backward = (tt) =>
		calls
			.toReversed()
			.map((call) => call(tt))
			.reverse();
	const first = rows.map(({ tt }) => structuredClone(forward(tt)));
	for (let i = rows.length - 1; i >= 0; i--) {
		const { tt } = rows[i];
		const results = backward(tt);
		assert.deepEqual(results, first[i], 'reversed ' + tt);
		// Damage every returned vector.
		for (const s of results) {
			s.position?.fill(NaN);
			s.velocity?.fill(NaN);
		}
		assert.deepEqual(forward(tt), first[i], 'repeat ' + tt);
		// Alternating epochs must not reuse a stale state.
		const j = (i + 1) % rows.length;
		assert.deepEqual(backward(rows[j].tt), first[j], 'switch ' + rows[j].tt);
		assert.deepEqual(backward(tt), first[i], 'return ' + tt);
	}
});
