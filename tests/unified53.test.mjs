// SPDX-License-Identifier: GPL-3.0-only
// Unified charts from 1600 to January 1800, and across every boundary between periods.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
	buildUnifiedChart,
	chartCoverage,
	chartPeriod,
	convertCalendar,
	earlyHousesUT,
	earlyLongitudeTT,
	earlyNodeTT,
	extendedNodeTT,
	historicalDeltaT,
	historicalInstant,
	historicalLongitudeTT,
	houseUncertainty,
	preciseLongitudeTT
} from '../index.mjs';
import * as portable from '../unified.mjs';
import * as standalone from '../data/standalone.mjs';

const begin = 2305447.5;
const seams = { 1800: 2378527.5, 1900: 2415020.5, 2101: 2488434.5 };
const last = 2524228.5;
const second = 1 / 86400;
const settings = { zodiac: 'tropical', houseSystem: 'placidus', node: 'true' };
const site = { lat: 48.85, lon: 2.35, timeKnown: true };
const isStandard = (jd) => jd >= seams[1900] && jd < seams[2101];
const input = (jdUT, deltaTSeconds = 18, more = {}) => ({
	jdUT,
	...site,
	settings,
	...(isStandard(jdUT) ? {} : { deltaTSeconds }),
	...more
});
const signed = (x) => ((((x + 180) % 360) + 360) % 360) - 180;
const point = (chart, id) => chart.points.find((p) => p.id === id);
const missing = ['lilith', 'chiron', 'ceres', 'pallas', 'juno', 'vesta'];
const files = ['early-longitude53.bin', 'early-windows53.bin', 'early-nodes53.bin'];
const planets = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];

function tracked() {
	const calls = [];
	const charts = portable.createUnifiedChart({
		load: async (file) => {
			calls.push(file);
			return new Uint8Array(readFileSync(new URL('../data/' + file, import.meta.url)));
		},
		standard: async () => {
			calls.push('standard');
			return standalone;
		}
	});
	return { charts, take: () => calls.splice(0).sort() };
}

test('the coverage list is contiguous, frozen and agrees with the charts', () => {
	assert.equal(portable.chartCoverage, chartCoverage);
	assert.deepEqual(chartCoverage.map((c) => c.period), ['early', 'historical', 'standard', 'future']);
	assert.equal(chartCoverage[0].start, begin);
	assert.equal(chartCoverage[3].end, last);
	chartCoverage.forEach((c, i) => {
		if (i) assert.equal(c.start, chartCoverage[i - 1].end);
		assert.ok(Object.isFrozen(c) && Object.isFrozen(c.unavailable) && Object.isFrozen(c.zodiacs));
		assert.equal(chartPeriod(c.start), c.period);
		assert.equal(chartPeriod(c.end - 1e-6), c.period);
		const jd = (c.start + c.end) / 2;
		const chart = buildUnifiedChart(input(jd));
		assert.deepEqual(chart.unavailable, [...c.unavailable]);
		for (const id of c.unavailable) assert.equal(point(chart, id), undefined, id);
		const { deltaTSeconds: _, ...bare } = input(jd);
		const wrong = c.needsDeltaT ? bare : { ...bare, deltaTSeconds: 60 };
		assert.throws(() => buildUnifiedChart(wrong), {
			code: c.needsDeltaT ? 'DELTA_T_REQUIRED' : 'DELTA_T_NOT_ALLOWED'
		});
		const sidereal = { ...input(jd), settings: { ...settings, zodiac: 'sidereal-lahiri' } };
		if (c.zodiacs.includes('sidereal-lahiri')) assert.ok(buildUnifiedChart(sidereal).points.length);
		else assert.throws(() => buildUnifiedChart(sidereal), { code: 'UNSUPPORTED_SETTING' });
	});
	assert.ok(Object.isFrozen(chartCoverage));
});

test('early charts combine the early bodies, nodes, houses and aspects', () => {
	for (const jd of [begin, 2320000.3, 2342032.25, seams[1800] - 1])
		for (const node of ['true', 'mean'])
			for (const houseSystem of ['placidus', 'whole-sign', 'apc']) {
				const chart = buildUnifiedChart(input(jd, 30, { settings: { ...settings, node, houseSystem } }));
				assert.equal(chart.period, 'early');
				assert.equal(chart.jdTT, jd + 30 * second);
				planets.forEach((id, i) => {
					const p = point(chart, id);
					const { lon, speed } = earlyLongitudeTT(chart.jdTT, i);
					assert.deepEqual([p.lon, p.speed, p.retrograde], [lon, speed, speed < 0], id);
					assert.ok(p.house >= 1 && p.house <= 12);
				});
				assert.equal(point(chart, 'node').lon, earlyNodeTT(chart.jdTT, node).lon);
				const houses = earlyHousesUT(jd, 30, site.lat, site.lon, houseSystem);
				assert.deepEqual(chart.cusps, houses.cusps);
				assert.equal(point(chart, 'asc').lon, houses.asc);
				assert.ok(chart.aspects.length > 0);
			}
});

