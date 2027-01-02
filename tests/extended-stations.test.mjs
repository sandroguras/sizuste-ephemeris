// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { extendedStations } from '../extended-stations.mjs';
import { createHistory } from '../history.mjs';

const START = 2378527.5; // 1800-02-01
const END = 2415020.5; // 1900-01-01, excluded
const history = createHistory(new Uint8Array(readFileSync(new URL('../data/history28.bin', import.meta.url))));
const delta = (a, b) => ((((a - b + 180) % 360) + 360) % 360) - 180;
// Mean synodic periods in days, Mercury to Pluto.
const synodic = { 2: 115.88, 3: 583.92, 4: 779.94, 5: 398.88, 6: 378.09, 7: 369.66, 8: 367.49, 9: 366.73 };
const ids = Object.keys(synodic).map(Number);
const all = new Map(ids.map((id) => [id, extendedStations(history, id, START, END)]));

test('extended stations are complete and alternate in direction', () => {
	for (const id of ids) {
		const found = all.get(id);
		const expected = (2 * (END - START)) / synodic[id];
		assert.ok(Math.abs(found.length - expected) <= 2, `body ${id}: ${found.length}, expected about ${expected}`);
		for (const [i, s] of found.entries()) {
			assert.ok(s.jdTT >= START && s.jdTT < END);
			assert.ok(s.lon >= 0 && s.lon < 360);
			if (i === 0) continue;
			assert.ok(s.jdTT - found[i - 1].jdTT > 15, `body ${id} has separate stations`);
			assert.notEqual(s.retrograde, found[i - 1].retrograde);
		}
	}
});

test('extended stations are longitude extrema', () => {
	for (const id of ids) {
		for (const s of all.get(id)) {
			const label = `body ${id} at ${s.jdTT}`;
			const state = history(s.jdTT, id);
			assert.equal(s.lon, state.lon);
			assert.ok(Math.abs(state.speed) < 1e-6, `${label}: speed ${state.speed}`);
			for (const jd of [s.jdTT - 0.5, s.jdTT + 0.5]) {
				if (jd < START || jd >= END) continue;
				const moved = delta(history(jd, id).lon, s.lon);
				assert.ok(s.retrograde ? moved < 0 : moved > 0, `${label}: moved ${moved}`);
			}
		}
	}
});

test('adjacent ranges neither repeat nor lose a station', () => {
	for (const id of ids) {
		const found = all.get(id);
		for (const s of [found[0], found[Math.floor(found.length / 2)], found.at(-1)]) {
			const from = Math.max(START, s.jdTT - 5.3);
			const to = Math.min(END, s.jdTT + 5.3);
			for (const shift of [-1, -1e-6, -1e-9, 0, 1e-9, 1e-6, 1]) {
				const cut = s.jdTT + shift;
				if (cut <= from || cut >= to) continue;
				const parts = [...extendedStations(history, id, from, cut), ...extendedStations(history, id, cut, to)];
				assert.deepEqual(parts, [s], `body ${id}, cut ${cut}`);
			}
			assert.deepEqual(extendedStations(history, id, s.jdTT, to), [s], 'start is included');
			assert.deepEqual(extendedStations(history, id, from, s.jdTT), [], 'end is excluded');
		}
	}
});

test('stations on grid dates, across 0 degrees and at the reader limits', () => {
	const first = 1000.5;
	const end = 1100.5;
	// Longitude has an extremum at root and passes through 0 degrees beside it.
	const parabola = (root, sign) => (jd) => {
		if (jd < first || jd >= end) throw RangeError('Unsupported date');
		const x = jd - root;
		return { lon: (((sign * (x * x * 0.01 - 0.0001)) % 360) + 360) % 360, speed: sign * 0.02 * x };
	};
	for (const sign of [1, -1]) {
		for (const root of [first, 1050.5, 1050.75, 1100.25]) {
			const at = parabola(root, sign);
			const found = extendedStations(at, 2, first, end);
			assert.equal(found.length, 1, `root ${root}, sign ${sign}`);
			assert.ok(Math.abs(found[0].jdTT - root) < 1e-9);
			assert.ok(Math.abs(delta(found[0].lon, -sign * 0.0001)) < 1e-9);
			assert.equal(found[0].retrograde, sign < 0);
			assert.deepEqual(extendedStations(at, 2, root, end), found, 'root at the start');
			if (root > first) assert.deepEqual(extendedStations(at, 2, first, root), [], 'root at the end');
		}
	}
});

test('extended stations reject invalid searches', () => {
	for (const id of [-1, 0, 1, 10, 2.5, NaN, '2']) {
		assert.throws(() => extendedStations(history, id, START, END), RangeError, `id ${id}`);
	}
	for (const [from, to] of [
		[START, START],
		[END, START],
		[NaN, END],
		[START, NaN],
		[-Infinity, END],
		[START, Infinity],
		[START - 1, END],
		[START, END + 1]
	]) {
		assert.throws(() => extendedStations(history, 2, from, to), RangeError, `${from} to ${to}`);
	}
	assert.throws(() => extendedStations(undefined, 2, START, END), RangeError);
	assert.throws(() => extendedStations(() => ({ lon: 0, speed: NaN }), 2, START, END), RangeError);
	const broken = () => {
		throw new TypeError('broken reader');
	};
	assert.throws(() => extendedStations(broken, 2, START, END), TypeError);
});
