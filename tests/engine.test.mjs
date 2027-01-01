import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
	buildChart,
	buildVedicChart,
	positionTT,
	julianTT,
	findStations,
	heliocentricTT,
	illumination
} from '../index.mjs';
import { createNatal } from '../scripts/ephemeris-lab/natal/engine.mjs';

const meta = JSON.parse(readFileSync('data/natal.json'));
const bytes = readFileSync('data/natal.bin');
const input = { jdUT: 2451545, lat: 37, lon: -33 };
const settings = { houseSystem: 'placidus', node: 'true', zodiac: 'tropical' };

test('held-out JPL longitudes stay within 0.07 arcseconds at matched TT', () => {
	const model = createNatal(meta, bytes);
	const rows = JSON.parse(readFileSync('tests/fixtures/natal-test.json'));
	const names = meta.names.filter((name) => name !== 'true-node');
	assert.equal(rows.length, 493);
	assert.equal(names.length, 15);
	for (const { jd, longitudes } of rows) {
		assert.equal(longitudes.length, names.length);
		for (const [i, name] of names.entries()) {
			const lon = model.bodyTT(jd, name).lon;
			assert.ok(Math.abs(((lon - longitudes[i] + 540) % 360) - 180) * 3600 < 0.07, name);
		}
	}
});

test('advanced, unknown-time, polar and Vedic charts', () => {
	const advanced = { asteroids: ['ceres', 'pallas', 'juno', 'vesta'], disabled: [], orbs: {} };
	const full = buildChart({ ...input, timeKnown: true, settings: { ...settings, advanced } });
	assert.equal(full.points.length, 21);
	assert.equal(full.cusps.length, 12);
	assert.ok(full.aspects.length);
	const unknown = buildChart({ ...input, timeKnown: false, settings });
	assert.equal(unknown.cusps, null);
	assert.equal(unknown.points.length, 13);
	for (const houseSystem of ['campanus', 'regiomontanus']) {
		const chart = buildChart({
			...input,
			lat: 75,
			lon: 0,
			timeKnown: true,
			settings: { ...settings, houseSystem }
		});
		const norm = (x) => (x + 360) % 360;
		assert.ok(norm(chart.cusps[3] - chart.cusps[0]) > 180);
		for (const p of chart.points) {
			const start = chart.cusps[p.house - 1];
			assert.ok(norm(start - p.lon) < norm(start - chart.cusps[p.house % 12]));
		}
	}
	assert.equal(buildVedicChart({ ...input, node: 'true', day: null }).grahas.length, 9);
});

test('Mercury station brackets and direction in 2000', () => {
	const events = findStations(positionTT, 2, 2451545, 2451910);
	assert.equal(events.length, 6);
	for (const { jd, retrograde } of events) {
		assert.equal(positionTT(jd - 0.001, 2).retrograde, !retrograde);
		assert.equal(positionTT(jd + 0.001, 2).retrograde, retrograde);
	}
});

test('state vectors, illumination and input boundaries', () => {
	const sun = positionTT(2451545, 0, true);
	assert.ok(Math.abs(sun.ra - 281.27755) < 0.0001);
	const fraction = illumination(sun, positionTT(2451545, 1));
	assert.ok(fraction > 0 && fraction < 1);
	const earth = heliocentricTT(2451545, 14);
	assert.ok(Math.abs(Math.hypot(...earth.position) - 0.9833) < 0.001);
	assert.ok(earth.velocity.every(Number.isFinite));
	assert.throws(() => createNatal(meta, bytes.subarray(1)), RangeError);
	assert.throws(() => julianTT(meta.end), RangeError);
	assert.throws(() => julianTT(meta.start - 1), RangeError);
	assert.throws(() => buildChart({ ...input, lat: 90, timeKnown: true, settings }), RangeError);
	for (const jdUT of [meta.start, meta.end - 1 / 86400]) {
		assert.equal(buildChart({ ...input, jdUT, timeKnown: true, settings }).cusps.length, 12);
	}
});
