// SPDX-License-Identifier: GPL-3.0-only
// Synthetic records check the conventions. The last tests read data/local39.bin through index.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createLocalReader39, observer39 } from '../local39.mjs';
import * as engine from '../index.mjs';

const HEADER = 8;
const TERMS = 16;
const COUNT = 21 * TERMS;
const STRIDE = (2 + COUNT) * 8;
const FIRST = 2378527.5;
const LAST = 2524228.5;
const ULP = 2 ** -31; // spacing of doubles over the whole supported range
const SECOND = 1 / 86400;
const NAMES = ['c1', 'c2', 'c3', 'c4'];

const SUN = 695700;
const RADII = { 2: 2439.7, 3: 6051.8 };
const AU = 149597870.7;
const rows = JSON.parse(readFileSync(new URL('./fixtures/contacts38.json', import.meta.url), 'utf8'));
/** Geocentric contacts from JPL Horizons. */
const geocentric = (id, year) => {
	const middle = 2451545 + (year + 0.5 - 2000) * 365.25;
	const row = rows.find((r) => r[0] === id && r[2] === 'transit' && Math.abs(r[1] - middle) < 183);
	const [, center, , separation, c1, c2, c3, c4] = row;
	return { id, center, separation, c1, c2, c3, c4 };
};
const MERCURY = geocentric(2, 2019);
const VENUS = geocentric(3, 2012);
const SITES = [
	{ lat: 0, lon: 0 },
	{ lat: 21.3, lon: -157.9, height: 50 },
	{ lat: 50.45, lon: 30.52, height: 180 },
	{ lat: -33.9, lon: 151.2 },
	{ lat: -90, lon: 0, height: 2800 }
];

const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];
/** A turn of 40 degrees about z, then a tilt of 23 degrees about x. Not symmetric. */
const TILTED = (() => {
	const [c, s] = [Math.cos(0.7), Math.sin(0.7)];
	const [d, t] = [Math.cos(0.4), Math.sin(0.4)];
	return [c, -s, 0, d * s, d * c, -t, t * s, t * c, d];
})();

/** Constant and linear parts of the 21 series, in units per day. */
function model({ id, center, separation, c1, c4 }, changes = {}) {
	const { matrix = TILTED, drift = 0, sunSpeed = [0, 0, 0], planetSpeed = [0, 0, 0] } = changes;
	const far = (id === 2 ? 0.99 : 1.015) * AU;
	const near = (id === 2 ? 0.675 : 0.289) * AU;
	const limb = Math.asin(SUN / far);
	// Choose the motion so that the geocentric exterior contacts are about right.
	const ratio = Math.asin(RADII[id] / near) / limb;
	const speed = Math.sqrt((1 + ratio) ** 2 - separation ** 2) / ((c4 - c1) / 2);
	const middle = (c1 + c4) / 2 - center;
	const scale = near * limb;
	return {
		id,
		center,
		constant: [
			far,
			0,
			0,
			near,
			-scale * speed * middle,
			scale * separation,
			...sunSpeed,
			...planetSpeed,
			...matrix
		],
		slope: [0, 0, 0, 0, scale * speed, 0, 0, 0, 0, 0, 0, 0, ...matrix.map((_, i) => (i - 4) * drift)]
	};
}

function coefficients({ constant, slope }) {
	const c = new Float64Array(COUNT);
	constant.forEach((value, i) => {
		c[i * TERMS] = value;
		c[i * TERMS + 1] = 3 * slope[i];
	});
	return c;
}

function encode(records) {
	const bytes = new Uint8Array(HEADER + records.length * STRIDE);
	const view = new DataView(bytes.buffer);
	for (let i = 0; i < HEADER; i++) bytes[i] = 'SZSITE39'.charCodeAt(i);
	records.forEach((record, r) => {
		const start = HEADER + r * STRIDE;
		[record.id, record.center, ...coefficients(record)].forEach((value, i) =>
			view.setFloat64(start + 8 * i, value, true)
		);
	});
	return bytes;
}

const length = (v) => Math.sqrt(v.reduce((sum, x) => sum + x * x, 0));
const minus = (a, b) => a.map((x, i) => x - b[i]);

