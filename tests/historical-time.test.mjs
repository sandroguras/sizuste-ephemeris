// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { historicalTT } from '../historical-time.mjs';

const START = 2378527.5;
const END = 2415020.5;
const exact = (jd) => ({ jdTT: jd, earliestTT: jd, latestTT: jd });
const invalidDate = { name: 'RangeError', message: /^Invalid date/ };
const outside = { name: 'RangeError', message: /^TT interval outside/ };

test('matches known Julian dates', () => {
	assert.deepEqual(historicalTT(1800, 2, 1, 0, 0, 0), exact(START));
	assert.deepEqual(historicalTT(1858, 11, 17, 0, 0, 0), exact(2400000.5));
	assert.deepEqual(historicalTT(1899, 12, 31, 43200, 0, 0), exact(2415020));
});

test('every day from 1800-02-01 through 1899 is consecutive', () => {
	let expected = START;
	for (let ms = Date.UTC(1800, 1, 1); ms < Date.UTC(1900, 0, 1); ms += 86400000) {
		const date = new Date(ms);
		const result = historicalTT(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), 0, 0, 0);
		assert.equal(result.jdTT, expected++);
	}
	assert.equal(expected, END);
});

test('applies delta T and a symmetric bound', () => {
	const result = historicalTT(1850, 6, 15, 43200, 8640, 864);
	const midnight = historicalTT(1850, 6, 15, 0, 0, 0).jdTT;
	assert.ok(Math.abs(result.jdTT - midnight - 0.6) < 1e-9);
	assert.ok(Math.abs(result.jdTT - result.earliestTT - 0.01) < 1e-9);
	assert.ok(Math.abs(result.latestTT - result.jdTT - 0.01) < 1e-9);
	// A negative delta T moves TT before UT1.
	assert.equal(historicalTT(1870, 1, 2, 0, -43200, 0).jdTT, historicalTT(1870, 1, 1, 43200, 0, 0).jdTT);
});

test('century years that are not divisible by 400 have no leap day', () => {
	assert.throws(() => historicalTT(1800, 2, 29, 0, 0, 0), invalidDate);
	assert.throws(() => historicalTT(1900, 2, 29, 0, 0, 0), invalidDate);
	assert.equal(historicalTT(1800, 2, 28, 0, 0, 0).jdTT, 2378554.5);
	assert.equal(historicalTT(1800, 3, 1, 0, 0, 0).jdTT, 2378555.5);
	assert.equal(historicalTT(1896, 2, 29, 0, 0, 0).jdTT, 2413618.5);
	assert.throws(() => historicalTT(1897, 2, 29, 0, 0, 0), invalidDate);
	// A real leap day, but outside the supported interval.
	assert.throws(() => historicalTT(2000, 2, 29, 0, 0, 0), outside);
});

test('TT rolls over day, month and year', () => {
	const cases = [
		[
			[1850, 6, 15],
			[1850, 6, 16]
		],
		[
			[1800, 2, 28],
			[1800, 3, 1]
		],
		[
			[1896, 2, 28],
			[1896, 2, 29]
		],
		[
			[1849, 12, 31],
			[1850, 1, 1]
		]
	];
	for (const [before, after] of cases) {
		assert.equal(historicalTT(...before, 86395, 5, 0).jdTT, historicalTT(...after, 0, 0, 0).jdTT);
	}
});

test('the start is included', () => {
	assert.equal(historicalTT(1800, 2, 1, 10, 5, 15).earliestTT, START);
	assert.throws(() => historicalTT(1800, 2, 1, 10, 5, 16), outside);
	assert.throws(() => historicalTT(1800, 2, 1, 0, -1, 0), outside);
	// The limits apply to TT, so a UT1 date in January can be valid.
	assert.equal(historicalTT(1800, 1, 31, 86390, 10, 0).jdTT, START);
	assert.throws(() => historicalTT(1800, 1, 31, 86390, 9, 0), outside);
});

test('the end is excluded', () => {
	assert.ok(historicalTT(1899, 12, 31, 86399, 0, 0).latestTT < END);
	assert.ok(historicalTT(1899, 12, 31, 86398, 0, 1).latestTT < END);
	assert.throws(() => historicalTT(1899, 12, 31, 86399, 1, 0), outside);
	assert.throws(() => historicalTT(1899, 12, 31, 86399, 0, 1), outside);
	assert.throws(() => historicalTT(1900, 1, 1, 0, 0, 0), outside);
	assert.ok(historicalTT(1900, 1, 1, 0, -1, 0).latestTT < END);
});

test('rejects dates that do not exist', () => {
	for (const date of [
		[1850, 0, 1],
		[1850, 13, 1],
		[1850, 1, 0],
		[1850, 1, 32],
		[1850, 4, 31],
		[1850, 6, 31],
		[1850, 9, 31],
		[1850, 11, 31],
		[1850.5, 1, 1],
		[1850, 1.5, 1],
		[1850, 1, 1.5],
		[NaN, 1, 1],
		[1850, NaN, 1],
		[1850, 1, NaN],
		[Infinity, 1, 1],
		['1850', 1, 1],
		[1850, '1', 1],
		[1850, 1, '1'],
		[undefined, 1, 1]
	]) {
		assert.throws(() => historicalTT(...date, 0, 0, 0), invalidDate, String(date));
	}
});

test('rejects invalid seconds, delta T and uncertainty', () => {
	const bad = [NaN, Infinity, -Infinity, '1', null, undefined];
	for (const value of [...bad, -1, 86400]) {
		assert.throws(() => historicalTT(1850, 1, 1, value, 0, 0), /Invalid secondsUT1/);
	}
	for (const value of bad) {
		assert.throws(() => historicalTT(1850, 1, 1, 0, value, 0), /Invalid deltaTSeconds/);
	}
	for (const value of [...bad, -1]) {
		assert.throws(() => historicalTT(1850, 1, 1, 0, 0, value), /Invalid uncertaintySeconds/);
	}
	// Finite but far too large.
	assert.throws(() => historicalTT(1850, 1, 1, 0, Number.MAX_VALUE, Number.MAX_VALUE), outside);
});
