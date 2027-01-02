// SPDX-License-Identifier: GPL-3.0-only
// Synthetic checks only: every table is built here, byte by byte.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLimbReader } from '../limb.mjs';

const SIGNATURE = 'SZLIMB36';
const HEADER = 8;
const STRIDE = 276;
const SIZES = { A: 21, B: 11, C: 11, D: 11 };
const STARTS = { A: 12, B: 108, C: 164, D: 220 };
const CENTER = 2451545;
const CLEAR = 4; // squared solar radii, far above both ramps

/** A record with full weight near its center; series are given by leading coefficients. */
const record = (changes = {}) => ({ id: 3, center: CENTER, A: [100], B: [0], C: [CLEAR], D: [CLEAR], ...changes });

function encode(records, signature = SIGNATURE) {
	const bytes = new Uint8Array(HEADER + records.length * STRIDE);
	const view = new DataView(bytes.buffer);
	for (let i = 0; i < HEADER; i++) bytes[i] = signature.charCodeAt(i);
	records.forEach((row, i) => {
		const start = HEADER + i * STRIDE;
		view.setUint32(start, row.id, true);
		view.setFloat64(start + 4, row.center, true);
		for (const [name, size] of Object.entries(SIZES))
			for (let k = 0; k < size; k++) {
				if (k < 3) view.setFloat64(start + STARTS[name] + 8 * k, row[name][k] ?? 0, true);
				else view.setFloat32(start + STARTS[name] + 12 + 4 * k, row[name][k] ?? 0, true);
			}
	});
	return bytes;
}

const wrap = (x) => ((x % 360) + 360) % 360;
const gap = (x, y) => wrap(x - y + 180) - 180;

/** A base whose speed is the exact derivative of its longitude. */
const linear =
	(lon, speed, center = CENTER) =>
	(t) => ({ lon: wrap(lon + speed * (t - center)), speed });
const flat = linear(100, 0);

/** Value and time derivative of a series, by the three-term recurrences. */
function series(c, x) {
	c = c.map((v, i) => (i < 3 ? v : Math.fround(v)));
	let [t0, t1, d0, d1] = [1, x, 0, 1];
	let value = c[0],
		slope = 0;
	for (let k = 1; k < c.length; k++) {
		value += c[k] * t1;
		slope += c[k] * d1;
		[t0, t1, d0, d1] = [t1, 2 * x * t1 - t0, d1, 2 * t1 + 2 * x * d1 - d0];
	}
	return [value, slope / 2]; // dx/dt = 1/2
}

function model(row, offset) {
	const x = offset / 2;
	const [a, da] = series(row.A, x),
		[b, db] = series(row.B, x),
		[c, dc] = series(row.C, x);
	return { lon: a + b / c, speed: da + (db * c - b * dc) / (c * c) };
}

function near(actual, expected, tolerance, label) {
	assert.ok(
		Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance,
		`${label}: ${actual} vs ${expected}`
	);
}
function same(actual, expected, label, tolerance = 1e-9) {
	assert.ok(actual.lon >= 0 && actual.lon < 360, `${label}: longitude ${actual.lon} is not normalized`);
	near(gap(actual.lon, expected.lon), 0, tolerance, `${label} longitude`);
	near(actual.speed, expected.speed, tolerance, `${label} speed`);
}
function isBase(actual, expected, label) {
	assert.equal(actual.lon, expected.lon, `${label} longitude`);
	assert.equal(actual.speed, expected.speed, `${label} speed`);
}

/** Fourth-order central difference of the reader's own longitude. */
function measuredSpeed(read, t, id = 3) {
	const h = 2 ** -9;
	const here = read(t, id).lon;
	const at = (n) => gap(read(t + n * h, id).lon, here);
	return (8 * (at(1) - at(-1)) - (at(2) - at(-2))) / (12 * h);
}
function speedIsDerivative(read, offsets, label) {
	for (const offset of offsets) {
		const t = CENTER + offset;
		near(read(t, 3).speed, measuredSpeed(read, t), 2e-7, `${label} at ${offset}`);
	}
}

