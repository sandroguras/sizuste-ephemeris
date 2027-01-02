// SPDX-License-Identifier: GPL-3.0-only
// Tables for 1600-01-01 to 1800-02-01 against JPL Horizons, DE440 and ERFA, and against the next period.
// scripts/check53.mts prints the error distributions behind these limits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
	earlyHousesUT,
	earlyLongitudeTT,
	earlyNodeTT,
	earlyStationsTT,
	extendedAspects,
	extendedNodeTT,
	historicalHousesUT,
	historicalLongitudeTT,
	historicalStationsTT,
	preciseLongitudeTT
} from '../index.mjs';
import { createEarlyHouses, createEarlyLongitudes, createEarlyNodes } from '../history.mjs';
import { packs } from '../packs.mjs';

const START = 2305447.5;
const END = 2378527.5;
const names = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
const bytes = (file) => new Uint8Array(readFileSync(new URL('../data/' + file, import.meta.url)));
const json = (file) => JSON.parse(readFileSync(new URL('fixtures/' + file, import.meta.url), 'utf8'));
const delta = (a, b) => ((((a - b + 180) % 360) + 360) % 360) - 180;
const longitudes = json('longitudes53.json');
const angles = json('angles53.json');
const stations = json('stations53.json');

function stats(values) {
	const a = values.map(Math.abs).sort((x, y) => x - y);
	assert.ok(a.length && a.every(Number.isFinite));
	return { n: a.length, median: a[Math.ceil(a.length / 2) - 1], p95: a[Math.ceil(a.length * 0.95) - 1], max: a.at(-1) };
}
const errors = (rows) => stats(rows.map(([id, jd, lon]) => delta(earlyLongitudeTT(jd, id).lon, lon) * 3600));

test('the tables match the checksum manifest', () => {
	const manifest = readFileSync(new URL('../data/SHA256SUMS', import.meta.url), 'utf8').split(/\r?\n/);
	assert.equal(packs.early53.length, 4);
	for (const file of packs.early53) {
		const sum = createHash('sha256').update(bytes(file)).digest('hex');
		assert.ok(manifest.includes(sum + '  data/' + file), file);
	}
});

test('longitudes match Horizons on 240 dates shared by all ten bodies', () => {
	assert.equal(longitudes.common.length, 2400);
	// The limits of history28 on its own dates are 0.0044, 0.040 and 0.80 arcseconds.
	const all = errors(longitudes.common);
	assert.ok(all.median < 0.003 && all.p95 < 0.01 && all.max < 0.1, JSON.stringify(all));
	for (let id = 0; id < 10; id++) {
		const rows = longitudes.common.filter((r) => r[0] === id);
		assert.equal(rows.length, 240);
		assert.ok(errors(rows).max < 0.1, names[id]);
	}
	// Column 3 marks dates where Horizons has the planet centre itself, not only the barycentre.
	const direct = errors(longitudes.common.filter((r) => r[3] === 1));
	assert.equal(direct.n, 1758);
	assert.ok(direct.max < 0.1, JSON.stringify(direct));
	// From 1799 on Horizons uses the same precession as the tables.
	const same = errors(longitudes.common.filter((r) => r[1] >= 2378131.5));
	assert.ok(same.n >= 70 && same.max < 0.001, JSON.stringify(same));
});

test('longitudes near the Sun match Horizons outside the solar disk', () => {
	const behind = ([, , , , r]) => r !== null && r >= 0 && r < 1;
	const outside = errors(longitudes.sun.filter((row) => !behind(row)));
	assert.ok(outside.n > 650 && outside.median < 0.003 && outside.p95 < 0.02 && outside.max < 0.3, JSON.stringify(outside));
	// Horizons drops light bending behind the disk. The tables do not.
	assert.ok(errors(longitudes.sun.filter(behind)).max < 1.2);
});

