// SPDX-License-Identifier: GPL-3.0-only
// Synthetic checks only: every profile and table is built here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createContactReader38, solveContact38 } from '../contacts38.mjs';

const HEADER = 8;
const STRIDE = 160;
const C_TERMS = 24;
const R_TERMS = 8;
const WIDE = 4; // leading terms of C in float64
const C_START = 16;
const R_START = 128;
const CENTER = 2451545;
const FIRST = 2378527.5;
const LAST = 2524228.5;
const ULP = 2 ** -31; // spacing of doubles over the whole supported range
const TOLERANCE = 1e-8; // days
const MARGIN = 1e-6; // distance of grazing cases from exact tangency, in squared radii

// Model: with d = days from closest approach, C = b2 + (v * d)^2 and r = r0 + r1 * d.
// Dyadic r0, r1 and t0 keep the float32 coefficients exact. Only Mercury and Venus transit.
const event = (changes = {}) => ({
	id: 2,
	center: CENTER,
	kind: 'transit',
	b2: 0.25,
	v: 2,
	t0: 0,
	r0: 1 / 64,
	r1: 0,
	...changes
});

const geometry = (row) => (jd) => {
	const d = jd - row.center - row.t0;
	return [row.b2 + (row.v * d) ** 2, row.r0 + row.r1 * d];
};

/** Exact roots of C = (scale + side * r)^2, which is a quadratic in d. */
function roots(row, scale, side) {
	const edge = scale + side * row.r0;
	const a = row.v ** 2 - row.r1 ** 2;
	const half = side * edge * row.r1;
	const discriminant = half ** 2 - a * (row.b2 - edge ** 2);
	if (discriminant < 0) return [null, null];
	return [-1, 1].map((sign) => row.center + row.t0 + (half + sign * Math.sqrt(discriminant)) / a);
}

function contacts(row, scale = 1) {
	const [c1, c4] = roots(row, scale, 1);
	if (c1 === null) return null;
	const [c2, c3] = roots(row, scale, -1);
	return { id: row.id, center: row.center, kind: row.kind, c1, c2, c3, c4 };
}

function near(actual, expected, label) {
	assert.ok(
		Number.isFinite(actual) && Math.abs(actual - expected) <= TOLERANCE,
		`${label}: ${actual} vs ${expected}`
	);
}

function same(actual, expected, label) {
	if (expected === null) return assert.equal(actual, null, label);
	assert.ok(actual, `${label}: no contacts found`);
	for (const name of ['id', 'center', 'kind']) assert.equal(actual[name], expected[name], `${label} ${name}`);
	for (const name of ['c1', 'c2', 'c3', 'c4']) {
		if (expected[name] === null) assert.equal(actual[name], null, `${label} ${name}`);
		else near(actual[name], expected[name], `${label} ${name}`);
	}
}

const solve = (row, ...scale) => solveContact38(row.id, row.center, row.kind, geometry(row), ...scale);

/** Chebyshev coefficients of a model event, for x = (jd - center) / 3. */
function coefficients({ b2, v, t0, r0, r1 }) {
	return {
		C: [b2 + (v * t0) ** 2 + 4.5 * v ** 2, -6 * v ** 2 * t0, 4.5 * v ** 2],
		r: [r0 - r1 * t0, 3 * r1]
	};
}

/** Rows are model events, or carry their own C and r coefficients. */
function encode(rows) {
	const bytes = new Uint8Array(HEADER + rows.length * STRIDE);
	const view = new DataView(bytes.buffer);
	for (let i = 0; i < HEADER; i++) bytes[i] = 'SZCONT38'.charCodeAt(i);
	rows.forEach((row, i) => {
		const start = HEADER + i * STRIDE;
		const { C, r } = row.C ? row : coefficients(row);
		view.setUint32(start, row.id, true);
		view.setUint32(start + 4, row.kind === 'transit' ? 1 : 0, true);
		view.setFloat64(start + 8, row.center, true);
		for (let k = 0; k < C_TERMS; k++) {
			if (k < WIDE) view.setFloat64(start + C_START + 8 * k, C[k] ?? 0, true);
			else view.setFloat32(start + C_START + 8 * WIDE + 4 * (k - WIDE), C[k] ?? 0, true);
		}
		for (let k = 0; k < R_TERMS; k++) view.setFloat32(start + R_START + 4 * k, r[k] ?? 0, true);
	});
	return bytes;
}