test('missing points stay out of every part of an early chart, also when asked for', () => {
	const advanced = { asteroids: ['ceres', 'pallas', 'juno', 'vesta'], disabled: [], orbs: {} };
	const chart = buildUnifiedChart(input(2342032.25, 9, { settings: { ...settings, advanced } }));
	assert.deepEqual(chart.unavailable, missing);
	assert.deepEqual(
		chart.points.map((p) => p.id),
		[...planets, 'node', 'fortune', 'vertex', 'asc', 'mc']
	);
	const used = [
		...chart.aspects.flatMap(({ a, b }) => [a, b]),
		...Object.values(chart.elements).flat(),
		...Object.values(chart.modes).flat()
	];
	for (const id of missing) assert.ok(!used.includes(id), id);
	// A caller may change its chart without changing the shared list.
	chart.unavailable.push('sun');
	assert.deepEqual(buildUnifiedChart(input(2342032.25)).unavailable, missing);
});

test('calendar dates of 1600 to 1800 give charts through the Phase 52 functions', () => {
	// England used the Julian calendar until 1752. Newton was born on 25 December 1642 there.
	const julian = { year: 1642, month: 12, day: 25 };
	const gregorian = convertCalendar(julian, 'julian', 'gregorian');
	assert.deepEqual(gregorian, { year: 1643, month: 1, day: 4 });
	const t = historicalInstant('julian', 1642, 12, 25, 6000);
	assert.deepEqual(historicalInstant('gregorian', 1643, 1, 4, 6000), t);
	const chart = buildUnifiedChart(input(t.jdUT1, t.deltaTSeconds));
	assert.ok(Math.abs(chart.jdTT - t.jdTT) < 1e-9);
	assert.equal(point(chart, 'sun').sign, 9);

	// The estimate covers every month of the period, from the first instant on.
	for (let year = 1600; year <= 1800; year++)
		for (let month = 1; month <= (year === 1800 ? 1 : 12); month++) {
			const x = historicalInstant('gregorian', year, month, 1, 0);
			assert.equal(buildUnifiedChart(input(x.jdUT1, x.deltaTSeconds, { timeKnown: false })).period, 'early');
		}
	// 1700-02-29 exists only in the Julian calendar.
	assert.equal(historicalInstant('julian', 1700, 2, 29, 0).jdUT1, 2342041.5);
	assert.throws(() => historicalInstant('gregorian', 1700, 2, 29, 0), RangeError);
});

test('house ranges of an early date contain the charts at every sampled time', () => {
	const t = historicalInstant('julian', 1685, 3, 21, 20000);
	for (const known of ['UT1', 'TT']) {
		const range = houseUncertainty((ut, dt) => earlyHousesUT(ut, dt, 50.98, 10.32), {
			jdUT1: t.jdUT1,
			deltaTSeconds: t.deltaTSeconds,
			deltaTUncertaintySeconds: t.uncertaintySeconds,
			clockUncertaintySeconds: 600,
			known
		});
		const shift = 600 + (known === 'TT' ? t.uncertaintySeconds : 0);
		for (const part of [-1, -0.4, 0.7, 1]) {
			const error = known === 'TT' ? -part * t.uncertaintySeconds : 0;
			const chart = buildUnifiedChart({
				...input(t.jdUT1 + part * shift * second, t.deltaTSeconds + error),
				lat: 50.98,
				lon: 10.32
			});
			chart.cusps.forEach((cusp, i) => {
				const d = signed(cusp - range.nominal.cusps[i]);
				assert.ok(d <= range.cusps[i].plus + 1e-3 && d >= -range.cusps[i].minus - 1e-3, `${known} ${i} ${d}`);
			});
		}
	}
});

/** Arcseconds between two charts after moving the first at its own speed. */
function steps(a, b) {
	return Object.fromEntries(
		a.points
			.filter((p) => point(b, p.id))
			.map((p) => [p.id, signed(point(b, p.id).lon - p.lon - p.speed * (b.jdTT - a.jdTT)) * 3600])
	);
}
test('charts are continuous across 1800, 1900 and 2101', () => {
	// The steps at 1900 and 2101 come from tables of earlier phases. The node has the largest one.
	const limits = { 1800: 0.001, 1900: 0.05, 2101: 0.15 };
	for (const [year, seam] of Object.entries(seams)) {
		const clock =
			year === '1800'
				? historicalDeltaT(seam).deltaTSeconds
				: buildUnifiedChart(input(year === '1900' ? seam : seam - 1e-6)).deltaTSeconds;
		const a = buildUnifiedChart(input(seam - second / 20, clock));
		const b = buildUnifiedChart(input(seam + second / 20, clock));
		assert.notEqual(a.period, b.period);
		const all = steps(a, b);
		for (const id of [...planets, 'node']) assert.ok(Math.abs(all[id]) < limits[year], `${year} ${id} ${all[id]}`);
		for (const id of ['asc', 'mc', 'vertex', 'fortune']) assert.ok(Math.abs(all[id]) < 1, `${year} ${id} ${all[id]}`);
		for (const p of a.points.filter((q) => planets.includes(q.id)))
			assert.ok(Math.abs(p.speed - point(b, p.id).speed) * 3600 < 0.1, `${year} ${p.id} speed`);
	}
});

