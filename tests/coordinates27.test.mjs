import { test } from 'node:test';
import assert from 'node:assert/strict';
import { positionTT } from '../index.mjs';
import { coordinatesTT } from '../coordinates.mjs';

const rad = Math.PI / 180;
const first = 2415019.5,
	last = 2488435.5;
const dates = [first, 2433282.5, 2451545, 2460310.123, last];
const ids = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const near = (a, b, tolerance, label) => assert.ok(Math.abs(a - b) <= tolerance, `${label}: ${a} vs ${b}`);
const wrap = (x) => ((((x + 180) % 360) + 360) % 360) - 180;

// Independent derivative of any coordinate; one-sided at the table edges.
function slope(read, t, angular = false) {
	const h = 1 / 64;
	const difference = (a, b) => (angular ? wrap(read(a) - read(b)) : read(a) - read(b));
	if (t - h < first) return (4 * difference(t + h, t) - difference(t + 2 * h, t)) / (2 * h);
	if (t + h > last) return -(4 * difference(t - h, t) - difference(t - 2 * h, t)) / (2 * h);
	return difference(t + h, t - h) / (2 * h);
}

test('Phase 27 spherical degrees are the exact positionTT values', () => {
	for (const t of dates)
		for (const id of ids) {
			const e = positionTT(t, id),
				q = positionTT(t, id, true);
			const base = { frame: 'ecliptic', form: 'spherical', angle: 'degrees' };
			const position = { ...base, lon: e.lon, lat: e.lat, distance: e.distance };
			assert.deepEqual(coordinatesTT(t, id), position);
			assert.deepEqual(coordinatesTT(t, id, { frame: undefined, velocity: false }), position);
			assert.deepEqual(coordinatesTT(t, id, { velocity: true }), {
				...position,
				lonSpeed: e.speed,
				latSpeed: e.latSpeed,
				distanceSpeed: e.distanceSpeed
			});
			assert.deepEqual(coordinatesTT(t, id, { frame: 'equatorial' }), {
				...base,
				frame: 'equatorial',
				ra: q.ra,
				dec: q.dec,
				distance: q.distance
			});
		}
});

test('Phase 27 radians scale angles and angular rates but not distances', () => {
	for (const [frame, angles] of [
		['ecliptic', ['lon', 'lat', 'lonSpeed', 'latSpeed']],
		['equatorial', ['ra', 'dec', 'raSpeed', 'decSpeed']]
	]) {
		const d = coordinatesTT(2451545, 1, { frame, velocity: true });
		const r = coordinatesTT(2451545, 1, { frame, velocity: true, angle: 'radians' });
		assert.equal(r.angle, 'radians');
		for (const key of angles) near(r[key], d[key] * rad, 1e-15, key);
		assert.equal(r.distance, d.distance);
		assert.equal(r.distanceSpeed, d.distanceSpeed);
	}
});

test('Phase 27 Cartesian vectors agree with the spherical direction and range', () => {
	for (const t of dates)
		for (const id of ids)
			for (const frame of ['ecliptic', 'equatorial']) {
				const s = coordinatesTT(t, id, { frame, velocity: true });
				const c = coordinatesTT(t, id, { frame, form: 'cartesian', velocity: true });
				const [l, b] = frame === 'ecliptic' ? [s.lon, s.lat] : [s.ra, s.dec];
				near(c.x, s.distance * Math.cos(b * rad) * Math.cos(l * rad), 1e-13, 'x');
				near(c.y, s.distance * Math.cos(b * rad) * Math.sin(l * rad), 1e-13, 'y');
				near(c.z, s.distance * Math.sin(b * rad), 1e-13, 'z');
				near((c.x * c.vx + c.y * c.vy + c.z * c.vz) / s.distance, s.distanceSpeed, 1e-10, 'radial rate');
				const still = coordinatesTT(t, id, { frame, form: 'cartesian' });
				assert.deepEqual(still, { frame, form: 'cartesian', x: c.x, y: c.y, z: c.z });
			}
});

test('Phase 27 rates match finite differences, including both table edges', () => {
	for (const t of dates)
		for (const id of ids)
			for (const frame of ['ecliptic', 'equatorial']) {
				const c = coordinatesTT(t, id, { frame, form: 'cartesian', velocity: true });
				for (const axis of ['x', 'y', 'z']) {
					const expected = slope((u) => coordinatesTT(u, id, { frame, form: 'cartesian' })[axis], t);
					near(c['v' + axis], expected, 2e-6, `${frame} ${id} v${axis} at ${t}`);
				}
				if (frame === 'ecliptic') continue;
				const s = coordinatesTT(t, id, { frame, velocity: true });
				near(
					s.raSpeed,
					slope((u) => positionTT(u, id, true).ra, t, true),
					2e-3,
					`${id} raSpeed at ${t}`
				);
				near(
					s.decSpeed,
					slope((u) => positionTT(u, id, true).dec, t),
					2e-3,
					`${id} decSpeed at ${t}`
				);
			}
});

test('Phase 27 rates stay smooth where the Moon and Sun cross 0 degrees', () => {
	for (const id of [0, 1]) {
		let t = 2451545;
		while (positionTT(t + 0.25, id, true).ra > positionTT(t, id, true).ra) t += 0.25;
		let a = t,
			b = t + 0.25;
		for (let i = 0; i < 24; i++) {
			const mid = (a + b) / 2;
			if (positionTT(mid, id, true).ra > 180) a = mid;
			else b = mid;
		}
		const options = { frame: 'equatorial', velocity: true };
		const before = coordinatesTT(a, id, options),
			after = coordinatesTT(b, id, options);
		assert.ok(before.ra > 359 && after.ra < 1);
		near(before.raSpeed, after.raSpeed, 1e-6, 'raSpeed');
		near(before.decSpeed, after.decSpeed, 1e-6, 'decSpeed');
		assert.ok(after.raSpeed > 0 && after.raSpeed < 20);
	}
});

test('Phase 27 rejects invalid and contradictory requests', () => {
	for (const options of [
		null,
		[],
		true,
		'ecliptic',
		{ frame: 'horizontal' },
		{ frame: null },
		{ form: 'polar' },
		{ angle: 'hours' },
		{ velocity: 1 },
		{ velocity: null },
		{ equatorial: true },
		{ form: 'cartesian', angle: 'degrees' },
		{ form: 'cartesian', angle: 'radians' }
	])
		assert.throws(() => coordinatesTT(2451545, 0, options), RangeError, JSON.stringify(options));
	for (const t of [NaN, Infinity, '2451545', first - 0.01, last + 0.01])
		assert.throws(() => coordinatesTT(t, 0, { frame: 'equatorial', velocity: true }), RangeError);
	for (const id of [-1, 1.5, '1', 99]) assert.throws(() => coordinatesTT(2451545, id), RangeError);
});
