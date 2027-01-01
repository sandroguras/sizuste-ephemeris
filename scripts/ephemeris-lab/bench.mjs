import { benchmark } from './timing.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync, brotliCompressSync } from 'node:zlib';
import { cpus } from 'node:os';
import assert from 'node:assert/strict';
import Swiss from 'swisseph-wasm';
import { makeMotion, toTT } from './longitude.mjs';
const dir = '.cache/lab/';
const data = (file) => readFileSync(dir + file);
const meta = JSON.parse(data('series.json'));
const { names, start, end } = meta;
const bytes = data('series.bin');
const beforeDecode = performance.now();
const state = makeMotion(meta, bytes);
const directTT = (jd, id) => state(jd, id).lon;
const decodeMs = performance.now() - beforeDecode;
assert.throws(() => makeMotion(meta, bytes.subarray(0, 100)));
const fast = (jd, id) => directTT(toTT(meta, jd), id);
assert.throws(() => fast(start - 1, 0));
assert.throws(() => fast(end, 0));
for (const date of [start, end - 1 / 86400]) for (let id = 0; id < 10; id++) assert.ok(Number.isFinite(fast(date, id)));
assert.throws(() => fast(start, 10));
const sw = new Swiss();
await sw.initSwissEph();
const swiss = (jd, id) => sw.calc_ut(jd, id, 258)[0];
const original = sw.SweModule.ccall;
let checked = 0;
sw.SweModule.ccall = function (...args) {
	const flag = original.apply(this, args);
	if (['swe_calc_ut', 'swe_calc'].includes(args[0])) {
		assert.ok(flag >= 0 && (flag & 7) === 2, 'Swiss data unavailable');
		checked++;
	}
	return flag;
};
const report = { decodeMs, node: process.version, cpu: cpus()[0].model, version: sw.version(), scores: {} };
const quantile = (a, p) => a[Math.ceil(p * a.length) - 1];
function stats(values) {
	if (!values.length) return null;
	const signed = values.toSorted((a, b) => a - b);
	const abs = values.map(Math.abs).sort((a, b) => a - b);
	return {
		count: abs.length,
		biasMedian: quantile(signed, 0.5),
		median: quantile(abs, 0.5),
		p95: quantile(abs, 0.95),
		max: abs.at(-1)
	};
}
function score(key, rows, methods) {
	const result = {};
	for (const [name, fn] of Object.entries(methods)) {
		const errors = rows.map((row) => {
			const value = fn(row.jd, row.id, row);
			assert.ok(value >= 0 && value < 360);
			return (((value - row.lon + 540) % 360) - 180) * 3600;
		});
		const failures = errors.filter(
			(e, i) =>
				Math.abs(e) >= (rows[i].id === 1 ? (rows[i].jd < 2461406.5 ? 2 : 15) : rows[i].jd < 2461406.5 ? 1 : 2)
		).length;
		result[name] = {
			...stats(errors),
			failures,
			byBody: Object.fromEntries(
				names.map((body, id) => [body, stats(errors.filter((_, i) => rows[i].id === id))])
			)
		};
	}
	report.scores[key] = result;
}
const fixtures = JSON.parse(readFileSync('tests/fixtures/horizons.json'))
	.map(({ instant, body, lon }) => ({
		jd: Date.parse(instant.replace(' ', 'T') + ':00Z') / 86400000 + 2440587.5,
		id: names.indexOf(body),
		lon
	}))
	.filter((r) => r.id >= 0);
assert.equal(fixtures.length, 100);
score('fixtures', fixtures, { fast, swiss });
const fresh = JSON.parse(data('horizons.json'));
assert.equal(fresh.length, 4250);
const swissMatchedTT = (jd, id) => sw.calc(toTT(meta, jd), id, 258).longitude;
score('horizons', fresh, { fast, swiss, swissMatchedTT });
const stress = JSON.parse(data('stress.json'));
assert.equal(stress.length, 85);
score('stressTT', stress, { directTT, swissMatchedTT: (jd, id) => sw.calc(jd, id, 258).longitude });
assert.equal(JSON.parse(data('validation.json')).length, 4240);
score('validation', JSON.parse(data('validation.json')), { fast, swiss, swissMatchedTT });
score(
	'through2026',
	fresh.filter((r) => r.jd < 2461406.5),
	{ fast, swiss }
);
score(
	'future',
	fresh.filter((r) => r.jd >= 2461406.5),
	{ fast, swiss }
);
const holdout = new Float64Array(data('holdout.bin').buffer);
const rows = [];
for (let i = 0; i < holdout.length; i += 11) {
	for (let id = 0; id < 10; id++) rows.push({ jd: holdout[i], lon: holdout[i + 1 + id], id });
}
const barycentric = makeMotion({ ...meta, centers: {} }, bytes);
score('skyfield', rows, { fit: (jd, id) => barycentric(jd, id).lon });