const reader = (...rows) => createContactReader38(encode(rows));
const all = (read, ...rest) => read(FIRST, LAST, ...rest);
const ids = (found) => found.map(({ id }) => id);

/** Small reproducible generator, so failures can be repeated. */
function random(seed) {
	let state = seed;
	return () => {
		state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
		return state / 2 ** 32;
	};
}

// Solver

test('contacts38 finds four ordered contacts', () => {
	for (const changes of [
		{},
		{ b2: 0 },
		{ v: 6 },
		{ v: 0.5 },
		{ t0: 0.25 },
		{ t0: -0.25, r1: 1 / 1024 },
		{ r0: 0.03, r1: -0.005 },
		{ id: 9, kind: 'occultation', r0: 2 ** -14 }
	]) {
		const row = event(changes);
		const label = JSON.stringify(changes);
		const found = solve(row);
		same(found, contacts(row), label);
		assert.ok(found.c1 < found.c2 && found.c2 < found.c3 && found.c3 < found.c4, `${label} order`);
	}
});

test('contacts38 puts each contact on its own limb', () => {
	for (const scale of [0.999, 1, 1.001]) {
		const row = event({ t0: 0.125, r0: 0.03, r1: 0.005 });
		const found = solve(row, scale);
		for (const [name, side] of Object.entries({ c1: 1, c2: -1, c3: -1, c4: 1 })) {
			const [C, r] = geometry(row)(found[name]);
			near(Math.sqrt(C), scale + side * r, `${name} at scale ${scale}`);
		}
	}
});

test('contacts38 separates grazing events from misses', () => {
	const { r0 } = event();
	const outer = (1 + r0) ** 2;
	const inner = (1 - r0) ** 2;
	for (const [b2, exterior, interior, label] of [
		[4, false, false, 'far miss'],
		[outer + MARGIN, false, false, 'near miss'],
		[outer - MARGIN, true, false, 'exterior graze'],
		[1, true, false, 'center on the limb'],
		[inner + MARGIN, true, false, 'just short of interior contact'],
		[inner - MARGIN, true, true, 'interior graze']
	])
		for (const v of [1, 2, 5])
			for (const t0 of [0, 0.3]) {
				const row = event({ b2, v, t0 });
				const found = solve(row);
				const where = `${label}, speed ${v}, offset ${t0}`;
				if (!exterior) assert.equal(found, null, where);
				else {
					same(found, contacts(row), where);
					assert.equal(found.c2 !== null, interior, `${where} c2`);
					assert.equal(found.c3 !== null, interior, `${where} c3`);
				}
			}
});

test('contacts38 minimizes each limb function, not just the separation', () => {
	// At least separation the disks miss by 1e-5, but the changing radius still makes contact.
	const shape = { v: 1, r0: 0.03, r1: 0.005 };
	const exterior = event({ ...shape, b2: 1.03 ** 2 + 1e-5 });
	const outside = solve(exterior);
	same(outside, contacts(exterior), 'exterior');
	assert.ok(outside.c1 > CENTER, 'both exterior contacts follow closest approach');
	assert.equal(outside.c2, null);

	const interior = event({ ...shape, b2: 0.97 ** 2 + 1e-5 });
	const inside = solve(interior);
	same(inside, contacts(interior), 'interior');
	assert.ok(inside.c3 !== null && inside.c3 < CENTER, 'both interior contacts precede closest approach');

	// The same shapes with a slightly larger separation.
	assert.equal(solve({ ...exterior, b2: 1.03 ** 2 + 5e-5 }), null);
	assert.equal(solve({ ...interior, b2: 0.97 ** 2 + 5e-5 }).c2, null);
});

