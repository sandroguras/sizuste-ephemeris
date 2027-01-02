// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { extendedAspects } from '../extended-aspects.mjs';

const point = (name, lon, speed = 0) => ({ name, lon, speed });
const pair = (lonA, lonB, speedA = 0, speedB = 0, options) =>
	extendedAspects([point('a', lonA, speedA), point('b', lonB, speedB)], options);
const types = (aspects) => aspects.map(({ type }) => type);

test('finds the five major aspects on both sides of the circle', () => {
	for (const [type, angle] of [
		['conjunction', 0],
		['sextile', 60],
		['square', 90],
		['trine', 120],
		['opposition', 180]
	]) {
		for (const lon of [angle, -angle, angle + 720]) {
			assert.deepEqual(pair(0, lon), [{ a: 'a', b: 'b', type, angle, residual: 0, orb: 0, motion: 'exact' }]);
		}
	}
});

test('measures signed residuals across 0 and 180 degrees', () => {
	for (const [a, b, type, residual] of [
		[356, 2, 'conjunction', 6],
		[2, 356, 'conjunction', -6],
		[10, 189, 'opposition', -1],
		[10, 191, 'opposition', 1],
		[350, 171, 'opposition', 1],
		[300, 62, 'trine', 2],
		[62, 300, 'trine', -2],
		[330, 58, 'square', -2]
	]) {
		const [aspect, ...rest] = pair(a, b);
		assert.equal(rest.length, 0);
		assert.equal(aspect.type, type);
		assert.equal(aspect.residual, residual);
		assert.equal(aspect.orb, Math.abs(residual));
	}
});

test('uses inclusive default orbs', () => {
	for (const [type, angle, orb] of [
		['conjunction', 0, 8],
		['sextile', 60, 5],
		['square', 90, 7],
		['trine', 120, 7],
		['opposition', 180, 8]
	]) {
		assert.deepEqual(types(pair(0, angle + orb)), [type]);
		assert.deepEqual(pair(0, angle + orb + 0.001), []);
	}
});

test('accepts custom orbs and keeps the other defaults', () => {
	const options = { orbs: { square: 1, trine: 0, sextile: undefined } };
	assert.deepEqual(types(pair(0, 91, 0, 0, options)), ['square']);
	assert.deepEqual(pair(0, 91.001, 0, 0, options), []);
	assert.deepEqual(types(pair(0, 120, 0, 0, options)), ['trine']);
	assert.deepEqual(pair(0, 120.001, 0, 0, options), []);
	assert.deepEqual(types(pair(0, 65, 0, 0, options)), ['sextile']);
	assert.deepEqual(types(pair(0, 8, 0, 0, options)), ['conjunction']);
});

test('tolerates rounding at the orb limit and at exactness', () => {
	// In floating point, 0.8 - 0.1 is slightly more than 0.7.
	assert.equal(pair(0.1, 0.8, 0, 0, { orbs: { conjunction: 0.7 } }).length, 1);
	assert.equal(pair(0.1, 120.1, 1, 0, { orbs: { trine: 0 } })[0].motion, 'exact');
});

test('keeps only the closest aspect when orbs overlap', () => {
	const orbs = { sextile: 20, square: 20 };
	assert.deepEqual(types(pair(0, 74, 0, 0, { orbs })), ['sextile']);
	assert.deepEqual(types(pair(0, 76, 0, 0, { orbs })), ['square']);
	assert.deepEqual(types(pair(0, 75, 0, 0, { orbs })), ['sextile']);
});

test('finds minor aspects only on request', () => {
	for (const [type, angle] of [
		['semisextile', 30],
		['semisquare', 45],
		['quintile', 72],
		['sesquiquadrate', 135],
		['biquintile', 144],
		['quincunx', 150]
	]) {
		assert.deepEqual(pair(0, angle), []);
		assert.deepEqual(pair(0, angle, 0, 0, { orbs: { [type]: 5 } }), []);
		assert.deepEqual(types(pair(0, angle, 0, 0, { minor: true })), [type]);
		assert.deepEqual(types(pair(0, -angle, 0, 0, { minor: true })), [type]);
	}
});

