// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createFutureHouses } from '../future-houses.mjs';
import { createHistoricalHouses } from '../historical-houses.mjs';
import { housesARMC } from '../geometry.mjs';

const START = 2488434.5;
const END = 2524228.5;
const read = (path) => readFileSync(new URL(path, import.meta.url));
const bytes = new Uint8Array(read('../data/rotation30.bin'));
const historical = new Uint8Array(read('../data/orientation29.bin'));
const rows = JSON.parse(read('./fixtures/rotation30.json').toString('utf8'));
const houses = createFutureHouses(bytes);
const gap = (a, b) => Math.abs(((((a - b + 180) % 360) + 360) % 360) - 180);

function close(actual, expected, label) {
	assert.equal(actual.systemUsed, expected.systemUsed, label);
	for (const key of ['asc', 'mc', 'vertex']) assert.ok(gap(actual[key], expected[key]) < 1e-7, `${label} ${key}`);
	actual.cusps.forEach((cusp, i) => assert.ok(gap(cusp, expected.cusps[i]) < 1e-7, `${label} cusp ${i + 1}`));
}

test('future houses match independent ERFA angles and Placidus cusps', (t) => {
	assert.ok(rows.length >= 200);
	let worst = 0;
	for (const [jd, deltaT, lat, lon, , , expected] of rows) {
		const h = houses(jd, deltaT, lat, lon);
		assert.equal(h.systemUsed, 'placidus');
		const actual = [h.asc, h.mc, h.cusps[10], h.cusps[11], h.cusps[1], h.cusps[2]];
		actual.forEach((value, i) => {
			const error = gap(value, expected[i]);
			assert.ok(error < 1e-7, `JD ${jd}, lat ${lat}, angle ${i}: ${error} deg`);
			worst = Math.max(worst, error);
		});
	}
	t.diagnostic(`max ${worst * 3600} arcsec`);
});

test('future houses match ERFA sidereal time and obliquity in other systems', () => {
	for (const system of ['koch', 'regiomontanus', 'campanus', 'equal', 'morinus']) {
		for (const [jd, deltaT, lat, lon, gast, eps] of rows) {
			close(houses(jd, deltaT, lat, lon, system), housesARMC(gast + lon, lat, eps, system), `${system} ${jd}`);
		}
	}
});

test('a supplied UT1 uncertainty at fixed TT rotates the houses as in ERFA', () => {
	for (const [jd, deltaT, lat, lon, gast, eps, , shift, shiftedGast] of rows) {
		const moved = houses(jd + shift / 86400, deltaT - shift, lat, lon);
		close(moved, housesARMC(shiftedGast + lon, lat, eps, 'placidus'), `JD ${jd}, shift ${shift} s`);
		// About 15.04 arcseconds of sidereal angle per second of UT1.
		assert.ok(gap(shiftedGast, gast + (shift * 360.98564736629) / 86400) < 1e-6);
	}
});

test('future houses require an explicit Delta T', () => {
	for (const deltaT of [undefined, null, NaN, Infinity, '100']) {
		assert.throws(() => houses(START + 100, deltaT, 50, 0), RangeError, String(deltaT));
	}
});

test('future houses use half-open UT1 and TT ranges', () => {
	for (const [jd, deltaT] of [
		[START, 0],
		[START, 200],
		[START + 1, -200],
		[END - 1e-6, 0],
		[END - 1e-6, -200]
	]) {
		const h = houses(jd, deltaT, 51.5, 0);
		assert.ok([h.asc, h.mc, h.vertex, ...h.cusps].every(Number.isFinite));
	}
	for (const [jd, deltaT] of [
		[START - 1e-6, 0],
		[START - 1e-6, 200],
		[START, -1],
		[END, 0],
		[END, -200],
		[END - 1e-6, 1],
		[NaN, 0],
		[Infinity, 0]
	]) {
		assert.throws(() => houses(jd, deltaT, 51.5, 0), RangeError, `${jd}, ${deltaT}`);
	}
});

test('future houses reject invalid sites and systems', () => {
	for (const [lat, lon] of [
		[90, 0],
		[-90, 0],
		[NaN, 0],
		[0, 180.1],
		[0, NaN]
	]) {
		assert.throws(() => houses(START + 100, 100, lat, lon), RangeError, `${lat}, ${lon}`);
	}
	assert.throws(() => houses(START + 100, 100, 50, 0, 'unknown'), RangeError);
});

test('future houses copy the table and accept an unaligned view', () => {
	const padded = new Uint8Array(bytes.length + 8).fill(255);
	padded.set(bytes, 3);
	const shifted = createFutureHouses(padded.subarray(3, 3 + bytes.length));
	padded.fill(0);
	assert.deepEqual(shifted(START + 1234.56, 100, 48, 2), houses(START + 1234.56, 100, 48, 2));
});

test('future houses reject malformed tables and the historical table', () => {
	const late = bytes.slice();
	new DataView(late.buffer).setFloat64(8, START, true);
	const early = bytes.slice();
	new DataView(early.buffer).setFloat64(8, START - 1000, true);
	for (const [label, data] of [
		['empty', new Uint8Array()],
		['truncated', bytes.slice(0, -1)],
		['late first date', late],
		['early first date', early],
		['historical table', historical]
	]) {
		assert.throws(() => createFutureHouses(data), RangeError, label);
	}
	assert.throws(() => createHistoricalHouses(bytes), RangeError);
});
