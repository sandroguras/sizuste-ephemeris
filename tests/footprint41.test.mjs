import { test } from 'node:test';
import assert from 'node:assert/strict';
import { footprint41 } from '../footprint41.mjs';

// The checks use closed forms and the apparent separation of the two discs seen
// from the ground, not the cone construction of the implementation.
const rad = Math.PI / 180;
const au = 149597870.7;
const a = 6378.137;
const ratio = 1 - 1 / 298.257223563;
const lunar = 1737.4;
const distance = 0.00257;
const range = distance * au;
const star = (ra, dec) => ({ ra, dec, distance: 1e15 });
const moonAt = (ra, dec) => ({ ra, dec, distance });
// Direction that displaces the Moon sideways by a length in kilometres.
const shift = (km) => Math.asin(km / range) / rad;
const close = (x, y, tolerance = 1e-8) => assert.ok(Math.abs(x - y) < tolerance, `${x} against ${y}`);

function vector(p, gast) {
	const r = p.distance * au;
	const h = (p.ra - gast) * rad;
	const d = p.dec * rad;
	return [r * Math.cos(d) * Math.cos(h), r * Math.cos(d) * Math.sin(h), r * Math.sin(d)];
}
function site({ lat, lon }) {
	const c = Math.cos(lat * rad);
	const s = Math.sin(lat * rad);
	const n = a / Math.hypot(c, ratio * s);
	return [n * c * Math.cos(lon * rad), n * c * Math.sin(lon * rad), n * ratio * ratio * s];
}
const dot = (u, v) => u.reduce((sum, x, i) => sum + x * v[i], 0);
// Separation of the disc edges seen from a site, in radians. Negative means overlap.
function opening(point, moon, target, radius, gast) {
	const p = site(point);
	const m = vector(moon, gast).map((x, i) => x - p[i]);
	const t = vector(target, gast).map((x, i) => x - p[i]);
	const cross = [m[1] * t[2] - m[2] * t[1], m[2] * t[0] - m[0] * t[2], m[0] * t[1] - m[1] * t[0]];
	const separation = Math.atan2(Math.hypot(...cross), dot(m, t));
	return separation - Math.asin(lunar / Math.hypot(...m)) - Math.asin(radius / Math.hypot(...t));
}

test('an axis through the geocentre lands under the Moon at the geodetic latitude', () => {
	const f = footprint41(moonAt(40, 20), star(40, 20), 0, 10);
	close(f.center.lat, Math.atan(Math.tan(20 * rad) / ratio ** 2) / rad);
	close(f.center.lon, 30);
	assert.deepEqual(f.closest, f.center);
	assert.equal(f.boundary.length, 72);
	const turned = footprint41(moonAt(40, 20), star(40, 20), 0, 370);
	close(turned.center.lon, 30);
});

test('the boundary is the locus of external contact on the near side', () => {
	const gast = 123;
	const moon = moonAt(40, 20);
	for (const [target, radius] of [
		[star(40.3, 20.1), 0],
		[{ ra: 40.3, dec: 20.1, distance: 5 }, 69911],
		[{ ra: 40.3, dec: 20.1, distance: 0.3 }, 6051.8]
	]) {
		const f = footprint41(moon, target, radius, gast, 48);
		assert.equal(f.boundary.length, 48);
		for (const p of f.boundary) {
			assert.ok(p);
			close(opening(p, moon, target, radius, gast), 0, 1e-11);
			assert.ok(dot(site(p), vector(moon, gast)) > 0);
		}
		assert.ok(opening(f.center, moon, target, radius, gast) < 0);
	}
});

test('an off-centre axis keeps its center and loses part of the boundary', () => {
	const f = footprint41(moonAt(shift(6000), 0), star(0, 0), 0, 0);
	close(f.center.lon, Math.asin(6000 / a) / rad);
	close(f.center.lat, 0);
	assert.ok(f.boundary.some((p) => p === null));
	assert.ok(f.boundary.some((p) => p !== null));
});

test('a noncentral shadow reports the nearest limb point', () => {
	const f = footprint41(moonAt(shift(7000), 0), star(0, 0), 0, 0);
	assert.equal(f.center, null);
	close(f.closest.lon, 90);
	close(f.closest.lat, 0);
	assert.ok(f.boundary.some((p) => p === null));
	assert.ok(f.boundary.some((p) => p !== null));
});

test('a millimetre graze is found between samples on the equator and at the pole', () => {
	const east = (km) => footprint41(moonAt(shift(km), 0), star(0, 0), 0, 0, 13);
	const graze = east(a + lunar - 1e-6);
	assert.equal(graze.center, null);
	close(graze.closest.lon, 90);
	assert.equal(graze.boundary.length, 13);
	assert.ok(graze.boundary.every((p) => p === null));
	assert.equal(east(a + lunar + 1e-6), null);

	const north = (km) => footprint41(moonAt(0, shift(km)), star(0, 0), 0, 0, 13);
	const pole = north(a * ratio + lunar - 1e-6);
	close(pole.closest.lat, 90, 1e-6);
	assert.ok(pole.boundary.every((p) => p === null));
	assert.equal(north(a * ratio + lunar + 1e-6), null);
});

test('an oblique planetary graze vanishes exactly at external contact', () => {
	const gast = 77;
	const radius = 69911;
	const target = { ra: 200, dec: 20, distance: 5 };
	for (const angle of [33, 140, 222, 301]) {
		const place = (t) => moonAt(200 + t * Math.cos(angle * rad), 20 + t * Math.sin(angle * rad));
		let hit = 0;
		let miss = 3;
		assert.ok(footprint41(place(hit), target, radius, gast));
		assert.equal(footprint41(place(miss), target, radius, gast), null);
		for (let i = 0; i < 48; i++) {
			const mid = (hit + miss) / 2;
			if (footprint41(place(mid), target, radius, gast)) hit = mid;
			else miss = mid;
		}
		const moon = place(hit);
		const { center, closest } = footprint41(moon, target, radius, gast);
		assert.equal(center, null);
		close(opening(closest, moon, target, radius, gast), 0, 1e-11);
		// No other place on the ellipsoid sees an overlap.
		for (let lat = -90; lat <= 90; lat += 5)
			for (let lon = -180; lon < 180; lon += 5)
				assert.ok(opening({ lat, lon }, moon, target, radius, gast) > -1e-11);
	}
});

test('a Moon behind the Earth or behind the target casts no footprint', () => {
	assert.equal(footprint41(moonAt(180, 0), star(0, 0), 0, 0), null);
	assert.equal(footprint41(moonAt(0, 0), { ra: 0, dec: 0, distance: 0.001 }, 10, 0), null);
});

test('inputs are validated', () => {
	const moon = moonAt(0, 0);
	const run = (samples) => footprint41(moon, star(0, 0), 0, 0, samples);
	for (const samples of [11, 721, 72.5, NaN, Infinity, '72']) assert.throws(() => run(samples), RangeError);
	for (const samples of [12, 720]) assert.equal(run(samples).boundary.length, samples);
	assert.throws(() => footprint41({ ...moon, ra: NaN }, star(0, 0), 0, 0), RangeError);
	assert.throws(() => footprint41(moon, star(0, 91), 0, 0), RangeError);
	assert.throws(() => footprint41({ ...moon, distance: 0 }, star(0, 0), 0, 0), RangeError);
	assert.throws(() => footprint41(moon, star(0, 0), -1, 0), RangeError);
	assert.throws(() => footprint41(moon, star(0, 0), 0, Infinity), RangeError);
});
