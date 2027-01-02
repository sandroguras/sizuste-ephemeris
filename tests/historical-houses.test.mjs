// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHistoricalHouses } from '../historical-houses.mjs';
import { housesARMC } from '../geometry.mjs';

const START = 2378527.5;
const END = 2415020.5;
const bytes = new Uint8Array(readFileSync(new URL('../data/orientation29.bin', import.meta.url)));
const rows = JSON.parse(readFileSync(new URL('./fixtures/houses29.json', import.meta.url), 'utf8'));
const houses = createHistoricalHouses(bytes);
const gap = (a, b) => Math.abs(((((a - b + 180) % 360) + 360) % 360) - 180);

test('historical houses match independent ERFA angles and Placidus cusps', (t) => {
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

test('historical houses match ERFA sidereal time and obliquity in other systems', () => {
	for (const system of ['koch', 'regiomontanus', 'campanus', 'equal', 'meridian', 'morinus', 'carter', 'pullen-sr']) {
		for (const [jd, deltaT, lat, lon, gast, eps] of rows) {
			const actual = houses(jd, deltaT, lat, lon, system);
			const expected = housesARMC(gast + lon, lat, eps, system);
			assert.equal(actual.systemUsed, expected.systemUsed);
			for (const key of ['asc', 'mc', 'vertex']) {
				assert.ok(gap(actual[key], expected[key]) < 1e-7, `${system} ${key} at ${jd}`);
			}
			actual.cusps.forEach((cusp, i) => {
				assert.ok(gap(cusp, expected.cusps[i]) < 1e-7, `${system} cusp ${i + 1} at ${jd}`);
			});
		}
	}
});

test('historical houses use half-open UT1 and TT ranges', () => {
	for (const [jd, deltaT] of [
		[START, 0],
		[START, 14],
		[START + 1, -7],
		[END - 1e-6, 0],
		[END - 1e-6, -7]
	]) {
		const h = houses(jd, deltaT, 51.5, 0);
		assert.ok([h.asc, h.mc, h.vertex, ...h.cusps].every(Number.isFinite));
	}
	for (const [jd, deltaT] of [
		[START - 1e-6, 0],
		[START - 1e-6, 14],
		[START, -1],
		[END, 0],
		[END, -7],
		[END - 1e-6, 1],
		[NaN, 0],
		[Infinity, 0],
		[START + 100, NaN],
		[START + 100, Infinity]
	]) {
		assert.throws(() => houses(jd, deltaT, 51.5, 0), RangeError, `${jd}, ${deltaT}`);
	}
});

test('historical houses reject invalid sites and systems', () => {
	for (const [lat, lon] of [
		[90, 0],
		[-90, 0],
		[NaN, 0],
		[0, 180.1],
		[0, -180.1],
		[0, NaN]
	]) {
		assert.throws(() => houses(START + 100, 10, lat, lon), RangeError, `${lat}, ${lon}`);
	}
	assert.throws(() => houses(START + 100, 10, 50, 0, 'unknown'), RangeError);
});

test('historical houses copy the table and accept an unaligned view', () => {
	const padded = new Uint8Array(bytes.length + 8).fill(255);
	padded.set(bytes, 3);
	const shifted = createHistoricalHouses(padded.subarray(3, 3 + bytes.length));
	padded.fill(0);
	assert.deepEqual(shifted(START + 1234.56, 12, 48, 2), houses(START + 1234.56, 12, 48, 2));
});

test('historical houses reject malformed tables', () => {
	const altered = (edit) => {
		const copy = bytes.slice();
		edit(new DataView(copy.buffer), copy);
		return copy;
	};
	const short = bytes.slice(0, 20 + 100 * 8);
	new DataView(short.buffer).setUint32(16, 100, true);
	const extra = new Uint8Array(bytes.length + 1);
	extra.set(bytes);
	for (const [label, data] of [
		['empty', new Uint8Array()],
		['header only', bytes.slice(0, 20)],
		['truncated', bytes.slice(0, -1)],
		['trailing byte', extra],
		['signature', altered((_, copy) => (copy[0] ^= 1))],
		['NaN first date', altered((v) => v.setFloat64(8, NaN, true))],
		['late first date', altered((v) => v.setFloat64(8, START, true))],
		['early first date', altered((v) => v.setFloat64(8, START - 1000, true))],
		['count', altered((v) => v.setUint32(16, 0xffffffff, true))],
		['short coverage', short]
	]) {
		assert.throws(() => createHistoricalHouses(data), RangeError, label);
	}
});
