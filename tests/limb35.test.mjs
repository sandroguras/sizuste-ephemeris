// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dailyLongitudeTT, preciseLongitudeTT } from '../index.mjs';

const MAX_SPEED = 2.5; // degrees/day, a broad sanity limit
const TOLERANCE = 2e-6; // the benchmark is rounded to six decimals

const read = (path) => readFileSync(new URL(path, import.meta.url));
const load = (path) => JSON.parse(read(path));
const rows = load('./fixtures/limb35.json');
const epochs = load('./fixtures/velocity30.json').map((row) => row.slice(0, 2));
const benchmark = load('../benchmarks/limb35.json');
const groups = { original: rows.filter((r) => r[8] === 1), fresh: rows.filter((r) => r[8] === 0) };
const regions = {
	outside: (r) => r[6] > 1,
	justOutside: (r) => r[6] > 1 && r[6] <= 3,
	farther: (r) => r[6] > 3,
	disk: (r) => r[6] <= 1,
	all: () => true
};
const readers = { daily: dailyLongitudeTT, precise: preciseLongitudeTT };

const gap = (x, y) => ((x - y + 540) % 360) - 180;
const speedError = (name, [id, t, , , , speed]) => (readers[name](t, id).speed - speed) * 3600;
function close(saved, current, label) {
	assert.ok(Number.isFinite(saved) && Math.abs(saved - current) <= TOLERANCE, `${label}: ${saved} vs ${current}`);
}
function matches(saved, values, label) {
	assert.equal(saved.count, values.length, label);
	if (!values.length) return assert.deepEqual(saved, { count: 0, median: null, p95: null, max: null }, label);
	const x = values.map(Math.abs).sort((a, b) => a - b);
	close(saved.median, (x[(x.length - 1) >> 1] + x[x.length >> 1]) / 2, `${label} median`);
	close(saved.p95, x[Math.ceil(0.95 * x.length) - 1], `${label} p95`);
	close(saved.max, x.at(-1), `${label} max`);
}

