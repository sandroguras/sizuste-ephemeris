// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createExtendedNodes } from '../extended-nodes.mjs';

const ranges = {
	past: { signature: 'SZIND31P', start: 2378527.5, end: 2415020.5 },
	future: { signature: 'SZIND31F', start: 2488434.5, end: 2524228.5 }
};
const periods = Object.keys(ranges);
const kinds = ['true', 'mean'];
const delta = (a, b) => ((((a - b + 180) % 360) + 360) % 360) - 180;
const viewOf = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);

// A known smooth motion that crosses both 0 and 180 degrees.
const RATE = -0.05295;
const WOBBLE = 1.4;
const FREQUENCY = (2 * Math.PI) / 27;
function model(days, kind) {
	const mean = 10 + RATE * days;
	if (kind === 'mean') return { lon: mean, speed: RATE };
	return {
		lon: mean + WOBBLE * Math.sin(FREQUENCY * days),
		speed: RATE + WOBBLE * FREQUENCY * Math.cos(FREQUENCY * days)
	};
}

function synthetic(period, padding = 7) {
	const { signature, start, end } = ranges[period];
	const first = start - padding;
	const count = (end - start + 2 * padding) * 2 + 1;
	const bytes = new Uint8Array(20 + count * 8);
	const view = viewOf(bytes);
	for (let i = 0; i < 8; i++) bytes[i] = signature.charCodeAt(i);
	view.setFloat64(8, first, true);
	view.setUint32(16, count, true);
	for (let i = 0; i < count; i++) {
		for (const [column, kind] of kinds.entries()) {
			const value = Math.round(delta(model(i / 2 - padding, kind).lon, 0) * 1e7);
			view.setInt32(20 + i * 8 + column * 4, value, true);
		}
	}
	return bytes;
}
const samples = { past: synthetic('past'), future: synthetic('future') };

function checkModel(read, start, days, kind) {
	const jd = start + days;
	const result = read(jd, kind);
	const expected = model(jd - start, kind);
	const label = `${kind} node at ${jd}`;
	assert.ok(result.lon >= 0 && result.lon < 360, label + ' is normalized');
	assert.ok(Math.abs(delta(result.lon, expected.lon)) < 1e-6, `${label}: lon ${result.lon}`);
	assert.ok(Math.abs(result.speed - expected.speed) < 2e-6, `${label}: speed ${result.speed}`);
}

