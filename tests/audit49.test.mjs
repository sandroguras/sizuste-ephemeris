// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planetCenteredTT as relative, orbitalDistancesTT as ranges } from '../index.mjs';
import {
	audit,
	loadRows,
	metrics,
	priorEpochs,
	residuals,
	summary,
	validate,
	verify
} from '../scripts/check49.mts';

const rows = loadRows(),
	prior = priorEpochs();
const saved = () => JSON.parse(readFileSync(new URL('../benchmarks/audit49.json', import.meta.url), 'utf8'));
const earth = 14,
	outer = [5, 6, 7, 8, 9];
const km = 149597870.7,
	mps = (km * 1000) / 86400,
	options = { mass: 'horizons' };
// Broad sanity limits already used by earlier phases. The artifact records the measured errors.
const limits = { km: 0.8, mps: 0.006, boundKm: 4000 };
const subtract = (a, b) => a.map((x, i) => x - b[i]);
const error = (a, b) => Math.hypot(...subtract(a, b));
function below(actual, limit, label) {
	assert.ok(actual < limit, `${label}: ${actual} is not below ${limit}`);
}

test('the survey holds 96 complete epochs absent from every earlier fixture', () => {
	validate(rows, prior);
	// One date per equal stratum. The draw is in TDB, which stays within 2 ms of TT.
	const width = 73414 / 96,
		slack = 1e-7;
	for (const [k, { tt }] of rows.entries()) {
		const low = 2415020.5 + k * width;
		assert.ok(tt >= low - slack && tt < low + width + slack, 'stratum ' + k);
	}
});

test('validation rejects damaged fixtures', () => {
	const cases = {
		'missing epoch': [(r) => r.pop(), /epoch count/],
		'repeated epoch': [(r) => (r[1].tt = r[0].tt), /Repeated epoch/],
		'earlier epoch': [(r) => (r[0].tt = [...prior][0]), /already used/],
		'unsupported epoch': [(r) => (r[0].tt = 2488434.5), /Unsupported epoch/],
		'invalid epoch': [(r) => (r[0].tt = NaN), /Unsupported epoch/],
		'missing body': [(r) => r[0].states.pop(), /Invalid bodies/],
		'invalid state': [(r) => (r[0].states[4][5] = null), /Invalid state/],
		'missing pair': [(r) => r[0].pairs.pop(), /Invalid pairs/],
		'repeated pair': [(r) => (r[0].pairs[0] = r[0].pairs[1].slice()), /Invalid pairs/],
		'invalid bound': [(r) => (r[0].pairs[3][2] = NaN), /Invalid bounds/],
		'swapped bounds': [(r) => r[0].pairs[3].push(...r[0].pairs[3].splice(2).reverse()), /Invalid bounds/]
	};
	for (const [name, [damage, expected]] of Object.entries(cases)) {
		const copy = structuredClone(rows);
		damage(copy);
		assert.throws(() => validate(copy, prior), expected, name);
	}
});

test('summaries use the midpoint median and nearest-rank p95', () => {
	const samples = Array.from({ length: 96 }, (_, i) => ({ tt: 1000 + i, error: i + 1 }));
	assert.deepEqual(summary(samples.toReversed()), { median: 48.5, p95: 92, max: 96, worstTT: 1095 });
	assert.deepEqual(summary(samples.slice(0, 3)), { median: 2, p95: 3, max: 3, worstTT: 1002 });
	assert.throws(() => summary([]), /Invalid samples/);
	assert.throws(() => summary([{ tt: 1, error: NaN }]), /Invalid samples/);
});

test('residuals are reported in metres, mm/s and km', () => {
	const row = structuredClone(rows[0]),
		{ tt } = row;
	for (const id of outer) {
		// Put the reference a known offset away from the computed state.
		const state = row.states.find((r) => r[0] === id),
			pair = row.pairs.find(([a, b]) => (a === id && b === earth) || (a === earth && b === id)),
			s = relative(tt, id, 0),
			r = ranges(tt, id, earth, options);
		const offset = [3, 4, 12];
		state.splice(1, 3, ...s.position.map((x, i) => x + offset[i] / km));
		state.splice(4, 3, ...s.velocity.map((v, i) => v + offset[i] / mps));
		pair[2] = r.minimum - 7 / km;
		pair[3] = r.maximum + 9 / km;
		const e = residuals(row, id);
		for (const [metric, expected] of Object.entries({ position: 13000, velocity: 13000, minimum: 7, maximum: 9 }))
			below(Math.abs(e[metric] - expected), 0.01, `${id} ${metric}`);
	}
});