test('limb35 rows are complete, finite and plausible', () => {
	for (const [i, row] of rows.entries()) {
		const label = `row ${i}`;
		assert.equal(row.length, 9, label);
		assert.ok(row.every(Number.isFinite), label);
		const [id, , baseLon, baseSpeed, lon, speed, radii, behind, old] = row;
		assert.ok(Number.isInteger(id) && id >= 2 && id <= 9, label);
		assert.ok(
			[baseLon, lon].every((x) => x >= 0 && x < 360),
			label
		);
		assert.ok(
			[baseSpeed, speed].every((x) => Math.abs(x) < MAX_SPEED),
			label
		);
		assert.ok(radii > 0 && [behind, old].every((x) => x === 0 || x === 1), label);
	}
});
test('limb35 keeps the original epochs in order and adds distinct ones', () => {
	assert.equal(epochs.length, 321);
	assert.deepEqual(
		groups.original.map((row) => row.slice(0, 2)),
		epochs
	);
	assert.ok(groups.fresh.length > 0);
	assert.equal(new Set(rows.map(([id, t]) => `${id}:${t}`)).size, rows.length);
});
test('limb35 fresh epochs avoid every pack sample', () => {
	// Take every grid from its own header, so no phase is assumed.
	function avoids(id, first, step, count) {
		for (const [body, t] of groups.fresh) {
			const k = (t - first) / step;
			if (body === id && k >= 0 && k < count)
				assert.ok(!Number.isInteger(k), `body ${id} at ${t} is a pack sample`);
		}
	}
	const windows = read('../data/windows30.bin');
	for (let pos = 8; pos < windows.length; pos += 208)
		avoids(windows.readUInt32LE(pos), windows.readDoubleLE(pos + 4) - 6, 0.25, 49);
	for (const period of ['past', 'future']) {
		const daily = read(`../data/${period}-daily29.bin`);
		let pos = 8;
		for (let id = 2; id <= 9; id++) {
			const count = daily.readUInt32LE(pos + 12);
			avoids(id, daily.readDoubleLE(pos), daily.readUInt32LE(pos + 8), count);
			pos += 16 + 4 * count;
		}
		assert.equal(pos, daily.length);
	}
});
test('limb35 benchmark is complete', () => {
	assert.deepEqual(benchmark.epochs, { original: groups.original.length, fresh: groups.fresh.length });
	assert.equal(benchmark.swissCallsVerified, rows.length);
	for (const [group, all] of Object.entries(groups)) {
		assert.deepEqual(Object.keys(benchmark[group]), Object.keys(regions));
		for (const [region, inside] of Object.entries(regions))
			for (const metric of ['position', 'speed', 'uncorrectedSpeed']) {
				const saved = benchmark[group][region][metric];
				assert.deepEqual(Object.keys(saved), ['daily', 'precise', 'swiss']);
				// Swiss is not loaded in tests, so only check the shape of its results.
				const { count, ...values } = saved.swiss;
				assert.equal(count, all.filter(inside).length);
				assert.deepEqual(Object.keys(values), ['median', 'p95', 'max']);
				assert.ok(Object.values(values).every((x) => (count ? Number.isFinite(x) && x >= 0 : x === null)));
			}
	}
});
test('limb35 benchmark summarizes the center corrections by body', () => {
	const ids = [...new Set(rows.map((row) => row[0]))].sort((a, b) => a - b);
	assert.deepEqual(Object.keys(benchmark.corrections).map(Number), ids);
	for (const id of ids) {
		const body = rows.filter((row) => row[0] === id),
			saved = benchmark.corrections[id];
		matches(
			saved.position,
			body.map((r) => gap(r[4], r[2]) * 3600),
			`body ${id} position correction`
		);
		matches(
			saved.speed,
			body.map((r) => (r[5] - r[3]) * 3600),
			`body ${id} speed correction`
		);
	}
});
for (const [name, at] of Object.entries(readers))
	test(`limb35 benchmark reflects the current ${name} reader`, () => {
		for (const [group, all] of Object.entries(groups))
			for (const [region, inside] of Object.entries(regions)) {
				const part = all.filter(inside),
					current = part.map(([id, t]) => at(t, id)),
					saved = benchmark[group][region],
					label = `${group} ${region} ${name}`;
				matches(
					saved.position[name],
					part.map((r, i) => gap(current[i].lon, r[4]) * 3600),
					`${label} position`
				);
				matches(
					saved.speed[name],
					part.map((r, i) => (current[i].speed - r[5]) * 3600),
					`${label} speed`
				);
				matches(
					saved.uncorrectedSpeed[name],
					part.map((r, i) => (current[i].speed - r[3]) * 3600),
					`${label} uncorrected speed`
				);
			}
	});
test('limb35 benchmark lists the worst fresh epochs outside the disk', () => {
	const worst = groups.fresh
		.filter(regions.outside)
		.sort((a, b) => Math.abs(speedError('precise', b)) - Math.abs(speedError('precise', a)))
		.slice(0, 5);
	assert.deepEqual(
		benchmark.worstFreshOutside.map((x) => [x.id, x.jdTT, x.behindSun]),
		worst.map((r) => [r[0], r[1], r[7] === 1])
	);
	worst.forEach((row, i) => {
		const saved = benchmark.worstFreshOutside[i],
			label = `worst ${i}`;
		close(saved.minSolarRadii, row[6], `${label} radii`);
		for (const name of Object.keys(readers)) {
			close(saved.speed[name], speedError(name, row), `${label} ${name}`);
			close(
				saved.uncorrectedSpeed[name],
				speedError(name, row) + (row[5] - row[3]) * 3600,
				`${label} ${name} uncorrected`
			);
		}
		assert.ok(Number.isFinite(saved.speed.swiss) && Number.isFinite(saved.uncorrectedSpeed.swiss), label);
	});
});

test('planet-center comparison preserves Phase 34 and uses every new holdout', () => {
	const base = load('./fixtures/limb34.json');
	assert.deepEqual(
		groups.fresh.map((row) => row.slice(0, 2)),
		load('./fixtures/epochs35.json')
	);
	assert.equal(groups.original.length, base.length);
	groups.original.forEach((row, i) => {
		for (const column of [2, 3]) assert.ok(Math.abs(row[column] - base[i][column]) <= 1e-9);
	});
});