// Symmetry

test('contacts38 is symmetric for a symmetric event', () => {
	for (const b2 of [0, 0.25, 0.9, 0.96]) {
		const { c1, c2, c3, c4 } = solve(event({ b2 }));
		near(CENTER - c1, c4 - CENTER, `exterior at ${b2}`);
		near(CENTER - c2, c3 - CENTER, `interior at ${b2}`);
	}
});

test('contacts38 mirrors its contacts when time is reversed', () => {
	// A cubic term makes ingress and egress differ.
	const skewed = (jd) => {
		const d = jd - CENTER;
		return [0.3 + d ** 2 + 0.05 * d ** 3, 0.03 + 0.002 * d];
	};
	const forward = solveContact38(3, CENTER, 'transit', skewed);
	const backward = solveContact38(3, CENTER, 'transit', (jd) => skewed(2 * CENTER - jd));
	assert.ok(Math.abs(CENTER - forward.c1 - (forward.c4 - CENTER)) > 0.01, 'the event is not symmetric');
	for (const [name, twin] of Object.entries({ c1: 'c4', c2: 'c3', c3: 'c2', c4: 'c1' }))
		near(backward[name] - CENTER, CENTER - forward[twin], `${name} against ${twin}`);
});

test('contacts38 treats transits and occultations alike', () => {
	const row = event({ t0: 0.25, r1: 1 / 1024 });
	const transit = solve(row);
	const occultation = solve({ ...row, kind: 'occultation' });
	assert.equal(transit.kind, 'transit');
	assert.equal(occultation.kind, 'occultation');
	for (const name of ['c1', 'c2', 'c3', 'c4']) assert.equal(occultation[name], transit[name], name);
});

// Scale

test('contacts38 scales the solar radius but not the planet', () => {
	const row = event({ t0: 0.125, r1: 1 / 1024 });
	const plain = solve(row);
	assert.deepEqual(solve(row, 1), plain, 'the default is 1');
	for (const scale of [0.999, 0.9995, 1.0005, 1.001]) same(solve(row, scale), contacts(row, scale), `scale ${scale}`);
	const small = solve(row, 0.999);
	const large = solve(row, 1.001);
	assert.ok(large.c1 < plain.c1 && plain.c1 < small.c1, 'c1 is earlier for a larger Sun');
	assert.ok(large.c2 < plain.c2 && plain.c2 < small.c2, 'c2 is earlier for a larger Sun');
	assert.ok(large.c3 > plain.c3 && plain.c3 > small.c3, 'c3 is later for a larger Sun');
	assert.ok(large.c4 > plain.c4 && plain.c4 > small.c4, 'c4 is later for a larger Sun');
});

test('contacts38 scale decides whether a grazing event has contacts', () => {
	const { r0 } = event();
	const exterior = event({ b2: (1 + r0 - 0.0005) ** 2 });
	assert.equal(solve(exterior, 0.999), null, 'exterior at 0.999');
	same(solve(exterior, 1), contacts(exterior), 'exterior at 1');

	const interior = event({ b2: (1 - r0 - 0.0005) ** 2 });
	const small = solve(interior, 0.999);
	same(small, contacts(interior, 0.999), 'interior at 0.999');
	assert.equal(small.c2, null);
	assert.equal(small.c3, null);
	assert.notEqual(solve(interior, 1).c2, null, 'interior at 1');
});

const badScales = [0.9989, 1.0011, 0, -1, NaN, Infinity, -Infinity];

test('contacts38 rejects a scale out of range', () => {
	for (const scale of badScales) assert.throws(() => solve(event(), scale), `scale ${scale}`);
});

