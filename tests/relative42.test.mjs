import test from 'node:test';
import assert from 'node:assert/strict';
import { planetCenteredTT as relative, orbitalDistancesTT as ranges } from '../index.mjs';
const t = 2451545;
test('fixed geometric vectors reverse and stay private', () => {
	const a = relative(t, 4, 14),
		b = relative(t, 14, 4);
	for (const key of ['position', 'velocity'])
		assert.deepEqual(
			a[key],
			b[key].map((x) => -x)
		);
	a.position.fill(0);
	assert.deepEqual(
		relative(t, 4, 14).position,
		b.position.map((x) => -x)
	);
	const h = 0.001,
		l = relative(t - h, 4, 14),
		r = relative(t + h, 4, 14);
	for (const [k, d] of [
		['lon', 'speed'],
		['lat', 'latSpeed'],
		['distance', 'distanceSpeed']
	])
		assert.ok(Math.abs((r[k] - l[k]) / (2 * h) - a[d]) < 1e-6);
});
test('Sun and independent orbit anomalies', () => {
	assert.deepEqual(ranges(t, 4), ranges(t, 0, 4));
	for (const mass of ['system', 'horizons']) {
		const a = ranges(t, 5, 14, { mass }),
			b = ranges(t, 14, 5, { mass });
		assert.ok(a.minimum < a.current && a.maximum > a.current);
		assert.equal(a.current, relative(t, 5, 14).distance);
		for (const k of ['minimum', 'maximum']) assert.ok(Math.abs(a[k] - b[k]) < 1e-11);
	}
	assert.throws(() => ranges(t, 2, 3, { mass: 'bad' }), RangeError);
});
test('supported bodies and TT boundaries', () => {
	for (const fn of [relative, ranges]) {
		for (const date of [2415020.5, 2488434.499]) assert.doesNotThrow(() => fn(date, 2, 9));
		for (const args of [
			[NaN, 2, 3],
			[2488434.5, 2, 3],
			[2415020, 2, 3],
			[t, 1, 2],
			[t, 2, 2],
			[t, 2, 10],
			[t, 2.1, 3]
		])
			assert.throws(() => fn(...args), RangeError);
	}
});