/** Small reproducible generator, so failures can be repeated. */
function random(seed) {
	let state = seed;
	return () => {
		state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
		return state / 2 ** 32;
	};
}
const unit = (k) => Array.from({ length: k + 1 }, (_, i) => Number(i === k));
const inside = [-1.5, -1.25, -0.8125, -0.25, 0, 0.125, 0.5, 1.0625, 1.5];

// Interpolation

test('limb36 uses the full constant term and scales time by two days', () => {
	const read = createLimbReader(encode([record({ A: [100, 1] })]), flat);
	same(read(CENTER, 3), { lon: 100, speed: 0.5 }, 'center');
	same(read(CENTER + 1, 3), { lon: 100.5, speed: 0.5 }, 'one day later');
	same(read(CENTER - 1, 3), { lon: 99.5, speed: 0.5 }, 'one day earlier');
});

test('limb36 reads every A coefficient', () => {
	for (let k = 0; k < SIZES.A; k++) {
		const row = record({ A: unit(k) });
		row.A[0] += 100;
		const read = createLimbReader(encode([row]), flat);
		for (const offset of inside) same(read(CENTER + offset, 3), model(row, offset), `A${k} at ${offset}`);
	}
});

test('limb36 reads every B, C and D coefficient', () => {
	for (let k = 0; k < 11; k++) {
		const rows = {
			B: record({ B: unit(k) }),
			C: record({ B: [1], C: unit(k) }),
			D: record({ B: [1], D: unit(k) })
		};
		rows.C.C[0] += CLEAR;
		rows.D.D[0] += CLEAR; // D only gates, so it must not move the result here
		for (const [name, row] of Object.entries(rows)) {
			const read = createLimbReader(encode([row]), flat);
			for (const offset of inside) same(read(CENTER + offset, 3), model(row, offset), `${name}${k} at ${offset}`);
		}
	}
});

test('limb36 matches an independent evaluation of dense random series', () => {
	const next = random(36);
	const dense = (first, size, scale) =>
		Array.from({ length: size }, (_, k) => (k ? ((next() - 0.5) * scale) / k ** 2 : first));
	for (let round = 0; round < 40; round++) {
		const row = record({
			A: dense(next() * 360, SIZES.A, 4),
			B: dense(next() - 0.5, SIZES.B, 0.5),
			C: dense(8, SIZES.C, 4),
			D: dense(8, SIZES.D, 4)
		});
		const read = createLimbReader(encode([row]), linear(row.A[0], 0.25));
		for (let i = 0; i < 20; i++) {
			const t = CENTER + (next() - 0.5) * 3;
			same(read(t, 3), model(row, t - CENTER), `round ${round} at ${t}`);
		}
	}
});

test('limb36 selects the record by body and window', () => {
	const rows = [];
	for (let id = 2; id <= 9; id++)
		for (let i = 0; i < 5; i++) rows.push(record({ id, center: CENTER + 4 * i, A: [10 * id + i] }));
	const base = () => ({ lon: 50, speed: 1 });
	const read = createLimbReader(encode(rows), base);
	for (const { id, center, A } of rows)
		for (const offset of [-1.5, 0, 1.5])
			same(read(center + offset, id), { lon: A[0], speed: 0 }, `body ${id} at ${center + offset}`);
});

test('limb36 reads a view into a larger buffer', () => {
	const bytes = encode([record({ A: [100, 1], B: [0.5] })]);
	const padded = new Uint8Array(bytes.length + 11).fill(255);
	padded.set(bytes, 3);
	const read = createLimbReader(padded.subarray(3, 3 + bytes.length), flat);
	same(read(CENTER + 1, 3), { lon: 100.625, speed: 0.5 }, 'offset view');
});

// Blending. Each ramp is isolated first: the other factors stay at one.

