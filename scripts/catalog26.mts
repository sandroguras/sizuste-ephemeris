// SPDX-License-Identifier: GPL-3.0-only
// Extend data/stars.json from HYG v4.1. Run: node scripts/catalog26.mts
// Shipped rows keep their name, magnitude and astrometry. See data/STARS.md.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { CatalogRow } from '../engine/contracts.mts';
import { createLookup, designationKeys, normalizeName } from '../engine/catalog.mts';

const limit = 5;
const columns = [
	'id',
	'hip',
	'hd',
	'hr',
	'bf',
	'proper',
	'dist',
	'pmra',
	'pmdec',
	'rv',
	'mag',
	'rarad',
	'decrad',
	'bayer',
	'flam',
	'con',
	'comp_primary'
] as const;
export type HygRow = Record<(typeof columns)[number], string>;
type Stars = Record<string, CatalogRow>;

/** RFC 4180 records, including quoted commas, doubled quotes and line breaks. */
export function parseCsv(text: string): string[][] {
	const field = /(?:"((?:[^"]+|"")*)"|([^",\r\n]*))(,|\r?\n|$)/y;
	const records: string[][] = [];
	let record: string[] = [];
	field.lastIndex = text.charCodeAt(0) === 0xfeff ? 1 : 0;
	while (field.lastIndex < text.length) {
		const at = field.lastIndex;
		const match = field.exec(text);
		if (!match) throw Error(`Malformed CSV at offset ${at}`);
		record.push(match[1] === undefined ? match[2] : match[1].replaceAll('""', '"'));
		if (match[3] === ',') {
			// A comma at the end of the file leaves one empty field.
			if (field.lastIndex === text.length) record.push('');
			else continue;
		}
		records.push(record);
		record = [];
	}
	return records;
}

export function readHyg(text: string): HygRow[] {
	const [header, ...records] = parseCsv(text);
	if (!header) throw Error('Empty HYG file');
	const at = columns.map((name) => {
		const i = header.indexOf(name);
		if (i < 0) throw Error(`Missing HYG column ${name}`);
		return i;
	});
	return records.map((record, line) => {
		if (record.length !== header.length) throw Error(`HYG record ${line + 2} has ${record.length} fields`);
		return Object.fromEntries(columns.map((name, i) => [name, record[at[i]].trim()])) as HygRow;
	});
}

function number(row: HygRow, name: keyof HygRow, fallback?: number): number {
	const value = row[name] === '' ? fallback : Number(row[name]);
	if (value === undefined || !Number.isFinite(value)) throw Error(`Invalid ${name} in HYG${row.id}`);
	return value;
}

function convert(row: HygRow): CatalogRow {
	const distance = number(row, 'dist');
	return {
		name: row.proper || row.bf || 'HYG' + row.id,
		mag: number(row, 'mag'),
		ra: number(row, 'rarad') * (180 / Math.PI),
		dec: number(row, 'decrad') * (180 / Math.PI),
		pmRa: number(row, 'pmra', 0),
		pmDec: number(row, 'pmdec', 0),
		// HYG marks unknown distances with 100,000 pc.
		parallax: distance > 0 && distance < 100000 ? 1000 / distance : 0,
		radialVelocity: number(row, 'rv', 0)
	};
}

function designations(row: HygRow): { text: string; key: string }[] {
	const found: { text: string; key: string }[] = [];
	const add = (text: string, prefix: string) => {
		const keys = designationKeys(text);
		if (keys.length === 1 && keys[0].startsWith(prefix + ' ')) found.push({ text, key: keys[0] });
	};
	for (const name of ['hip', 'hd', 'hr'] as const)
		if (/^0*[1-9]\d*$/.test(row[name])) add(`${name.toUpperCase()} ${row[name]}`, name);
	// Latin Bayer letters are skipped because their case distinguishes different stars.
	if (row.bayer && row.con) add(`${row.bayer} ${row.con}`, 'bayer');
	if (/^0*[1-9]\d*$/.test(row.flam) && row.con) add(`${row.flam} ${row.con}`, 'flamsteed');
	return found;
}

export function extendCatalog(source: HygRow[], previous: Stars): { stars: Stars; dropped: string[] } {
	const selected = new Map<string, HygRow>();
	const owners = new Map<string, HygRow[]>();
	for (const row of source) {
		if (row.id === '0') continue;
		const key = 'HYG' + row.id;
		if (Object.hasOwn(previous, key) || (row.mag !== '' && number(row, 'mag') <= limit)) {
			if (selected.has(key)) throw Error(`Duplicate HYG ID ${key}`);
			selected.set(key, row);
		}
		for (const { key: designation } of designations(row)) {
			const list = owners.get(designation);
			if (list) list.push(row);
			else owners.set(designation, [row]);
		}
	}
	for (const key of Object.keys(previous)) if (!selected.has(key)) throw Error(`Shipped star ${key} is missing`);

	const stars: Stars = {};
	const uses = new Map<string, number>();
	for (const [key, row] of selected) {
		stars[key] = Object.hasOwn(previous, key) ? { ...previous[key] } : convert(row);
		const name = normalizeName(stars[key].name);
		uses.set(name, (uses.get(name) ?? 0) + 1);
	}
	const dropped: string[] = [];
	for (const [key, row] of selected) {
		const star = stars[key];
		// A new row must never make a shipped name ambiguous.
		if (!Object.hasOwn(previous, key) && uses.get(normalizeName(star.name))! > 1) star.name = key;
		const system = row.comp_primary || row.id;
		const aliases: string[] = [];
		for (const { text, key: designation } of designations(row)) {
			// An omitted companion may share its system's designation. Any other
			// shared designation is ambiguous, even if only one star is included.
			const unique = owners
				.get(designation)!
				.every(
					(other) =>
						other === row ||
						(!selected.has('HYG' + other.id) && (other.comp_primary || other.id) === system)
				);
			if (unique) aliases.push(text);
			else dropped.push(`${key} ${text}`);
		}
		delete star.aliases;
		if (aliases.length) star.aliases = aliases;
	}

	const lookup = createLookup(stars);
	for (const [key, star] of Object.entries(stars))
		for (const alias of star.aliases ?? [])
			if (lookup(alias) !== key) throw Error(`Alias ${alias} does not resolve to ${key}`);
	const before = createLookup(previous);
	for (const [key, star] of Object.entries(previous))
		if (before(star.name) === key && lookup(star.name) !== key) throw Error(`Shipped name ${star.name} changed`);
	return { stars, dropped };
}

function main() {
	const path = (file: string) => new URL('../' + file, import.meta.url);
	const expected = /hygdata_v41\.csv\) SHA-256 `([0-9a-f]{64})`/.exec(
		readFileSync(path('data/STARS.md'), 'utf8')
	)?.[1];
	if (!expected) throw Error('No HYG checksum in data/STARS.md');
	const bytes = readFileSync(path('.cache/hyg26.csv'));
	const actual = createHash('sha256').update(bytes).digest('hex');
	if (actual !== expected) throw Error(`HYG checksum is ${actual}, expected ${expected}`);
	const previous: Stars = JSON.parse(readFileSync(path('data/stars.json'), 'utf8'));
	const { stars, dropped } = extendCatalog(readHyg(bytes.toString('utf8')), previous);
	writeFileSync(path('data/stars.json'), JSON.stringify(stars) + '\n');
	console.log(`${Object.keys(previous).length} shipped rows, ${Object.keys(stars).length} written`);
	console.log(`${dropped.length} ambiguous designations omitted`);
	for (const line of dropped) console.log('  ' + line);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
