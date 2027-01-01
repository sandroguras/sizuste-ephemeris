import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findEclipses } from '../index.mjs';
import reference from './fixtures/eclipses.json' with { type: 'json' };
const start = 2415020.5,
	end = 2488434.5;
for (const [kind, count] of [
	['solar', 454],
	['lunar', 459]
]) {
	test(kind + ' eclipses match NASA types and DE440s geometric maxima across 1900–2100', () => {
		const events = findEclipses(start, end, kind);
		assert.equal(events.length, count);
		assert.equal(reference[kind].length, count);
		for (const [i, event] of events.entries()) {
			const [catalog, type, gamma, geometry] = reference[kind][i];
			assert.equal(event.kind, kind);
			assert.equal(event.type, type, String(catalog));
			assert.ok(Math.abs(event.gamma - gamma) < 0.001, String(catalog));
			assert.ok(Math.abs(event.jdTT - geometry) * 86400 < 0.02, String(catalog));
			assert.ok(Math.abs(event.jdTT - catalog) * 86400 < (kind === 'solar' ? 1 : 16), String(catalog));
		}
	});
}
test('ordered, half-open windows include mixed events without duplicates', () => {
	const events = findEclipses(2460310.5, 2460676.5);
	assert.deepEqual(
		events.map((e) => e.type),
		['penumbral', 'total', 'partial', 'annular']
	);
	const t = events[1].jdTT;
	assert.deepEqual(findEclipses(t - 1, t), []);
	assert.deepEqual(findEclipses(t, t + 0.0001), [events[1]]);
	assert.deepEqual(findEclipses(start, start + 1), []);
	assert.deepEqual(findEclipses(end - 1, end), []);
});
test('empty, nonfinite, out-of-range or unsupported searches fail', () => {
	for (const args of [
		[start, start],
		[end, start],
		[NaN, end],
		[start, Infinity],
		[start - 1, end],
		[start, end + 1],
		[start, end, 'local']
	])
		assert.throws(() => findEclipses(...args), RangeError);
});
