import test from 'node:test';
import assert from 'node:assert/strict';
import { planetCenteredTT as relative, orbitalDistancesTT as ranges } from '../index.mjs';
const ids = [0, 2, 3, 4, 5, 6, 7, 8, 9, 14];
const first = 2415020.5,
	end = 2488434.5,
	last = end - 1e-6;
test('every ordered pair is finite, antisymmetric and closes through the Sun', () => {
	for (const t of [first, 2451545, last])
		for (const id of ids)
			for (const center of ids) {
				if (id === center) continue;
				const label = [t, id, center].join(' ');
				const s = relative(t, id, center),
					back = relative(t, center, id);
				assert.ok(Object.values(s).flat().every(Number.isFinite), label);
				assert.ok(Math.abs(s.distance - Math.hypot(...s.position)) < 1e-14, label);
				for (const key of ['position', 'velocity']) {
					assert.equal(s[key].length, 3);
					for (let i = 0; i < 3; i++) {
						assert.equal(s[key][i], -back[key][i], label);
						if (id && center)
							assert.equal(s[key][i], relative(t, id, 0)[key][i] - relative(t, center, 0)[key][i], label);
					}
				}
			}
});
test('epoch cache survives interleaved dates, bodies and caller mutation', () => {
	const dates = [first, 2451545, 2451545 + 1e-6, last];
	const pairs = [
		[4, 14],
		[9, 0],
		[0, 5],
		[2, 9]
	];
	const expected = dates.map((t) => pairs.map(([a, b]) => structuredClone(relative(t, a, b))));
	for (let round = 0; round < 2; round++)
		for (const i of [3, 0, 2, 1, 0, 3])
			for (const [j, [a, b]] of pairs.entries()) {
				const s = relative(dates[i], a, b);
				assert.deepEqual(s, expected[i][j]);
				s.position.fill(NaN);
				s.velocity.fill(NaN);
				assert.equal(ranges(dates[i], a, b).current, expected[i][j].distance);
				assert.deepEqual(relative(dates[i], a, b), expected[i][j]);
			}
	assert.notDeepEqual(expected[1], expected[2]);
});
test('the TT interval is half open and invalid bodies are rejected', () => {
	for (const t of [first, last]) for (const id of ids.slice(1)) assert.doesNotThrow(() => relative(t, id, 0));
	const good = relative(first, 4, 14);
	for (const args of [
		[first - 1e-6, 4, 14],
		[end, 4, 14],
		[NaN, 4, 14],
		[Infinity, 4, 14],
		[-Infinity, 4, 14],
		[first, 1, 14],
		[first, 4, 10],
		[first, 4.5, 14],
		[first, -1, 14],
		[first, 4, NaN],
		[first, 0, 0],
		[first, 4, 4]
	]) {
		assert.throws(() => relative(...args), RangeError, args.join(' '));
		assert.deepEqual(relative(first, 4, 14), good);
	}
});
