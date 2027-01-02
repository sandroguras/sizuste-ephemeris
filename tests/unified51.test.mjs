// SPDX-License-Identifier: GPL-3.0-only
// One chart call for 1800-02-01 to 2199-01-01, in Node and through the portable async engine.
// Dates before 1800-02-01 are in unified53.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import {
	buildChart,
	buildUnifiedChart,
	chartPeriod,
	extendedChartUT,
	extendedChartWithAspectsUT,
	extendedNodeTT,
	futureHousesUT,
	julianTT,
	skyFrame,
	UnifiedChartError
} from '../index.mjs';
import * as portable from '../unified.mjs';
import { assembleChart } from '../unified-assembly.mjs';
import * as standalone from '../data/standalone.mjs';

const begin = 2305447.5,
	first = 2378527.5,
	start = 2415020.5,
	end = 2488434.5,
	last = 2524228.5;
const minute = 1 / 1440;
const settings = { zodiac: 'tropical', houseSystem: 'placidus', node: 'true' };
const site = { lat: 41.7, lon: 44.8, timeKnown: true };
const input = (jdUT, more = {}) => ({
	jdUT,
	...site,
	...(jdUT >= start && jdUT < end ? {} : { deltaTSeconds: 20 }),
	settings,
	...more
});
const withSettings = (jdUT, more) => input(jdUT, { settings: { ...settings, ...more } });
const code = (value) => (error) => {
	assert.ok(error instanceof RangeError && error instanceof UnifiedChartError, String(error));
	assert.equal(error.name, 'UnifiedChartError');
	assert.equal(error.code, value, error.message);
	return true;
};
const difference = (a, b) => ((((a - b) % 360) + 540) % 360) - 180;

/** A loader over the local tables that records every request. */
function tracked() {
	const calls = [];
	let engines = 0;
	const charts = portable.createUnifiedChart({
		load: async (file) => {
			calls.push(file);
			return new Uint8Array(readFileSync(new URL('../data/' + file, import.meta.url)));
		},
		standard: async () => {
			engines++;
			return standalone;
		}
	});
	return { charts, calls, engines: () => engines };
}
const files = {
	past: ['history28.bin', 'past-daily29.bin', 'windows30.bin', 'past-minor30.bin', 'past-nodes31.bin'],
	future: ['future29.bin', 'future-daily29.bin', 'windows30.bin', 'future-minor30.bin', 'future-nodes31.bin']
};

test('periods are adjacent and half open', () => {
	const rows = [
		[begin, 'early'],
		[first - 1e-6, 'early'],
		[first, 'historical'],
		[start - 1e-6, 'historical'],
		[start, 'standard'],
		[end - 1e-6, 'standard'],
		[end, 'future'],
		[last - 1e-6, 'future']
	];
	for (const [jd, period] of rows) assert.equal(chartPeriod(jd), period, String(jd));
	for (const jd of [begin - 1e-6, last, 0, NaN, Infinity, undefined, '2451545'])
		assert.throws(() => chartPeriod(jd), code('UNSUPPORTED_DATE'));
	// A JavaScript timestamp is not a Julian day.
	assert.throws(() => chartPeriod(Date.UTC(1850, 0, 1)), code('UNSUPPORTED_DATE'));
});

test('standard dates give the existing chart unchanged', () => {
	for (const jd of [start, 2441317.5, 2451545, end - 1e-6])
		for (const more of [
			{},
			{ timeKnown: false },
			{ settings: { ...settings, zodiac: 'sidereal-lahiri', node: 'mean', houseSystem: 'whole-sign' } },
			{ settings: { ...settings, advanced: { asteroids: ['vesta'], disabled: ['square'], orbs: { trine: 2 } } } }
		]) {
			const request = input(jd, more);
			const { period, jdTT, deltaTSeconds, unavailable, ...chart } = buildUnifiedChart(request);
			assert.deepEqual(chart, buildChart(request));
			assert.equal(period, 'standard');
			assert.equal(jdTT, julianTT(jd));
			assert.ok(Math.abs(deltaTSeconds - (skyFrame(jd).tt - jd) * 86400) < 1e-9);
			assert.deepEqual(unavailable, []);
		}
});

