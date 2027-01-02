// SPDX-License-Identifier: GPL-3.0-only
// Uses only Node and committed files, so it also runs before npm ci.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { offsetOf, readCenters, remainingCenters, selectEpochs, stratify } from '../scripts/holdouts35.mts';

// Stated here again, so that a changed constant in the script fails.
const RANGES = [
	[2378527.5, 2415020.5],
	[2488434.5, 2524228.5]
];
const IDS = [2, 3, 4, 5, 6, 7, 8, 9];

const read = (path) => readFileSync(new URL(path, import.meta.url));
const windows = read('../data/windows30.bin');
const old = JSON.parse(read('./fixtures/velocity30.json').toString('utf8'));
// Loaded inside the tests, so the others still run when the fixture is missing.
const loadText = () => read('./fixtures/epochs35.json').toString('utf8');
const load = () => JSON.parse(loadText());

// Decoded separately from the script.
const records = [];
for (let pos = 8; pos < windows.length; pos += 208)
	records.push([windows.readUInt32LE(pos), windows.readDoubleLE(pos + 4)]);

const distanceToOld = (id, t) => Math.min(...old.filter((row) => row[0] === id).map((row) => Math.abs(row[1] - t)));
const centerOf = (id, jd) => {
	const near = records.filter(([body, t]) => body === id && Math.abs(t - jd) <= 0.6);
	assert.equal(near.length, 1, `one window near body ${id} at ${jd}`);
	return near[0][1];
};
/** Every body and interval with its fixture dates and the centres that could be chosen. */
function eachGroup(check) {
	const epochs = load();
	for (const id of IDS)
		for (const [start, end] of RANGES) {
			const dates = epochs.filter(([body, t]) => body === id && t > start && t < end).map(([, t]) => t);
			const available = records
				.filter(([body, t]) => body === id && t >= start + 2 && t <= end - 2 && distanceToOld(id, t) > 6)
				.map(([, t]) => t);
			check(dates, available, `body ${id} from ${start}`);
		}
}

function windowFile(rows) {
	const bytes = Buffer.alloc(8 + rows.length * 208);
	bytes.write('SZWIND30', 'latin1');
	rows.forEach(([id, t], r) => {
		bytes.writeUInt32LE(id, 8 + r * 208);
		bytes.writeDoubleLE(t, 12 + r * 208);
	});
	return bytes;
}

test('holdouts35 reads window centres and rejects damaged data', () => {
	const rows = [
		[2, 2380000],
		[9, 2490000]
	];
	const bytes = windowFile(rows);
	assert.deepEqual(readCenters(bytes), rows);
	// A view that does not start at the beginning of its buffer.
	assert.deepEqual(readCenters(Buffer.concat([Buffer.alloc(3), bytes]).subarray(3)), rows);
	assert.deepEqual(readCenters(windows), records);

	assert.throws(() => readCenters(bytes.subarray(0, -1)), /wrong size/);
	assert.throws(() => readCenters(bytes.subarray(0, 8)), /wrong size/);
	const unsigned = Buffer.from(bytes);
	unsigned[0] = 0;
	assert.throws(() => readCenters(unsigned), /wrong signature/);
	assert.throws(() => readCenters(windowFile([[1, 2380000]])), /bad body/);
	for (const t of [2380000.5, 2450000, NaN]) assert.throws(() => readCenters(windowFile([[2, t]])), /bad centre/);
});

test('holdouts35 excludes windows within 6 days of an old epoch of the same body', () => {
	const centers = [2380000, 2380020, 2380040, 2380060].map((t) => [4, t]);
	const used = [
		[4, 2380006],
		[4, 2380013.9375],
		[4, 2380039.5],
		[5, 2380060]
	];
	assert.deepEqual(remainingCenters(centers, used, 4, 0), [2380020, 2380060]);
	assert.deepEqual(remainingCenters(centers, used, 4, 1), []);
	assert.deepEqual(remainingCenters(centers, used, 5, 0), []);
});

test('holdouts35 skips windows at the ends of an interval', () => {
	const centers = [2378528, 2378529, 2378530, 2415018, 2415019].map((t) => [3, t]);
	assert.deepEqual(remainingCenters(centers, [], 3, 0), [2378530, 2415018]);
});

