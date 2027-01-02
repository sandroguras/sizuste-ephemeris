// SPDX-License-Identifier: GPL-3.0-only
// Build data/past-minor30.bin, data/future-minor30.bin and tests/fixtures/minor30.json
// from cached JPL Horizons tables.
// Usage: node scripts/minor30.mts [--fetch]. With --fetch, only missing cache files are downloaded.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

type Row = [jd: number, lon: number];
type Series = { file: string; id: number; start: string; stop: string; first: number; last: number; step: number };
type Period = {
	output: string;
	signature: string;
	/** Supported JD TT range, half-open. */
	from: number;
	to: number;
	/** Year label in the cache file name. */
	label: number;
	start: string;
	stop: string;
	first: number;
	last: number;
};

const dir = '.cache/minor30/';
const scale = 1e7;
const ids = [1, 2, 3, 4, 2060]; // Minor planet numbers, in file order.
const fetchMissing = process.argv.includes('--fetch');
const periods: Period[] = [
	{
		output: 'data/past-minor30.bin',
		signature: 'SZMINORP',
		from: 2378527.5, // 1800-02-01
		to: 2415020.5, // 1900-01-01
		label: 1799,
		start: '1800-01-04',
		stop: '1901-06-01',
		first: 2378499.5,
		last: 2415536.5
	},
	{
		output: 'data/future-minor30.bin',
		signature: 'SZMINORF',
		from: 2488434.5, // 2101-01-01
		to: 2524228.5, // 2199-01-01
		label: 2100,
		start: '2100-01-01',
		stop: '2199-06-01',
		first: 2488069.5,
		last: 2524379.5
	}
];

// The semicolon makes Horizons read the number as a small body, and is part of the file name.
function tableSeries(id: number, { label, start, stop, first, last }: Period): Series {
	return { file: dir + 'table-' + label + '-' + id + ';.json', id, start, stop, first, last, step: 4 };
}

function testSeries(id: number): Series {
	return {
		file: dir + 'common-natal-test-' + id + ';.json',
		id,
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
		COMMAND: "'" + s.id + ";'",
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
	// For example "Target body name: 1 Ceres (A801 AA)".
	const name = data.result.split('\n').find((line) => line.includes('Target body name'));
	assert(
		name &&
			name
				.split(':')[1]
				?.trim()
				.startsWith(s.id + ' '),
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

// Load and validate everything before replacing any output.
const outputs: { file: string; binary: Buffer }[] = [];
for (const period of periods) {
	const parts: Buffer[] = [Buffer.from(period.signature, 'ascii')];
	for (const id of ids) {
		const series = tableSeries(id, period);
		const rows = await load(series);
		const record = Buffer.alloc(16 + rows.length * 4);
		record.writeDoubleLE(series.first, 0);
		record.writeUInt32LE(series.step, 8);
		record.writeUInt32LE(rows.length, 12);
		rows.forEach(([, lon], i) => record.writeInt32LE(encode(lon), 16 + i * 4));
		parts.push(record);
	}
	outputs.push({ file: period.output, binary: Buffer.concat(parts) });
}

const fixture: [jdTT: number, id: number, longitude: number][] = [];
for (const id of ids) {
	for (const [jd, lon] of await load(testSeries(id))) {
		if (periods.some(({ from, to }) => jd >= from && jd < to)) fixture.push([jd, id, lon]);
	}
}

mkdirSync('data', { recursive: true });
mkdirSync('tests/fixtures', { recursive: true });
for (const { file, binary } of outputs) {
	writeFileSync(file, binary);
	console.log(file + ': ' + binary.length + ' bytes');
}
writeFileSync('tests/fixtures/minor30.json', JSON.stringify(fixture) + '\n');
console.log('minor30: ' + fixture.length + ' independent samples');