for (const period of periods) {
	const { signature, start, end } = ranges[period];

	test(`${period} nodes interpolate longitude and speed through wraps`, () => {
		const read = createExtendedNodes(samples[period], period);
		for (const kind of kinds) {
			// Mean longitude reaches 0, -180 and -360 degrees on these days.
			for (const target of [0, -180, -360]) {
				const crossing = (target - 10) / RATE;
				const seen = new Set();
				for (let days = crossing - 35; days <= crossing + 35; days += 0.17) {
					checkModel(read, start, days, kind);
					seen.add(Math.sign(model(days, kind).lon - target));
				}
				assert.ok(seen.has(1) && seen.has(-1), `${kind} node crosses ${target}`);
			}
		}
	});

	test(`${period} nodes use a half-open date range`, () => {
		const read = createExtendedNodes(samples[period], period);
		for (const kind of kinds) {
			for (const days of [0, 1e-6, 0.5, end - start - 0.5, end - start - 1e-6]) {
				checkModel(read, start, days, kind);
			}
			for (const jd of [start - 1e-6, end, end + 1, NaN, Infinity, -Infinity]) {
				assert.throws(() => read(jd, kind), RangeError, `rejects ${jd}`);
			}
		}
	});

	test(`${period} nodes default to the true node and reject other kinds`, () => {
		const read = createExtendedNodes(samples[period], period);
		const jd = start + 100.3;
		assert.deepEqual(read(jd), read(jd, 'true'));
		assert.notDeepEqual(read(jd), read(jd, 'mean'));
		for (const kind of ['', 'True', 'south', null, 0]) {
			assert.throws(() => read(jd, kind), RangeError, `rejects kind ${kind}`);
		}
	});

	test(`${period} nodes accept an unaligned view and copy the input`, () => {
		const bytes = samples[period];
		const padded = new Uint8Array(bytes.length + 8).fill(255);
		padded.set(bytes, 3);
		const read = createExtendedNodes(padded.subarray(3, 3 + bytes.length), period);
		padded.fill(0);
		const original = createExtendedNodes(bytes, period);
		for (const kind of kinds) assert.deepEqual(read(start + 1234.56, kind), original(start + 1234.56, kind));
	});

	test(`${period} nodes reject malformed files`, () => {
		const bytes = samples[period];
		const rejects = (data, message, label) =>
			assert.throws(
				() => createExtendedNodes(data, period),
				(error) => error instanceof RangeError && message.test(error.message),
				label
			);
		const altered = (edit) => {
			const copy = bytes.slice();
			edit(viewOf(copy), copy);
			return copy;
		};

		rejects([...bytes.subarray(0, 20)], /expected a Uint8Array/, 'plain array');
		for (const length of [0, 7, 8, 19, 20, bytes.length - 8, bytes.length - 1]) {
			rejects(bytes.slice(0, length), /truncated/, 'truncated to ' + length);
		}
		const extra = new Uint8Array(bytes.length + 1);
		extra.set(bytes);
		rejects(extra, /trailing bytes/, 'trailing byte');
		for (const i of [0, 7]) {
			rejects(
				altered((_, copy) => (copy[i] ^= 1)),
				/wrong signature/,
				'signature byte ' + i
			);
		}
		const edits = [
			['NaN first date', /bad header/, (v) => v.setFloat64(8, NaN, true)],
			['infinite first date', /bad header/, (v) => v.setFloat64(8, Infinity, true)],
			['zero count', /bad header/, (v) => v.setUint32(16, 0, true)],
			['huge count', /truncated/, (v) => v.setUint32(16, 0xffffffff, true)],
			['late start', /incomplete coverage/, (v) => v.setFloat64(8, start, true)],
			['early end', /incomplete coverage/, (v) => v.setFloat64(8, start - 14, true)],
			['true longitude above range', /longitude out of range/, (v) => v.setInt32(20, 1800000001, true)],
			['mean longitude below range', /longitude out of range/, (v) => v.setInt32(24, -1800000001, true)]
		];
		for (const [label, message, edit] of edits) rejects(altered(edit), message, label);
		rejects(synthetic(period, 3), /incomplete coverage/, 'padding too short');
	});

	test(`${period}-nodes31.bin follows the documented layout`, () => {
		const bytes = new Uint8Array(readFileSync(new URL(`../data/${period}-nodes31.bin`, import.meta.url)));
		const view = viewOf(bytes);
		const first = view.getFloat64(8, true);
		const count = view.getUint32(16, true);
		assert.equal(String.fromCharCode(...bytes.subarray(0, 8)), signature);
		assert.equal(bytes.length, 20 + count * 8);
		assert.ok(first <= start - 7, 'padding before the range');
		assert.ok(first + (count - 1) / 2 >= end + 7, 'padding after the range');

		const read = createExtendedNodes(bytes, period);
		for (let i = 0; i < count; i += 97) {
			const jd = first + i / 2;
			if (jd < start || jd >= end) continue;
			for (const [column, kind] of kinds.entries()) {
				const stored = view.getInt32(20 + i * 8 + column * 4, true) / 1e7;
				assert.ok(Math.abs(delta(read(jd, kind).lon, stored)) < 1e-8, `${kind} sample ${i}`);
			}
		}
	});
}

test('nodes reject an invalid period and the other period file', () => {
	for (const period of ['', 'present', 'toString', undefined, null]) {
		assert.throws(() => createExtendedNodes(samples.past, period), /Invalid period/);
	}
	assert.throws(() => createExtendedNodes(samples.past, 'future'), /wrong signature/);
	assert.throws(() => createExtendedNodes(samples.future, 'past'), /wrong signature/);
});

test('nodes match the independent fixture', (t) => {
	const rows = JSON.parse(readFileSync(new URL('./fixtures/nodes31.json', import.meta.url), 'utf8'));
	assert.ok(Array.isArray(rows) && rows.length > 0, 'fixture has rows');
	const worst = { lon: 0, speed: 0 };
	for (const period of periods) {
		const { start, end } = ranges[period];
		const selected = rows.filter(([jd]) => jd >= start && jd < end);
		assert.ok(selected.length, `fixture covers the ${period} period`);
		const bytes = new Uint8Array(readFileSync(new URL(`../data/${period}-nodes31.bin`, import.meta.url)));
		const read = createExtendedNodes(bytes, period);
		for (const [jd, trueLon, meanLon, trueSpeed, meanSpeed] of selected) {
			for (const [kind, lon, speed] of [
				['true', trueLon, trueSpeed],
				['mean', meanLon, meanSpeed]
			]) {
				const result = read(jd, kind);
				const lonError = Math.abs(delta(result.lon, lon));
				const speedError = Math.abs(result.speed - speed);
				worst.lon = Math.max(worst.lon, lonError);
				worst.speed = Math.max(worst.speed, speedError);
				assert.ok(lonError < 1e-5, `${kind} node at ${jd}: longitude error ${lonError} deg`);
				assert.ok(speedError < 1e-4, `${kind} node at ${jd}: speed error ${speedError} deg/day`);
			}
		}
	}
	t.diagnostic(`max longitude error ${worst.lon} deg, max speed error ${worst.speed} deg/day`);
});
