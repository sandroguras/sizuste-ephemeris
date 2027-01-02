// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createFuture, createHistory } from '../history.mjs';

const START = 2488434.5;
const END = 2524228.5;
const SCALE = 1e7;
const names = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'];
// Generous upper bounds on apparent geocentric speed, deg/day.
const maxSpeed = [1.1, 16, 2.4, 1.4, 0.9, 0.3, 0.16, 0.08, 0.06, 0.06];

const bytes = new Uint8Array(readFileSync(new URL('../data/future29.bin', import.meta.url)));
const rows = JSON.parse(readFileSync(new URL('./fixtures/future29.json', import.meta.url), 'utf8'));
const future = createFuture(bytes);

const delta = (a, b) => ((((a - b + 180) % 360) + 360) % 360) - 180;
const viewOf = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);

// Independent reader for the documented layout.
function readRecords() {
	const view = viewOf(bytes);
	const records = [];
	let at = 8;
	for (let id = 0; id < 10; id++) {
		const offset = at;
		const first = view.getFloat64(at, true);
		const step = view.getUint32(at + 8, true);
		const count = view.getUint32(at + 12, true);
		at += 16;
		const start = at;
		at += count * 4;
		assert.ok(at <= bytes.length, names[id] + ' record fits in the file');
		records.push({
			offset,
			first,
			step,
			count,
			jd: (i) => first + i * step,
			value: (i) => view.getInt32(start + i * 4, true) / SCALE
		});
	}
	return { records, end: at };
}
const { records, end } = readRecords();

function checkResult(result, label) {
	assert.ok(Number.isFinite(result.lon) && Number.isFinite(result.speed), label + ' is finite');
	assert.ok(result.lon >= 0 && result.lon < 360, label + ' longitude is normalized');
}

test('future29 file follows the documented layout', () => {
	assert.equal(String.fromCharCode(...bytes.subarray(0, 8)), 'SZFUTR29');
	assert.equal(end, bytes.length);
	for (const [id, r] of records.entries()) {
		assert.equal(r.first, 2488069.5, names[id] + ' starts on 2100-01-01');
		assert.equal(r.step, id === 1 ? 1 : id === 2 ? 2 : 4, names[id] + ' step');
		assert.ok(r.jd(r.count - 1) >= END, names[id] + ' covers the interval');
		for (let i = 0; i < r.count; i++) {
			const value = r.value(i);
			if (value < -180 || value > 180) assert.fail(names[id] + ' node ' + i + ' out of range');
		}
	}
});

test('future29 matches independent longitudes', (t) => {
	assert.ok(Array.isArray(rows) && rows.length >= 900, 'samples span the century');
	const offNode = new Set();
	const errors = rows.map(([jd, id, longitude]) => {
		assert.ok(Number.isInteger(id) && id >= 0 && id < 10 && jd >= START && jd < END);
		const r = records[id];
		if (((jd - r.first) / r.step) % 1 !== 0) offNode.add(id);
		const result = future(jd, id);
		checkResult(result, names[id] + ' at ' + jd);
		return { jd, id, error: Math.abs(delta(result.lon, longitude)) * 3600 };
	});
	assert.equal(offNode.size, 10, 'every body is sampled between nodes');
	errors.sort((a, b) => a.error - b.error);
	const middle = errors.length / 2;
	const median = (errors[Math.ceil(middle) - 1].error + errors[Math.floor(middle)].error) / 2;
	const p95 = errors[Math.ceil(errors.length * 0.95) - 1].error;
	const worst = errors.at(-1);
	const summary = `median ${median}, p95 ${p95}, max ${worst.error} arcsec (${names[worst.id]} at ${worst.jd})`;
	t.diagnostic(summary);
	assert.ok(median < 0.03, summary);
	assert.ok(p95 < 0.3, summary);
	assert.ok(worst.error < 3, summary);
});

test('future29 reproduces stored nodes', () => {
	for (const [id, r] of records.entries()) {
		const stride = Math.max(1, Math.floor(r.count / 300));
		for (let i = 0; i < r.count; i += stride) {
			const jd = r.jd(i);
			if (jd < START || jd >= END) continue;
			const error = Math.abs(delta(future(jd, id).lon, r.value(i)));
			assert.ok(error < 1e-6, `${names[id]} node ${i}: ${error} deg`);
		}
	}
});

test('future29 is continuous through 0 and 180 degrees', () => {
	for (const [id, r] of records.entries()) {
		const crossings = { zero: [], half: [] };
		for (let i = 0; i + 1 < r.count; i++) {
			if (r.jd(i) < START || r.jd(i + 1) >= END) continue;
			const a = r.value(i);
			const b = r.value(i + 1);
			if (Math.abs(b - a) > 180) crossings.half.push(i);
			else if (a < 0 !== b < 0) crossings.zero.push(i);
		}
		// Pluto stays between 0 and 180 degrees throughout this range.
		if (id < 9) {
			assert.ok(crossings.zero.length, names[id] + ' crosses 0');
			assert.ok(crossings.half.length, names[id] + ' crosses 180');
		}

		// Neighboring cells matter too: their interpolation stencils span the wrap.
		const cells = new Set();
		for (const list of Object.values(crossings)) {
			for (const i of [...list.slice(0, 3), ...list.slice(-3)]) {
				for (let j = i - 4; j <= i + 4; j++) {
					if (j >= 0 && j + 1 < r.count && r.jd(j) >= START && r.jd(j + 1) < END) cells.add(j);
				}
			}
		}
		for (const i of cells) {
			const label = `${names[id]} cell ${i}`;
			let previous = future(r.jd(i), id);
			let travel = 0;
			for (let k = 1; k <= 16; k++) {
				const result = future(r.jd(i) + (r.step * k) / 16, id);
				checkResult(result, label);
				assert.ok(Math.abs(result.speed) < maxSpeed[id], `${label}: speed ${result.speed}`);
				const moved = delta(result.lon, previous.lon);
				const expected = ((result.speed + previous.speed) / 2) * (r.step / 16);
				assert.ok(Math.abs(moved - expected) < 1e-3, `${label}: moved ${moved}, expected ${expected}`);
				travel += moved;
				previous = result;
			}
			assert.ok(Math.abs(travel - delta(r.value(i + 1), r.value(i))) < 1e-5, label + ' total travel');
		}
	}
});