/** Terrestrial position, from the textbook form with the eccentricity. */
function ground({ lat, lon, height = 0 }) {
	const f = 1 / 298.257223563;
	const e2 = f * (2 - f);
	const [p, l] = [(lat * Math.PI) / 180, (lon * Math.PI) / 180];
	const n = 6378.137 / Math.sqrt(1 - e2 * Math.sin(p) ** 2);
	const h = height / 1000;
	return [
		(n + h) * Math.cos(p) * Math.cos(l),
		(n + h) * Math.cos(p) * Math.sin(l),
		(n * (1 - e2) + h) * Math.sin(p)
	];
}

/** An independent evaluation of the observer, `d` days after the center. */
function place(record, d, site) {
	const at = record.constant.map((value, i) => value + record.slope[i] * d);
	const [x, y, z] = ground(site);
	const turn = Math.atan2(y, x) + 2 * Math.PI * d;
	const v = [Math.hypot(x, y) * Math.cos(turn), Math.hypot(x, y) * Math.sin(turn), z];
	return [12, 15, 18].map((i) => at[i] * v[0] + at[i + 1] * v[1] + at[i + 2] * v[2]);
}

/** Distance of the disk centers minus the distance at contact, in solar radii. */
function gap(record, d, site, side) {
	const at = record.constant.map((value, i) => value + record.slope[i] * d);
	const observer = site ? place(record, d, site) : [0, 0, 0];
	const [sun, planet] = [0, 3].map((i) => {
		const position = at.slice(i, i + 3);
		const local = minus(position, observer);
		const delay = (length(position) - length(local)) / 299792.458;
		return local.map((value, k) => value + at[6 + i + k] * delay);
	});
	// Chord of the two unit vectors, which stays accurate for small angles.
	const unit = (v) => v.map((value) => value / length(v));
	const angle = 2 * Math.asin(length(minus(unit(sun), unit(planet))) / 2);
	const limb = Math.asin(SUN / length(sun));
	return angle / limb - 1 - (side * Math.asin(RADII[record.id] / length(planet))) / limb;
}

/** Contacts by bisection from the middle of the transit. `site` null is the geocenter. */
function oracle(record, site) {
	const middle = -record.constant[4] / record.slope[4];
	const cross = (side, direction) => {
		let [inside, outside] = [middle, middle + direction];
		for (let i = 0; i < 60; i++) {
			const d = (inside + outside) / 2;
			if (gap(record, d, site, side) < 0) inside = d;
			else outside = d;
		}
		return record.center + inside;
	};
	return { c1: cross(1, -1), c2: cross(-1, -1), c3: cross(-1, 1), c4: cross(1, 1) };
}

function near(actual, expected, tolerance, label) {
	assert.ok(
		Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance,
		`${label}: ${actual} vs ${expected}`
	);
}

function same(found, expected, tolerance, label) {
	for (const name of NAMES) near(found[name], expected[name], tolerance, `${label} ${name}`);
}

const reader = (...records) => createLocalReader39(encode(records));
const all = (read, site = SITES[0], ...rest) => read(FIRST, LAST, site, ...rest);

// Observer

test('local39 observer follows WGS84, with height in meters', () => {
	const c = coefficients(model(MERCURY, { matrix: IDENTITY }));
	const { center } = MERCURY;
	for (const [site, expected] of [
		[{ lat: 0, lon: 0 }, [6378.137, 0, 0]],
		[{ lat: 0, lon: 90 }, [0, 6378.137, 0]],
		[{ lat: 0, lon: -90 }, [0, -6378.137, 0]],
		[{ lat: 0, lon: 0, height: 1000 }, [6379.137, 0, 0]],
		[{ lat: 90, lon: 0 }, [0, 0, 6356.752314245]],
		[{ lat: -90, lon: 0, height: 1000 }, [0, 0, -6357.752314245]]
	])
		observer39(center, center, site, c).forEach((value, i) =>
			near(value, expected[i], 1e-8, `${JSON.stringify(site)} axis ${i}`)
		);
});

test('local39 observer turns eastward once per day before the matrix', () => {
	const { center } = MERCURY;
	const plain = coefficients(model(MERCURY, { matrix: IDENTITY }));
	const quarter = observer39(center + 0.25, center, { lat: 0, lon: 0 }, plain);
	[0, 6378.137, 0].forEach((value, i) => near(quarter[i], value, 1e-5, `axis ${i}`));

	const record = model(MERCURY, { drift: 0.001 });
	const c = coefficients(record);
	for (const site of SITES)
		for (const d of [-3, -1.3, -0.25, 0, 0.1, 2.9]) {
			const found = observer39(center + d, center, site, c);
			// The rounded date differs from center + d by up to 20 microseconds.
			const expected = place(record, center + d - center, site);
			found.forEach((value, i) => near(value, expected[i], 1e-7, `${JSON.stringify(site)} at ${d}, axis ${i}`));
		}
});