test('contacts38 rejects invalid profiles', () => {
	// Invalid everywhere, so the result does not depend on where the solver samples.
	for (const [C, r] of [
		[NaN, 0.01],
		[Infinity, 0.01],
		[-Infinity, 0.01],
		[-1, 0.01],
		[0.25, NaN],
		[0.25, Infinity],
		[0.25, -0.01]
	])
		assert.throws(() => solveContact38(2, CENTER, 'transit', () => [C, r]), `C ${C}, r ${r}`);
});

// Reader

test('contacts38 reader decodes model events', () => {
	const rows = [
		event(),
		event({ id: 3, center: CENTER + 10, kind: 'occultation', v: 1, t0: 0.25, r0: 1 / 32, r1: 1 / 1024 }),
		event({ id: 9, center: CENTER + 20, kind: 'occultation', v: 4, t0: -0.25, r0: 2 ** -14 }),
		event({ center: CENTER + 30, b2: 1 }) // no interior contacts
	];
	const read = reader(...rows);
	for (const scale of [0.999, 1, 1.001]) {
		const found = all(read, undefined, scale);
		assert.equal(found.length, rows.length);
		rows.forEach((row, i) => same(found[i], contacts(row, scale), `record ${i} at scale ${scale}`));
	}
	assert.deepEqual(all(read), all(read, undefined, 1), 'the default scale is 1');
});

test('contacts38 reader matches an independent evaluation of dense series', () => {
	const next = random(38);
	const small = (size, k) => ((next() - 0.5) * size) / k ** 2;
	const sum = (c, x) => c.reduce((total, value, k) => total + value * Math.cos(k * Math.acos(x)), 0);
	for (let round = 0; round < 20; round++) {
		const base = coefficients(event({ b2: 0.1 + 0.2 * next(), v: 1 + 3 * next() }));
		const row = {
			id: 3,
			center: CENTER,
			kind: 'occultation',
			C: Array.from({ length: C_TERMS }, (_, k) => (k < 3 ? base.C[k] : small(0.04, k))),
			r: Array.from({ length: R_TERMS }, (_, k) => (k ? small(0.004, k) : 1 / 64))
		};
		const C = row.C.map((value, k) => (k < WIDE ? value : Math.fround(value)));
		const r = row.r.map(Math.fround);
		// The disk is well inside the Sun at the center and well outside after three days.
		const cross = (side, direction) => {
			let [inside, outside] = [0, 1];
			for (let i = 0; i < 60; i++) {
				const middle = (inside + outside) / 2;
				const x = direction * middle;
				if (Math.sqrt(sum(C, x)) < 1 + side * sum(r, x)) inside = middle;
				else outside = middle;
			}
			return CENTER + 3 * direction * inside;
		};
		const found = all(reader(row));
		assert.equal(found.length, 1);
		const { id, center, kind } = row;
		same(
			found[0],
			{ id, center, kind, c1: cross(1, -1), c2: cross(-1, -1), c3: cross(-1, 1), c4: cross(1, 1) },
			`round ${round}`
		);
	}
});

test('contacts38 reader leaves out misses, depending on the scale', () => {
	const { r0 } = event();
	const read = reader(
		event({ b2: 4 }),
		event({ center: CENTER + 10, b2: (1 + r0 + 0.0005) ** 2 }),
		event({ center: CENTER + 20, b2: (1 + r0 - 0.0005) ** 2 })
	);
	const centers = (scale) => all(read, undefined, scale).map(({ center }) => center - CENTER);
	assert.deepEqual(centers(0.999), []);
	assert.deepEqual(centers(1), [20]);
	assert.deepEqual(centers(1.001), [10, 20]);
});

test('contacts38 windows include their start and exclude their end', () => {
	const read = reader(event({ t0: 0.25 }));
	const [{ c1 }] = all(read);
	for (const [start, end, count, label] of [
		[c1, c1 + ULP, 1, 'only the first contact'],
		[c1, LAST, 1, 'start at the first contact'],
		[c1 - ULP, c1, 0, 'end at the first contact'],
		[FIRST, c1, 0, 'everything before'],
		[FIRST, c1 + ULP, 1, 'end just after'],
		[c1 + ULP, LAST, 0, 'start just after']
	])
		assert.equal(read(start, end).length, count, label);
});

