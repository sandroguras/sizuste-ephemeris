import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { asteroidTT, asteroids } from '../index.mjs';
import { packs } from '../packs.mjs';
import { unpackMinor } from '../minor-codec.mjs';
import minor from './fixtures/minor26.json' with { type: 'json' };
const names = {
	8: 'Flora',
	9: 'Metis',
	11: 'Parthenope',
	12: 'Victoria',
	15: 'Eunomia',
	19: 'Fortuna',
	29: 'Amphitrite',
	52: 'Europa'
};
const ids = Object.keys(names).map(Number);
const rad = Math.PI / 180;
const delta = (a, b) => ((a - b + 540) % 360) - 180;
const mas = (a, b, c, d) => Math.hypot(delta(a, c) * Math.cos(b * rad), b - d) * 3600000;
test('Phase 26 minor planets match off-grid Horizons directions and distances', () => {
	assert.deepEqual(
		minor.map(([id]) => id),
		ids
	);
	for (const [id, rows] of minor) {
		assert.equal(asteroids[id], names[id]);
		assert.equal(rows.length, 266);
		for (const [t, x, y, r, , l, b] of rows) {
			// Two-day nodes fall on even offsets from the table start.
			assert.ok(Math.abs((t - 2415004.5) / 2 - Math.round((t - 2415004.5) / 2)) > 0.01);
			const p = asteroidTT(t, id);
			assert.ok(mas(p.ra, p.dec, x, y) < 110, id + ' equatorial at ' + t);
			assert.ok(mas(p.lon, p.lat, l, b) < 110, id + ' ecliptic at ' + t);
			assert.ok(Math.abs(p.distance - r) < 1e-6, id + ' distance at ' + t);
		}
		for (const t of [2415020.5, 2488434.49]) assert.ok(Number.isFinite(asteroidTT(t, id).lon));
		for (const t of [NaN, 2415020, 2488434.5]) assert.throws(() => asteroidTT(t, id), RangeError);
	}
	for (const id of [13, '8', 8.5]) assert.throws(() => asteroidTT(2451545, id), RangeError);
});
test('Phase 26 tables form a separate, checksummed pack', () => {
	assert.deepEqual(
		packs.minor26,
		ids.map((id) => 'minor-' + id + '.bin')
	);
	assert.ok(!packs.minor.some((file) => packs.minor26.includes(file)));
	const sums = readFileSync(new URL('../data/SHA256SUMS', import.meta.url), 'utf8').split(/\r?\n/);
	for (const file of packs.minor26) {
		const bytes = readFileSync(new URL('../data/' + file, import.meta.url));
		assert.ok(bytes.length < 36724 * 20);
		const original = unpackMinor(bytes);
		assert.equal(original.length, 36724 * 20);
		const sum = createHash('sha256').update(bytes).digest('hex');
		assert.ok(sums.includes(sum + '  data/' + file), file);
	}
});