test('limb36 blends halfway at the middle of each ramp', () => {
	// A is 2 degrees ahead and B/C adds 1, so half weight gives 1.5.
	const base = linear(100, 0);
	const cases = {
		C: [record({ A: [102], B: [0.65], C: [0.65] }), 0],
		D: [record({ A: [102], B: [CLEAR], D: [0.895] }), 0],
		'late fade': [record({ A: [102], B: [CLEAR] }), 1.75],
		'early fade': [record({ A: [102], B: [CLEAR] }), -1.75]
	};
	for (const [label, [row, offset]] of Object.entries(cases))
		near(createLimbReader(encode([row]), base)(CENTER + offset, 3).lon, 101.5, 1e-9, label);
});

test('limb36 ramps follow smoothstep rather than a straight line', () => {
	// Smoothstep is 5/32 a quarter of the way up and 27/32 at three quarters.
	for (const [part, weight] of [
		[0.25, 5 / 32],
		[0.75, 27 / 32]
	]) {
		const at = (row, offset = 0) => createLimbReader(encode([row]), flat)(CENTER + offset, 3).lon;
		const lon = 100 + 2 * weight;
		near(at(record({ A: [102], C: [0.5 + 0.3 * part] })), lon, 1e-9, `C ${part}`);
		near(at(record({ A: [102], D: [0.8 + 0.19 * part] })), lon, 1e-9, `D ${part}`);
		near(at(record({ A: [102] }), 2 - 0.5 * part), lon, 1e-9, `late fade ${part}`);
		near(at(record({ A: [102] }), part / 2 - 2), lon, 1e-9, `early fade ${part}`);
	}
});

test('limb36 multiplies the three weights', () => {
	const row = record({ A: [108], C: [0.65], D: [0.895] });
	const read = createLimbReader(encode([row]), flat);
	near(read(CENTER, 3).lon, 102, 1e-9, 'C and D');
	near(read(CENTER + 1.75, 3).lon, 101, 1e-9, 'C, D and late fade');
	near(read(CENTER - 1.75, 3).lon, 101, 1e-9, 'C, D and early fade');
});

test('limb36 reaches full weight at the top of each ramp', () => {
	const base = linear(100, 0.5);
	for (const [label, row, offset] of [
		['C', record({ A: [102], C: [0.8] }), 0],
		['D', record({ A: [102], D: [0.99] }), 0],
		['late fade', record({ A: [102] }), 1.5],
		['early fade', record({ A: [102] }), -1.5]
	])
		same(createLimbReader(encode([row]), base)(CENTER + offset, 3), { lon: 102, speed: 0 }, label);
});

test('limb36 speed includes the derivative of the weight', () => {
	// At mid-ramp smoothstep has slope 1.5 per ramp width.
	const at = (row, offset = 0) => createLimbReader(encode([row]), linear(100, 0))(CENTER + offset, 3).speed;
	near(at(record({ A: [102], C: [0.65, 0.1] })), (2 * 1.5 * 0.05) / 0.3, 1e-9, 'C');
	near(at(record({ A: [102], D: [0.895, 0.05] })), (2 * 1.5 * 0.025) / 0.19, 1e-9, 'D');
	near(at(record({ A: [102] }), 1.75), (-2 * 1.5) / 0.5, 1e-9, 'late fade');
	near(at(record({ A: [102] }), -1.75), (2 * 1.5) / 0.5, 1e-9, 'early fade');
});

