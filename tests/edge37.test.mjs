// SPDX-License-Identifier: GPL-3.0-only
// Synthetic checks only: every table is built here, byte by byte.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBoundaryReader } from '../limb.mjs';

const HEADER = 8;
const STRIDE = 276;
const FIX_STRIDE = 16;
const SIZES = { A: 21, B: 11, C: 11, D: 11 };
const STARTS = { A: 12, B: 108, C: 164, D: 220 };
const CENTER = 2451545;
const UNIT = 3.6e9; // microarcseconds in a degree
const MAX = 1e7; // ten arcseconds
const TINY = 2 ** -28; // days; still exact when added to CENTER

const record = (changes = {}) => ({ id: 3, center: CENTER, A: [100], B: [0], C: [4], D: [4], ...changes });
/** A correction that changes nothing, unless told otherwise. */
const fix = (changes = {}) => ({ bias: 0, slope: 0, start: 0, end: 0, ...changes });

function sign(bytes, signature) {
	for (let i = 0; i < HEADER; i++) bytes[i] = signature.charCodeAt(i);
}

/** Mixed precision, as in limb36: three leading float64 terms per series, then float32. */
function encode(records) {
	const bytes = new Uint8Array(HEADER + records.length * STRIDE);
	const view = new DataView(bytes.buffer);
	sign(bytes, 'SZLIMB36');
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

function encodeFixes(fixes, signature = 'SZEDGE37') {
	const bytes = new Uint8Array(HEADER + fixes.length * FIX_STRIDE);
	const view = new DataView(bytes.buffer);
	sign(bytes, signature);
	fixes.forEach((row, i) => {
		const start = HEADER + i * FIX_STRIDE;
		view.setInt32(start, row.bias, true);
		view.setInt32(start + 4, row.slope, true);
		view.setFloat32(start + 8, row.start, true);
		view.setFloat32(start + 12, row.end, true);
	});
	return bytes;
}

const wrap = (x) => ((x % 360) + 360) % 360;
const gap = (x, y) => wrap(x - y + 180) - 180;

/** A base whose speed is the exact derivative of its longitude. */
const linear = (lon, speed) => (t) => ({ lon: wrap(lon + speed * (t - CENTER)), speed });
const flat = linear(100, 0);

/** A reader for one record and its correction. */
const reader = (row, change, base = flat) => createBoundaryReader(encode([row]), encodeFixes([change]), base);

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

/** The corrected series alone. `bent` overrides the choice of side at a switch. */
function model(row, change, offset, bent) {
	const x = offset / 2;
	const [a, da] = series(row.A, x),
		[b, db] = series(row.B, x),
		[c, dc] = series(row.C, x);
	const hidden = offset >= Math.fround(change.start) && offset < Math.fround(change.end);
	const result = {
		lon: a + (change.bias + offset * change.slope) / UNIT,
		speed: da + change.slope / UNIT
	};
	if (bent ?? (!hidden && c > 0.25)) {
		result.lon += b / c;
		result.speed += (db * c - b * dc) / (c * c);
	}
	return result;
}

/** The corrected series faded into the base. */
function blended(row, change, base, offset) {
	const inner = model(row, change, offset);
	const outer = base(CENTER + offset);
	const part = Math.min(1, (2 - Math.abs(offset)) / 0.5);
	const weight = part * part * (3 - 2 * part);
	const rate = (-Math.sign(offset) * 6 * part * (1 - part)) / 0.5;
	const arc = gap(inner.lon, outer.lon);
	return {
		lon: outer.lon + weight * arc,
		speed: outer.speed + weight * (inner.speed - outer.speed) + rate * arc
	};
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

/** Fourth-order central difference of the reader's own longitude, reaching 1/256 day each way. */
function measuredSpeed(read, t) {
	const h = 2 ** -9;
	const here = read(t, 3).lon;
	const at = (n) => gap(read(t + n * h, 3).lon, here);
	return (8 * (at(1) - at(-1)) - (at(2) - at(-2))) / (12 * h);
}

/** Small reproducible generator, so failures can be repeated. */
function random(seed) {
	let state = seed;
	return () => {
		state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
		return state / 2 ** 32;
	};
}

const moving = record({ A: [100, 1.2, -0.1, 0.02, 0.003], B: [0.5, 0.1, -0.02], C: [3, 0.4, 0.2], D: [3] });
const crossing = fix({ bias: 7_200_000, slope: -3_600_000, start: -0.5, end: 0.75 });

// Switches

test('edge37 drops the bending from the start up to, but not including, the end', () => {
	const read = reader(moving, crossing);
	for (const [offset, bent, label] of [
		[-0.5 - TINY, true, 'left of the start'],
		[-0.5, false, 'at the start'],
		[-0.5 + TINY, false, 'right of the start'],
		[0, false, 'between the switches'],
		[0.75 - TINY, false, 'left of the end'],
		[0.75, true, 'at the end'],
		[0.75 + TINY, true, 'right of the end']
	])
		same(read(CENTER + offset, 3), model(moving, crossing, offset, bent), label);
});

test('edge37 longitude jumps by the bending while the speed has no impulse', () => {
	// B / C is constant, so the speed must be the same on both sides of each jump.
	const row = record({ A: [100, 1], B: [1], C: [4] });
	const read = reader(row, fix({ start: -0.5, end: 0.75 }));
	for (const [edge, jump] of [
		[-0.5, -0.25],
		[0.75, 0.25]
	]) {
		const left = read(CENTER + edge - TINY, 3),
			at = read(CENTER + edge, 3),
			right = read(CENTER + edge + TINY, 3);
		near(gap(at.lon, left.lon), jump, 1e-8, `jump at ${edge}`);
		near(gap(right.lon, at.lon), 0, 1e-8, `no second jump at ${edge}`);
		for (const { speed } of [left, at, right]) near(speed, 0.5, 1e-9, `speed around ${edge}`);
	}
});

test('edge37 reads switches as float32 values', () => {
	const change = fix({ start: -0.3, end: 0.7 });
	const read = reader(moving, change);
	for (const edge of [change.start, change.end].map(Math.fround)) {
		const entering = edge < 0;
		same(read(CENTER + edge - TINY, 3), model(moving, change, edge - TINY, entering), `left of ${edge}`);
		same(read(CENTER + edge, 3), model(moving, change, edge, !entering), `at ${edge}`);
	}
});

test('edge37 allows switches at the limits of their range', () => {
	const change = fix({ start: -1.5, end: 1.5 });
	const read = reader(moving, change);
	for (const [offset, bent] of [
		[-1.5, false],
		[0, false],
		[1.5 - TINY, false],
		[1.5, true]
	])
		same(read(CENTER + offset, 3), model(moving, change, offset, bent), `at ${offset}`);
	same(read(CENTER - 1.5 - TINY, 3), model(moving, change, -1.5 - TINY, true), 'before the start', 1e-6);
});

test('edge37 treats equal zero switches as no crossing', () => {
	const change = fix({ bias: 3_600_000, slope: 1_800_000 });
	const read = reader(moving, change);
	for (const offset of [-1.5, -TINY, 0, TINY, 1.5])
		same(read(CENTER + offset, 3), model(moving, change, offset, true), `at ${offset}`);
});

// Gates

test('edge37 bends only when C is above one quarter', () => {
	for (const [c, bending] of [
		[0.25 + 2 ** -20, 0.1 / (0.25 + 2 ** -20)],
		[0.25, 0],
		[0.125, 0],
		[0, 0],
		[-1, 0]
	])
		same(
			reader(record({ B: [0.1], C: [c] }), fix({ bias: 3_600_000 }))(CENTER, 3),
			{ lon: 100.001 + bending, speed: 0 },
			`C = ${c}`
		);
});

test('edge37 has one-sided speeds where C passes one quarter', () => {
	const row = record({ A: [100, 1], B: [0.2], C: [0.25, 1] });
	const read = reader(row, fix());
	for (const [offset, bent] of [
		[-(2 ** -10), false],
		[0, false],
		[2 ** -10, true]
	])
		same(read(CENTER + offset, 3), model(row, fix(), offset, bent), `at ${offset}`);
});

test('edge37 does not reduce the weight for small C or D', () => {
	const base = linear(50, 0.3);
	for (const changes of [{ C: [0.3] }, { C: [0.65] }, { D: [0.895] }, { D: [0] }, { D: [-1] }, { C: [0], D: [0] }]) {
		const row = record({ A: [102, 1], B: [0.03], ...changes });
		const read = reader(row, fix(), base);
		for (const offset of [-1.25, 0, 1])
			same(read(CENTER + offset, 3), model(row, fix(), offset), `${JSON.stringify(changes)} at ${offset}`);
	}
});

// Bias and slope

test('edge37 scales bias and slope from microarcseconds and days', () => {
	for (const [bias, slope, offset, lon, speed] of [
		[3_600_000, 0, 0, 100.001, 0],
		[-3_600_000, 0, 0, 99.999, 0],
		[0, 3_600_000, 1, 100.001, 0.001],
		[0, 3_600_000, -1, 99.999, 0.001],
		[0, -3_600_000, 1, 99.999, -0.001],
		[3_600_000, 7_200_000, 0.5, 100.002, 0.002]
	])
		same(
			reader(record(), fix({ bias, slope }))(CENTER + offset, 3),
			{ lon, speed },
			`bias ${bias}, slope ${slope} at ${offset}`,
			1e-12
		);
});

test('edge37 adds the bias before wrapping the longitude', () => {
	for (const [lon, bias, expected] of [
		[359.999, 7_200_000, 0.001],
		[0.001, -7_200_000, 359.999],
		[719.999, 7_200_000, 0.001],
		[-359.999, -7_200_000, 359.999],
		[0, -3_600_000, 359.999]
	])
		same(
			reader(record({ A: [lon] }), fix({ bias }), linear(expected, 0))(CENTER, 3),
			{ lon: expected, speed: 0 },
			`${lon} with bias ${bias}`
		);
});

// Derivative

test('edge37 speed is the derivative of its longitude away from the switches', () => {
	const row = { ...moving, A: [101, 1.2, -0.1, 0.02, 0.003] };
	// The stencil reaches 1/256 day, so no offset is that close to a switch or a fade edge.
	const offsets = [-1.9375, -1.75, -1.5625, -1.25, -0.5625, -0.4375, 0, 0.6875, 0.8125, 1.25, 1.5625, 1.75, 1.9375];
	for (const [label, change] of [
		['crossing', crossing],
		['no crossing', fix({ bias: -MAX, slope: MAX })]
	]) {
		const read = reader(row, change, linear(100, 0.7));
		for (const offset of offsets)
			near(read(CENTER + offset, 3).speed, measuredSpeed(read, CENTER + offset), 2e-7, `${label} at ${offset}`);
	}
});

test('edge37 matches an independent evaluation of dense random series', () => {
	const next = random(37);
	const dense = (first, size, scale) =>
		Array.from({ length: size }, (_, k) => (k ? ((next() - 0.5) * scale) / k ** 2 : first));
	const whole = () => Math.round((next() - 0.5) * 2 * MAX);
	for (let round = 0; round < 40; round++) {
		const row = record({
			A: dense(next() * 360, SIZES.A, 4),
			B: dense(next() - 0.5, SIZES.B, 0.5),
			C: dense(8, SIZES.C, 4),
			D: dense(0, SIZES.D, 4) // no longer a gate
		});
		const change = fix({ bias: whole(), slope: whole(), start: -1.5 * next(), end: 0.01 + 1.4 * next() });
		const base = linear(row.A[0], 0.25);
		const read = reader(row, change, base);
		for (let i = 0; i < 30; i++) {
			const offset = CENTER + (next() - 0.5) * 3.99 - CENTER; // rounded as the reader sees it
			same(read(CENTER + offset, 3), blended(row, change, base, offset), `round ${round} at ${offset}`);
		}
	}
});

// Blending

test('edge37 fades into the base with a smoothstep', () => {
	for (const [part, weight] of [
		[0.25, 5 / 32],
		[0.5, 0.5],
		[0.75, 27 / 32]
	])
		for (const side of [-1, 1]) {
			const { lon, speed } = reader(record({ A: [102] }), fix())(CENTER + side * (2 - part / 2), 3);
			near(lon, 100 + 2 * weight, 1e-9, `longitude at part ${part}, side ${side}`);
			near(speed, (-side * 2 * 6 * part * (1 - part)) / 0.5, 1e-9, `speed at part ${part}, side ${side}`);
		}
});

test('edge37 fades the bias, the slope and the bending together', () => {
	// Half weight: each part counts half, and the whole difference drives the fade rate of 3 per day.
	const row = record({ A: [100], B: [4], C: [4] });
	const read = reader(row, fix({ bias: 3_600_000, slope: 7_200_000 }));
	same(read(CENTER + 1.75, 3), { lon: 100.50225, speed: 0.001 - 3 * 1.0045 }, 'late fade');
	same(read(CENTER - 1.75, 3), { lon: 100.49875, speed: 0.001 + 3 * 0.9975 }, 'early fade');
});

test('edge37 has full weight up to one and a half days', () => {
	const row = { ...moving, A: [102, 1] };
	const read = reader(row, crossing, linear(100, 0.7));
	for (const offset of [-1.5, 1.5]) same(read(CENTER + offset, 3), model(row, crossing, offset), `at ${offset}`);
});

test('edge37 joins the base smoothly at two days', () => {
	const base = linear(100, 0.7);
	const read = reader(record({ A: [102] }), crossing, base);
	for (const offset of [2 ** -20 - 2, 2 - 2 ** -20])
		same(read(CENTER + offset, 3), base(CENTER + offset), `at ${offset}`, 1e-4);
});

test('edge37 blends along the shortest arc', () => {
	for (const [from, to, bias, middle] of [
		[359, 1, 0, 0],
		[1, 359, 0, 0],
		[359, 721, 0, 0],
		[1, -1, 0, 0],
		[359.999, 359.999, 7_200_000, 0],
		[0.001, 0.001, -7_200_000, 0]
	]) {
		const read = reader(record({ A: [to] }), fix({ bias }), linear(from, 0));
		const arc = gap(to + bias / UNIT, from);
		for (const side of [-1, 1])
			same(
				read(CENTER + side * 1.75, 3),
				{ lon: middle, speed: -side * 3 * arc },
				`${from} to ${to} with bias ${bias}, side ${side}`
			);
	}
});

// Records and the base

test('edge37 pairs each record with its own correction', () => {
	const rows = [];
	const fixes = [];
	for (let id = 2; id <= 9; id++)
		for (let i = 0; i < 3; i++) {
			rows.push(record({ id, center: CENTER + 4 * i, A: [10 * id + i], B: [1] }));
			fixes.push(
				fix({ bias: 100_000 * id + 10_000 * i, slope: 1000 * id + i, ...(i === 1 && { start: -1, end: 1 }) })
			);
		}
	const read = createBoundaryReader(encode(rows), encodeFixes(fixes), () => ({ lon: 50, speed: 1 }));
	rows.forEach((row, i) => {
		for (const offset of [-1.5, 0, 1.5])
			same(
				read(row.center + offset, row.id),
				model(row, fixes[i], offset),
				`body ${row.id} at ${row.center + offset}`
			);
	});
});

test('edge37 returns the base outside every record', () => {
	const rows = [record({ A: [102] }), record({ center: CENTER + 4, A: [102] }), record({ id: 5, A: [102] })];
	const base = linear(100.123, 0.7);
	const read = createBoundaryReader(encode(rows), encodeFixes(rows.map(() => crossing)), base);
	for (const [offset, id, label] of [
		[-2, 3, 'first edge'],
		[2, 3, 'shared edge'],
		[6, 3, 'last edge'],
		[-1000, 3, 'long before'],
		[1000, 3, 'long after'],
		[4, 5, 'window of another body'],
		[0, 4, 'body without records'],
		[0, 1, 'Moon'],
		[0, 10, 'unknown body']
	])
		isBase(read(CENTER + offset, id), base(CENTER + offset), label);
});

test('edge37 always calls the base exactly once', () => {
	const calls = [];
	const read = reader(moving, crossing, (...args) => {
		calls.push(args);
		return { lon: 100, speed: 0 };
	});
	assert.equal(calls.length, 0, 'construction');
	for (const [offset, id] of [
		[0, 3],
		[1, 3],
		[1.75, 3],
		[2, 3],
		[50, 3],
		[0, 9]
	]) {
		calls.length = 0;
		read(CENTER + offset, id);
		assert.equal(calls.length, 1, `body ${id} at ${offset}`);
		assert.deepEqual(calls[0].slice(0, 2), [CENTER + offset, id]);
	}
});

test('edge37 passes base errors through', () => {
	const failure = new Error('synthetic');
	const read = reader(moving, crossing, () => {
		throw failure;
	});
	for (const [offset, id] of [
		[0, 3],
		[50, 3],
		[0, 9]
	])
		assert.throws(
			() => read(CENTER + offset, id),
			(error) => error === failure
		);
});

test('edge37 reads views into larger buffers and leaves its input alone', () => {
	const inputs = [encode([moving]), encodeFixes([crossing])].map((bytes) => {
		const padded = new Uint8Array(bytes.length + 11).fill(255);
		padded.set(bytes, 3);
		return padded;
	});
	const copies = inputs.map((bytes) => bytes.slice());
	const [limbs, fixes] = inputs.map((bytes) => bytes.subarray(3, bytes.length - 8));
	const read = createBoundaryReader(limbs, fixes, () => Object.freeze({ lon: 100, speed: 0.5 }));
	same(read(CENTER + 1, 3), model(moving, crossing, 1), 'offset views');
	read(CENTER + 1.75, 3);
	assert.deepEqual(inputs, copies);
});

// Malformed corrections. Every case changes one thing in a pair of tables that is known to load.

const table = () => [
	record({ id: 2 }),
	record({ id: 3 }),
	record({ id: 3, center: CENTER + 4 }),
	record({ id: 9, center: CENTER - 100 })
];
const limbs = () => encode(table());
const fixes = () => table().map((_, i) => (i % 2 ? { ...crossing } : fix()));
const load = (bytes, first = limbs()) => createBoundaryReader(first, bytes, flat);
const accepts = (bytes, label) => assert.doesNotThrow(() => load(bytes), label);
const rejects = (bytes, label) => assert.throws(() => load(bytes), label);
function changed(index, changes) {
	const rows = fixes();
	Object.assign(rows[index], changes);
	return encodeFixes(rows);
}

test('edge37 rejects a wrong signature', () => {
	accepts(encodeFixes(fixes()), 'baseline');
	for (let i = 0; i < HEADER; i++) {
		const bytes = encodeFixes(fixes());
		bytes[i] ^= 1;
		rejects(bytes, `signature byte ${i}`);
	}
	rejects(encodeFixes(fixes(), 'SZLIMB36'), 'signature of the other table');
});

test('edge37 requires exactly one correction per record', () => {
	accepts(encodeFixes(fixes()), 'baseline');
	rejects(encodeFixes([]), 'no corrections');
	rejects(encodeFixes(fixes().slice(1)), 'one missing');
	rejects(encodeFixes([...fixes(), fix()]), 'one extra');
	const bytes = encodeFixes(fixes());
	for (const length of [0, 1, 7, HEADER + 1, bytes.length - 8, bytes.length - 1])
		rejects(bytes.slice(0, length), `${length} bytes`);
	for (const extra of [1, 8, FIX_STRIDE - 1]) {
		const longer = new Uint8Array(bytes.length + extra);
		longer.set(bytes);
		rejects(longer, `${extra} extra bytes`);
	}
	// The missing byte exists in the buffer, but not in the view.
	rejects(bytes.subarray(0, bytes.length - 1), 'short view');
});

test('edge37 limits bias and slope to ten arcseconds', () => {
	for (const name of ['bias', 'slope'])
		for (const index of [0, 3]) {
			for (const value of [-MAX, MAX]) accepts(changed(index, { [name]: value }), `${name} ${value} in ${index}`);
			for (const value of [-MAX - 1, MAX + 1, -(2 ** 31), 2 ** 31 - 1])
				rejects(changed(index, { [name]: value }), `${name} ${value} in ${index}`);
		}
});

test('edge37 rejects switches that are out of range or out of order', () => {
	const past = 1.5 + 2 ** -23; // the next float32
	for (const index of [0, 3]) {
		for (const [start, end] of [
			[0, 0],
			[-1.5, 1.5],
			[-1.5, -1],
			[1, 1.5],
			[0, 0.5],
			[-0.5, 0]
		])
			accepts(changed(index, { start, end }), `${start} to ${end} in ${index}`);
		for (const [start, end] of [
			[-past, 0.5],
			[-0.5, past],
			[-3, -2],
			[2, 3],
			[0.5, 0.5],
			[-1.5, -1.5],
			[1.5, 1.5],
			[0.5, -0.5],
			[0.5, 0],
			[0, -0.5]
		])
			rejects(changed(index, { start, end }), `${start} to ${end} in ${index}`);
	}
});

test('edge37 rejects switches that are not finite', () => {
	for (const index of [0, 3])
		for (const value of [NaN, Infinity, -Infinity]) {
			rejects(changed(index, { start: value, end: 0.5 }), `start ${value} in ${index}`);
			rejects(changed(index, { start: -0.5, end: value }), `end ${value} in ${index}`);
			rejects(changed(index, { start: value, end: value }), `both ${value} in ${index}`);
		}
});

test('edge37 still validates the limb table', () => {
	const good = encodeFixes(fixes());
	const wrong = limbs();
	wrong[0] ^= 1;
	assert.throws(() => load(good, wrong), 'signature');
	assert.throws(() => load(good, limbs().slice(0, -1)), 'truncated');
	assert.throws(() => load(good, encode(table().reverse())), 'unsorted');
	assert.throws(() => load(encodeFixes([]), encode([])), 'no records');
});
