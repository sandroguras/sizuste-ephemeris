// SPDX-License-Identifier: GPL-3.0-only
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createHistory, createFuture } from '../history.mjs';
import { extendedStations } from '../extended-stations.mjs';
const targets = [10, 301, 199, 299, 499, 599, 699, 799, 899, 999];
const history = createHistory(readFileSync('data/history28.bin'));
const future = createFuture(readFileSync('data/future29.bin'));
const checks: number[][] = [];
for (let id = 2; id <= 9; id++) {
	const dates: number[][] = [];
	for (const [at, a, b] of [
		[history, 2378527.5, 2415020.5],
		[future, 2488434.5, 2524228.5]
	] as const) {
		const stations = extendedStations(at, id, a + 5, b - 5);
		for (let i = 0; i < 16; i++) {
			const center = stations[Math.floor(((i + 0.5) * stations.length) / 16)].jdTT;
			dates.push([1, Math.round(center * 24) / 24], [0, a + ((i + 0.42) * (b - a)) / 16]);
		}
	}
	dates.sort((a, b) => a[1] - b[1]);
	const batch = dates.flatMap(([, t]) => [-2, -1, 0, 1, 2].map((x) => t + x / 8));
	const file = '.cache/jpl29-' + id + '.json';
	if (!existsSync(file)) {
		const form = new FormData();
		form.append('format', 'json');
		form.append(
			'input',
			new Blob([
				[
					'!$$SOF',
					"COMMAND='" + targets[id] + "'",
					"OBJ_DATA='NO'",
					"EPHEM_TYPE='OBSERVER'",
					"CENTER='500@399'",
					"TIME_TYPE='TT'",
					"QUANTITIES='31'",
					"ANG_FORMAT='DEG'",
					"EXTRA_PREC='YES'",
					"CSV_FORMAT='YES'",
					"CAL_FORMAT='JD'",
					'TLIST=' + batch.map((t: number) => "'" + t + "'").join('\n')
				].join('\n') + '\n'
			]),
			'input.txt'
		);
		const r = await fetch('https://ssd.jpl.nasa.gov/api/horizons_file.api', { method: 'POST', body: form });
		const { result, error } = await r.json();
		const body = result?.split('$$SOE')[1]?.split('$$EOE')[0];
		if (!body) throw Error(error || result?.slice(0, 350));
		const rows: number[][] = String(body)
			.trim()
			.split('\n')
			.map((line: string) => {
				const v = line
					.split(',')
					.map((s) => s.trim())
					.filter(Boolean);
				return [+v[0], Number(v.at(-2))];
			});
		assert(
			rows.length === batch.length &&
				rows.every(([t, x], i) => Math.abs(t - batch[i]) < 1e-7 && x >= 0 && x < 360)
		);
		writeFileSync(file, JSON.stringify(rows));
	}
	const series: number[][] = JSON.parse(readFileSync(file, 'utf8'));
	assert.equal(series.length, batch.length);
	dates.forEach(([station, t], i) => {
		const points = series.slice(i * 5, i * 5 + 5);
		assert(points.every(([jd], j) => Math.abs(jd - batch[i * 5 + j]) < 1e-7));
		checks.push([id, station, t, ...points.map((p) => p[1])]);
	});
	console.log(id, dates.length);
}
writeFileSync('tests/fixtures/rates29.json', JSON.stringify(checks) + '\n');