test('limb36 speed is the derivative of its longitude everywhere', () => {
	const A = [101, 1.2, -0.1, 0.02, 0.003];
	const B = [0.2, 0.05, -0.01];
	const base = linear(100, 0.7);
	const make = (changes) => createLimbReader(encode([record({ A, B, ...changes })]), base);
	const fades = [-1.9375, -1.75, -1.5625, 1.5625, 1.75, 1.9375];
	speedIsDerivative(make({}), [-1.25, -0.5, 0, 0.75, 1.25, ...fades], 'full weight and fades');
	// These stay within one ramp for the whole window.
	const offsets = [-1.25, -0.5, 0, 0.75, 1.25, ...fades];
	speedIsDerivative(make({ C: [0.65, 0.1, 0.01] }), offsets, 'C ramp');
	speedIsDerivative(make({ D: [0.895, 0.06, 0.01] }), offsets, 'D ramp');
	speedIsDerivative(make({ C: [0.65, 0.1], D: [0.895, -0.06] }), offsets, 'all ramps');
});

test('limb36 joins the base smoothly at every outer edge', () => {
	const base = linear(100, 0.7);
	const tiny = 2 ** -20;
	for (const [label, row, offset] of [
		['C', record({ A: [102], C: [0.5 + tiny] }), 0],
		['D', record({ A: [102], D: [0.8 + tiny] }), 0],
		['moving C', record({ A: [102], C: [0.5 + tiny, 0.1] }), 0],
		['moving D', record({ A: [102], D: [0.8 + tiny, 0.1] }), 0],
		['late fade', record({ A: [102] }), 2 - tiny],
		['early fade', record({ A: [102] }), tiny - 2]
	])
		same(createLimbReader(encode([row]), base)(CENTER + offset, 3), base(CENTER + offset), label, 1e-4);
});

test('limb36 joins full weight smoothly at every inner edge', () => {
	const tiny = 2 ** -20;
	for (const [label, row, offset] of [
		['C', record({ A: [102], C: [0.8 - tiny, 0.1] }), 0],
		['D', record({ A: [102], D: [0.99 - tiny, 0.1] }), 0],
		['late fade', record({ A: [102] }), 1.5 + tiny],
		['early fade', record({ A: [102] }), -1.5 - tiny]
	])
		same(
			createLimbReader(encode([row]), linear(100, 0.7))(CENTER + offset, 3),
			{ lon: 102, speed: 0 },
			label,
			1e-4
		);
});

// Falling back to the base

test('limb36 returns the base outside the correction', () => {
	const rows = [
		record({ A: [102] }),
		record({ center: CENTER + 4, A: [102] }),
		record({ center: CENTER + 20, A: [102] }),
		record({ id: 5, A: [102] })
	];
	const base = linear(100.123, 0.7);
	const read = createLimbReader(encode(rows), base);
	for (const [offset, id, label] of [
		[-2, 3, 'first edge'],
		[2, 3, 'shared edge'],
		[6, 3, 'edge before a gap'],
		[12, 3, 'gap'],
		[18, 3, 'edge after a gap'],
		[22, 3, 'last edge'],
		[-1000, 3, 'long before'],
		[1000, 3, 'long after'],
		[4, 5, 'window of another body'],
		[0, 4, 'body without records'],
		[0, 2, 'body before the table'],
		[0, 9, 'body after the table'],
		[0, 0, 'Sun'],
		[0, 1, 'Moon'],
		[0, 10, 'unknown body']
	])
		isBase(read(CENTER + offset, id), base(CENTER + offset), label);
});

test('limb36 returns the base when either separation is too small', () => {
	const base = linear(100.123, 0.7);
	for (const changes of [
		{ C: [0.5] },
		{ C: [0.25] },
		{ C: [0] },
		{ C: [-1] },
		{ D: [0.8] },
		{ D: [0.25] },
		{ D: [0] },
		{ D: [-1] },
		{ C: [0], D: [0] }
	]) {
		const read = createLimbReader(encode([record({ A: [102], B: [1], ...changes })]), base);
		for (const offset of [-1.75, 0, 1])
			isBase(read(CENTER + offset, 3), base(CENTER + offset), `${JSON.stringify(changes)} at ${offset}`);
	}
});

