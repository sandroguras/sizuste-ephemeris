// SPDX-License-Identifier: GPL-3.0-only
// Pack cached Horizons rows for the optional minor26 tables. No network access.
// Run npm run compile first, then node scripts/minor26.mts from the repository root.
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { packMinor, unpackMinor } from '../minor-codec.mjs';
import { asteroidModel } from '../stellar.mjs';

// JD TT, apparent RA, Dec, distance, range rate, ecliptic longitude, latitude.
type Row = [number, number, number, number, number, number, number];
const ids = [8, 9, 11, 12, 15, 19, 29, 52];
const rad = Math.PI / 180;

function load(file: string, start: number, step: number, count: number): Row[] {
	const rows: unknown = JSON.parse(readFileSync('.cache/minor/' + file, 'utf8'));
	assert(Array.isArray(rows), file + ': expected an array');
	assert.equal(rows.length, count, file + ': row count');
	rows.forEach((row: unknown, i) => {
		const at = file + ' row ' + i;
		assert(Array.isArray(row) && row.length === 7 && row.every(Number.isFinite), at + ': expected 7 numbers');
		const [t, ra, dec, distance, , lon, lat] = row as Row;
		assert(Math.abs(t - start - i * step) < 1e-6, at + ': date off the grid');
		assert(ra >= 0 && ra <= 360 && lon >= 0 && lon <= 360, at + ': longitude range');
		assert(Math.abs(dec) <= 90 && Math.abs(lat) <= 90, at + ': latitude range');
		assert(distance > 0 && distance < 10, at + ': distance range');
	});
	return rows as Row[];
}

function pack(rows: Row[]): Buffer {
	// Longitude, latitude, distance and apparent RA/Dec of date.
	const bytes = Buffer.alloc(rows.length * 20);
	rows.forEach((r, i) =>
		[r[5], r[6], r[3], r[1], r[2]].forEach((x, j) =>
			bytes.writeInt32LE(Math.round((x > 180 ? x - 360 : x) * (j === 2 ? 1e8 : 1e7)), 20 * i + 4 * j)
		)
	);
	return bytes;
}

function separation(a: number, b: number, c: number, d: number): number {
	const delta = ((a - c + 540) % 360) - 180;
	return Math.hypot(delta * Math.cos(b * rad), b - d) * 3600000;
}

// Validate every body before replacing any output.
const results = ids.map((id) => {
	const bytes = pack(load(id + '.json', 2415004.5, 2, 36724));
	const checks = load(id + '-test.json', 2415021.12345, 277, 266);
	const model = asteroidModel(id, bytes);
	const errors: number[] = [];
	let distance = 0;
	for (const [t, ra, dec, r, , lon, lat] of checks) {
		const p = model(t);
		errors.push(Math.max(separation(p.ra, p.dec, ra, dec), separation(p.lon, p.lat, lon, lat)));
		distance = Math.max(distance, Math.abs(p.distance - r));
	}
	errors.sort((a, b) => a - b);
	const max = errors[errors.length - 1];
	console.log({ id, medianMas: errors[133], p95Mas: errors[252], maxMas: max, maxAu: distance });
	assert(max < 110 && distance < 1e-6, id + ': interpolation disagrees with the off-grid rows');
	const packed = packMinor(bytes);
	assert(unpackMinor(packed).equals(bytes), id + ': compressed table does not round-trip');
	console.log({ id, rawBytes: bytes.length, packedBytes: packed.length });
	return { id, packed, checks };
});
for (const { id, packed } of results) writeFileSync('data/minor-' + id + '.bin', packed);
writeFileSync('tests/fixtures/minor26.json', JSON.stringify(results.map(({ id, checks }) => [id, checks])) + '\n');
