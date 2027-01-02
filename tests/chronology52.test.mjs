// SPDX-License-Identifier: GPL-3.0-only
// Calendar dates through Delta T to real houses and unified charts on both extended periods.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as api from '../index.mjs';
import * as chronology from '../chronology.mjs';
import { createUnifiedChart } from '../unified.mjs';
import * as standalone from '../data/standalone.mjs';

const {
	buildUnifiedChart,
	calendarToJD,
	convertCalendar,
	futureHousesUT,
	historicalDeltaT,
	historicalDeltaTFromTT,
	historicalHousesUT,
	historicalInstant,
	houseUncertainty
} = api;
const bytes = (file) => new Uint8Array(readFileSync(new URL('../data/' + file, import.meta.url)));
const signed = (x) => ((((x + 180) % 360) + 360) % 360) - 180;
const turn = 360 / 86164.0905;
const settings = { zodiac: 'tropical', houseSystem: 'placidus', node: 'true' };

/** Unified charts as a houses function for houseUncertainty. */
const chartHouses =
	(lat, lon, houseSystem = 'placidus') =>
	(jdUT, deltaTSeconds) => {
		const chart = buildUnifiedChart({
			jdUT,
			deltaTSeconds,
			lat,
			lon,
			timeKnown: true,
			settings: { ...settings, houseSystem }
		});
		const angle = (id) => chart.points.find((p) => p.id === id).lon;
		return {
			asc: angle('asc'),
			mc: angle('mc'),
			vertex: angle('vertex'),
			cusps: chart.cusps,
			systemUsed: chart.houseSystemUsed,
			chart
		};
	};
const inputFor = (x, known, clockUncertaintySeconds = 0) => ({
	jdUT1: x.jdUT1,
	deltaTSeconds: x.deltaTSeconds,
	deltaTUncertaintySeconds: x.uncertaintySeconds,
	clockUncertaintySeconds,
	known
});
// Historical dates use the built-in model. No model covers the future, so the caller supplies one.
const epochs = [
	...[
		['julian', 1800, 2, 1, 40000],
		['julian', 1812, 8, 26, 21600],
		['gregorian', 1830, 7, 27, 50000],
		['julian', 1850, 3, 3, 45000],
		['1582', 1871, 1, 18, 43200],
		['gregorian', 1899, 12, 30, 3600]
	].map((date) => ({ instant: historicalInstant(...date), houses: historicalHousesUT, period: 'historical' })),
	...[
		['gregorian', 2101, 1, 2, 3600],
		['julian', 2150, 6, 1, 70000],
		['gregorian', 2198, 12, 30, 43200]
	].map((date) => ({
		instant: historicalInstant(...date, { deltaTSeconds: 200, uncertaintySeconds: 150 }),
		houses: futureHousesUT,
		period: 'future'
	}))
];

test('the portable entry point shares the functions of the Node entry point', () => {
	const factories = ['createFutureHouses', 'createHistoricalHouses'];
	for (const [name, value] of Object.entries(chronology)) {
		if (!factories.includes(name)) assert.equal(value, api[name], name);
	}
	assert.equal(Object.keys(chronology).length, 16);
});