test('limb36 always calls the base first and exactly once', () => {
	const calls = [];
	const base = (...args) => {
		calls.push(args);
		return { lon: 100, speed: 0 };
	};
	const rows = [
		record({ A: [102] }),
		record({ id: 4, C: [0] }),
		record({ id: 5, D: [0] }),
		record({ id: 6, C: [0.65] })
	];
	const read = createLimbReader(encode(rows), base);
	assert.equal(calls.length, 0, 'construction');
	for (const [t, id] of [
		[CENTER, 3],
		[CENTER + 1.75, 3],
		[CENTER + 2, 3],
		[CENTER + 50, 3],
		[CENTER, 4],
		[CENTER, 5],
		[CENTER, 6],
		[CENTER, 9]
	]) {
		calls.length = 0;
		read(t, id);
		assert.equal(calls.length, 1, `body ${id} at ${t}`);
		assert.deepEqual(calls[0].slice(0, 2), [t, id]);
	}
});

test('limb36 passes base errors through', () => {
	const failure = new Error('synthetic');
	const read = createLimbReader(encode([record()]), () => {
		throw failure;
	});
	for (const [t, id] of [
		[CENTER, 3],
		[CENTER + 50, 3],
		[CENTER, 9]
	])
		assert.throws(
			() => read(t, id),
			(error) => error === failure
		);
});

test('limb36 does not modify its input or the base result', () => {
	const bytes = encode([record({ A: [102] })]),
		copy = bytes.slice();
	const shared = Object.freeze({ lon: 100, speed: 0.5 });
	const read = createLimbReader(bytes, () => shared);
	const first = read(CENTER + 1.75, 3);
	read(CENTER, 3);
	assert.deepEqual(read(CENTER + 1.75, 3), first);
	assert.deepEqual(bytes, copy);
});

// Wraparound

test('limb36 normalizes unwrapped longitudes', () => {
	for (const [lon, expected] of [
		[-0.25, 359.75],
		[0, 0],
		[360, 0],
		[360.25, 0.25],
		[-720.5, 359.5],
		[1085, 5]
	]) {
		const read = createLimbReader(encode([record({ A: [lon] })]), linear(expected, 0));
		same(read(CENTER, 3), { lon: expected, speed: 0 }, `A = ${lon}`);
	}
});

test('limb36 blends along the shortest arc', () => {
	// Half weight, so the answer is the middle of the short way round.
	for (const [from, to, middle] of [
		[359, 1, 0],
		[1, 359, 0],
		[359, 2, 0.5],
		[2, 359, 0.5],
		[358, 1, 359.5],
		[1, 358, 359.5],
		[359, 361, 0],
		[1, -1, 0],
		[359, 722, 0.5],
		[1, -722, 359.5],
		[10, 180, 95],
		[10, 200, 285]
	]) {
		const read = createLimbReader(encode([record({ A: [to], C: [0.65] })]), () => ({ lon: from, speed: 0 }));
		same(read(CENTER, 3), { lon: middle, speed: 0 }, `${from} to ${to}`);
	}
});

test('limb36 speed takes the sign of the shortest arc', () => {
	for (const [from, to, arc] of [
		[359, 1, 2],
		[1, 359, -2]
	]) {
		const read = createLimbReader(encode([record({ A: [to] })]), () => ({ lon: from, speed: 0 }));
		near(read(CENTER + 1.75, 3).speed, -3 * arc, 1e-9, `${from} to ${to}`);
	}
});

test('limb36 stays continuous while crossing zero degrees', () => {
	// Base and series cross 360 at different times, in the fades and at full weight.
	for (const sign of [-1, 1]) {
		const row = record({ A: [360 + 0.1 * sign, 2 * sign], B: [0.2] });
		const read = createLimbReader(encode([row]), linear(0, sign));
		const offsets = Array.from({ length: 63 }, (_, i) => (i - 31) / 16);
		const edges = new Set([-1.5, 1.5]); // the second derivative jumps there
		speedIsDerivative(
			read,
			offsets.filter((x) => !edges.has(x)),
			`direction ${sign}`
		);
		for (const offset of offsets) {
			const { lon } = read(CENTER + offset, 3);
			assert.ok(lon >= 0 && lon < 360, `direction ${sign} at ${offset}: ${lon}`);
		}
	}
});

