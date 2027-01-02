import { test } from 'node:test';
import assert from 'node:assert/strict';
import { starCatalog, propagateStar, fixedStarTT, findStarOccultations, asteroidTT, asteroids } from '../index.mjs';
import stars from './fixtures/stellar.json' with { type: 'json' };
import events from './fixtures/stellar-occultations.json' with { type: 'json' };
import minor from './fixtures/minor.json' with { type: 'json' };
const rad = Math.PI / 180;
const delta = (a, b) => ((a - b + 540) % 360) - 180;
const mas = (a, b, c, d) => Math.hypot(delta(a, c) * Math.cos(b * rad), b - d) * 3600000;
test('1784 HYG entries and stable identifiers, including duplicate names', () => {
	const rows = starCatalog();
	assert.equal(Object.keys(rows).length, 1784);
	for (const row of Object.values(rows)) {
		const p = fixedStarTT(2451545, row);
		assert.ok(p.ra >= 0 && p.ra < 360 && Math.abs(p.dec) <= 90 && Number.isFinite(p.lon + p.lat));
	}
	assert.deepEqual(fixedStarTT(2451545, 'HYG32263'), fixedStarTT(2451545, 'sirius'));
	assert.throws(() => fixedStarTT(2451545, 'p Eridani'), RangeError);
	assert.throws(() => fixedStarTT(2451545, 'constructor'), RangeError);
});
test('apparent places and vector motion agree with ERFA at independent epochs', () => {
	assert.equal(stars.length, 368);
	const xyz = (a, b) => [
		Math.cos(a * rad) * Math.cos(b * rad),
		Math.sin(a * rad) * Math.cos(b * rad),
		Math.sin(b * rad)
	];
	for (const [name, t, a, b, c, d] of stars) {
		const row = Object.values(starCatalog()).find((s) => s.name === name);
		const p = fixedStarTT(t, name),
			q = fixedStarTT(t, { ...row, pmRa: 0, pmDec: 0, radialVelocity: 0 });
		assert.ok(mas(p.ra, p.dec, a, b) < 0.01, name);
		const x = xyz(p.ra, p.dec),
			y = xyz(q.ra, q.dec),
			u = xyz(a, b),
			v = xyz(c, d);
		assert.ok((Math.hypot(...x.map((w, i) => w - y[i] - u[i] + v[i])) * 3600000) / rad < 0.0001, name);
	}
});
test('proper motion remains continuous at the pole and radial velocity changes perspective', () => {
	const row = { ra: 10, dec: 89.999, pmDec: 1000, parallax: 100 };
	const p = propagateStar(row, 2451545 + 3652.5);
	assert.ok(Math.abs(p.ra - 190) < 1e-7 && p.dec < 89.999);
	assert.ok(propagateStar({ ...row, radialVelocity: 100 }, 2451545 + 3652.5).dec > p.dec);
	assert.throws(() => propagateStar({ ...row, parallax: -1 }, 2451545), RangeError);
});
test('independent stellar shadow peaks, contacts and a split search', () => {
	assert.equal(events.length, 305);
	for (const name of new Set(events.map((e) => e[0]))) {
		const expected = events.filter((r) => r[0] === name);
		const rows = findStarOccultations(name, 2451544.5, 2462502.5);
		assert.equal(rows.length, expected.length);
		for (const [i, e] of rows.entries()) {
			assert.ok(Math.abs(e.jdTT - expected[i][1]) * 86400 < 0.025);
			assert.ok(e.beginTT < e.jdTT && e.jdTT < e.endTT);
		}
		const t = rows[0].jdTT;
		assert.deepEqual(findStarOccultations(name, t - 1, t), []);
		assert.equal(findStarOccultations(name, t, t + 1).length, 1);
	}
	assert.deepEqual(findStarOccultations('Polaris', 2451545, 2451910), []);
	for (const t of [2415020.5, 2488433.5])
		assert.ok(findStarOccultations('Spica', t, t + 1).every((e) => e.jdTT >= t && e.jdTT < t + 1));
	assert.throws(() => findStarOccultations('Spica', 2415019, 2415021), RangeError);
});
test('additional minor planets match off-grid Horizons directions and distances', () => {
	assert.equal(minor.length, 6);
	for (const [id, rows] of minor) {
		assert.ok(asteroids[id]);
		assert.equal(rows.length, 266);
		for (const [t, x, y, r, , l, b] of rows) {
			const p = asteroidTT(t, id);
			assert.ok(mas(p.ra, p.dec, x, y) < 110);
			assert.ok(mas(p.lon, p.lat, l, b) < 110);
			assert.ok(Math.abs(p.distance - r) < 1e-6);
		}
		for (const t of [2415020.5, 2488434.49]) assert.ok(Number.isFinite(asteroidTT(t, id).lon));
	}
	for (const id of [1, 0, 13, '5', '__proto__']) assert.throws(() => asteroidTT(2451545, id), RangeError);
	for (const t of [NaN, 2415020, 2488434.5]) {
		assert.throws(() => fixedStarTT(t, 'Vega'), RangeError);
		assert.throws(() => asteroidTT(t, 5), RangeError);
	}
});

test('new catalog stars match ERFA at 288 epochs, including high proper motions', async () => {
	const { default: cases } = await import('./fixtures/stars26.json', { with: { type: 'json' } });
	assert.equal(cases.length, 288);
	assert.equal(new Set(cases.map(([key]) => key)).size, 32);
	const xyz = (ra, dec) => [
		Math.cos(dec * rad) * Math.cos(ra * rad),
		Math.cos(dec * rad) * Math.sin(ra * rad),
		Math.sin(dec * rad)
	];
	for (const [key, t, a, b, c, d] of cases) {
		const row = starCatalog()[key];
		assert(row.mag > 3.5 && row.mag <= 5);
		const p = fixedStarTT(t, key);
		const q = fixedStarTT(t, { ...row, pmRa: 0, pmDec: 0, radialVelocity: 0 });
		const x = xyz(p.ra, p.dec),
			y = xyz(q.ra, q.dec),
			u = xyz(a, b),
			v = xyz(c, d);
		assert(mas(p.ra, p.dec, a, b) < 0.01, key);
		assert((Math.hypot(...x.map((z, i) => z - y[i] - u[i] + v[i])) * 3600000) / rad < 0.0001, key);
	}
});
