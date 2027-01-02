// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSolarWindow } from '../solar-window.mjs';

const START = 2415020.5;
const END = 2488434.5;
const RECORD = 208;
const SHIFT = 0.01;
const C = 2451545.125;
// Crossings of 0 and 180 degrees, direct and retrograde, and two adjacent windows.
const records = [
	{ id: 2, center: C, lon: 0, rate: 1.5 },
	{ id: 2, center: C + 12, lon: 18, rate: 1.5 },
	{ id: 2, center: C + 100, lon: 180, rate: -1 },
	{ id: 3, center: C, lon: 180, rate: 1.2 },
	{ id: 9, center: C + 3, lon: 0, rate: -0.02 }
];

const mod = (x) => ((x % 360) + 360) % 360;
const signed = (x) => mod(x + 180) - 180;
const gap = (a, b) => Math.abs(signed(a - b));
const truth = ({ lon, rate }, t) => ({
	lon: mod(lon + rate * t + 2 * Math.sin(t / 10)),
	speed: rate + 0.2 * Math.cos(t / 10)
});

function encode(list) {
	const bytes = new Uint8Array(8 + list.length * RECORD);
	bytes.set(new TextEncoder().encode('SZWIND30'));
	const view = new DataView(bytes.buffer);
	list.forEach((record, r) => {
		const offset = 8 + r * RECORD;
		view.setUint32(offset, record.id, true);
		view.setFloat64(offset + 4, record.center, true);
		for (let i = 0; i < 49; i++) {
			const { lon } = truth(record, i / 4 - 6);
			view.setInt32(offset + 12 + i * 4, Math.round(signed(lon) * 1e7), true);
		}
	});
	return bytes;
}

// The base follows the nearest record of the body with a constant longitude error.
function base(jd, id) {
	if (!(jd >= START && jd < END) || !Number.isInteger(id) || id < 2 || id > 9) throw RangeError('Unsupported');
	const near = records
		.filter((record) => record.id === id)
		.sort((a, b) => Math.abs(jd - a.center) - Math.abs(jd - b.center))[0];
	if (!near) return { lon: 42, speed: 0 };
	const { lon, speed } = truth(near, jd - near.center);
	return { lon: mod(lon + SHIFT), speed };
}

const bytes = encode(records);
const reader = createSolarWindow(bytes, base);

test('windows reproduce longitude and speed within 4 days, across wraps', () => {
	for (const record of records) {
		for (let t = -4; t <= 4; t += 1 / 32) {
			const actual = reader(record.center + t, record.id);
			const expected = truth(record, t);
			const label = `body ${record.id}, offset ${t}`;
			assert.ok(actual.lon >= 0 && actual.lon < 360, label);
			assert.ok(gap(actual.lon, expected.lon) < 2e-7, label);
			assert.ok(Math.abs(actual.speed - expected.speed) < 2e-6, label);
		}
	}
});

test('the blend follows smoothstep between 4 and 5 days', () => {
	for (const record of records) {
		for (const side of [-1, 1]) {
			for (const [distance, weight] of [
				[4.25, 0.84375],
				[4.5, 0.5],
				[4.75, 0.15625]
			]) {
				const t = side * distance;
				const expected = truth(record, t).lon + (1 - weight) * SHIFT;
				assert.ok(
					gap(reader(record.center + t, record.id).lon, expected) < 2e-7,
					`body ${record.id}, offset ${t}`
				);
			}
		}
	}
});

test('blended speed is the derivative of blended longitude', () => {
	const h = 1 / 64;
	for (const record of records) {
		for (const side of [-1, 1]) {
			for (let distance = 4.125; distance < 4.9; distance += 0.125) {
				const jd = record.center + side * distance;
				const slope = signed(reader(jd + h, record.id).lon - reader(jd - h, record.id).lon) / (2 * h);
				const { speed } = reader(jd, record.id);
				assert.ok(Math.abs(speed - slope) < 2e-5, `body ${record.id}, offset ${side * distance}`);
			}
		}
	}
});

test('longitude and speed are continuous at 4 and 5 days', () => {
	const h = 2 ** -20;
	for (const record of records) {
		for (const edge of [-5, -4, 4, 5]) {
			const before = reader(record.center + edge - h, record.id);
			const after = reader(record.center + edge + h, record.id);
			assert.ok(gap(before.lon, after.lon) < 1e-5, `body ${record.id}, offset ${edge}`);
			assert.ok(Math.abs(before.speed - after.speed) < 1e-5, `body ${record.id}, offset ${edge}`);
		}
	}
});

test('the base result is returned unchanged from 5 days and for other bodies', () => {
	for (const t of [-5000, -6, -5, 5, 6, 50, 5000]) {
		assert.deepEqual(reader(C + t, 3), base(C + t, 3), `offset ${t}`);
	}
	for (const id of [4, 5, 6, 7, 8]) assert.deepEqual(reader(C, id), base(C, id), `body ${id}`);
});

test('the base decides which dates and bodies are supported', () => {
	for (const [jd, id] of [
		[NaN, 2],
		[Infinity, 2],
		[START - 1, 2],
		[END, 2],
		[C, 1],
		[C, 10],
		[C, 2.5]
	]) {
		assert.throws(() => reader(jd, id), RangeError, `${jd}, ${id}`);
	}
	// A window does not extend the range of its base.
	const closed = createSolarWindow(bytes, () => {
		throw RangeError('closed');
	});
	assert.throws(() => closed(C, 2), /closed/);
});

test('windows copy the data and accept an unaligned view', () => {
	const padded = new Uint8Array(bytes.length + 8).fill(255);
	padded.set(bytes, 3);
	const shifted = createSolarWindow(padded.subarray(3, 3 + bytes.length), base);
	padded.fill(0);
	for (const t of [-4.6, 0.1, 3.9]) assert.deepEqual(shifted(C + t, 2), reader(C + t, 2));
});

test('malformed window data are rejected', () => {
	const change = (edit) => {
		const copy = bytes.slice();
		edit(new DataView(copy.buffer));
		return copy;
	};
	const [a, b, c, d] = records;
	for (const [label, data] of [
		['not bytes', [1, 2, 3]],
		['empty', new Uint8Array()],
		['no records', bytes.slice(0, 8)],
		['truncated', bytes.slice(0, -1)],
		['trailing byte', new Uint8Array([...bytes, 0])],
		['signature', change((v) => v.setUint8(7, 0x31))],
		['body 1', change((v) => v.setUint32(8, 1, true))],
		['body 258', change((v) => v.setUint32(8, 258, true))],
		['date', change((v) => v.setFloat64(12, NaN, true))],
		['longitude above 180', change((v) => v.setInt32(20, 1800000001, true))],
		['longitude below -180', change((v) => v.setInt32(20, -1800000001, true))],
		['bodies out of order', encode([d, a])],
		['dates out of order', encode([a, c, b])],
		['duplicate', encode([a, a])],
		['overlap', encode([a, { ...b, center: a.center + 11.75 }])]
	]) {
		assert.throws(() => createSolarWindow(data, base), RangeError, label);
	}
});
