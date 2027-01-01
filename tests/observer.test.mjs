import { test } from 'node:test';
import assert from 'node:assert/strict';
import { skyFrame, horizontalPosition, horizonEvents } from '../index.mjs';
import reference from './fixtures/observer.json' with { type: 'json' };
const d = Math.PI / 180;
const london = { lat: 51.5, lon: 0 },
	start = 2451544.5;
const solar = (a = start, b = start + 1, options) => horizonEvents(a, b, 0, london, options);
test('JPL Horizons airless directions across ten bodies', () => {
	assert.deepEqual(
		reference.map((row) => row.id),
		[0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
	);
	for (const row of reference) {
		assert.equal(row.samples.length, 13);
		for (const [jd, az, alt] of row.samples) {
			const p = horizontalPosition(jd, row.id, row);
			assert.ok(p.azimuth !== null && p.distance > 0 && p.semidiameter > 0);
			const delta =
				(2 *
					Math.asin(
						Math.hypot(
							Math.sin(((p.altitude - alt) * d) / 2),
							Math.sqrt(Math.cos(alt * d) * Math.cos(p.altitude * d)) *
								Math.sin(((p.azimuth - az) * d) / 2)
						)
					) *
					3600) /
				d;
			assert.ok(delta < 1, `body ${row.id}, JD ${jd}, error ${delta} arcsec`);
		}
	}
});
test('Greenwich winter day, including all three twilights', () => {
	const day = solar();
	assert.deepEqual(
		day.map((e) => e.type),
		[
			'lowerTransit',
			'astronomicalDawn',
			'nauticalDawn',
			'civilDawn',
			'rise',
			'transit',
			'set',
			'civilDusk',
			'nauticalDusk',
			'astronomicalDusk'
		]
	);
	assert.deepEqual(
		day.map((e) => Math.round((e.jd - start) * 1440)),
		[3, 362, 403, 446, 486, 723, 961, 1001, 1044, 1085]
	);
	for (const [i, alt] of [
		[1, -18],
		[2, -12],
		[3, -6],
		[7, -6],
		[8, -12],
		[9, -18]
	])
		assert.ok(Math.abs(day[i].altitude - alt) < 1e-6);
	for (const i of [0, 5])
		assert.ok(Math.abs(Math.abs(horizontalPosition(day[i].jd, 0, london).hourAngle) - (i ? 0 : 180)) < 1e-6);
	const split = day[4].jd;
	assert.deepEqual([...solar(start, split), ...solar(split, start + 1)], day);
	assert.ok(Math.abs(skyFrame(2451545).sidereal - 280.457057) < 1e-6);
});
test('no invented crossings during polar day and night', () => {
	for (const jd of [2460482.5, 2451544.5]) {
		const events = horizonEvents(jd, jd + 1, 0, { lat: 85, lon: 0 });
		assert.deepEqual(events.map((e) => e.type).sort(), ['lowerTransit', 'transit']);
	}
});
test('a short arc between samples and near the search boundary', () => {
	const { jd, altitude } = solar()[5];
	const opts = { horizon: altitude - 0.001, limb: 'center', refraction: 0, twilight: false };
	const arc = solar(jd - 0.002, jd + 0.006, opts);
	assert.deepEqual(
		arc.map((e) => e.type),
		['rise', 'transit', 'set']
	);
	assert.ok((arc[2].jd - arc[0].jd) * 1440 < 5);
});
test('Moon center at a raised horizon crosses in the correct direction', () => {
	const events = horizonEvents(start, start + 2, 1, london, { horizon: 2, limb: 'center', refraction: 0 });
	for (const type of ['rise', 'set']) {
		const event = events.find((e) => e.type === type);
		assert.ok(Math.abs(event.altitude - 2) < 1e-6);
		const before = horizontalPosition(event.jd - 1 / 86400, 1, london).altitude;
		assert.equal(before < 2, type === 'rise');
	}
});
test('invalid dates, sites, targets and options fail explicitly', () => {
	for (const args of [
		[start, -1, london],
		[start, 10, london],
		[start, 0, { lat: 91, lon: 0 }],
		[start, 0, { lat: 0, lon: 181 }],
		[start, 0, { ...london, height: Infinity }],
		[NaN, 1, london],
		[0, 0, london]
	])
		assert.throws(() => horizontalPosition(...args), RangeError);
	for (const opt of [{ limb: 'bad' }, { refraction: -1 }, { horizon: 91 }, { twilight: true }])
		assert.throws(() => horizonEvents(start, start + 1, 1, london, opt), RangeError);
	for (const span of [0, -1, 33]) assert.throws(() => solar(start, start + span), RangeError);
});
