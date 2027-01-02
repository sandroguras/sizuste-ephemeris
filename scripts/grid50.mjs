// SPDX-License-Identifier: GPL-3.0-only
// JPL Horizons training grids for the Phase 50 outer planets, in TDB, km and km/s.
// center50-N: planet center from its system barycenter, every two hours in 12 parts.
// planet50-N: planet center from the Sun, daily. The system track is the difference.
// Horizons can take a bare barycenter from another solution, so do not request it.
// Usage: node scripts/grid50.mjs [body ...]
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';

const origin = 2415003.5,
	days = 73440,
	parts = 12,
	dir = '.cache/lab/';
mkdirSync(dir, { recursive: true });

async function grid(name, target, center, first, last, perDay) {
	const path = dir + name + '.bin';
	if (existsSync(path)) return;
	const params = new URLSearchParams({
		format: 'json',
		COMMAND: `'${target}'`,
		CENTER: `'500@${center}'`,
		OBJ_DATA: 'NO',
		EPHEM_TYPE: 'VECTORS',
		VEC_TABLE: '2',
		VEC_CORR: 'NONE',
		REF_PLANE: 'FRAME',
		OUT_UNITS: 'KM-S',
		CSV_FORMAT: 'YES',
		VEC_LABELS: 'NO',
		START_TIME: `'JD${first}'`,
		STOP_TIME: `'JD${last}'`,
		STEP_SIZE: `'${1440 / perDay} m'`
	});
	const response = await fetch('https://ssd.jpl.nasa.gov/api/horizons.api?' + params);
	if (!response.ok) throw Error(name + ' ' + response.status);
	const { result, error } = await response.json();
	const block = result?.split('$$SOE')[1]?.split('$$EOE')[0];
	if (!block) throw Error(error ?? result?.slice(0, 500));
	const lines = block.trim().split('\n');
	if (lines.length !== (last - first) * perDay + 1) throw Error('Incomplete grid ' + name);
	const data = new Float64Array(lines.length * 7);
	for (const [index, line] of lines.entries()) {
		const [jd, , ...fields] = line.split(',');
		const row = [Number(jd), ...fields.slice(0, 6).map(Number)];
		if (row.length !== 7 || !row.every(Number.isFinite) || Math.abs(row[0] - (first + index / perDay)) > 2e-8)
			throw Error(line);
		data.set(row, index * 7);
	}
	writeFileSync(path, data);
	console.log(name, lines.length);
}

const bodies = process.argv.slice(2).map(Number);
for (const body of bodies.length ? bodies : [6, 7, 8, 9]) {
	await grid('planet50-' + body, body * 100 + 99, 10, origin, origin + days, 1);
	const width = days / parts;
	for (let i = 0; i < parts; i++)
		await grid(`center50-${body}-${i}`, body * 100 + 99, body, origin + i * width, origin + (i + 1) * width, 12);
}