test('extended dates agree with the range-specific chart', () => {
	const names = (id) => (id === 'node' ? 'north-node' : id);
	for (const [jd, period] of [
		[first + 1, 'historical'],
		[2400000.25, 'historical'],
		[end + 0.1, 'future'],
		[2510000.7, 'future']
	])
		for (const houseSystem of ['placidus', 'whole-sign', 'campanus', 'carter', 'apc'])
			for (const lat of [-35, 41.7, 75])
				for (const node of ['true', 'mean']) {
					const chart = buildUnifiedChart({
						...withSettings(jd, {
							houseSystem,
							node,
							advanced: { asteroids: ['ceres', 'pallas', 'juno', 'vesta'], disabled: [], orbs: {} }
						}),
						lat
					});
					const old = extendedChartWithAspectsUT(jd, 20, lat, site.lon, { system: houseSystem, node });
					assert.equal(chart.period, period);
					assert.equal(chart.jdTT, old.jdTT);
					assert.equal(chart.deltaTSeconds, 20);
					assert.deepEqual(chart.cusps, old.houses.cusps);
					assert.equal(chart.houseSystemUsed, old.houses.systemUsed);
					const bodies = chart.points.filter((p) => !['fortune', 'vertex', 'asc', 'mc'].includes(p.id));
					assert.equal(bodies.length, 16);
					for (const p of bodies) {
						const b = old.bodies.find((x) => x.name === names(p.id));
						assert.deepEqual([p.lon, p.speed, p.retrograde, p.house], [b.lon, b.speed, b.retrograde, b.house], p.id);
						assert.equal(p.sign, Math.floor(b.lon / 30));
					}
					const angle = (id) => chart.points.find((p) => p.id === id).lon;
					assert.deepEqual([angle('asc'), angle('mc'), angle('vertex')], [old.houses.asc, old.houses.mc, old.houses.vertex]);
				}
});

test('the extended assembly follows the standard chart rules', () => {
	// Feed standard positions to the extended assembly. Only Lilith may differ.
	const ids = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
	const advanced = { asteroids: ['juno', 'ceres'], disabled: ['sextile'], orbs: { square: 3 } };
	for (const jd of [2420000.3, 2451545, 2460000.8])
		for (const lat of [-50, 10, 60])
			for (const houseSystem of ['placidus', 'whole-sign', 'equal', 'aries'])
				for (const timeKnown of [true, false])
					for (const more of [{}, { advanced }]) {
						const request = { ...withSettings(jd, { houseSystem, ...more }), lat, timeKnown };
						const at = (name) => standalone.bodyPosition(jd, name, 'tropical');
						const actual = assembleChart(request, {
							planet: (id) => at(ids[id]),
							minor: (id) => at({ 1: 'ceres', 2: 'pallas', 3: 'juno', 4: 'vesta', 2060: 'chiron' }[id]),
							node: () => at('true-node'),
							houses: (offset) =>
								standalone.houseData(jd + offset, lat, request.lon, houseSystem, 'tropical'),
							angleStep: minute
						});
						const expected = buildChart(request);
						const keep = (list) => list.filter((id) => id !== 'lilith');
						const groups = (group) =>
							Object.fromEntries(Object.entries(group).map(([key, list]) => [key, keep(list)]));
						// buildChart normalizes every longitude again, which can change its last bit.
						const rounded = (chart) => ({
							...chart,
							points: chart.points.map((p) => ({ ...p, lon: +p.lon.toFixed(9), speed: +p.speed.toFixed(5) })),
							aspects: chart.aspects.map((x) => ({ ...x, orb: +x.orb.toFixed(9) }))
						});
						assert.deepEqual(rounded(actual), rounded({
							...expected,
							points: expected.points.filter((p) => p.id !== 'lilith'),
							aspects: expected.aspects.filter((x) => x.a !== 'lilith' && x.b !== 'lilith'),
							elements: groups(expected.elements),
							modes: groups(expected.modes)
						}));
					}
});

test('extended charts report Lilith as unavailable and follow unknown times', () => {
	for (const jd of [2400000, 2500000]) {
		const chart = buildUnifiedChart(input(jd, { timeKnown: false }));
		assert.deepEqual(chart.unavailable, ['lilith']);
		assert.equal(chart.points.length, 12);
		assert.ok(chart.points.every((p) => p.house === null));
		assert.equal(chart.cusps, null);
		assert.equal(chart.houseSystemUsed, null);
		assert.equal(chart.moonUncertain, true);
		assert.equal(buildUnifiedChart(input(jd)).points.length, 16);
	}
});

test('Sunshine systems need a solar declination and use it', () => {
	const request = withSettings(2500000, { houseSystem: 'sunshine' });
	for (const solarDeclination of [undefined, NaN, 91])
		assert.throws(() => buildUnifiedChart({ ...request, solarDeclination }), code('INVALID_INPUT'));
	assert.deepEqual(
		buildUnifiedChart({ ...request, solarDeclination: 12 }).cusps,
		futureHousesUT(2500000, 20, site.lat, site.lon, 'sunshine', 12).cusps
	);
});