test('holdouts35 takes one index from every stratum', () => {
	for (const count of [0, 1, 5, 31, 32, 33, 87, 551])
		for (let group = 0; group < 16; group++) {
			const picks = stratify(count, group);
			const strata = Math.min(count, 32);
			assert.equal(picks.length, strata);
			picks.forEach((index, i) => {
				assert.ok(Number.isInteger(index));
				assert.ok(index >= Math.floor((i * count) / strata));
				assert.ok(index < Math.floor(((i + 1) * count) / strata));
			});
		}
});

test('holdouts35 offsets alternate in sign and are odd multiples of 1/1024 day', () => {
	for (let group = 0; group < 16; group++) {
		const offsets = Array.from({ length: 32 }, (_, i) => offsetOf(i, group));
		offsets.forEach((x, i) => {
			assert.equal(Math.abs(x * 1024) % 2, 1);
			assert.ok(Math.abs(x) >= 0.03 && Math.abs(x) <= 0.6);
			if (i) assert.equal(Math.sign(x), -Math.sign(offsets[i - 1]));
		});
		assert.equal(new Set(offsets.map(Math.abs)).size, 32);
	}
});

test('holdouts35 selection is pure and orders its result', () => {
	const centers = [9, 2].flatMap((id) => [2490000, 2380040, 2380000].map((t) => [id, t]));
	const before = structuredClone(centers);
	const epochs = selectEpochs(centers, [[2, 2380001, 0]]);
	assert.deepEqual(centers, before);
	assert.deepEqual(selectEpochs(centers, [[2, 2380001, 0]]), epochs);
	assert.deepEqual(
		epochs.map(([id, t]) => [id, Math.round(t / 20) * 20]),
		[
			[2, 2380040],
			[2, 2490000],
			[9, 2380000],
			[9, 2380040],
			[9, 2490000]
		]
	);
});

test('epochs35 fixture is reproducible from committed data', () => {
	assert.equal(loadText(), JSON.stringify(selectEpochs(readCenters(windows), old)) + '\n');
});

test('epochs35 dates are unique, ordered and off every sample grid', () => {
	const epochs = load();
	assert.ok(epochs.length > 0);
	epochs.forEach((row, i) => {
		assert.equal(row.length, 2);
		const [id, jd] = row;
		assert.ok(IDS.includes(id));
		assert.ok(RANGES.some(([start, end]) => jd > start + 1 && jd < end - 1));
		assert.ok(Number.isInteger(jd * 1024), `${jd} is a multiple of 1/1024`);
		// This covers the daily grid too.
		assert.ok(!Number.isInteger(jd * 4), `${jd} is on the 0.25 day grid`);
		// Strict order also proves that no epoch is repeated.
		if (i) assert.ok(id > epochs[i - 1][0] || (id === epochs[i - 1][0] && jd > epochs[i - 1][1]));
	});
});

test('epochs35 uses new windows, each at most once', () => {
	const epochs = load();
	const used = new Set();
	for (const [id, jd] of epochs) {
		const center = centerOf(id, jd);
		assert.ok(distanceToOld(id, center) > 6, `window ${center} of body ${id} has an old epoch`);
		assert.ok(distanceToOld(id, jd) > 5);
		assert.ok(Math.abs(jd - center) >= 0.03);
		used.add(`${id}:${center}`);
	}
	assert.equal(used.size, epochs.length);
});

test('epochs35 covers every body and interval evenly', () => {
	let total = 0;
	eachGroup((dates, available, label) => {
		const count = Math.min(32, available.length);
		assert.ok(count > 0, label);
		assert.equal(dates.length, count, label);
		total += count;
		const id = Number(label.split(' ')[1]);
		dates.forEach((jd, i) => {
			const index = available.indexOf(centerOf(id, jd));
			assert.ok(index >= Math.floor((i * available.length) / count), `${label} stratum ${i}`);
			assert.ok(index < Math.floor(((i + 1) * available.length) / count), `${label} stratum ${i}`);
		});
	});
	assert.equal(load().length, total);
});

test('epochs35 offsets alternate around the centres and span the whole range', () => {
	eachGroup((dates, _, label) => {
		const id = Number(label.split(' ')[1]);
		const offsets = dates.map((jd) => jd - centerOf(id, jd));
		offsets.forEach((x, i) => {
			if (i) assert.equal(Math.sign(x), -Math.sign(offsets[i - 1]), label);
		});
		if (dates.length < 32) return;
		const sizes = offsets.map(Math.abs);
		assert.ok(Math.min(...sizes) < 0.05, label);
		assert.ok(Math.max(...sizes) > 0.58, label);
	});
});