const { grid, finalGrid, motion } = JSON.parse(data('motion.json'));
assert.equal(grid.length, 5360);
assert.equal(motion.length, 544);
const swissState = (jd, id) => {
	const r = sw.calc(jd, id, 258);
	return { lon: r.longitude, speed: r.longitudeSpeed, retrograde: r.longitudeSpeed < 0 };
};
assert.equal(finalGrid.length, 6480);
score('finalTT', finalGrid, { directTT, swissMatchedTT: (jd, id) => swissState(jd, id).lon });
score('developmentTT', grid, { directTT, swissMatchedTT: (jd, id) => swissState(jd, id).lon });
// Search within the five samples spanning ±0.1 day around each station.
function station(speed) {
	let lo = -0.1,
		hi = 0.1;
	const rising = speed(lo) < 0;
	assert.notEqual(rising, speed(hi) < 0);
	for (let i = 0; i < 32; i++) {
		const mid = (lo + hi) / 2;
		if (speed(mid) < 0 === rising) lo = mid;
		else hi = mid;
	}
	return (lo + hi) / 2;
}
report.motion = {};
for (const [key, fn] of Object.entries({ prototype: state, swiss: swissState })) {
	const errors = [],
		stations = [],
		stationRates = [];
	let wrong = 0;
	for (const r of motion) {
		const v = fn(r.jd, r.id);
		assert.ok(Number.isFinite(v.speed));
		const error = (v.speed - r.speed) * 3600;
		if (r.station) {
			stationRates.push(error);
			const reference = station((t) => r.speed + t * (r.acceleration + t * (r.quadratic + t * r.cubic)));
			const predicted = station((t) => fn(r.jd + t, r.id).speed);
			stations.push((predicted - reference) * 1440);
		} else {
			errors.push(error);
			const expectedRetrograde = r.speed < 0;
			if (v.retrograde !== expectedRetrograde) wrong++;
		}
	}
	assert.equal(stations.length, 64);
	report.motion[key] = {
		rates: stats(errors),
		wrong,
		stationRates: stats(stationRates),
		estimatedMinutes: stats(stations)
	};
}
const jumps = [],
	angles = [];
for (let center = start + meta.width; center < end; center += meta.width)
	for (const jd of [center - meta.overlap, center, center + meta.overlap]) {
		for (let id = 0; id < 10; id++) {
			const l = state(jd - 1e-9, id),
				r = state(jd, id);
			jumps.push((r.speed - l.speed) * 3600);
			angles.push((((r.lon - l.lon + 540) % 360) - 180) * 3600);
		}
	}
report.boundaries = { angles: stats(angles), rates: stats(jumps) };
assert.ok(report.boundaries.angles.max < 0.001 && report.boundaries.rates.max < 0.001);
report.checked = checked;
sw.SweModule.ccall = original;
report.ms = benchmark(state, sw);
function size(files) {
	const sum = (fn) => files.reduce((total, f) => total + fn(f).length, 0);
	return {
		raw: sum((f) => f),
		gzip: sum((f) => gzipSync(f, { level: 9 })),
		brotli: sum((f) => brotliCompressSync(f))
	};
}
report.bytes = {
	fast: size([data('series.bin'), data('series.json'), readFileSync('scripts/ephemeris-lab/longitude.mjs')]),
	swissAssetsOnly: size(
		['data', 'wasm'].map((ext) => readFileSync('node_modules/swisseph-wasm/wasm/swisseph.' + ext))
	)
};
writeFileSync(dir + 'results.json', JSON.stringify(report, null, 2) + '\n');
console.log(
	JSON.stringify(report, (key, v) => (key === 'byBody' ? undefined : typeof v === 'number' ? +v.toFixed(5) : v))
);