test('contacts38 adjacent windows find each event once', () => {
	const rows = Array.from({ length: 12 }, (_, i) => event({ center: CENTER + 7 * i, v: 0.5 + i / 4 }));
	const read = reader(...rows);
	const pieces = [];
	for (let day = -5; day < 100; day++) pieces.push(...read(CENTER + day, CENTER + day + 1));
	assert.equal(pieces.length, rows.length);
	assert.deepEqual(pieces, all(read));
});

test('contacts38 windows select by first contact, not by center', () => {
	const read = reader(event({ v: 0.5 })); // starts almost 1.8 days before the center
	assert.equal(read(CENTER - 1, CENTER + 1).length, 0, 'center inside, first contact before');
	assert.equal(read(CENTER - 2, CENTER - 1).length, 1, 'first contact inside, center after');
});

test('contacts38 window edges follow the scaled first contact', () => {
	const read = reader(event());
	const [{ c1 }] = all(read);
	assert.equal(read(c1, LAST, undefined, 1.001).length, 0, 'a larger Sun starts earlier');
	assert.equal(read(FIRST, c1, undefined, 1.001).length, 1);
	assert.equal(read(c1 + ULP, LAST, undefined, 0.999).length, 1, 'a smaller Sun starts later');
});

test('contacts38 sorts events by first contact', () => {
	// The slow event has the later center but the earlier first contact.
	const fast = event({ v: 6 });
	const slow = event({ id: 3, center: CENTER + 1, v: 0.5 });
	const last = event({ id: 4, center: CENTER + 2, kind: 'occultation', v: 6 });
	const read = reader(fast, slow, last);
	const found = all(read);
	assert.deepEqual(ids(found), [3, 2, 4]);
	[slow, fast, last].forEach((row, i) => same(found[i], contacts(row), `event ${i}`));
	// The window ends between the two first contacts.
	assert.deepEqual(ids(read(FIRST, CENTER - 0.5)), [3]);
	assert.deepEqual(ids(read(CENTER - 0.5, LAST)), [2, 4]);
});

test('contacts38 filters by body', () => {
	const rows = [2, 3, 5, 9, 2, 3].map((id, i) =>
		event({ id, center: CENTER + 4 * i, kind: id < 4 ? 'transit' : 'occultation' })
	);
	const read = reader(...rows);
	assert.deepEqual(ids(all(read)), [2, 3, 5, 9, 2, 3]);
	assert.deepEqual(ids(all(read, undefined)), [2, 3, 5, 9, 2, 3]);
	for (let id = 2; id <= 9; id++)
		assert.deepEqual(
			all(read, id),
			all(read).filter((found) => found.id === id),
			`body ${id}`
		);
});

test('contacts38 reader rejects a scale out of range', () => {
	const read = reader(event());
	for (const scale of badScales) assert.throws(() => all(read, undefined, scale), `scale ${scale}`);
});

test('contacts38 reads views into larger buffers and leaves its input alone', () => {
	const row = event({ t0: 0.25 });
	const bytes = encode([row]);
	const padded = new Uint8Array(bytes.length + 11).fill(255);
	padded.set(bytes, 3);
	const copy = padded.slice();
	const found = all(createContactReader38(padded.subarray(3, bytes.length + 3)));
	assert.equal(found.length, 1);
	same(found[0], contacts(row), 'offset view');
	assert.deepEqual(padded, copy);
});

// Malformed tables. Every case changes one thing in a table that is known to load.
// A full query follows, so a reader may validate either when it is created or when it is used.

const table = () => [event(), event({ id: 3, center: CENTER + 10, kind: 'occultation' })];
const load = (bytes) => all(createContactReader38(bytes));
const accepts = (rows, label) => assert.equal(load(encode(rows)).length, rows.length, label);
const rejects = (bytes, label) => assert.throws(() => load(bytes), label);

