import { test } from 'node:test';
import assert from 'node:assert/strict';
import { housesARMC, houseName } from '../index.mjs';

// The checks use spherical trigonometry in hour angle and declination,
// not the plane intersections of the implementation.
const rad = Math.PI / 180;
const eps = 23.4366;
const sin = (x) => Math.sin(x * rad);
const cos = (x) => Math.cos(x * rad);
const tan = (x) => Math.tan(x * rad);
const atan2 = (y, x) => Math.atan2(y, x) / rad;
const delta = (a, b) => ((((a - b + 180) % 360) + 360) % 360) - 180;
const close = (a, b, label, tolerance = 1e-8) =>
	assert.ok(Math.abs(delta(a, b)) < tolerance, `${label}: ${a} against ${b}`);
const ra = (lon) => atan2(sin(lon) * cos(eps), cos(lon));
const dec = (lon) => Math.asin(sin(lon) * sin(eps)) / rad;
const semiArc = (lat, d) => Math.acos(Math.max(-1, Math.min(1, -tan(lat) * tan(d)))) / rad;
// Angle around the north-south axis of the horizon: 0 at the upper meridian, positive west.
const position = (h, d, lat) => atan2(cos(d) * sin(h), sin(lat) * sin(d) + cos(lat) * cos(d) * cos(h));
const altitude = (h, d, lat) => sin(lat) * sin(d) + cos(lat) * cos(d) * cos(h);

const thetas = [3, 47, 101, 166, 200, 259, 312, 351];
const temperate = [-60, -35, -10, 0, 10, 42, 60];
function each(lats, run) {
	for (const theta of thetas) for (const lat of lats) run(theta, lat, `ARMC ${theta}, latitude ${lat}`);
}

test('new systems are named and return finite cusps', () => {
	for (const system of ['azimuthal', 'krusinski', 'apc', 'sunshine', 'sunshine-makransky', 'gauquelin']) {
		assert.ok(houseName(system).length);
		const h = housesARMC(47, 42, eps, system, 0, 12);
		assert.equal(h.systemUsed, system);
		assert.equal(h.cusps.length, system === 'gauquelin' ? 36 : 12);
		assert.ok(h.cusps.every((x) => x >= 0 && x < 360));
		const shifted = housesARMC(47, 42, eps, system, 24, 12);
		shifted.cusps.forEach((x, i) => close(x, h.cusps[i] - 24, `${system} shift`));
	}
});

test('azimuthal cusps stand 30 degrees apart along the horizon', () => {
	each([...temperate, 75], (theta, lat, label) => {
		const h = housesARMC(theta, lat, eps, 'azimuthal');
		const flipped = lat <= 0 ? dec(h.mc) < lat : dec(h.mc) > lat;
		close(h.cusps[9], h.mc, label);
		close(h.cusps[0], h.vertex + (flipped ? 0 : 180), label);
		for (let k = 0; k < 12; k++) {
			const lon = h.cusps[(9 + k) % 12];
			const hour = theta - ra(lon),
				d = dec(lon);
			// Azimuth from south, positive west.
			const azimuth = atan2(cos(d) * sin(hour), cos(d) * cos(hour) * sin(lat) - sin(d) * cos(lat));
			close(
				azimuth,
				(flipped ? 180 : 0) + (lat <= 0 ? 180 + 30 * k : -30 * k),
				`${label} house ${((9 + k) % 12) + 1}`
			);
		}
	});
});

test('Krusinski cusps share right ascension with equal steps from zenith to Ascendant', () => {
	each([...temperate, 75], (theta, lat, label) => {
		const h = housesARMC(theta, lat, eps, 'krusinski');
		const hour = theta - ra(h.asc),
			d = dec(h.asc);
		const azimuth = atan2(cos(d) * sin(hour), cos(d) * cos(hour) * sin(lat) - sin(d) * cos(lat));
		for (let k = 0; k < 6; k++) {
			const alt = 90 - 30 * k;
			const local = atan2(cos(alt) * sin(azimuth), cos(alt) * cos(azimuth) * sin(lat) + sin(alt) * cos(lat));
			close(ra(h.cusps[(9 + k) % 12]), theta - local, `${label} step ${k}`);
			close(h.cusps[(3 + k) % 12], h.cusps[(9 + k) % 12] + 180, `${label} opposite ${k}`);
		}
	});
});

