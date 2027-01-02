// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createExtendedMinor, createFuture, createHistory } from '../history.mjs';

const SCALE = 1e7;
const ids = [1, 2, 3, 4, 2060];
const names = { 1: 'Ceres', 2: 'Pallas', 3: 'Juno', 4: 'Vesta', 2060: 'Chiron' };
// Generous upper bounds on apparent geocentric speed in longitude, deg/day.
const maxSpeed = { 1: 0.8, 2: 1.5, 3: 1, 4: 0.9, 2060: 0.25 };

const rows = JSON.parse(readFileSync(new URL('./fixtures/minor30.json', import.meta.url), 'utf8'));
const delta = (a, b) => ((((a - b + 180) % 360) + 360) % 360) - 180;
const viewOf = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);

// Independent reader for the documented layout.
function readRecords(bytes) {
	const view = viewOf(bytes);
	const records = new Map();
	let at = 8;
	for (const id of ids) {
		const offset = at;
		const first = view.getFloat64(at, true);
		const step = view.getUint32(at + 8, true);
		const count = view.getUint32(at + 12, true);
		const start = at + 16;
		at = start + count * 4;
		assert.ok(at <= bytes.length, names[id] + ' record fits in the file');
		records.set(id, {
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

const packs = [
	{ period: 'past', signature: 'SZMINORP', start: 2378527.5, stop: 2415020.5, first: 2378499.5 },
	{ period: 'future', signature: 'SZMINORF', start: 2488434.5, stop: 2524228.5, first: 2488069.5 }
].map((pack) => {
	const bytes = new Uint8Array(readFileSync(new URL(`../data/${pack.period}-minor30.bin`, import.meta.url)));
	return { ...pack, bytes, ...readRecords(bytes), at: createExtendedMinor(bytes, pack.period) };
});

function checkResult(result, label) {
	assert.ok(Number.isFinite(result.lon) && Number.isFinite(result.speed), label + ' is finite');
	assert.ok(result.lon >= 0 && result.lon < 360, label + ' longitude is normalized');
}

for (const { period, signature, start, stop, first, bytes, records, end, at } of packs) {
	test(`minor30 ${period} file follows the documented layout`, () => {
		assert.equal(String.fromCharCode(...bytes.subarray(0, 8)), signature);
		assert.equal(end, bytes.length);
		for (const [id, r] of records) {
			assert.equal(r.first, first, names[id] + ' first date');
			assert.equal(r.step, 4, names[id] + ' step');
			assert.ok(r.jd(r.count - 1) >= stop, names[id] + ' covers the interval');
			for (let i = 0; i < r.count; i++) {
				const value = r.value(i);
				if (value < -180 || value > 180) assert.fail(names[id] + ' node ' + i + ' out of range');
			}
		}
	});

	test(`minor30 ${period} matches independent longitudes`, (t) => {
		const samples = rows.filter(([jd]) => jd >= start && jd < stop);
		for (const id of ids) {
			const errors = samples
				.filter((row) => row[1] === id)
				.map(([jd, , longitude]) => {
					assert.notEqual(((jd - first) / 4) % 1, 0, 'sample lies between nodes');
					const result = at(jd, id);
					checkResult(result, names[id] + ' at ' + jd);
					return { jd, error: Math.abs(delta(result.lon, longitude)) * 3600 };
				});
			assert.ok(errors.length >= 90, names[id] + ' samples span the century');
			errors.sort((a, b) => a.error - b.error);
			const median = errors[Math.floor(errors.length / 2)].error;
			const p95 = errors[Math.ceil(errors.length * 0.95) - 1].error;
			const worst = errors.at(-1);
			const summary = `${names[id]}: median ${median}, p95 ${p95}, max ${worst.error} arcsec at ${worst.jd}`;
			t.diagnostic(summary);
			assert.ok(median < 0.03, summary);
			assert.ok(p95 < 0.3, summary);
			// Light deflection near solar conjunction varies too fast for the four-day grid.
			assert.ok(worst.error < 3, summary);
		}
	});

	test(`minor30 ${period} reproduces stored nodes`, () => {
		for (const [id, r] of records) {
			const stride = Math.max(1, Math.floor(r.count / 300));
			for (let i = 0; i < r.count; i += stride) {
				const jd = r.jd(i);
				if (jd < start || jd >= stop) continue;
				const error = Math.abs(delta(at(jd, id).lon, r.value(i)));
				assert.ok(error < 1e-6, `${names[id]} node ${i}: ${error} deg`);
			}
		}
	});

	test(`minor30 ${period} is continuous through 0 and 180 degrees`, () => {
		for (const [id, r] of records) {
			const zero = [];
			const half = [];
			for (let i = 0; i + 1 < r.count; i++) {
				if (r.jd(i) < start || r.jd(i + 1) >= stop) continue;
				const a = r.value(i);
				const b = r.value(i + 1);
				if (Math.abs(b - a) > 180) half.push(i);
				else if (a < 0 !== b < 0) zero.push(i);
			}
			assert.ok(zero.length, names[id] + ' crosses 0');
			assert.ok(half.length, names[id] + ' crosses 180');
			for (const i of [zero[0], zero.at(-1), half[0], half.at(-1)]) {
				const label = `${names[id]} cell ${i}`;
				let previous = at(r.jd(i), id);
				let travel = 0;
				for (let k = 1; k <= 16; k++) {
					const result = at(r.jd(i) + (r.step * k) / 16, id);
					checkResult(result, label);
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

	test(`minor30 ${period} speeds equal finite differences`, () => {
		const h = 0.01;
		for (const [id, r] of records) {
			let direct = 0;
			let retrograde = 0;
			const stride = Math.max(1, Math.floor(r.count / 400));
			for (let i = 0; i < r.count; i += stride) {
				// Stay inside one cell, away from nodes where the stencil switches.
				const jd = r.jd(i) + r.step * 0.37;
				if (jd - h < start || jd + h >= stop) continue;
				const numeric = delta(at(jd + h, id).lon, at(jd - h, id).lon) / (2 * h);
				const { speed } = at(jd, id);
				assert.ok(Math.abs(speed - numeric) < 2e-5, `${names[id]} at ${jd}: ${speed} vs ${numeric}`);
				assert.ok(Math.abs(speed) < maxSpeed[id], `${names[id]} at ${jd}: ${speed}`);
				if (speed > 0) direct++;
				else retrograde++;
			}
			assert.ok(direct > retrograde && retrograde > 0, names[id] + ' is mostly direct, sometimes retrograde');
		}
	});

	test(`minor30 ${period} uses a half-open date range`, () => {
		for (const id of ids) {
			for (const jd of [start, start + 1e-6, stop - 1e-6]) {
				const result = at(jd, id);
				checkResult(result, names[id] + ' at ' + jd);
				assert.ok(Math.abs(result.speed) < maxSpeed[id], `${names[id]} at ${jd}: ${result.speed}`);
			}
			for (const jd of [start - 1e-6, stop, 2451545, NaN, Infinity, -Infinity]) {
				assert.throws(() => at(jd, id), RangeError, `${names[id]} rejects ${jd}`);
			}
		}
	});

	test(`minor30 ${period} rejects unknown bodies`, () => {
		for (const id of [-1, 0, 5, 9, 10, 2059, 2061, 1.5, NaN, Infinity, '1', undefined]) {
			assert.throws(() => at(start + 100, id), RangeError, `rejects id ${id}`);
		}
	});

	test(`minor30 ${period} accepts an unaligned view and copies its input`, () => {
		const padded = new Uint8Array(bytes.length + 8).fill(255);
		padded.set(bytes, 3);
		const shifted = createExtendedMinor(padded.subarray(3, 3 + bytes.length), period);
		padded.fill(0);
		for (const id of ids) assert.deepEqual(shifted(start + 1234.56, id), at(start + 1234.56, id));
	});

	test(`minor30 ${period} rejects malformed files`, () => {
		const rejects = (data, label) => assert.throws(() => createExtendedMinor(data, period), RangeError, label);
		const altered = (edit) => {
			const copy = bytes.slice();
			edit(viewOf(copy));
			return copy;
		};
		for (const data of [undefined, null, [], bytes.buffer]) rejects(data, 'not a Uint8Array');
		for (const length of [0, 7, 8, 23, records.get(2).offset, records.get(2060).offset, bytes.length - 1]) {
			rejects(bytes.slice(0, length), 'truncated to ' + length);
		}
		const extra = new Uint8Array(bytes.length + 1);
		extra.set(bytes);
		rejects(extra, 'trailing byte');
		for (const i of [0, 7]) {
			rejects(
				altered((v) => v.setUint8(i, v.getUint8(i) ^ 1)),
				'wrong signature byte ' + i
			);
		}
		for (const id of [1, 2060]) {
			const { offset } = records.get(id);
			const edits = {
				'NaN first date': (v) => v.setFloat64(offset, NaN, true),
				'starts too late': (v) => v.setFloat64(offset, stop, true),
				'ends too early': (v) => v.setFloat64(offset, start - 1e6, true),
				'zero step': (v) => v.setUint32(offset + 8, 0, true),
				'zero count': (v) => v.setUint32(offset + 12, 0, true),
				'huge count': (v) => v.setUint32(offset + 12, 0xffffffff, true),
				'longitude above range': (v) => v.setInt32(offset + 16, 1800000001, true),
				'longitude below range': (v) => v.setInt32(offset + 16, -1800000001, true)
			};
			for (const [label, edit] of Object.entries(edits)) rejects(altered(edit), names[id] + ' ' + label);
		}
	});
}

test('minor30 fixture holds only supported dates and bodies', () => {
	for (const [jd, id, longitude] of rows) {
		assert.ok(ids.includes(id) && Number.isFinite(longitude));
		assert.ok(
			packs.some(({ start, stop }) => jd >= start && jd < stop),
			'supported date ' + jd
		);
	}
});

test('minor30 packs are not interchangeable', () => {
	const [past, future] = packs;
	assert.throws(() => createExtendedMinor(past.bytes, 'future'), /Invalid future minor data: wrong signature/);
	assert.throws(() => createExtendedMinor(future.bytes, 'past'), /Invalid past minor data: wrong signature/);
	assert.throws(() => createHistory(past.bytes), /wrong signature/);
	assert.throws(() => createFuture(future.bytes), /wrong signature/);
});

test('minor30 rejects an invalid period', () => {
	for (const period of [undefined, null, '', 'present', 'Past']) {
		assert.throws(() => createExtendedMinor(packs[0].bytes, period), /Invalid period/);
	}
});