test('reads motion from the relative speed', () => {
	for (const [a, b, speedA, speedB, motion] of [
		[356, 2, 1, 0, 'applying'],
		[2, 356, 0, 1, 'applying'],
		[356, 2, 0, 1, 'separating'],
		[356, 2, 1, 2, 'separating'],
		[356, 2, -1, -2, 'applying'],
		[0, 88, 0, 1, 'applying'],
		[0, 92, 0, 1, 'separating'],
		[0, 92, 0, -1, 'applying'],
		[0, 272, 0, 1, 'separating'],
		[10, 189, 0, 1, 'applying'],
		[10, 191, 0, 1, 'separating'],
		[0, 92, 1, 1, 'stationary'],
		[0, 92, 0, 0, 'stationary'],
		[0, 90, 1, 0, 'exact'],
		[0, 90, 1, 1, 'exact']
	]) {
		assert.equal(pair(a, b, speedA, speedB)[0].motion, motion, `${a} ${b} ${speedA} ${speedB}`);
		const swapped = pair(b, a, speedB, speedA)[0];
		assert.equal(swapped.motion, motion, `${b} ${a} ${speedB} ${speedA}`);
	}
});

test('agrees with the change in orb a moment later', () => {
	const step = 1e-3;
	for (let lon = 0.5; lon < 360; lon += 1) {
		for (const speed of [-1, 1]) {
			const [now] = pair(100, 100 + lon, 0, speed);
			if (!now) continue;
			const [later] = pair(100, 100 + lon + speed * step, 0, speed, { orbs: { [now.type]: 20 } });
			assert.equal(now.motion, later.orb < now.orb ? 'applying' : 'separating');
		}
	}
});

test('leaves out the node axis but keeps other aspects to the nodes', () => {
	const north = point('north-node', 10, -0.05);
	const south = point('south-node', 190, -0.05);
	assert.deepEqual(extendedAspects([north, south]), []);
	assert.deepEqual(extendedAspects([south, north], { minor: true, orbs: { quincunx: 30 } }), []);
	assert.deepEqual(
		extendedAspects([north, point('sun', 12, 1), south]).map(({ a, b, type }) => [a, b, type]),
		[
			['north-node', 'sun', 'conjunction'],
			['sun', 'south-node', 'opposition']
		]
	);
});

test('follows the input order and leaves the input unchanged', () => {
	const points = Object.freeze([point('c', 0), point('a', 90), point('b', 180)].map(Object.freeze));
	const names = (aspects) => aspects.map(({ a, b }) => a + b);
	assert.deepEqual(names(extendedAspects(points)), ['ca', 'cb', 'ab']);
	assert.deepEqual(names(extendedAspects([...points].reverse())), ['ba', 'bc', 'ac']);
	assert.deepEqual(extendedAspects(points), extendedAspects(points));
	assert.deepEqual(extendedAspects([]), []);
	assert.deepEqual(extendedAspects([points[0]]), []);
});

test('rejects invalid points and options', () => {
	for (const points of [
		null,
		{},
		[null],
		[point('', 0)],
		[point(1, 0)],
		[point('a', NaN)],
		[point('a', '1')],
		[point('a', 0, Infinity)],
		[{ name: 'a', lon: 0 }],
		[point('a', 0), point('a', 90)]
	]) {
		assert.throws(() => extendedAspects(points), RangeError);
	}
	for (const options of [
		null,
		1,
		{ minor: 1 },
		{ orbs: null },
		{ orbs: 5 },
		{ orbs: { novile: 1 } },
		{ orbs: { toString: 1 } },
		{ orbs: { square: -1 } },
		{ orbs: { square: 181 } },
		{ orbs: { square: NaN } },
		{ orbs: { square: '7' } },
		{ orbs: { quincunx: -1 } }
	]) {
		assert.throws(() => extendedAspects([], options), RangeError);
	}
});