test('a chart whose UT and TT fall on different sides of 1800-02-01 uses the true TT', () => {
	// A real date: 23:59:50 UT1 on the last day, with the estimated Delta T of 13.7 s.
	const t = historicalInstant('gregorian', 1800, 1, 31, 86390);
	assert.ok(t.jdUT1 < seams[1800] && t.jdTT > seams[1800]);
	const check = (jdUT, deltaTSeconds, period, longitude, node) => {
		const chart = buildUnifiedChart(input(jdUT, deltaTSeconds));
		assert.equal(chart.period, period);
		assert.equal(chart.jdTT, jdUT + deltaTSeconds * second);
		// The tables on the TT side, which the chart itself does not read, give the reference.
		planets.forEach((id, i) => {
			const gap = signed(point(chart, id).lon - longitude(chart.jdTT, i).lon) * 3600;
			assert.ok(Math.abs(gap) < 0.002, `${id} ${gap}`);
		});
		assert.ok(Math.abs(signed(point(chart, 'node').lon - node(chart.jdTT).lon)) * 3600 < 0.002);
	};
	const later = (jd, id) => (id < 2 ? historicalLongitudeTT : preciseLongitudeTT)(jd, id);
	check(t.jdUT1, t.deltaTSeconds, 'early', later, extendedNodeTT);
	check(seams[1800] - second, 59, 'early', later, extendedNodeTT);
	check(seams[1800] + second, -50, 'historical', earlyLongitudeTT, earlyNodeTT);
});

test('no UT date near a boundary is lost, and houses follow UT alone', () => {
	for (const seam of Object.values(seams))
		for (const deltaTSeconds of [-59, -2, 0, 18, 59])
			for (let s = -90; s <= 90; s += 7.3) {
				const jd = seam + s * second;
				const chart = buildUnifiedChart(input(jd, deltaTSeconds));
				if (isStandard(jd)) continue;
				assert.equal(chart.jdTT, jd + deltaTSeconds * second);
				const asc = point(chart, 'asc');
				assert.ok(asc.speed > 150 && asc.speed < 1500, String(asc.speed));
				// The same UT with another Delta T changes only the slow precession and nutation.
				const other = buildUnifiedChart(input(jd, 0));
				chart.cusps.forEach((c, i) => assert.ok(Math.abs(signed(c - other.cusps[i])) * 3600 < 0.01));
			}
	const reject = (jd, dt) => assert.throws(() => buildUnifiedChart(input(jd, dt)), { code: 'UNSUPPORTED_TT' });
	reject(seams[1800] - second, 62);
	reject(seams[1800], -61);
	// The outer limits have no neighbour.
	reject(begin, -0.1);
	reject(last - second, 2);
	assert.throws(() => buildUnifiedChart(input(begin - 1e-6)), { code: 'UNSUPPORTED_DATE' });
});

test('the portable engine loads only the early files, once, and equals Node', async () => {
	const { charts, take } = tracked();
	const unknown = input(2342032.25, 9, { timeKnown: false });
	assert.deepEqual(charts.files(unknown).sort(), [...files].sort());
	assert.deepEqual(take(), []);
	assert.deepEqual(await charts.build(unknown), buildUnifiedChart(unknown));
	assert.deepEqual(take(), [...files].sort());
	const known = input(2342032.25, 9);
	assert.deepEqual(charts.files(known).sort(), [...files, 'early-rotation53.bin'].sort());
	assert.deepEqual(await charts.build(known), buildUnifiedChart(known));
	assert.deepEqual(take(), ['early-rotation53.bin']);
	// A chart across the boundary needs no file of the next period.
	for (const jd of [begin, seams[1800] - second]) {
		const request = input(jd, 18);
		assert.deepEqual(await charts.build(request), buildUnifiedChart(request));
	}
	assert.deepEqual(take(), []);
	await charts.build(input(seams[1800]));
	const next = take();
	assert.ok(next.includes('windows30.bin') && !next.some((f) => f.startsWith('early') || f === 'standard'));
});