test('longitudes join smoothly where the periods meet', () => {
	// The clocks differ by design, so use the built-in Delta T on both sides.
	for (const [jd, side] of [
		[start, -1],
		[end, 1]
	]) {
		const inside = side < 0 ? start : end - 1e-5;
		const outside = side < 0 ? start - 1e-5 : end;
		const standard = buildUnifiedChart(input(inside));
		const extended = buildUnifiedChart(input(outside, { deltaTSeconds: standard.deltaTSeconds }));
		for (const p of extended.points) {
			const q = standard.points.find((x) => x.id === p.id);
			const gap = difference(p.lon, q.lon) - q.speed * (extended.jdTT - standard.jdTT);
			const limit = ['fortune', 'vertex', 'asc', 'mc'].includes(p.id) ? 1e-3 : 5e-4;
			assert.ok(Math.abs(gap) < limit, `${jd} ${p.id} ${gap * 3600} arcsec`);
		}
	}
});

test('the first and last instants work, including angle speeds', () => {
	for (const jd of [first, last - minute / 2, last - 1e-6]) {
		const request = input(jd, { deltaTSeconds: 0 });
		const chart = buildUnifiedChart(request);
		const asc = chart.points.find((p) => p.id === 'asc');
		const near = buildUnifiedChart({ ...request, jdUT: jd + (jd === first ? 2 : -2) * minute });
		const other = near.points.find((p) => p.id === 'asc');
		assert.ok(asc.speed > 0 && Math.abs(asc.speed / other.speed - 1) < 0.02, String(jd));
	}
	// The historical period ends where the standard one starts.
	assert.ok(buildUnifiedChart(input(start - 1e-6, { deltaTSeconds: -2 })).points.length);
});

test('UT and TT must lie in the same extended period, or within a minute of it for unified charts', () => {
	for (const [jd, deltaTSeconds] of [
		[first, -1],
		[start - 1e-6, 20],
		[end, -1],
		[last - 1e-6, 20]
	])
		assert.throws(() => extendedChartUT(jd, deltaTSeconds, site.lat, site.lon), /Unsupported TT date/);
	// The unified chart joins adjacent periods for up to a minute, but never leaves its outer limits.
	for (const [jd, deltaTSeconds] of [
		[begin, -1],
		[first, -61],
		[first - 1e-6, 61],
		[start - 1e-6, 61],
		[end, -61],
		[last - 1e-6, 20]
	])
		assert.throws(() => buildUnifiedChart(input(jd, { deltaTSeconds })), code('UNSUPPORTED_TT'));
});

const invalid = [
	['UNSUPPORTED_DATE', input(begin - 1)],
	['UNSUPPORTED_DATE', input(last)],
	['UNSUPPORTED_DATE', input(NaN)],
	['DELTA_T_REQUIRED', input(2400000, { deltaTSeconds: undefined })],
	['DELTA_T_REQUIRED', input(2500000, { deltaTSeconds: undefined })],
	['DELTA_T_NOT_ALLOWED', input(2451545, { deltaTSeconds: 64 })],
	['INVALID_DELTA_T', input(2400000, { deltaTSeconds: NaN })],
	['INVALID_DELTA_T', input(2400000, { deltaTSeconds: '5' })],
	['INVALID_SITE', input(2400000, { lat: 90 })],
	['INVALID_SITE', input(2500000, { lon: 181 })],
	['INVALID_SITE', input(2451545, { lat: NaN })],
	['UNSUPPORTED_SETTING', withSettings(2400000, { zodiac: 'sidereal-lahiri' })],
	['UNSUPPORTED_SETTING', withSettings(2451545, { zodiac: 'draconic' })],
	['UNSUPPORTED_SETTING', withSettings(2500000, { houseSystem: 'gauquelin' })],
	['UNSUPPORTED_SETTING', withSettings(2451545, { houseSystem: 'carter' })],
	['UNSUPPORTED_SETTING', withSettings(2400000, { node: 'osculating' })],
	['INVALID_INPUT', input(2400000, { timeKnown: undefined })],
	['INVALID_INPUT', input(2400000, { settings: undefined })],
	['INVALID_INPUT', null]
];
test('invalid input has a stable code and loads nothing', async () => {
	const { charts, calls, engines } = tracked();
	for (const [expected, request] of invalid) {
		assert.throws(() => buildUnifiedChart(request), code(expected));
		assert.throws(() => charts.files(request), code(expected));
		await assert.rejects(charts.build(request), code(expected));
	}
	assert.deepEqual(calls, []);
	assert.equal(engines(), 0);
});

test('the portable engine gives the same charts as Node', async () => {
	const { charts } = tracked();
	for (const jd of [first, 2400000.25, start - 1e-3, start, 2451545, end - 1e-4, end, 2510000.7]) {
		for (const timeKnown of [true, false]) {
			const request = input(jd, { timeKnown });
			assert.deepEqual(await charts.build(request), buildUnifiedChart(request));
		}
	}
	// Solar conjunction windows blend with the daily tables of the matching period.
	const request = input(2379364.3813476562);
	assert.deepEqual(await charts.build(request), buildUnifiedChart(request));
});