test('the portable entry point has no Node, package or data imports', () => {
	const seen = new Set();
	const visit = (url) => {
		if (seen.has(url.href)) return;
		seen.add(url.href);
		assert.ok(existsSync(url), url.href);
		const source = readFileSync(url, 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
		assert.doesNotMatch(source, /\b(process\.|require\(|Buffer\.|fetch\()/, url.href);
		for (const [, spec] of source.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]/g)) {
			assert.match(spec, /^\.\.?\//, `${url.href} imports ${spec}`);
			visit(new URL(spec, url));
		}
	};
	visit(new URL('../chronology.mjs', import.meta.url));
	const names = [...seen].map((href) => href.split('/').at(-1));
	assert.ok(names.includes('delta-t.mjs') && names.includes('rotation.mjs'));
	for (const name of ['index.mjs', 'packs.mjs', 'standalone.mjs']) assert.ok(!names.includes(name), name);
});

test('the standard browser bundle does not contain the Phase 52 functions', () => {
	for (const name of Object.keys(chronology)) assert.ok(!(name in standalone), name);
	const source = readFileSync(new URL('../data/standalone.mjs', import.meta.url), 'utf8');
	assert.doesNotMatch(source, /skipped by the 1582 reform|Invalid deltaTUncertaintySeconds/);
});

test('calendar instants give unified charts on both extended periods', () => {
	for (const { instant, houses, period } of epochs) {
		for (const lat of [-35, 0, 41.7, 59.9]) {
			const { chart, ...angles } = chartHouses(lat, 30.3)(instant.jdUT1, instant.deltaTSeconds);
			assert.equal(chart.period, period);
			// The two paths round in a different order. A Julian date resolves about 40 microseconds.
			assert.ok(Math.abs(chart.jdTT - instant.jdTT) * 86400 < 1e-4);
			const { asc, mc, vertex, cusps, systemUsed } = houses(instant.jdUT1, instant.deltaTSeconds, lat, 30.3);
			assert.deepEqual(angles, { asc, mc, vertex, cusps, systemUsed });
		}
	}
});

test('one day gives one chart in every calendar', () => {
	const day = { year: 1850, month: 3, day: 3 };
	const other = convertCalendar(day, 'julian', 'gregorian');
	assert.deepEqual(other, { year: 1850, month: 3, day: 15 });
	const a = historicalInstant('julian', day.year, day.month, day.day, 45000);
	assert.deepEqual(historicalInstant('gregorian', other.year, other.month, other.day, 45000), a);
	assert.deepEqual(historicalInstant('1582', other.year, other.month, other.day, 45000), a);
});

test('house ranges contain unified charts at every sampled time', () => {
	for (const { instant } of epochs) {
		for (const lat of [-35, 41.7, 59.9]) {
			for (const system of ['placidus', 'koch', 'campanus', 'equal']) {
				const houses = chartHouses(lat, 30.3, system);
				for (const [known, clock] of [
					['UT1', 600],
					['TT', 600]
				]) {
					const input = inputFor(instant, known, clock);
					const range = houseUncertainty(houses, input);
					const shift = clock + (known === 'TT' ? instant.uncertaintySeconds : 0);
					assert.ok(Math.abs(range.rotationDegrees - shift * turn) < 1e-6);
					assert.equal(range.systemChanged, false);
					for (const part of [-1, -0.6, 0.35, 1]) {
						// A known TT ties the error of Delta T to the shift of UT1.
						const error = known === 'TT' ? -part * instant.uncertaintySeconds : instant.uncertaintySeconds;
						const moved = houses(instant.jdUT1 + (part * shift) / 86400, instant.deltaTSeconds + error);
						const pairs = [
							[moved.asc, range.nominal.asc, range.asc],
							[moved.mc, range.nominal.mc, range.mc],
							[moved.vertex, range.nominal.vertex, range.vertex],
							...moved.cusps.map((cusp, i) => [cusp, range.nominal.cusps[i], range.cusps[i]])
						];
						for (const [value, nominal, { minus, plus }] of pairs) {
							const d = signed(value - nominal);
							assert.ok(d <= plus + 1e-3 && d >= -minus - 1e-3, `${known} ${system} ${lat} ${d} ${minus} ${plus}`);
						}
					}
				}
			}
		}
	}
});

test('with a recorded time Delta T moves the Moon and not the houses', () => {
	for (const { instant } of epochs) {
		const houses = chartHouses(41.7, 30.3);
		const range = houseUncertainty(houses, inputFor(instant, 'UT1'));
		for (const { minus, plus } of [range.asc, range.mc, ...range.cusps]) assert.ok(Math.max(minus, plus) < 1e-5);
		const moon = (sign) =>
			houses(instant.jdUT1, instant.deltaTSeconds + sign * instant.uncertaintySeconds).chart.points.find(
				(p) => p.id === 'moon'
			).lon;
		// The Moon moves 11.7 to 15.5 degrees per day, or 0.49 to 0.65 arcseconds per second.
		const rate = (signed(moon(1) - moon(-1)) * 3600) / (2 * instant.uncertaintySeconds);
		assert.ok(rate > 0.48 && rate < 0.66, String(rate));
	}
});

test('the built-in estimate fits the houses of every month from 1800 to 1899', () => {
	for (let year = 1800; year < 1900; year++) {
		for (let month = year === 1800 ? 2 : 1; month <= 12; month++) {
			const x = historicalInstant('gregorian', year, month, 2, 43200);
			const range = houseUncertainty((ut, dt) => historicalHousesUT(ut, dt, 51.5, 0), inputFor(x, 'TT'));
			assert.ok(range.rotationDegrees > 0 && range.rotationDegrees < 0.03, `${year}-${month}`);
			assert.ok(Math.max(range.mc.minus, range.mc.plus) < 1.2 * range.rotationDegrees);
		}
	}
});

test('house ranges contain the houses at every observed Delta T of the 19th century', (t) => {
	// For a known TT, another Delta T means another UT1. The USNO values are observed. Those of Swiss
	// Ephemeris are another analysis and lie farther from the model.
	const load = (name) => JSON.parse(readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8'));
	const inside = (jd) => jd >= 2378527.5 && jd < 2415020.5;
	const rows = load('erfa52.json').usno.filter(([jd]) => inside(jd - 0.01) && inside(jd + 0.01));
	assert.ok(rows.length >= 15);
	for (const [year, seconds] of load('calendar52.json').swiss) {
		const jd = 2451545 + (year - 2000) * 365.25;
		if (inside(jd)) rows.push([jd + seconds / 86400, seconds]);
	}
	let largest = 0;
	for (const [jdTT, seconds] of rows) {
		const model = historicalDeltaTFromTT(jdTT);
		const input = inputFor({ ...model, jdUT1: jdTT - model.deltaTSeconds / 86400 }, 'TT');
		for (const lat of [-35, 0, 51.5, 64]) {
			for (const system of ['placidus', 'koch', 'regiomontanus']) {
				const houses = (ut, dt) => historicalHousesUT(ut, dt, lat, 0, system);
				const range = houseUncertainty(houses, input);
				const actual = houses(jdTT - seconds / 86400, seconds);
				const pairs = [
					[actual.asc, range.nominal.asc, range.asc],
					[actual.mc, range.nominal.mc, range.mc],
					[actual.vertex, range.nominal.vertex, range.vertex],
					...actual.cusps.map((cusp, i) => [cusp, range.nominal.cusps[i], range.cusps[i]])
				];
				for (const [value, nominal, { minus, plus }] of pairs) {
					const d = signed(value - nominal);
					assert.ok(d <= plus + 1e-6 && d >= -minus - 1e-6, `${jdTT} ${system} ${lat}: ${d} ${minus} ${plus}`);
					largest = Math.max(largest, d / (d > 0 ? plus : -minus) || 0);
				}
			}
		}
	}
	t.diagnostic(`largest part of a range used: ${largest.toFixed(3)}`);
});

test('polar houses keep their fallback through the interval', () => {
	// Placidus uses Porphyry from 66.5 degrees on at every time, so the system does not change.
	const x = epochs[3].instant;
	const range = houseUncertainty((ut, dt) => historicalHousesUT(ut, dt, 70, 30.3), inputFor(x, 'UT1', 600));
	assert.equal(range.nominal.systemUsed, 'porphyry');
	assert.equal(range.systemChanged, false);
	assert.ok(range.mc.plus > 2 && range.mc.plus < 3);
});

test('dates without an orientation table fail and never borrow another period', () => {
	const hastings = historicalInstant('julian', 1066, 10, 14, 32400);
	assert.ok(hastings.uncertaintySeconds > 0);
	const at = (houses) => () => houseUncertainty(houses, inputFor(hastings, 'UT1', 600));
	assert.throws(at((ut, dt) => historicalHousesUT(ut, dt, 50.9, 0.5)), /Unsupported UT1 date/);
	assert.throws(at(chartHouses(50.9, 0.5)), { name: 'UnifiedChartError', code: 'UNSUPPORTED_DATE' });
	// The future needs a supplied estimate.
	assert.throws(() => historicalInstant('gregorian', 2150, 1, 1, 0), /Unsupported UT1 date/);
	// An interval that leaves the period fails as a whole.
	const edge = historicalInstant('gregorian', 1899, 12, 31, 86000);
	assert.throws(() => houseUncertainty(chartHouses(50.9, 0.5), inputFor(edge, 'UT1', 600)), RangeError);
});

test('the portable houses and charts equal the Node results', async () => {
	const past = chronology.createHistoricalHouses(bytes('orientation29.bin'));
	const future = chronology.createFutureHouses(bytes('rotation30.bin'));
	const charts = createUnifiedChart({ load: bytes, standard: () => standalone });
	for (const { instant, houses, period } of epochs) {
		const own = period === 'historical' ? past : future;
		for (const known of ['UT1', 'TT']) {
			const input = inputFor(instant, known, 300);
			assert.deepEqual(
				chronology.houseUncertainty((ut, dt) => own(ut, dt, 47, 28.9), input),
				houseUncertainty((ut, dt) => houses(ut, dt, 47, 28.9), input)
			);
		}
		const request = {
			jdUT: instant.jdUT1,
			deltaTSeconds: instant.deltaTSeconds,
			lat: 47,
			lon: 28.9,
			timeKnown: true,
			settings
		};
		const chart = await charts.build(request);
		assert.deepEqual(chart, buildUnifiedChart(request));
		assert.deepEqual(chart.cusps, own(instant.jdUT1, instant.deltaTSeconds, 47, 28.9).cusps);
	}
});

test('the instant and the Delta T model agree at the limits of the house table', () => {
	const first = calendarToJD('gregorian', 1800, 2, 1);
	assert.equal(first, 2378527.5);
	const { deltaTSeconds } = historicalDeltaT(first);
	assert.ok(historicalHousesUT(first, deltaTSeconds, 47, 28.9).cusps.every(Number.isFinite));
	const last = calendarToJD('gregorian', 1899, 12, 31, 86399);
	// Delta T was negative at the end of 1899, so TT stays inside the table.
	assert.ok(historicalDeltaT(last).deltaTSeconds < 0);
	assert.ok(historicalHousesUT(last, historicalDeltaT(last).deltaTSeconds, 47, 28.9).cusps.every(Number.isFinite));
});