test('nodes match an independent construction from DE440', () => {
	const lon = [];
	const speed = [];
	for (const [jd, trueLon, meanLon, trueSpeed, meanSpeed] of angles.nodes)
		for (const [kind, x, v] of [
			['true', trueLon, trueSpeed],
			['mean', meanLon, meanSpeed]
		]) {
			const result = earlyNodeTT(jd, kind);
			lon.push(delta(result.lon, x) * 3600);
			speed.push((result.speed - v) * 3600);
		}
	assert.equal(lon.length, 1800);
	assert.ok(stats(lon).max < 0.001 && stats(speed).max < 0.01);
	assert.deepEqual(earlyNodeTT(START + 9.3), earlyNodeTT(START + 9.3, 'true'));
	assert.throws(() => earlyNodeTT(START, 'south'), /Invalid node kind/);
});

test('houses match ERFA angles and separately solved Placidus cusps', () => {
	const gaps = [];
	for (const [jd, deltaT, lat, lon, , , cusps] of angles.houses) {
		const h = earlyHousesUT(jd, deltaT, lat, lon);
		assert.equal(h.systemUsed, 'placidus');
		[h.asc, h.mc, h.cusps[10], h.cusps[11], h.cusps[1], h.cusps[2]].forEach((x, i) =>
			gaps.push(delta(x, cusps[i]) * 3600)
		);
	}
	assert.equal(gaps.length, 1440);
	assert.ok(stats(gaps).max < 1e-4);
});

test('aspects equal the aspects of the Horizons longitudes', () => {
	const dates = [...new Set(longitudes.common.map(([, jd]) => jd))];
	assert.equal(dates.length, 240);
	let compared = 0;
	for (const jd of dates) {
		const rows = longitudes.common.filter((r) => r[1] === jd);
		const mine = names.map((name, id) => ({ name, ...earlyLongitudeTT(jd, id) }));
		const reference = rows.map(([id, , lon]) => ({ ...mine[id], lon }));
		const key = ({ a, b, type }) => `${a} ${type} ${b}`;
		const got = extendedAspects(mine, { minor: true });
		const want = new Map(extendedAspects(reference, { minor: true }).map((x) => [key(x), x]));
		assert.deepEqual(got.map(key).sort(), [...want.keys()].sort(), String(jd));
		for (const x of got) assert.ok(Math.abs(x.residual - want.get(key(x)).residual) * 3600 < 0.2, key(x));
		compared += got.length;
	}
	assert.equal(compared, 4838);
});

test('every Horizons station is found once, with no extra station', () => {
	let count = 0;
	for (let id = 2; id < 10; id++) {
		const want = stations.census.filter(([body]) => body === id);
		const got = earlyStationsTT(id, START + 3, END - 3);
		assert.equal(got.length, want.length, names[id]);
		got.forEach((s, i) => {
			assert.ok(Math.abs(s.jdTT - want[i][1]) < 2, `${names[id]} at ${want[i][1]}: ${s.jdTT}`);
			assert.equal(Number(s.retrograde), want[i][2], names[id]);
		});
		count += got.length;
	}
	assert.equal(count, 3645);
	assert.throws(() => earlyStationsTT(2, START - 1, START + 99), /Unsupported early interval/);
	assert.throws(() => earlyStationsTT(2, END - 99, END + 1), /Unsupported early interval/);
});

test('station searches meet at 1800-02-01 and alternate in direction', () => {
	// Two stations per synodic period (days, rounded up) in 1600 days.
	const synodic = [0, 0, 116, 584, 780, 399, 379, 370, 368, 367];
	for (let id = 2; id < 10; id++) {
		const list = [...earlyStationsTT(id, END - 800, END), ...historicalStationsTT(id, END, END + 800)];
		const cycles = 1600 / synodic[id];
		assert.ok(list.length >= 2 * Math.floor(cycles) && list.length <= 2 * Math.ceil(cycles), names[id]);
		for (let i = 1; i < list.length; i++) {
			assert.ok(list[i].jdTT > list[i - 1].jdTT + 5, names[id]);
			assert.notEqual(list[i].retrograde, list[i - 1].retrograde, names[id]);
		}
	}
});