test('each period loads only its own files, once', async () => {
	const { charts, calls, engines } = tracked();
	const take = () => calls.splice(0).sort();

	await charts.build(input(2451545));
	await charts.build(input(2451546));
	assert.deepEqual(take(), []);
	assert.equal(engines(), 1);

	const unknown = input(2400000, { timeKnown: false });
	assert.deepEqual([...charts.files(unknown)].sort(), [...files.past].sort());
	await charts.build(unknown);
	assert.deepEqual(take(), [...files.past].sort());
	assert.deepEqual([...charts.files(input(2400000))].sort(), [...files.past, 'orientation29.bin'].sort());
	await charts.build(input(2400000));
	assert.deepEqual(take(), ['orientation29.bin']);

	// Concurrent charts share their loads, and windows30.bin serves both periods.
	await Promise.all([charts.build(input(2500000)), charts.build(input(2500001)), charts.build(input(2400001))]);
	assert.deepEqual(take(), [...files.future, 'rotation30.bin'].filter((f) => f !== 'windows30.bin').sort());
	assert.deepEqual(charts.files(input(2451545)), []);
	assert.equal(engines(), 1);
});

test('extended charts never start the standard engine', async () => {
	const { charts, engines } = tracked();
	await charts.build(input(2400000));
	await charts.build(input(2500000));
	assert.equal(engines(), 0);
});

test('failed and corrupt loads pass through and can be retried', async () => {
	const failure = new Error('offline');
	let mode = 'fail';
	const counts = {};
	const charts = portable.createUnifiedChart({
		// Not async on purpose: a synchronous throw must also reject.
		load: (file) => {
			counts[file] = (counts[file] ?? 0) + 1;
			if (file === 'past-nodes31.bin' && mode === 'fail') throw failure;
			const bytes = new Uint8Array(readFileSync(new URL('../data/' + file, import.meta.url)));
			if (file === 'past-nodes31.bin' && mode === 'corrupt') bytes[0] ^= 1;
			return bytes;
		},
		standard: () => {
			if (mode !== 'work') throw failure;
			return standalone;
		}
	});
	await assert.rejects(charts.build(input(2400000)), (error) => error === failure);
	await assert.rejects(charts.build(input(2451545)), (error) => error === failure);
	mode = 'corrupt';
	await assert.rejects(charts.build(input(2400000)), { name: 'RangeError', message: /wrong signature/ });
	mode = 'work';
	assert.deepEqual(await charts.build(input(2400000)), buildUnifiedChart(input(2400000)));
	assert.ok((await charts.build(input(2451545))).points.length);
	// Only the failing file is requested again.
	assert.equal(counts['past-nodes31.bin'], 3);
	assert.equal(counts['history28.bin'], 1);
});

test('the chart uses the input as it was at the call', async () => {
	const { charts } = tracked();
	const advanced = { asteroids: ['ceres'], disabled: [], orbs: { square: 1 } };
	const request = withSettings(2400000, { advanced });
	const expected = buildUnifiedChart(structuredClone(request));
	const pending = charts.build(request);
	request.jdUT = 2451545;
	request.settings.node = 'mean';
	advanced.asteroids.push('vesta');
	advanced.orbs.square = 20;
	assert.deepEqual(await pending, expected);
});

test('the mean node differs from the true node and matches the node table', () => {
	const chart = buildUnifiedChart(withSettings(2500000, { node: 'mean' }));
	const { lon } = extendedNodeTT(chart.jdTT, 'mean');
	assert.equal(chart.points.find((p) => p.id === 'node').lon, lon);
	assert.notEqual(lon, extendedNodeTT(chart.jdTT, 'true').lon);
});

test('the portable entry point has no Node or package imports', () => {
	const seen = new Set();
	const visit = (url) => {
		if (seen.has(url.href)) return;
		seen.add(url.href);
		assert.ok(existsSync(url), url.href);
		const source = readFileSync(url, 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
		assert.doesNotMatch(source, /\b(process\.|require\(|Buffer\.)/, url.href);
		for (const [, spec] of source.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]/g)) {
			assert.match(spec, /^\.\.?\//, `${url.href} imports ${spec}`);
			visit(new URL(spec, url));
		}
	};
	visit(new URL('../unified.mjs', import.meta.url));
	const names = [...seen].map((href) => href.split('/').at(-1));
	assert.ok(names.includes('chart-core.mjs') && names.length > 5);
	// The caller supplies the standard engine, so extended charts do not pay for it.
	for (const name of ['index.mjs', 'packs.mjs', 'standalone.mjs']) assert.ok(!names.includes(name), name);
});