test('local39 observer rejects bad arguments', () => {
	const c = coefficients(model(MERCURY));
	const { center } = MERCURY;
	assert.throws(() => observer39(center, center, SITES[0], c.subarray(1)), RangeError);
	for (const jd of [center + 3.01, center - 3.01, NaN, Infinity])
		assert.throws(() => observer39(jd, center, SITES[0], c), RangeError, `date ${jd}`);
	assert.throws(() => observer39(center, center, { lat: 91, lon: 0 }, c), RangeError);
});

// Contacts

test('local39 matches an independent solution at every site', () => {
	for (const event of [MERCURY, VENUS]) {
		const record = model(event, { drift: 0.0001, sunSpeed: [0.01, -0.01, 0], planetSpeed: [5, -30, 10] });
		const read = reader(record);
		for (const site of SITES) {
			const label = `${event.id} at ${JSON.stringify(site)}`;
			const found = all(read, site);
			assert.equal(found.length, 1, label);
			assert.equal(found[0].id, event.id);
			assert.equal(found[0].center, event.center);
			assert.equal(found[0].kind, 'transit');
			same(found[0], oracle(record, site), 1e-8, label);
			assert.ok(found[0].c1 < found[0].c2 && found[0].c2 < found[0].c3 && found[0].c3 < found[0].c4, label);
		}
	}
});

test('local39 corrects each body for its own light time', () => {
	// The speeds are exaggerated, so that the effect is far above the tolerance.
	const still = all(reader(model(VENUS)))[0];
	for (const changes of [{ sunSpeed: [0, 900, 0] }, { planetSpeed: [0, 900, 0] }]) {
		const record = model(VENUS, changes);
		const [found] = all(reader(record));
		same(found, oracle(record, SITES[0]), 1e-8, JSON.stringify(changes));
		assert.ok(Math.abs(found.c1 - still.c1) > 1e-6, 'the speed changes the first contact');
	}
});

test('local39 leaves out a transit that misses the Sun at the site', () => {
	// The geocentric gap is 10 arcseconds, and the parallax of Venus reaches 21.
	const graze = { ...VENUS, separation: 1 };
	const record = model(graze, { matrix: IDENTITY });
	const limb = Math.asin(SUN / record.constant[0]);
	const edge = 1 + Math.asin(RADII[3] / record.constant[3]) / limb;
	record.constant[5] = record.constant[3] * limb * (edge + 10 / 206265 / limb);
	const read = reader(record);
	// The planet is north of the Sun, so a northern observer sees it farther south.
	const north = all(read, { lat: 90, lon: 0 });
	assert.equal(north.length, 1);
	assert.ok(north[0].c1 < north[0].c4);
	assert.equal(north[0].c2, null);
	assert.equal(north[0].c3, null);
	assert.deepEqual(all(read, { lat: -90, lon: 0 }), []);
});

// Reader

test('local39 windows include their start and exclude their end', () => {
	const read = reader(model(MERCURY));
	const [{ c1 }] = all(read);
	for (const [start, end, count] of [
		[c1, c1 + ULP, 1],
		[c1, LAST, 1],
		[c1 - ULP, c1, 0],
		[FIRST, c1, 0],
		[c1 + ULP, LAST, 0],
		[c1, c1, 0]
	])
		assert.equal(read(start, end, SITES[0]).length, count, `${start - c1} to ${end - c1}`);
});

test('local39 sorts by time and filters by body', () => {
	const read = reader(model(VENUS), model(MERCURY));
	const ids = (...rest) => all(read, SITES[1], ...rest).map(({ id }) => id);
	assert.deepEqual(ids(), [3, 2]);
	assert.deepEqual(ids(undefined), [3, 2]);
	assert.deepEqual(ids(2), [2]);
	assert.deepEqual(ids(3), [3]);
});

