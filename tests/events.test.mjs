import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findOccultations, findConjunctions, findMutualOccultations } from '../index.mjs';
import { searchConjunctions } from '../events.mjs';
import reference from './fixtures/events.json' with { type: 'json' };
const start = 2458849.5,
	end = 2462502.5;
test('all 45 pairs match the independent decade of Horizons conjunctions', () => {
	assert.equal(reference.conjunctions.length, 1494);
	for (let a = 0; a < 10; a++)
		for (let b = a + 1; b < 10; b++) {
			const rows = reference.conjunctions.filter((r) => r[0] === a && r[1] === b);
			const events = findConjunctions(a, b, start, end);
			assert.equal(events.length, rows.length);
			for (const [i, e] of events.entries()) {
				assert.ok(Math.abs(e.jdTT - rows[i][2]) * 86400 < 0.3);
				assert.ok(e.longitude >= 0 && e.longitude < 360 && e.separation >= 0);
			}
		}
});
test('all eight lunar occultation targets match Horizons-based peaks and global edges', () => {
	assert.equal(reference.occultations.length, 154);
	for (let id = 2; id <= 9; id++) {
		const rows = reference.occultations.filter((r) => r[0] === id);
		const events = findOccultations(id, start, end);
		assert.equal(events.length, rows.length);
		for (const [i, e] of events.entries()) {
			const [, peak, , begin, finish] = rows[i];
			assert.ok(Math.abs(e.jdTT - peak) * 86400 < 0.02);
			assert.ok(Math.abs(e.beginTT - begin) * 86400 < 0.25);
			assert.ok(Math.abs(e.endTT - finish) * 86400 < 0.25);
			assert.ok(e.beginTT < e.jdTT && e.jdTT < e.endTT);
			assert.ok(Math.abs(e.gamma) < 1.4);
		}
	}
});
test('split near relative station, reject opposition and respect half-open intervals', () => {
	const synthetic = (t, id) => {
		const x = t - start - 0.5;
		return {
			lon: id === 2 ? 0 : ((id === 4 ? 180 : 360) + x * x - 0.0625) % 360,
			lat: 0,
			speed: id === 2 ? 0 : 2 * x
		};
	};
	assert.deepEqual(
		searchConjunctions(synthetic, 2, 3, start, start + 1).map((e) => e.jdTT),
		[start + 0.25, start + 0.75]
	);
	assert.equal(searchConjunctions(synthetic, 2, 4, start, start + 1).length, 0);
	const t = findConjunctions(5, 6, start, end)[0].jdTT;
	assert.deepEqual(findConjunctions(5, 6, t - 1, t), []);
	assert.equal(findConjunctions(6, 5, t, t + 1).length, 1);
	const peak = findOccultations(4, start, end)[0].jdTT;
	assert.equal(findOccultations(4, peak, peak + 1).length, 1);
	assert.deepEqual(findOccultations(4, peak - 1, peak), []);
});
test('Venus and Jupiter apparent disks overlap within the 10-second JPL sample brackets', () => {
	const [event] = findMutualOccultations(3, 5, 2475611, 2475613);
	assert.equal(event.foreground, 3);
	assert.ok(Math.abs(event.separation * 3600 - 14.20182) < 0.02);
	assert.ok(Math.abs(event.jdTT - 2475612.03162037) * 86400 < 6);
	assert.ok(event.beginTT <= 2475612.027916667 && event.beginTT > 2475612.027916667 - 10 / 86400);
	assert.ok(event.endTT >= 2475612.035439815 && event.endTT < 2475612.035439815 + 10 / 86400);
	assert.deepEqual(findMutualOccultations(5, 3, event.jdTT, event.jdTT + 0.1), [event]);
	assert.deepEqual(findMutualOccultations(3, 5, start, start + 10), []);
});
test('invalid targets, reversed windows and unsupported dates fail', () => {
	for (const args of [
		[1, 1, start, end],
		[3, 10, start, end],
		[2, 3, end, start],
		[0, 4, NaN, end],
		[2, 3, start, 2488435]
	])
		assert.throws(() => findConjunctions(...args), RangeError);
	for (const id of [0, 1, -2, 2.5]) assert.throws(() => findOccultations(id, start, end), RangeError);
	assert.throws(() => findMutualOccultations(1, 2, start, end), RangeError);
});
