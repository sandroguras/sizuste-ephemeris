// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { solarContactsTT } from '../index.mjs';

const rows = JSON.parse(readFileSync(new URL('./fixtures/contacts38.json', import.meta.url), 'utf8'));
const start = 2378527.5,
	end = 2524228.5;
const events = solarContactsTT(start, end);

test('contacts38 matches all reference candidates and contact types across both centuries and the core', () => {
	assert.equal(rows.length, 569);
	assert.equal(events.length, 455);
	assert.equal(events.filter((e) => e.kind === 'transit').length, 59);
	assert.equal(events.filter((e) => e.c2 === null).length, 4);
	const errors = [];
	const map = new Map(events.map((e) => [e.center, e]));
	for (const [id, center, kind, , ...contacts] of rows) {
		const event = map.get(center);
		if (contacts[0] === null) {
			assert.equal(event, undefined);
			continue;
		}
		assert.equal(event.id, id);
		assert.equal(event.kind, kind);
		contacts.forEach((jd, k) => {
			const actual = event['c' + (k + 1)];
			if (jd === null) assert.equal(actual, null);
			else {
				assert(Number.isFinite(actual));
				errors.push(Math.abs(actual - jd) * 86400);
			}
		});
		map.delete(center);
	}
	assert.equal(map.size, 0);
	errors.sort((a, b) => a - b);
	assert.equal(errors.length, 1812);
	assert(errors[906] < 0.00025 && errors[Math.ceil(0.95 * errors.length) - 1] < 0.001 && errors.at(-1) < 0.007);
});

test('solarContactsTT handles radius sensitivity and validates public ranges', () => {
	const smaller = solarContactsTT(start, end, undefined, 0.999);
	const larger = solarContactsTT(start, end, undefined, 1.001);
	assert.equal(smaller.length, 455);
	assert.equal(larger.length, 456);
	for (const e of smaller) {
		const big = larger.find((b) => b.center === e.center);
		assert(big && big.c1 < e.c1 && big.c4 > e.c4);
	}
	for (const args of [
		[end, start],
		[start - 1, end],
		[start, end + 1],
		[start, end, 1],
		[start, end, 10],
		[start, end, 2, NaN]
	])
		assert.throws(() => solarContactsTT(...args), RangeError);
	const [mercury] = solarContactsTT(2458798, 2458800, 2);
	assert.equal(mercury.kind, 'transit');
	assert.deepEqual(solarContactsTT(2458798, mercury.c1), []);
	assert.deepEqual(solarContactsTT(mercury.c1, mercury.c1 + 0.0001), [mercury]);
});
