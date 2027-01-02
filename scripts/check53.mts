// SPDX-License-Identifier: GPL-3.0-only
// Accuracy of the 1600 to 1800 tables against the validation fixtures, and the step at every boundary
// between chart periods. Exits with an error if a limit is exceeded. --write saves benchmarks/history53.json.
// There is no Swiss column: swisseph-wasm 0.1.0 has no data files for these dates and falls back to an
// analytical model, which the other comparisons of this repository reject.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { buildUnifiedChart, earlyLongitudeTT, earlyStationsTT, historicalDeltaT, type UnifiedChartInput } from '../index.mjs';

type Row = [id: number, jdTT: number, lon: number, direct: number, radii: number | null];
const json = (file: string) => JSON.parse(readFileSync(new URL('../tests/fixtures/' + file, import.meta.url), 'utf8'));
const { common, sun } = json('longitudes53.json') as { common: Row[]; sun: Row[] };
const { timing, census } = json('stations53.json') as { timing: number[][]; census: number[][] };
const START = 2305447.5;
const END = 2378527.5;
const names = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'];
const delta = (a: number, b: number) => ((((a - b + 180) % 360) + 360) % 360) - 180;
const round = (x: number) => Number(x.toPrecision(4));

function stats(values: number[]) {
	const a = values.map(Math.abs).sort((x, y) => x - y);
	assert(a.length && a.every(Number.isFinite));
	return {
		n: a.length,
		median: round(a[Math.ceil(a.length / 2) - 1]),
		p95: round(a[Math.ceil(a.length * 0.95) - 1]),
		max: round(a.at(-1)!)
	};
}
const compare = (rows: Row[]) => stats(rows.map(([id, t, x]) => delta(earlyLongitudeTT(t, id).lon, x) * 3600));
const inside = ([, , , , r]: Row) => r !== null && r >= 0 && r < 1;

const longitudes = {
	all: compare(common),
	bodies: Object.fromEntries(names.map((name, id) => [name, compare(common.filter((r) => r[0] === id))])),
	centuries: {
		'1600-1699': compare(common.filter(([, t]) => t < 2341972.5)),
		'1700-1800': compare(common.filter(([, t]) => t >= 2341972.5))
	},
	directCentres: compare(common.filter((r) => r[3] === 1)),
	barycentrePlusShift: compare(common.filter((r) => r[3] === 0)),
	from1799: compare(common.filter(([, t]) => t >= 2378131.5)),
	nearSun: {
		outsideDisk: compare(sun.filter((r) => !inside(r))),
		behindDisk: compare(sun.filter(inside))
	}
};

// Time of a station from a quartic through five Horizons longitudes three hours apart.
function quartic(row: number[]): number | null {
	const [a, b, , d, e] = row.slice(3).map((x) => delta(x, row[5]));
	const c1 = (a - 8 * b + 8 * d - e) / 12;
	const c2 = (-a + 16 * b + 16 * d - e) / 24;
	const c3 = (-a + 2 * b - 2 * d + e) / 12;
	const c4 = (a - 4 * b - 4 * d + e) / 24;
	const rate = (x: number) => c1 + x * (2 * c2 + x * (3 * c3 + x * 4 * c4));
	let low = -2;
	let high = 2;
	if (rate(low) < 0 === rate(high) < 0) return null;
	for (let i = 0; i < 60; i++) {
		const middle = (low + high) / 2;
		if (rate(middle) < 0 === rate(low) < 0) low = middle;
		else high = middle;
	}
	return row[1] + low / 8;
}
const seconds: Record<string, ReturnType<typeof stats>> = {};
let unresolved = 0;
for (let id = 2; id < 10; id++) {
	const own = earlyStationsTT(id, START + 3, END - 3);
	assert.equal(own.length, census.filter(([body]) => body === id).length, names[id]);
	const errors: number[] = [];
	for (const row of timing.filter(([body]) => body === id)) {
		const truth = quartic(row);
		const nearest = own.reduce((p, q) => (Math.abs(q.jdTT - row[1]) < Math.abs(p.jdTT - row[1]) ? q : p));
		if (truth === null) unresolved++;
		else errors.push((nearest.jdTT - truth) * 86400);
	}
	seconds[names[id]] = stats(errors);
}

// Step in arcseconds and rate step in arcseconds per day, from a tenth of a second before each boundary.
function boundary(at: number, clock?: number) {
	const input = (jdUT: number, deltaTSeconds?: number): UnifiedChartInput => ({
		jdUT,
		deltaTSeconds,
		lat: 48.85,
		lon: 2.35,
		timeKnown: true,
		settings: { zodiac: 'tropical', houseSystem: 'placidus', node: 'true' }
	});
	const isStandard = (jd: number) => jd >= 2415020.5 && jd < 2488434.5;
	const left = at - 1e-6;
	const deltaT = clock ?? buildUnifiedChart(input(isStandard(at) ? at : left)).deltaTSeconds;
	const chart = (jd: number) => buildUnifiedChart(input(jd, isStandard(jd) ? undefined : deltaT));
	const [a, b] = [chart(left), chart(at)];
	const step: Record<string, number> = {};
	const rate: Record<string, number> = {};
	for (const p of a.points) {
		const q = b.points.find((x) => x.id === p.id);
		if (!q) continue;
		step[p.id] = Number((delta(q.lon, p.lon + p.speed * (b.jdTT - a.jdTT)) * 3600).toFixed(4));
		if (!['asc', 'mc', 'vertex', 'fortune'].includes(p.id))
			rate[p.id] = Number(((q.speed - p.speed) * 3600).toFixed(4));
	}
	return { from: a.period, to: b.period, deltaTSeconds: round(deltaT), step, rate };
}
const boundaries = {
	'1800-02-01': boundary(END, historicalDeltaT(END).deltaTSeconds),
	'1900-01-01': boundary(2415020.5),
	'2101-01-01': boundary(2488434.5)
};

const report = {
	unit: 'arcsec',
	longitudes,
	stations: { census: census.length, missingOrExtra: 0, unresolved, seconds },
	boundaries
};
console.log(JSON.stringify(report, null, 1).replace(/\n\s{4,}/g, ' '));

assert(longitudes.all.median < 0.003 && longitudes.all.p95 < 0.01 && longitudes.all.max < 0.1);
assert(longitudes.from1799.max < 0.001 && longitudes.nearSun.outsideDisk.max < 0.3);
for (const x of Object.values(seconds)) assert(x.max < 120, 'station time');
const limits = { '1800-02-01': 0.001, '1900-01-01': 0.05, '2101-01-01': 0.15 };
for (const [date, limit] of Object.entries(limits)) {
	const { step } = boundaries[date as keyof typeof boundaries];
	for (const [id, x] of Object.entries(step))
		assert(Math.abs(x) < (['asc', 'mc', 'vertex', 'fortune'].includes(id) ? 1 : limit), `${date} ${id} ${x}`);
}
if (process.argv.includes('--write'))
	writeFileSync(new URL('../benchmarks/history53.json', import.meta.url), JSON.stringify(report, null, 2) + '\n');
