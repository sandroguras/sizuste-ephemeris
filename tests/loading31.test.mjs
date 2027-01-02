// SPDX-License-Identifier: GPL-3.0-only
// Loading of optional tables: in-place views, the portable fallback, copies and validation.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as nativeHistory from '../history.mjs';
import * as nativeWindow from '../solar-window.mjs';

// Load second instances that see a big-endian platform, so they decode through DataView.
// That path does not depend on the byte order of the machine that runs the test.
const Uint16 = globalThis.Uint16Array;
let portableHistory, portableWindow;
try {
	globalThis.Uint16Array = class {
		buffer = Uint8Array.of(0, 1).buffer;
	};
	portableHistory = await import('../history.mjs?portable');
	portableWindow = await import('../solar-window.mjs?portable');
} finally {
	globalThis.Uint16Array = Uint16;
}

const half = 1_800_000_000;
const wrap = (value) => ((((value + half) % (2 * half)) + 2 * half) % (2 * half)) - half;
const sample = (id, i) => wrap(id * 300_000_000 + i * 7_000_000);
const degrees = (id, i) => (((id * 30 + i * 0.7) % 360) + 360) % 360;

const first = 2378527.5;
const step = 32;
const count = 1142;
const historyRecord = 16 + count * 4;
function makeHistory() {
	const bytes = new Uint8Array(8 + 10 * historyRecord);
	bytes.set(Buffer.from('SZHIST28'));
	const view = new DataView(bytes.buffer);
	for (let id = 0; id < 10; id++) {
		const offset = 8 + id * historyRecord;
		view.setFloat64(offset, first, true);
		view.setUint32(offset + 8, step, true);
		view.setUint32(offset + 12, count, true);
		for (let i = 0; i < count; i++) view.setInt32(offset + 16 + i * 4, sample(id, i), true);
	}
	return bytes;
}

const center = 2400000.5;
function makeWindows() {
	const bytes = new Uint8Array(8 + 8 * 208);
	bytes.set(Buffer.from('SZWIND30'));
	const view = new DataView(bytes.buffer);
	for (let r = 0; r < 8; r++) {
		const offset = 8 + r * 208;
		view.setUint32(offset, r + 2, true);
		view.setFloat64(offset + 4, center + r, true);
		for (let i = 0; i < 49; i++) view.setInt32(offset + 12 + i * 4, sample(r + 2, i), true);
	}
	return bytes;
}

const base = () => ({ lon: 0, speed: 0 });
const formats = [
	{
		name: 'history',
		make: makeHistory,
		loaders: [nativeHistory.createHistory, portableHistory.createHistory],
		read: (reader) => {
			const results = [];
			for (let id = 0; id < 10; id++) {
				for (const i of [0, 100.5, 700, 1140]) results.push(reader(first + i * step, id));
			}
			return results;
		},
		expected: () => {
			const results = [];
			for (let id = 0; id < 10; id++) {
				for (const i of [0, 100.5, 700, 1140]) results.push({ lon: degrees(id, i), speed: 0.7 / step });
			}
			return results;
		}
	},
	{
		name: 'windows',
		make: makeWindows,
		loaders: [nativeWindow, portableWindow].map((module) => (bytes) => module.createSolarWindow(bytes, base)),
		read: (reader) => {
			const results = [];
			for (let r = 0; r < 8; r++) {
				for (const days of [-4, 0, 0.1, 3.9]) results.push(reader(center + r + days, r + 2));
			}
			return results;
		},
		expected: () => {
			const results = [];
			for (let r = 0; r < 8; r++) {
				for (const days of [-4, 0, 0.1, 3.9]) {
					results.push({ lon: degrees(r + 2, (days + 6) * 4), speed: 2.8 });
				}
			}
			return results;
		}
	}
];

for (const { name, make, loaders, read, expected } of formats) {
	test(`${name}: both decoders give the expected values`, () => {
		const [native, portable] = loaders.map((load) => read(load(make())));
		assert.deepEqual(native, portable);
		expected().forEach(({ lon, speed }, i) => {
			const difference = Math.abs(native[i].lon - lon);
			assert.ok(Math.min(difference, 360 - difference) < 1e-6, `longitude ${i}`);
			assert.ok(Math.abs(native[i].speed - speed) < 1e-6, `speed ${i}`);
		});
	});

	test(`${name}: any alignment works and the input is copied`, () => {
		const bytes = make();
		for (const load of loaders) {
			const wanted = read(load(bytes));
			for (let shift = 0; shift < 8; shift++) {
				// A Buffer matters here: its slice method returns a view, not a copy.
				const input = Buffer.alloc(bytes.length + 16, 0xff).subarray(shift, shift + bytes.length);
				input.set(bytes);
				const reader = load(input);
				assert.deepEqual(Buffer.from(bytes).compare(input), 0, 'input unchanged');
				input.fill(0xff);
				assert.deepEqual(read(reader), wanted, `shift ${shift}`);
			}
		}
	});

	test(`${name}: malformed input is rejected`, () => {
		const bytes = make();
		const last = bytes.length - 4;
		const withLast = (value) => {
			const copy = new Uint8Array(bytes);
			new DataView(copy.buffer).setInt32(last, value, true);
			return copy;
		};
		for (const load of loaders) {
			for (const value of [half, -half]) assert.doesNotThrow(() => load(withLast(value)));
			for (const value of [half + 1, -half - 1]) {
				assert.throws(() => load(withLast(value)), { name: 'RangeError', message: /longitude out of range/ });
			}
			for (const size of [0, 7, 8, 9, 20, last, bytes.length - 1]) {
				assert.throws(() => load(bytes.slice(0, size)), RangeError, `size ${size}`);
			}
			for (const extra of [1, 4]) {
				const longer = new Uint8Array(bytes.length + extra);
				longer.set(bytes);
				assert.throws(() => load(longer), RangeError, `${extra} extra bytes`);
			}
			const wrong = new Uint8Array(bytes);
			wrong[0] ^= 1;
			assert.throws(() => load(wrong), /wrong signature/);
			for (const input of [bytes.buffer, [...bytes.subarray(0, 8)], null]) {
				assert.throws(() => load(input), /expected a Uint8Array/);
			}
		}
	});
}