test('forward and reversed vectors match JPL for every pair', () => {
	for (const { tt, states, pairs } of rows) {
		const reference = new Map(states.map((r) => [r[0], r]));
		for (const [id, center] of pairs) {
			const label = [tt, id, center].join(' '),
				p = reference.get(id),
				q = reference.get(center),
				a = relative(tt, id, center),
				b = relative(tt, center, id);
			for (const key of ['position', 'velocity'])
				assert.deepEqual(
					a[key],
					b[key].map((x) => -x),
					`${key} ${label}`
				);
			assert.equal(a.distance, b.distance, label);
			below(km * error(a.position, subtract(p.slice(1, 4), q.slice(1, 4))), limits.km, 'km ' + label);
			below(mps * error(a.velocity, subtract(p.slice(4, 7), q.slice(4, 7))), limits.mps, 'm/s ' + label);
		}
	}
});

test('distance bounds bracket every pair in either order and match JPL', () => {
	for (const { tt, pairs } of rows)
		for (const [id, center, low, high] of pairs) {
			const label = [tt, id, center].join(' '),
				a = ranges(tt, id, center, options),
				b = ranges(tt, center, id, options);
			assert.ok(Object.values(a).every(Number.isFinite), 'finite ' + label);
			assert.ok(a.minimum <= a.current && a.current <= a.maximum, 'bracket ' + label);
			assert.equal(a.current, relative(tt, id, center).distance);
			for (const key of ['minimum', 'maximum']) below(Math.abs(a[key] - b[key]), 1e-11, `${key} order ${label}`);
			below(km * Math.abs(a.minimum - low), limits.boundKm, 'minimum ' + label);
			below(km * Math.abs(a.maximum - high), limits.boundKm, 'maximum ' + label);
		}
});

test('outer planets respect the TT range and supported bodies', () => {
	const t = rows[0].tt;
	for (const fn of [relative, ranges])
		for (const id of outer) {
			for (const date of [2415020.5, 2488434.499]) assert.doesNotThrow(() => fn(date, id, earth));
			for (const args of [
				[NaN, id, earth],
				[2415020.499, id, earth],
				[2488434.5, id, earth],
				[t, id, id],
				[t, id, 10],
				[t, id + 0.5, earth]
			])
				assert.throws(() => fn(...args), RangeError, args.join(' '));
		}
});

test('cached outer states stay private and independent of call order', () => {
	const calls = outer.flatMap((id) => [
		(tt) => relative(tt, id, 0),
		(tt) => relative(tt, id, earth),
		(tt) => relative(tt, earth, id),
		(tt) => ranges(tt, id, earth, options)
	]);
	// Jupiter fills the one-epoch cache first in one order, Pluto in the other.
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

test('the committed audit reproduces and rejects altered values', () => {
	const current = audit(rows);
	verify(saved(), current);
	assert.equal(current.version, '0.48.0');
	assert.equal(current.epochs, 96);
	assert.deepEqual(
		current.planets.map((p) => p.name),
		['Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto']
	);
	// Each worst date must itself give the reported maximum.
	for (const [i, planet] of current.planets.entries())
		for (const metric of metrics) {
			const { median, p95, max, worstTT } = planet[metric],
				row = rows.find((r) => r.tt === worstTT);
			assert.ok(median <= p95 && p95 <= max, planet.name + ' ' + metric);
			assert.equal(residuals(row, outer[i])[metric], max, planet.name + ' ' + metric);
		}
	for (const damage of [
		(a) => (a.version = '0.49.0'),
		(a) => (a.extra = 1),
		(a) => a.planets.pop(),
		(a) => a.planets.reverse(),
		(a) => (a.planets[0].position.median += 0.1),
		(a) => (a.planets[1].velocity.max += 1e-4),
		(a) => (a.planets[2].minimum.p95 = null),
		(a) => (a.planets[3].maximum.worstTT = rows[0].tt - 1),
		(a) => delete a.planets[4].maximum
	]) {
		const copy = structuredClone(current);
		damage(copy);
		assert.throws(() => verify(copy, current), assert.AssertionError);
	}
});
