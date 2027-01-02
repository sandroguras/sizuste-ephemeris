// SPDX-License-Identifier: GPL-3.0-only
// Build data/history28.bin and tests/fixtures/history28.json from cached JPL Horizons tables.
// Usage: node scripts/history28.mts [--fetch]. With --fetch, only missing cache files are downloaded.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

type Row = [jd: number, lon: number];
type Series = { file: string; target: number; start: string; stop: string; first: number; last: number; step: number };

const dir = '.cache/history28/';
const from = 2378527.5; // 1800-02-01 TT, inclusive
const to = 2415020.5; // 1900-01-01 TT, exclusive
const scale = 1e7;
const targets = [10, 301, 199, 299, 499, 599, 699, 799, 899, 999]; // Index is the standard body ID.
const fetchMissing = process.argv.includes('--fetch');

function tableSeries(target: number): Series {
	// Horizons planet-centre solutions for Neptune and Pluto begin later than the others.
	const [start, first] =
		target === 899
			? ['1800-01-02', 2378497.5]
			: target === 999
				? ['1800-01-04', 2378499.5]
				: ['1799-01-01', 2378131.5];
	const step = target === 301 ? 1 : target === 199 ? 2 : 4;
	const file = dir + 'table-1799-' + target + '.json';
	return { file, target, start, stop: '1901-06-01', first, last: 2415536.5, step };
}

function testSeries(target: number): Series {
	return {
		file: dir + 'common-natal-test-' + target + '.json',
		target,
		start: '1800-02-13 10:37',
		stop: '2198-12-31',
		first: 2378539.5 + 637 / 1440,
		last: 2524227.5,
		step: 373
	};
}

function validate(data: unknown, s: Series): Row[] {
	assert(Array.isArray(data), s.file + ': expected an array');
	const count = Math.floor((s.last - s.first) / s.step) + 1;
	assert.equal(data.length, count, s.file + ': unexpected row count');
	return data.map((row: unknown, i): Row => {
		assert(Array.isArray(row) && row.length === 2, s.file + ': malformed row ' + i);
		const jd: unknown = row[0];
		const lon: unknown = row[1];
		assert(typeof jd === 'number' && Math.abs(jd - (s.first + i * s.step)) < 1e-6, s.file + ': bad JD at row ' + i);
		assert(typeof lon === 'number' && lon >= -180 && lon <= 360, s.file + ': bad longitude at row ' + i);
		return [jd, lon];
	});
}

async function download(s: Series): Promise<Row[]> {
	const params = new URLSearchParams({
		format: 'json',
		COMMAND: "'" + s.target + "'",
		EPHEM_TYPE: 'OBSERVER',
		CENTER: "'500@399'",
		TIME_TYPE: 'TT',
		QUANTITIES: "'31'",
		OBJ_DATA: 'NO',
		CSV_FORMAT: 'YES',
		CAL_FORMAT: 'JD',
		ANG_FORMAT: 'DEG',
		EXTRA_PREC: 'YES',
		START_TIME: "'" + s.start + "'",
		STOP_TIME: "'" + s.stop + "'",
		STEP_SIZE: "'" + s.step + " d'"
	});
	const response = await fetch('https://ssd.jpl.nasa.gov/api/horizons.api?' + params);
	assert(response.ok, 'Horizons HTTP ' + response.status);
	const data: unknown = await response.json();
	assert(data && typeof data === 'object' && 'result' in data && typeof data.result === 'string');
	const name = data.result.split('\n').find((line) => line.includes('Target body name'));
	assert(
		name && name.includes('(' + s.target + ')'),
		'Unexpected Horizons target: ' + (name ?? data.result.slice(0, 1000))
	);
	const block = data.result.split('$$SOE')[1]?.split('$$EOE')[0];
	assert(block, 'Horizons returned no table: ' + data.result.slice(0, 1000));
	const rows = block
		.trim()
		.split('\n')
		.map((line) => {
			// JD, two empty presence markers, ecliptic longitude, ecliptic latitude.
			const values = line
				.split(',')
				.map((value) => value.trim())
				.filter(Boolean)
				.map(Number);
			assert(values.length === 3 && values.every(Number.isFinite), 'Unexpected Horizons row: ' + line);
			return values.slice(0, 2);
		});
	console.log(name.trim());
	return validate(rows, s);
}

async function load(s: Series): Promise<Row[]> {
	if (existsSync(s.file)) return validate(JSON.parse(readFileSync(s.file, 'utf8')), s);
	assert(fetchMissing, 'Missing ' + s.file + '; seed it or run with --fetch');
	const rows = await download(s);
	mkdirSync(dir, { recursive: true });
	writeFileSync(s.file, JSON.stringify(rows));
	return rows;
}

function encode(lon: number): number {
	const signed = ((((lon + 180) % 360) + 360) % 360) - 180;
	const value = Math.round(signed * scale);
	// Rounding can reach +180, which belongs to the other end of the half-open interval.
	return value >= 180 * scale ? value - 360 * scale : value;
}

const parts: Buffer[] = [Buffer.from('SZHIST28', 'ascii')];
const fixture: [jdTT: number, id: number, longitude: number][] = [];
for (const [id, target] of targets.entries()) {
	const series = tableSeries(target);
	const rows = await load(series);
	const record = Buffer.alloc(16 + rows.length * 4);
	record.writeDoubleLE(series.first, 0);
	record.writeUInt32LE(series.step, 8);
	record.writeUInt32LE(rows.length, 12);
	rows.forEach(([, lon], i) => record.writeInt32LE(encode(lon), 16 + i * 4));
	parts.push(record);
	for (const [jd, lon] of await load(testSeries(target))) if (jd >= from && jd < to) fixture.push([jd, id, lon]);
}

const binary = Buffer.concat(parts);
mkdirSync('data', { recursive: true });
mkdirSync('tests/fixtures', { recursive: true });
writeFileSync('data/history28.bin', binary);
writeFileSync('tests/fixtures/history28.json', JSON.stringify(fixture) + '\n');
console.log('history28: ' + binary.length + ' bytes, ' + fixture.length + ' independent samples');
