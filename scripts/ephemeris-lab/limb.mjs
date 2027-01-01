// Probe both sides of the modeled solar limb. Select crossings without JPL input.
import { readFileSync, writeFileSync } from 'node:fs';
import Swiss from 'swisseph-wasm';
import { makeMotion } from './longitude.mjs';
const cache = '.cache/lab/';
const meta = JSON.parse(readFileSync(cache + 'series.json'));
const fn = makeMotion(meta, readFileSync(cache + 'series.bin'));
const sw = new Swiss();
await sw.initSwissEph();
const rows = [];
for (let id = 2; id <= 9; id++) {
	const times = [];
	for (const patch of meta.special) {
		if (Math.floor(patch[0] / meta.blocks) !== id) continue;
		const mid = meta.start + ((patch[0] % meta.blocks) - 0.5) * meta.width;
		const distance = (t) => {
			const x = t / (meta.width / 2 + meta.overlap);
			let v = -10000;
			for (let i = 0; i < 7; i++) v += patch[i + 1] * Math.cos(i * Math.acos(x));
			return v;
		};
		for (let t = -meta.width / 2; t < meta.width / 2; t += 0.05) {
			let lo = t,
				hi = t + 0.05;
			const inside = distance(lo) < 0;
			if (inside === distance(hi) < 0) continue;
			for (let k = 0; k < 30; k++) {
				const m = (lo + hi) / 2;
				if (inside === distance(m) < 0) lo = m;
				else hi = m;
			}
			times.push(mid + (lo + hi) / 2);
		}
		if (times.length >= 8) break;
	}
	if (!times.length) continue;
	const list = times
		.slice(0, 8)
		.flatMap((jd) => [-30, -2, 2, 30].map((m) => jd + m / 1440))
		.sort((a, b) => a - b);
	const query = new URLSearchParams({
		format: 'json',
		COMMAND: "'" + [199, 299, 499, 599, 699, 799, 899, 999][id - 2] + "'",
		OBJ_DATA: 'NO',
		MAKE_EPHEM: 'YES',
		EPHEM_TYPE: 'OBSERVER',
		CENTER: "'500@399'",
		TIME_TYPE: 'TT',
		QUANTITIES: "'31'",
		ANG_FORMAT: 'DEG',
		EXTRA_PREC: 'YES',
		CSV_FORMAT: 'YES',
		CAL_FORMAT: 'JD',
		TLIST: list.map((t) => "'" + t.toFixed(8) + "'").join(',')
	});
	const response = await fetch('https://ssd.jpl.nasa.gov/api/horizons.api?' + query);
	const { result, error } = await response.json();
	const block = result?.split('$$SOE')[1]?.split('$$EOE')[0];
	if (!block) throw Error(error ?? result?.slice(0, 300));
	const lines = block.trim().split('\n');
	if (lines.length !== list.length) throw Error('Wrong sample count');
	for (const [i, line] of lines.entries()) {
		const fields = line
			.split(',')
			.map((s) => s.trim())
			.filter(Boolean);
		const jd = Number(fields[0]),
			lon = Number(fields.at(-2));
		if (!(Math.abs(jd - list[i]) < 1e-7 && lon >= 0 && lon < 360)) throw Error(line);
		const diff = (v) => Math.abs(((v - lon + 540) % 360) - 180) * 3600;
		rows.push({ jd, id, lon, fast: diff(fn(jd, id).lon), swiss: diff(sw.calc(jd, id, 258).longitude) });
	}
}
writeFileSync(cache + 'limb.json', JSON.stringify(rows));
for (const name of ['fast', 'swiss']) {
	const values = rows.map((r) => r[name]).sort((a, b) => a - b);
	console.log(
		name,
		values.length,
		values.filter((v) => v > 0.5).length,
		...[0.5, 0.95, 1].map((p) => values[Math.ceil(values.length * p) - 1])
	);
}
