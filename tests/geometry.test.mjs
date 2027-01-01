// SPDX-License-Identifier: GPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as s from '../index.mjs';
const fixture = (name) => JSON.parse(readFileSync('tests/fixtures/' + name + '.json'));
const close = (x, y, eps) => assert(Math.abs(x - y) < eps, x + ' vs ' + y);
test('Gauquelin semi-arcs, no-rise cases and two Horizons methods', () => {
	for (const [h, value] of [
		[-90, 1],
		[0, 10],
		[90, 19],
		[180, 28],
		[270, 1]
	])
		close(s.semiArcSector(h, 0, 0), value, 1e-10);
	assert.equal(s.semiArcSector(40, 50, 82), null);
	assert.equal(s.semiArcSector(0, 0, 90), null);
	for (const [t, id, lat, lon, method, ref] of fixture('sectors'))
		close(s.gauquelinUT(t, id, { lat, lon }, method), ref, 1e-5);
	assert.throws(() => s.gauquelinUT(2451545, 2, { lat: 0, lon: 0 }, 2), RangeError);
	assert.ok(s.gauquelinUT(2451545, 'Sirius', { lat: 37, lon: 0 }) >= 1);
});
test('Carter and Pullen cusp partitions agree with ERFA and polynomial roots', () => {
	for (const [t, lat, lon, ...expected] of fixture('partitions')) {
		for (const [i, name] of ['carter', 'pullen-sd', 'pullen-sr'].entries()) {
			const h = s.housesUT(t, lat, lon, name);
			assert.equal(h.systemUsed, name);
			h.cusps.forEach((v, j) => close(v, expected[i][j], 1e-9));
			const sid = s.housesUT(t, lat, lon, name, 'lahiri');
			sid.cusps.forEach((v, j) => close(v, (h.cusps[j] + 360 - s.ayanamshaTT(s.julianTT(t))) % 360, 1e-9));
		}
	}
});
test('apparent stellar sidereal origins at three epochs', () => {
	for (const t of [2415021, 2451545, 2488434])
		for (const [mode, key, lon] of [
			['true-chitra', 'Spica', 180],
			['true-revati', 'Revati', 359 + 50 / 60],
			['true-pushya', 'Asellus Australis', 106],
			['true-aldebaran', 'Aldebaran', 45]
		]) {
			close((s.fixedStarTT(t, key).lon + 360 - s.ayanamshaTT(t, mode)) % 360, lon, 1e-9);
		}
});
test('heliocentric elements from independent JPL vectors and Kepler identities', () => {
	for (const [t, id, a, e, i] of fixture('elements')) {
		const p = s.orbitalElementsTT(t, id);
		close(p.a, a, 0.0031);
		close(p.e, e, 0.00006);
		close(p.inclination, i, 5 / 3600);
		close((p.perihelion + p.aphelion) / 2, p.a, 1e-12);
		const E =
			2 *
			Math.atan2(
				Math.sqrt(1 - p.e) * Math.sin((p.trueAnomaly * Math.PI) / 360),
				Math.sqrt(1 + p.e) * Math.cos((p.trueAnomaly * Math.PI) / 360)
			);
		close(((E - p.e * Math.sin(E)) * 180) / Math.PI, p.meanAnomaly, 1e-8);
		assert(p.period > 80);
	}
	assert.throws(() => s.orbitalElementsTT(2451545, 1), RangeError);
});
test('visual magnitudes against Horizons V estimates', () => {
	const errors = fixture('magnitudes')
		.map(([t, id, m]) => Math.abs(s.magnitudeTT(t, id) - m))
		.sort((a, b) => a - b);
	assert(errors[Math.floor(errors.length / 2)] < 0.0005 && errors.at(-1) < 0.13);
	assert.throws(() => s.magnitudeTT(2451545, 1), RangeError);
});
test('local solar contacts include annular, partial and total plus a miss', () => {
	const kinds = new Set();
	for (const [seed, lat, lon, ref] of fixture('local-solar')) {
		const event = s.localEclipseUT(seed, { lat, lon });
		kinds.add(event.kind);
		const all = [event.c1, event.c2, event.c3, event.c4].filter(Boolean);
		assert.equal(all.length, ref.length);
		all.forEach((p, i) => close(p.jdUT, ref[i], 0.06 / 86400));
		assert(event.c1.jdUT < event.peak.jdUT && event.c4.jdUT > event.peak.jdUT);
	}
	assert.deepEqual([...kinds].sort(), ['annular', 'partial', 'total']);
	assert.equal(s.localEclipseUT(2460409.25, { lat: -45, lon: 120 }), null);
	assert.throws(() => s.localEclipseUT(2460409.25, { lat: 95, lon: 0 }), RangeError);
});
test('local disappearance and reappearance of Spica and twilight criteria', () => {
	const site = { lat: 30, lon: -120 };
	const p = s.localStarOccultationUT(2460505.5, site, 'Spica');
	assert(p.disappearance.jdUT < p.closest.jdUT && p.closest.jdUT < p.reappearance.jdUT);
	assert(p.closest.aboveHorizon);
	close(p.disappearance.outer, 0, 1e-7);
	close(p.reappearance.outer, 0, 1e-7);
	const egypt = { lat: 30, lon: 31.2 };
	for (const event of ['dawn', 'dusk']) {
		const t = s.heliacalUT(2460310.5, 'Sirius', egypt, event);
		const sun = s.positionTT(s.julianTT(t.jdUT), 0, true);
		const alt = s.toHorizon(sun.ra, sun.dec, s.siderealTimeUT(t.jdUT, egypt.lon), egypt.lat)[1];
		close(alt, -10, 0.00001);
		assert(t.altitude >= 3);
	}
	assert.throws(() => s.heliacalUT(2460310.5, 'Sirius', egypt, 'noon'), RangeError);
});
test('fixed elements between daily center samples and moving frame boundaries', () => {
	for (const [t, id, a, e, i] of [...fixture('elements'), ...fixture('offgrid')]) {
		const p = s.orbitalElementsTT(t, id);
		close(p.a, a, 2e-5);
		close(p.e, e, 5e-7);
		close(p.inclination, i, 0.07 / 3600);
	}
	for (const id of [2, 3, 4, 5, 6, 7, 8, 9, 14]) {
		for (const t of [2415020.5, 2488434.5]) {
			const p = s.heliocentricTT(t, id);
			assert([...p.position, ...p.velocity].every(Number.isFinite));
		}
		for (const t of [2415019.5 + 96 * 333, 2451545.123]) {
			const a = s.heliocentricTT(t - 0.001, id),
				b = s.heliocentricTT(t + 0.001, id);
			s.heliocentricTT(t, id).velocity.forEach((v, k) => close(v, (b.position[k] - a.position[k]) / 0.002, 1e-7));
		}
	}
});
test('solar limb contacts against direct Horizons brackets', () => {
	for (const [seed, lat, lon, expected] of fixture('direct-solar')) {
		const e = s.localEclipseUT(seed, { lat, lon });
		const contacts = [e.c1, e.c2, e.c3, e.c4].filter(Boolean);
		assert.equal(contacts.length, expected.length);
		contacts.forEach(({ jdUT }, i) => close(jdUT, expected[i], 0.0002 / 86400));
	}
});