test('local39 rejects bad queries', () => {
	const read = reader(model(MERCURY));
	for (const id of [0, 1, 4, 2.5, NaN, null, '2'])
		assert.throws(() => all(read, SITES[0], id), RangeError, `id ${id}`);
	for (const [start, end] of [
		[FIRST - 1, LAST],
		[FIRST, LAST + 1],
		[LAST, FIRST],
		[NaN, LAST],
		[FIRST, NaN]
	])
		assert.throws(() => read(start, end, SITES[0]), RangeError, `${start} to ${end}`);
	for (const site of [
		{},
		{ lat: 90.1, lon: 0 },
		{ lat: 0, lon: 180.1 },
		{ lat: NaN, lon: 0 },
		{ lat: 0, lon: Infinity },
		{ lat: 0, lon: 0, height: NaN },
		{ lat: 0, lon: 0, height: -501 },
		{ lat: 0, lon: 0, height: 10001 }
	]) {
		assert.throws(() => all(read, site), RangeError, JSON.stringify(site));
		// The site is checked even when no transit is near.
		assert.throws(() => read(FIRST, FIRST, site), RangeError, JSON.stringify(site));
	}
});

test('local39 reads views into larger buffers', () => {
	const bytes = encode([model(MERCURY)]);
	const padded = new Uint8Array(bytes.length + 11).fill(255);
	padded.set(bytes, 3);
	assert.deepEqual(
		all(createLocalReader39(padded.subarray(3, bytes.length + 3))),
		all(createLocalReader39(bytes))
	);
});

test('local39 rejects malformed files', () => {
	const rejects = (bytes, label) => assert.throws(() => createLocalReader39(bytes), RangeError, label);
	const bytes = encode([model(VENUS), model(MERCURY)]);
	assert.doesNotThrow(() => createLocalReader39(bytes));
	rejects([...bytes], 'an array');
	for (const size of [0, 7, HEADER, HEADER + 8, HEADER + STRIDE - 1, bytes.length - 8])
		rejects(bytes.subarray(0, size), `${size} bytes`);
	for (let i = 0; i < HEADER; i++) {
		const wrong = bytes.slice();
		wrong[i] ^= 1;
		rejects(wrong, `signature byte ${i}`);
	}
	const patch = (index, field, value) => {
		const wrong = bytes.slice();
		new DataView(wrong.buffer).setFloat64(HEADER + index * STRIDE + 8 * field, value, true);
		rejects(wrong, `${value} in field ${field} of record ${index}`);
	};
	for (const index of [0, 1]) {
		for (const id of [0, 1, 4, 2.5, NaN]) patch(index, 0, id);
		for (const center of [0, 1e9, NaN]) patch(index, 1, center);
		for (const field of [2, 2 + 6 * TERMS, 2 + 12 * TERMS, 1 + COUNT])
			for (const value of [NaN, Infinity, -1e30]) patch(index, field, value);
		patch(index, 2 + 12 * TERMS, 0); // no longer a rotation
	}
	rejects(encode([model(MERCURY), model(VENUS)]), 'out of order');
	rejects(encode([model(MERCURY), model(MERCURY)]), 'equal centers');
	rejects(encode([model(MERCURY), model({ ...MERCURY, center: MERCURY.center + 6 })]), 'overlap');
});

// Generated data. Parallax moves the contacts by up to about a minute for Mercury and seven for Venus.

for (const { event, name, start, end, limit, balance } of [
	{ event: MERCURY, name: '2019 transit of Mercury', start: 2458798, end: 2458800, limit: 120, balance: 3 },
	{ event: VENUS, name: '2012 transit of Venus', start: 2456083, end: 2456085, limit: 600, balance: 30 }
])
	test(`local39 finds the ${name}`, () => {
		const find = (site, ...rest) => {
			const found = engine.localSolarContactsTT(start, end, site, ...rest);
			assert.equal(found.length, 1, JSON.stringify(site));
			return found[0];
		};
		for (const site of SITES) {
			const label = `${name} at ${JSON.stringify(site)}`;
			const found = find(site);
			assert.equal(found.id, event.id);
			assert.equal(found.kind, 'transit');
			assert.ok(found.c1 < found.c2 && found.c2 < found.c3 && found.c3 < found.c4, label);
			same(found, event, limit * SECOND, label);
			assert.ok(
				NAMES.some((key) => Math.abs(found[key] - event[key]) > SECOND),
				`${label} differs from the geocenter`
			);
			assert.deepEqual(find(site, event.id), found);
			assert.deepEqual(engine.localSolarContactsTT(start, end, site, 5 - event.id), []);

			// Parallax is opposite at the antipode, so the geocentric contact is near the mean.
			const { lat, lon } = site;
			const here = find({ lat, lon });
			const there = find({ lat: -lat, lon: lon > 0 ? lon - 180 : lon + 180 });
			for (const key of NAMES)
				near((here[key] + there[key]) / 2, event[key], balance * SECOND, `${label} ${key}, mean of antipodes`);
		}
	});
