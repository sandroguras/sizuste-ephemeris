// Optional benchmark only. Both engines receive the same J2000 ICRS rows.
import Swiss from 'swisseph-wasm';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { starCatalog, fixedStarTT, findStarOccultations, asteroidTT, asteroids } from '../index.mjs';
import stars from '../tests/fixtures/stellar.json' with { type: 'json' };
import events from '../tests/fixtures/stellar-occultations.json' with { type: 'json' };
import minor from '../tests/fixtures/minor.json' with { type: 'json' };
const sw = new Swiss();
await sw.initSwissEph();
const fs = sw.SweModule.FS;
const get = (name) => Object.values(starCatalog()).find((s) => s.name === name);
const label = (name, still = false) => (still ? 'Static' : 'Moving') + name.replace(/[^A-Za-z]/g, '');
function sexagesimal(value) {
	const a = Math.abs(value),
		b = Math.floor(a),
		c = Math.floor((a - b) * 60);
	return [(value < 0 ? '-' : '') + b, c, (a - b - c / 60) * 3600];
}
const lines = [];
for (const name of new Set(stars.map((r) => r[0]))) {
	const p = get(name);
	for (const still of [false, true]) {
		const code = label(name, still);
		lines.push(
			[
				code,
				code,
				'ICRS',
				...sexagesimal(p.ra / 15),
				...sexagesimal(p.dec),
				...(still ? [0, 0, 0] : [p.pmRa, p.pmDec, p.radialVelocity]),
				p.parallax,
				p.mag
			].join(',')
		);
	}
}
fs.writeFile('/sweph/sefstars.txt', lines.join('\n') + '\n');
const rad = Math.PI / 180;
const sep = (a, b, c, d) =>
	(2 *
		Math.asin(
			Math.hypot(
				Math.sin(((b - d) * rad) / 2),
				Math.sqrt(Math.cos(b * rad) * Math.cos(d * rad)) * Math.sin(((a - c) * rad) / 2)
			)
		) *
		3600000) /
	rad;