/** Overwrite one number in record `index`. */
function patched(index, method, offset, value) {
	const bytes = encode(table());
	new DataView(bytes.buffer)[method](HEADER + index * STRIDE + offset, value, true);
	return bytes;
}

test('contacts38 rejects a wrong signature', () => {
	accepts(table(), 'baseline');
	for (let i = 0; i < HEADER; i++) {
		const bytes = encode(table());
		bytes[i] ^= 1;
		rejects(bytes, `signature byte ${i}`);
	}
});

test('contacts38 rejects incomplete records', () => {
	const bytes = encode(table());
	for (const length of [0, 1, HEADER - 1, HEADER + 1, HEADER + STRIDE - 1, HEADER + STRIDE + 8, bytes.length - 1])
		rejects(bytes.slice(0, length), `${length} bytes`);
	for (const extra of [1, 8, STRIDE - 1]) {
		const longer = new Uint8Array(bytes.length + extra);
		longer.set(bytes);
		rejects(longer, `${extra} extra bytes`);
	}
	// The missing byte exists in the buffer, but not in the view.
	rejects(bytes.subarray(0, bytes.length - 1), 'short view');
});

test('contacts38 rejects bad bodies and kinds', () => {
	for (const index of [0, 1]) {
		for (const id of [0, 1, 10, 258, 2 ** 32 - 1])
			rejects(patched(index, 'setUint32', 0, id), `body ${id} in ${index}`);
		for (const kind of [2, 256, 2 ** 32 - 1])
			rejects(patched(index, 'setUint32', 4, kind), `kind ${kind} in ${index}`);
	}
});

test('contacts38 rejects numbers that are not finite', () => {
	for (const index of [0, 1])
		for (const value of [NaN, Infinity, -Infinity]) {
			// The center, then the first and last float64 terms of C.
			for (const offset of [8, C_START, C_START + 24])
				rejects(patched(index, 'setFloat64', offset, value), `${value} at ${offset} in ${index}`);
			// The first and last float32 terms of C and of r.
			for (const offset of [C_START + 32, R_START - 4, R_START, STRIDE - 4])
				rejects(patched(index, 'setFloat32', offset, value), `${value} at ${offset} in ${index}`);
		}
});

test('contacts38 rejects absurd centers and coefficients', () => {
	rejects(patched(0, 'setFloat64', 8, 0), 'center at zero');
	rejects(patched(1, 'setFloat64', 8, 1e9), 'center in the far future');
	for (const index of [0, 1]) {
		for (const value of [1e30, -1e30, -100])
			rejects(patched(index, 'setFloat64', C_START, value), `separation ${value} in ${index}`);
		for (const value of [1e30, -1e30, -0.5])
			rejects(patched(index, 'setFloat32', R_START, value), `radius ${value} in ${index}`);
	}
});

test('contacts38 requires records strictly sorted by center', () => {
	const at = (id, days) => event({ id, center: CENTER + days });
	accepts([at(3, 0), at(2, 1)], 'bodies need not be sorted');
	rejects(encode([at(2, 10), at(3, 0)]), 'different bodies out of order');
	rejects(encode([at(2, 10), at(2, 0)]), 'same body out of order');
	rejects(encode([at(2, 0), at(3, 0)]), 'equal centers');
});

test('contacts38 requires more than six days between events of one body', () => {
	const at = (id, days) => event({ id, center: CENTER + days });
	accepts([at(2, 0), at(2, 7)], 'seven days');
	accepts([at(2, 0), at(3, 6)], 'six days between different bodies');
	rejects(encode([at(2, 0), at(2, 6)]), 'six days');
	rejects(encode([at(2, 0), at(2, 3)]), 'three days');
	rejects(encode([at(2, 0), at(3, 2), at(2, 5)]), 'five days, with another body between');
});