test('future29 speeds equal finite differences', () => {
	const h = 0.01;
	for (const [id, r] of records.entries()) {
		const stride = Math.max(1, Math.floor(r.count / 400));
		for (let i = 0; i < r.count; i += stride) {
			// Stay inside one cell, away from nodes where the stencil switches.
			const jd = r.jd(i) + r.step * 0.37;
			const before = jd - h;
			const after = jd + h;
			if (before < START || after >= END) continue;
			const numeric = delta(future(after, id).lon, future(before, id).lon) / (after - before);
			const { speed } = future(jd, id);
			assert.ok(Math.abs(speed - numeric) < 2e-5, `${names[id]} at ${jd}: ${speed} vs ${numeric}`);
			assert.ok(Math.abs(speed) < maxSpeed[id], `${names[id]} at ${jd}: ${speed}`);
			if (id === 0) assert.ok(speed > 0.9, 'Sun is always direct');
			if (id === 1) assert.ok(speed > 11, 'Moon is always direct');
		}
	}
});

test('future29 uses a half-open date range', () => {
	for (let id = 0; id < 10; id++) {
		for (const jd of [START, START + 1e-6, END - 1e-6]) {
			const result = future(jd, id);
			checkResult(result, names[id] + ' at ' + jd);
			assert.ok(Math.abs(result.speed) < maxSpeed[id], `${names[id]} at ${jd}: ${result.speed}`);
		}
		for (const jd of [START - 1e-6, END, END + 1, 2400000, NaN, Infinity, -Infinity]) {
			assert.throws(() => future(jd, id), RangeError, `${names[id]} rejects ${jd}`);
		}
	}
});

test('future29 rejects unknown bodies', () => {
	for (const id of [-1, 10, 0.5, NaN, Infinity]) {
		assert.throws(() => future(START + 100, id), RangeError, `rejects id ${id}`);
	}
});

test('future29 and history28 packs are not interchangeable', () => {
	const historyBytes = new Uint8Array(readFileSync(new URL('../data/history28.bin', import.meta.url)));
	assert.throws(() => createFuture(historyBytes), /Invalid future data: wrong signature/);
	assert.throws(() => createHistory(bytes), /Invalid history data: wrong signature/);
});

test('future29 accepts a view at an unaligned offset', () => {
	const padded = new Uint8Array(bytes.length + 8).fill(255);
	padded.set(bytes, 3);
	const shifted = createFuture(padded.subarray(3, 3 + bytes.length));
	for (let id = 0; id < 10; id++) {
		assert.deepEqual(shifted(START + 1234.56, id), future(START + 1234.56, id));
	}
});

test('future29 rejects malformed files', () => {
	const rejects = (data, label) => assert.throws(() => createFuture(data), RangeError, label);
	const altered = (edit) => {
		const copy = bytes.slice();
		edit(viewOf(copy), copy);
		return copy;
	};

	rejects(new Uint8Array(), 'empty');
	for (const length of [7, 8, 15, 23, records[1].offset, records[9].offset, bytes.length - 4, bytes.length - 1]) {
		rejects(bytes.slice(0, length), 'truncated to ' + length);
	}
	const extra = new Uint8Array(bytes.length + 1);
	extra.set(bytes);
	rejects(extra, 'trailing byte');
	for (const i of [0, 7]) {
		rejects(
			altered((_, copy) => (copy[i] ^= 1)),
			'wrong signature byte ' + i
		);
	}

	for (const id of [0, 9]) {
		const { offset } = records[id];
		const edits = {
			'NaN first date': (v) => v.setFloat64(offset, NaN, true),
			'infinite first date': (v) => v.setFloat64(offset, Infinity, true),
			'starts too late': (v) => v.setFloat64(offset, END, true),
			'ends too early': (v) => v.setFloat64(offset, START - 1e6, true),
			'zero step': (v) => v.setUint32(offset + 8, 0, true),
			'zero count': (v) => v.setUint32(offset + 12, 0, true),
			'huge count': (v) => v.setUint32(offset + 12, 0xffffffff, true),
			'longitude above range': (v) => v.setInt32(offset + 16, 1800000001, true),
			'longitude below range': (v) => v.setInt32(offset + 16, -1800000001, true)
		};
		for (const [label, edit] of Object.entries(edits)) rejects(altered(edit), names[id] + ' ' + label);
	}
});