const stats = (values) => {
	const x = values.map(Math.abs).sort((a, b) => a - b),
		n = x.length;
	assert(n && x.every(Number.isFinite));
	return {
		n,
		median: (x[Math.floor((n - 1) / 2)] + x[Math.floor(n / 2)]) / 2,
		p95: x[Math.ceil(0.95 * n) - 1],
		max: x[n - 1]
	};
};
const report = {};
function positions(native) {
	const errors = [],
		motion = [];
	for (const [name, t, a, b, c, d] of stars) {
		const row = get(name);
		const at = (still) => {
			if (native) {
				const p = sw.fixstar2(label(name, still), t, 2050);
				if (!p) throw Error('Missing Swiss star ' + name);
				return [p[0], p[1]];
			}
			const p = fixedStarTT(t, still ? { ...row, pmRa: 0, pmDec: 0, radialVelocity: 0 } : row);
			return [p.ra, p.dec];
		};
		const [x, y] = at(false),
			[u, v] = at(true);
		errors.push(sep(a, b, x, y));
		// Vector displacement of the moving star relative to its static twin.
		const xyz = (ra, dec) => [
			Math.cos(ra * rad) * Math.cos(dec * rad),
			Math.sin(ra * rad) * Math.cos(dec * rad),
			Math.sin(dec * rad)
		];
		const vec = xyz(x, y),
			zero = xyz(u, v),
			ref = xyz(a, b),
			base = xyz(c, d);
		motion.push((Math.hypot(...vec.map((z, i) => z - zero[i] - ref[i] + base[i])) * 3600000) / rad);
	}
	return { apparentMas: stats(errors), motionMas: stats(motion) };
}
for (const native of [false, true]) console.log((report[native ? 'swiss' : 'sizuste'] = positions(native)));
fs.mkdir('/sweph/ast0');
mkdirSync('.cache/swiss16', { recursive: true });
for (const id of Object.keys(asteroids)) {
	const file = 'se' + id.padStart(5, '0') + 's.se1',
		path = '.cache/swiss16/' + file;
	if (!existsSync(path)) {
		const res = await fetch('https://ephe.scryr.io/ephe/ast0/' + file);
		assert(res.ok);
		writeFileSync(path, new Uint8Array(await res.arrayBuffer()));
	}
	fs.writeFile('/sweph/ast0/' + file, readFileSync(path));
}
for (const native of [false, true]) {
	const all = [],
		byId = {};
	for (const [id, rows] of minor) {
		const errors = [];
		for (const [t, x, y] of rows) {
			// The short Swiss files stop during 2100. Compare only common epochs.
			if (t >= 2488122.5) continue;
			const p = native ? sw.calc(t, 10000 + id, 2050) : asteroidTT(t, id);
			errors.push(sep(x, y, native ? p.longitude : p.ra, native ? p.latitude : p.dec));
		}
		byId[id] = stats(errors);
		all.push(...errors);
	}
	console.log((report[native ? 'swiss' : 'sizuste'].asteroidMas = { ...stats(all), byId }));
}
// The C function accepts a writable star-name buffer of 256 bytes.
function next(t, name) {
	const m = sw.SweModule;
	const buf = m._malloc(256),
		out = m._malloc(80),
		err = m._malloc(256);
	try {
		m.stringToUTF8(label(name), buf, 256);
		const code = m.ccall('swe_lun_occult_when_glob', 'number', Array(8).fill('number'), [
			t,
			0,
			buf,
			2,
			0,
			out,
			0,
			err
		]);
		if (code <= 0) throw Error(m.UTF8ToString(err));
		return m.HEAPF64[out / 8];
	} finally {
		m._free(buf);
		m._free(out);
		m._free(err);
	}
}
for (const native of [false, true]) {
	const errors = [],
		extra = [],
		missing = [];
	for (const name of new Set(events.map((r) => r[0]))) {
		const times = [];
		if (native) {
			let t = 2451543.5;
			while (t < 2462502.5) {
				const u = next(t, name);
				assert(u > t);
				const tt = u + sw.deltat_ex(u, 2);
				if (tt >= 2451544.5 && tt < 2462502.5) times.push(tt);
				t = u + 1;
			}
		} else times.push(...findStarOccultations(name, 2451544.5, 2462502.5).map((e) => e.jdTT));
		for (const [, t] of events.filter((r) => r[0] === name)) {
			const i = times.findIndex((x) => Math.abs(x - t) < 0.25);
			if (i < 0) missing.push([name, t]);
			else errors.push((times.splice(i, 1)[0] - t) * 86400);
		}
		extra.push(...times.map((t) => [name, t]));
	}
	console.log((report[native ? 'swiss' : 'sizuste'].peakSeconds = { ...stats(errors), extra, missing }));
}
// Warm batches, alternating order. Exclude reference matching and setup.
const targets = stars.map(([name, t]) => [name, t, label(name)]);
const samples = minor.flatMap(([id, rows]) => rows.filter(([t]) => t < 2488122.5).map(([t]) => [id, t]));
const names = [...new Set(events.map((r) => r[0]))];
function batch(native, task) {
	let total = 0;
	if (task === 'stars')
		for (const [name, t, code] of targets)
			total += native ? sw.fixstar2(code, t, 2050)[0] : fixedStarTT(t, name).ra;
	if (task === 'asteroids')
		for (const [id, t] of samples) total += native ? sw.calc(t, id + 10000, 2050).longitude : asteroidTT(t, id).ra;
	if (task === 'occultations')
		for (const name of names) {
			if (native) {
				let t = 2451543.5;
				while (t < 2462502.5) {
					const u = next(t, name);
					assert(u > t);
					const tt = u + sw.deltat_ex(u, 2);
					if (tt >= 2451544.5 && tt < 2462502.5) total++;
					t = u + 1;
				}
			} else total += findStarOccultations(name, 2451544.5, 2462502.5).length;
		}
	assert(Number.isFinite(total) && total > 0);
}
report.warmMs = {};
for (const task of ['stars', 'asteroids', 'occultations']) {
	const times = [[], []];
	for (let i = -1; i < 6; i++)
		for (const k of i % 2 ? [1, 0] : [0, 1]) {
			const now = performance.now();
			batch(k, task);
			if (i >= 0) times[k].push(performance.now() - now);
		}
	report.warmMs[task] = { sizuste: stats(times[0]).median, swiss: stats(times[1]).median, runs: times };
}
console.log(report.warmMs);
writeFileSync('benchmarks/stellar.json', JSON.stringify(report, null, 2) + '\n');
