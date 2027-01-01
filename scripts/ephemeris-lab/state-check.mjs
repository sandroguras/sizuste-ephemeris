import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import Swiss from 'swisseph-wasm';
import { makeMotion, illumination } from './longitude.mjs';
const dir = '.cache/lab/';
const read = (file) => JSON.parse(readFileSync(dir + file));
const meta = read('series.json');
const state = makeMotion(meta, readFileSync(dir + 'series.bin'));
const sw = new Swiss();
await sw.initSwissEph();
const fs = sw.SweModule.FS;
fs.mkdir('/sweph/sat');
for (let id = 5; id <= 9; id++) {
	const file = 'sepm9' + id + '99.se1';
	fs.writeFile('/sweph/sat/' + file, readFileSync(dir + file));
}
const original = sw.SweModule.ccall;
sw.SweModule.ccall = function (...args) {
	const flag = original.apply(this, args);
	if (args[0] === 'swe_calc') assert.ok(flag >= 0 && (flag & 7) === 2);
	return flag;
};
const swiss = (jd, id, eq, center = false) => {
	const flags = 258 + (center && id >= 5 ? 1048576 : 0);
	const r = sw.calc(jd, id, flags);
	const e = eq ? sw.calc(jd, id, flags + 2048) : null;
	return {
		lon: r.longitude,
		lat: r.latitude,
		distance: r.distance,
		speed: r.longitudeSpeed,
		latSpeed: r.latitudeSpeed,
		distanceSpeed: r.distanceSpeed,
		ra: e?.longitude,
		dec: e?.latitude
	};
};
const wrap = (x) => ((x + 540) % 360) - 180;
function stats(values) {
	assert.ok(values.length && values.every(Number.isFinite));
	const a = values.map(Math.abs).sort((a, b) => a - b);
	return [a.length, ...[0.5, 0.95, 1].map((q) => a[Math.ceil(a.length * q) - 1])];
}
function zero(fn) {
	let a = -0.1,
		b = 0.1;
	const sign = fn(a) < 0;
	if (sign === fn(b) < 0) return null;
	for (let i = 0; i < 32; i++) {
		const mid = (a + b) / 2;
		if (fn(mid) < 0 === sign) a = mid;
		else b = mid;
	}
	return (a + b) / 2;
}
// Differentiate a quartic through the five centered samples. Compare
// two spacings to estimate sensitivity to Horizons rounding.
function derivative(rows, col, wide = false) {
	const h = wide ? 0.1 : 0.05;
	const [a, b, , d, e] = (wide ? [0, 1, 3, 5, 6] : [1, 2, 3, 4, 5]).map((i) => wrap(rows[i][col] - rows[3][col]));
	return (t) => {
		const x = t / h;
		return (
			((8 * (d - b) - e + a) / 12 +
				x * ((16 * (b + d) - a - e) / 12 + x * ((e - a - 2 * (d - b)) / 4 + (x * (a + e - 4 * (d + b))) / 6))) /
			h
		);
	};
}
const final = process.argv.includes('--final');
const samples = read(final ? 'state-final.json' : 'state-reference.json');
assert.equal(samples.length, 288);
const report = {};
for (const [key, fn] of Object.entries({
	prototype: state,
	swiss,
	swissCenter: (jd, id, eq) => swiss(jd, id, eq, true)
})) {
	const errors = {},
		events = [];
	let misses = 0,
		wrong = 0;
	const add = (name, e) => (errors[name] ??= []).push(e);
	for (const { id, station, rows } of samples) {
		const [jd, ra, dec, dist, rate, lon, lat] = rows[3];
		if (station) {
			const a = zero(derivative(rows, 5)),
				b = zero(derivative(rows, 5, true)),
				predicted = zero((t) => fn(jd + t, id).speed);
			assert.ok(a !== null && b !== null);
			if (predicted === null) {
				misses++;
				continue;
			}
			events.push({ id, error: (predicted - a) * 86400, wide: (predicted - b) * 86400, spread: (a - b) * 86400 });
			continue;
		}
		const v = fn(jd, id, true);
		const speed = derivative(rows, 5)(0);
		if (v.speed < 0 !== speed < 0) wrong++;
		for (const [name, value] of Object.entries({ lon, lat, ra, dec })) add(name, wrap(v[name] - value) * 3600);
		add('distanceKm', (v.distance - dist) * 149597870.7);
		add('rangeRateMps', 1000 * ((v.distanceSpeed * 149597870.7) / 86400 - rate));
		add('speed', (v.speed - speed) * 3600);
		add('latSpeed', (v.latSpeed - derivative(rows, 6)(0)) * 3600);
	}
	report[key] = {
		misses,
		wrong,
		regular: Object.fromEntries(Object.entries(errors).map(([k, v]) => [k, stats(v)])),
		seconds: stats(events.map((r) => r.error)),
		wideSeconds: stats(events.map((r) => r.wide)),
		sensitivity: stats(events.map((r) => r.spread)),
		byBody: Object.fromEntries(
			meta.names
				.slice(2)
				.map((body, i) => [body, stats(events.filter((r) => r.id === i + 2).map((r) => r.error))])
		)
	};
}
for (const jd of [meta.start, meta.end, 2451545]) {
	const sun = state(jd, 0);
	for (let id = 1; id < 10; id++) {
		const fraction = illumination(sun, state(jd, id));
		assert.ok(fraction >= 0 && fraction <= 1);
	}
}
writeFileSync(dir + (final ? 'states-final.json' : 'states.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, (_, v) => (typeof v === 'number' ? +v.toFixed(5) : v)));