test('positions, rates, nodes and houses join the 1800 to 1900 tables', () => {
	const late = END - 1e-6;
	names.forEach((name, id) => {
		const a = earlyLongitudeTT(late, id);
		const b = (id < 2 ? historicalLongitudeTT : preciseLongitudeTT)(END, id);
		assert.ok(Math.abs(delta(b.lon, a.lon + a.speed * 1e-6)) * 3600 < 0.001, name);
		assert.ok(Math.abs(b.speed - a.speed) * 3600 < 0.05, name);
	});
	for (const kind of ['true', 'mean']) {
		const a = earlyNodeTT(late, kind);
		const b = extendedNodeTT(END, kind);
		assert.ok(Math.abs(delta(b.lon, a.lon + a.speed * 1e-6)) * 3600 < 0.001, kind);
		assert.ok(Math.abs(b.speed - a.speed) * 3600 < 0.01, kind);
	}
	const before = earlyHousesUT(END - 2 ** -20, 0, 45, 10);
	historicalHousesUT(END, 0, 45, 10).cusps.forEach((x, i) =>
		assert.ok(Math.abs(delta(x, before.cusps[i])) < 0.002, 'cusp ' + (i + 1))
	);
});

test('rates equal finite differences through the whole range', () => {
	const h = 1 / 256;
	for (let id = 0; id < 10; id++)
		for (let jd = START + 1.137; jd < END - 1; jd += 97.31) {
			const numeric = delta(earlyLongitudeTT(jd + h, id).lon, earlyLongitudeTT(jd - h, id).lon) / (2 * h);
			assert.ok(Math.abs(earlyLongitudeTT(jd, id).speed - numeric) < 1e-4, `${names[id]} at ${jd}`);
		}
});

test('readers use a half-open date range and known bodies only', () => {
	for (const jd of [START, START + 1e-6, END - 1e-6]) {
		for (let id = 0; id < 10; id++) {
			const { lon } = earlyLongitudeTT(jd, id);
			assert.ok(lon >= 0 && lon < 360);
		}
		assert.ok(Number.isFinite(earlyNodeTT(jd).lon) && earlyHousesUT(jd, 0, 10, 20).cusps.length === 12);
	}
	for (const jd of [START - 1e-6, END, NaN, Infinity]) {
		assert.throws(() => earlyLongitudeTT(jd, 3), RangeError);
		assert.throws(() => earlyNodeTT(jd), RangeError);
		assert.throws(() => earlyHousesUT(jd, 0, 10, 20), RangeError);
	}
	// UT1 and TT must both be in range for the house function of this period.
	assert.throws(() => earlyHousesUT(START, -1, 10, 20), /Unsupported TT date/);
	assert.throws(() => earlyHousesUT(END - 1e-6, 18, 10, 20), /Unsupported TT date/);
	for (const id of [-1, 10, 11, 0.5, NaN]) assert.throws(() => earlyLongitudeTT(START, id), RangeError);
});

test('malformed tables are rejected and input bytes are copied', () => {
	const own = bytes('early-longitude53.bin');
	const altered = (edit) => {
		const copy = own.slice();
		edit(new DataView(copy.buffer), copy);
		return copy;
	};
	const bad = [
		own.slice(0, 15),
		own.slice(0, 100),
		own.slice(0, -1),
		altered((_, b) => (b[7] ^= 1)),
		altered((v) => v.setUint32(8, 9, true)),
		altered((v) => v.setUint32(16, 5, true)),
		altered((v) => v.setUint32(20, 0xffffffff, true)),
		altered((v) => v.setFloat64(24, NaN, true)),
		altered((v) => v.setFloat64(24, START, true)),
		altered((v) => v.setFloat64(32, 0, true)),
		altered((v) => v.setInt32(16 + 240, 1800000001, true)),
		bytes('early-nodes53.bin'),
		[]
	];
	bad.forEach((x, i) => assert.throws(() => createEarlyLongitudes(x), RangeError, 'case ' + i));
	assert.throws(() => createEarlyNodes(own), RangeError);
	assert.throws(() => createEarlyHouses(bytes('orientation29.bin')), /wrong signature/);

	const padded = new Uint8Array(own.length + 5);
	padded.set(own, 3);
	const shifted = createEarlyLongitudes(padded.subarray(3, -2));
	const expected = createEarlyLongitudes(own)(START + 999.9, 5);
	padded.fill(0);
	assert.deepEqual(shifted(START + 999.9, 5), expected);
});
