// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dailyLongitudeTT, preciseLongitudeTT } from '../index.mjs';

// Broad sanity limits, not accuracy claims.
const MAX_SPEED = 2.5; // degrees/day
const MAX_MEDIAN_CONVERGENCE = 0.000001; // arcsec/day
const MAX_CONVERGENCE = 0.00001; // arcsec/day
const TOLERANCE = 2e-6; // the benchmark is rounded to six decimals

const load = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const rows = load('./fixtures/limb34.json');
const epochs = load('./fixtures/velocity30.json');
const benchmark = load('../benchmarks/limb34.json');

const gap = (x, y) => ((x - y + 540) % 360) - 180;
function stats(values) {
	const x = values.map(Math.abs).sort((a, b) => a - b);
	return { count: x.length, median: (x[(x.length - 1) >> 1] + x[x.length >> 1]) / 2, max: x.at(-1) };
}
function matches(saved, values, label) {
	const current = stats(values);
	assert.equal(saved.count, current.count, label);
	for (const key of ['median', 'max'])
		assert.ok(
			Math.abs(saved[key] - current[key]) <= TOLERANCE,
			`${label} ${key}: ${saved[key]} vs ${current[key]}`
		);
}
/** Check the total and every body against the saved summary. */
function matchesSummary(saved, values, label) {
	matches(saved.total, values, label);
	const ids = [...new Set(rows.map((row) => row[0]))];
	assert.deepEqual(Object.keys(saved.byBody).map(Number), ids);
	for (const id of ids)
		matches(
			saved.byBody[id],
			values.filter((_, i) => rows[i][0] === id),
			`${label} body ${id}`
		);
}

test('limb34 reference keeps the velocity30 epochs in order', () => {
	assert.equal(rows.length, 321);
	assert.deepEqual(
		rows.map((row) => row.slice(0, 2)),
		epochs.map((row) => row.slice(0, 2))
	);
});
test('limb34 reference values are finite with plausible rates', () => {
	for (const row of rows) {
		assert.equal(row.length, 5);
		assert.ok(row.every(Number.isFinite));
		const [, , longitude, fine, coarse] = row;
		assert.ok(longitude >= 0 && longitude < 360);
		assert.ok(Math.abs(fine) < MAX_SPEED && Math.abs(coarse) < MAX_SPEED);
	}
});
test('limb34 reference speeds converge and the benchmark records it', () => {
	const change = rows.map(([, , , fine, coarse]) => (fine - coarse) * 3600);
	const { median, max } = stats(change);
	assert.ok(median < MAX_MEDIAN_CONVERGENCE, `median ${median}`);
	assert.ok(max < MAX_CONVERGENCE, `max ${max}`);
	matchesSummary(benchmark.reference.convergence, change, 'convergence');
	matchesSummary(
		benchmark.reference.horizonsPosition,
		rows.map((row, i) => gap(row[2], epochs[i][4]) * 3600),
		'Horizons position'
	);
});
for (const [name, read] of [
	['daily', dailyLongitudeTT],
	['precise', preciseLongitudeTT]
])
	test(`limb34 benchmark reflects the current ${name} reader`, () => {
		const current = rows.map(([id, t]) => read(t, id));
		matchesSummary(
			benchmark.position[name],
			rows.map((row, i) => gap(current[i].lon, row[2]) * 3600),
			`${name} position`
		);
		matchesSummary(
			benchmark.speed[name],
			rows.map((row, i) => (current[i].speed - row[3]) * 3600),
			`${name} speed`
		);
	});

test('report separates every stencil intersecting the solar disk', () => {
	const geometry = load('./fixtures/limb34-geometry.json');
	assert.equal(geometry.length, rows.length);
	const outside = rows.filter((_, i) => geometry[i][1] > 1);
	assert.equal(outside.length, 317);
	assert.deepEqual(
		benchmark.diskSamples.map((r) => [r.id, r.jdTT, r.behindSun]),
		rows.flatMap(([id, t], i) => (geometry[i][1] > 1 ? [] : [[id, t, geometry[i][2] === 1]]))
	);
	for (const [key, reader] of [
		['daily', dailyLongitudeTT],
		['precise', preciseLongitudeTT]
	]) {
		matches(
			benchmark.outsideDiskSpeed[key],
			outside.map(([id, t, , speed]) => (reader(t, id).speed - speed) * 3600),
			key
		);
	}
});
