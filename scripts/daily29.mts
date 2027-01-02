// SPDX-License-Identifier: GPL-3.0-only
// Build daily planetary tables from cached JPL Horizons tables.
// Usage: node scripts/daily29.mts [--fetch]. With --fetch, only missing cache files are downloaded.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

type Row = [jd: number, lon: number];
type Series = { file: string; target: number; start: string; stop: string; first: number; last: number; step: number };

const dir = '.cache/daily29/';
let past = true;
const scale = 1e7;
const targets = [10, 301, 199, 299, 499, 599, 699, 799, 899, 999]; // Index is the standard body ID.
const fetchMissing = process.argv.includes('--fetch');

function tableSeries(target: number): Series {
	const start = past ? (target === 899 ? '1800-01-02' : target === 999 ? '1800-01-04' : '1799-01-01') : '2100-01-01';
	const stop = past ? '1901-06-01' : '2199-06-01';
	const jd = (iso: string) => Date.parse(iso) / 86400000 + 2440587.5;
	return {
		target,
		start,
		stop,
		first: jd(start),
		last: jd(stop),
		step: 1,
		file: dir + start + '-' + target + '.json'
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

for (const pastGrid of [true, false]) {
	past = pastGrid;
	const parts = [Buffer.from(past ? 'SZDAILYP' : 'SZDAILYF')];
	for (const target of targets.slice(2)) {
		const series = tableSeries(target);
		const rows = await load(series);
		const record = Buffer.alloc(16 + 4 * rows.length);
		record.writeDoubleLE(series.first, 0);
		record.writeUInt32LE(1, 8);
		record.writeUInt32LE(rows.length, 12);
		rows.forEach(([, lon], i) => record.writeInt32LE(encode(lon), 16 + 4 * i));
		parts.push(record);
	}
	writeFileSync('data/' + (past ? 'past' : 'future') + '-daily29.bin', Buffer.concat(parts));
}
