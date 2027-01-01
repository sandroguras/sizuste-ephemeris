// SPDX-License-Identifier: GPL-3.0-only
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import Swiss from 'swisseph-wasm';
import { visibilityUT, heliacalVisibilityUT } from '../index.mjs';
const sw = new Swiss();
await sw.initSwissEph();
const subjects = [
	['Sirius', 'sirius'],
	[3, 'venus']
];
const jobs = [];
for (const [lat, lon] of [
	[30, 31],
	[40, -75],
	[-30, 20],
	[0, 0]
])
	for (const [key, name] of subjects)
		for (const event of ['dawn', 'dusk']) jobs.push({ lat, lon, key, name, event, start: 2460676.5 });
function sizuste({ start, key, lat, lon, event }) {
	return heliacalVisibilityUT(start, key, { lat, lon }, event)?.jdUT ?? null;
}
function swiss({ start, name, lat, lon, event }) {
	const result = sw.heliacal_ut(
		start,
		[lon, lat, 0],
		[1013, 15, 40, 0.2],
		[36, 1, 0, 0, 0, 0],
		name,
		event === 'dawn' ? 1 : 2,
		4
	);
	return result?.[1] ?? null;
}
const comparison = jobs.map((j) => {
	const a = sizuste(j),
		b = swiss(j);
	const day = (t) => Math.floor(t + j.lon / 360 + 0.5);
	return { ...j, sizuste: a, swiss: b, days: a && b ? day(a) - day(b) : null };
});
const timings = { sizuste: [], swiss: [] };
for (let i = 0; i < 15; i++)
	for (const k of i % 2 ? ['swiss', 'sizuste'] : ['sizuste', 'swiss']) {
		const start = performance.now();
		const values = jobs.map(k === 'swiss' ? swiss : sizuste);
		timings[k].push(performance.now() - start);
		assert.deepEqual(
			values,
			comparison.map((row) => row[k])
		);
	}
const jd = Date.parse('2016-08-13T09:38:00Z') / 86400000 + 2440587.5;
const nj = { start: jd - 45, name: 'sirius', key: 'Sirius', lat: 40, lon: -75, event: 'dawn' };
const report = {
	node: process.version,
	arch: process.arch,
	comparator: 'swisseph-wasm 0.1.0, Moshier',
	comparison,
	timings,
	unit: 'ms per 16 searches',
	observation: {
		source: 'https://skyandtelescope.org/stargazing-and-observing/a-real-scorcher-sirius-at-heliacal-rising/',
		...nj,
		jd,
		sizuste: sizuste(nj),
		swiss: swiss(nj),
		atReport: visibilityUT(jd, 'Sirius', nj)
	}
};
writeFileSync('benchmarks/visibility24.json', JSON.stringify(report, null, 2) + '\n');
console.log(
	comparison.map((r) => r.days),
	Object.values(timings).map((t) => t.sort((a, b) => a - b)[7]),
	report.observation
);