// Malformed tables. Every case changes one thing in a table that is known to load.

const table = () => [
	record({ id: 2 }),
	record({ id: 3 }),
	record({ id: 3, center: CENTER + 4 }),
	record({ id: 9, center: CENTER - 100 })
];
const accepts = (bytes, label) => assert.doesNotThrow(() => createLimbReader(bytes, flat), label);
const rejects = (bytes, label) => assert.throws(() => createLimbReader(bytes, flat), label);
function changed(index, changes) {
	const rows = table();
	Object.assign(rows[index], changes);
	return encode(rows);
}

test('limb36 accepts valid tables up to their limits', () => {
	accepts(encode(table()), 'baseline, with centers restarting for each body');
	for (const name of Object.keys(SIZES))
		for (const value of [-1e5, 1e5]) {
			const last = unit(SIZES[name] - 1).map((x) => x * value);
			accepts(changed(1, { [name]: last }), `${name} = ${value}`);
		}
});

test('limb36 rejects a wrong signature', () => {
	for (let i = 0; i < HEADER; i++) {
		const bytes = encode(table());
		bytes[i] ^= 1;
		rejects(bytes, `signature byte ${i}`);
	}
	rejects(encode(table(), 'szlimb36'), 'lower case');
});

test('limb36 rejects truncated and oversized tables', () => {
	const bytes = encode(table());
	for (const length of [
		0,
		1,
		7,
		9,
		HEADER + 4,
		HEADER + STRIDE - 1,
		HEADER + STRIDE + 1,
		bytes.length - 8,
		bytes.length - 1
	])
		rejects(bytes.slice(0, length), `${length} bytes`);
	for (const extra of [1, 8, STRIDE - 1]) {
		const longer = new Uint8Array(bytes.length + extra);
		longer.set(bytes);
		rejects(longer, `${extra} extra bytes`);
	}
	// The missing bytes exist in the buffer, but not in the view.
	rejects(bytes.subarray(0, bytes.length - 1), 'short view');
});

test('limb36 rejects unknown bodies', () => {
	for (const id of [0, 1]) rejects(changed(0, { id }), `body ${id}`);
	for (const id of [10, 256, 0xffffffff]) rejects(changed(3, { id }), `body ${id}`);
});

test('limb36 rejects centers that are not finite integers', () => {
	for (const center of [CENTER + 0.5, CENTER + 2 ** -20, NaN, Infinity, -Infinity])
		for (const index of [0, 3]) rejects(changed(index, { center }), `center ${center} in record ${index}`);
});

test('limb36 rejects unsorted and overlapping records', () => {
	rejects(encode(table().reverse()), 'reversed');
	rejects(encode([record({ id: 4 }), record({ id: 3, center: CENTER + 100 })]), 'bodies out of order');
	rejects(encode([record({ id: 3 }), record({ id: 4 }), record({ id: 3, center: CENTER + 100 })]), 'split body');
	for (const step of [-100, -4, 0, 1, 3])
		rejects(encode([record(), record({ center: CENTER + step })]), `spacing ${step}`);
	for (const step of [4, 5]) accepts(encode([record(), record({ center: CENTER + step })]), `spacing ${step}`);
});

test('limb36 rejects coefficients that are not finite or too large', () => {
	for (const [name, size] of Object.entries(SIZES))
		for (const k of [0, 1, size - 1])
			for (const value of [NaN, Infinity, -Infinity, 100000.01, -100000.01, 1e300])
				for (const index of [0, 3]) {
					const series = [name === 'C' || name === 'D' ? CLEAR : 0];
					series[k] = value;
					rejects(changed(index, { [name]: series }), `${name}${k} = ${value} in record ${index}`);
				}
});