function checkParallel(h, theta, lat, d, label) {
	const day = semiArc(lat, d),
		night = 180 - day;
	for (let house = 1; house <= 12; house++) {
		const hour = house >= 7 ? (day * (10 - house)) / 3 : 180 + (night * (4 - house)) / 3;
		const lon = h.cusps[house - 1];
		// On the horizon itself houses 1 and 7 are the Ascendant and Descendant.
		close(position(theta - ra(lon), dec(lon), lat), position(hour, d, lat), `${label} house ${house}`, 1e-7);
	}
	close(h.cusps[0], h.asc, `${label} Ascendant`);
	close(h.cusps[6], h.asc + 180, `${label} Descendant`);
}

test('APC and Sunshine cusps lie on position circles of the divided parallel', () => {
	each(temperate, (theta, lat, label) => {
		const apc = housesARMC(theta, lat, eps, 'apc');
		checkParallel(apc, theta, lat, dec(apc.asc), `APC ${label}`);
		close(apc.cusps[9], apc.mc, `APC ${label} Midheaven`);
		for (const d of [-20, 7, 23]) {
			const sun = housesARMC(theta, lat, eps, 'sunshine', 0, d);
			checkParallel(sun, theta, lat, d, `Sunshine ${d} ${label}`);
			const variant = housesARMC(theta, lat, eps, 'sunshine-makransky', 0, d);
			sun.cusps.forEach((x, i) => close(variant.cusps[i], x, `Makransky ${d} ${label}`));
		}
	});
	const h = housesARMC(47, 42, eps, 'sunshine', 0, 20);
	assert.ok(Math.abs(delta(h.cusps[10], h.cusps[4] + 180)) > 0.1);
});

test('Sunshine equals Regiomontanus for a Sun on the equator', () => {
	each([...temperate, 75], (theta, lat, label) => {
		const expected = housesARMC(theta, lat, eps, 'regiomontanus').cusps;
		const actual = housesARMC(theta, lat, eps, 'sunshine', 0, 0).cusps;
		actual.forEach((x, i) => close(x, expected[i], `${label} house ${i + 1}`));
	});
});

test('Sunshine houses collapse onto the meridian for a circumpolar Sun', () => {
	for (const theta of thetas)
		for (const [d, houses, above] of [
			[20, [2, 3, 4, 5, 6], false],
			[-20, [8, 9, 10, 11, 12], true]
		]) {
			const h = housesARMC(theta, 75, eps, 'sunshine', 0, d);
			for (const house of houses) {
				const lon = h.cusps[house - 1];
				close(2 * lon, 2 * h.mc, `meridian ${theta} house ${house}`);
				assert.equal(altitude(theta - ra(lon), dec(lon), 75) > 0, above);
			}
			assert.equal(housesARMC(theta, 75, eps, 'sunshine-makransky', 0, d).systemUsed, 'porphyry');
		}
});

test('Gauquelin sectors divide semi-arcs clockwise and contain the Placidus cusps', () => {
	each(temperate, (theta, lat, label) => {
		const h = housesARMC(theta, lat, eps, 'gauquelin');
		const placidus = housesARMC(theta, lat, eps, 'placidus').cusps;
		h.cusps.forEach((lon, i) => {
			const day = semiArc(lat, dec(lon));
			const hour = i <= 18 ? (day * (i - 9)) / 9 : day + ((180 - day) * (i - 18)) / 9;
			close(theta - ra(lon), hour, `${label} sector ${i + 1}`);
			if (i % 3 === 0) close(lon, placidus[(12 - i / 3) % 12], `${label} Placidus ${i + 1}`);
		});
	});
	assert.equal(housesARMC(47, 75, eps, 'gauquelin').systemUsed, 'porphyry');
});

test('Sunshine rejects a missing or invalid solar declination', () => {
	for (const system of ['sunshine', 'sunshine-makransky'])
		for (const d of [undefined, NaN, Infinity, 90, -91])
			assert.throws(() => housesARMC(47, 42, eps, system, 0, d), RangeError);
});
