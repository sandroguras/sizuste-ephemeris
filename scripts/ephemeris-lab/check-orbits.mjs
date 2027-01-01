import { readFileSync, writeFileSync } from 'node:fs';
import { brotliCompressSync } from 'node:zlib';
import assert from 'node:assert/strict';
import Swiss from 'swisseph-wasm';
import { makeHeliocentric, makeMotion, illumination } from './longitude.mjs';
import { findStations } from './stations.mjs';
const dir = '.cache/lab/';
const read = (name) => readFileSync(dir + name);
const meta = JSON.parse(read('series.json'));
const state = makeMotion(meta, read('series.bin'));
const orbit = makeHeliocentric(meta, JSON.parse(read('orbits.json')), read('orbits.bin'));
const sw = new Swiss();
await sw.initSwissEph();
const { start, end } = meta;
const report = { counts: {}, orbit: {}, illumination: 0 };
const norm = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]));
const swiss = (jd, id) => ({ retrograde: sw.calc(jd, id, 258).longitudeSpeed < 0 });
for (const id of [14, 2, 3, 4, 5, 6, 7, 8, 9]) {
	if (id !== 14) {
		const target = [199, 299, 499, 599, 699, 799, 899, 999][id - 2];
		const scan = JSON.parse(read('state-' + target + '-scan.json'));
		const expected = [];
		let last;
		for (let i = 1; i < scan.length; i++) {
			const negative = (scan[i][1] - scan[i - 1][1] + 540) % 360 < 180;
			if (i > 1 && last !== negative) expected.push({ jd: scan[i - 1][0], retrograde: negative });
			last = negative;
		}
		const compare = (engine) => {
			const found = findStations(engine, id, scan[0][0] + 1, scan.at(-1)[0] - 1);
			const matched = expected.filter((e) =>
				found.some((f) => f.retrograde === e.retrograde && Math.abs(f.jd - e.jd) < 1.5)
			).length;
			return { missed: expected.length - matched, extra: found.length - matched };
		};
		report.counts[meta.names[id]] = { expected: expected.length, prototype: compare(state), swiss: compare(swiss) };
	}
	const pos = [],
		vel = [];
	for (let j = 0; j < 201; j++) {
		const jd = start + ((end - start) * (j + 0.731)) / 201;
		const r = orbit(jd, id);
		const s = sw.calc(jd, id, 2 + 8 + 16 + 256 + 4096);
		pos.push(norm(r.position, [s.longitude, s.latitude, s.distance]) * 149597870.7);
		vel.push((norm(r.velocity, [s.longitudeSpeed, s.latitudeSpeed, s.distanceSpeed]) * 149597870700) / 86400);
		const h = 0.001;
		const a = orbit(jd - h, id),
			b = orbit(jd + h, id);
		assert.ok(
			norm(
				r.velocity,
				b.position.map((x, k) => (x - a.position[k]) / (2 * h))
			) < 1e-7
		);
		if (id === 14) {
			const phase = illumination(state(jd, 0), state(jd, 1));
			report.illumination = Math.max(
				report.illumination,
				Math.abs(phase - sw.pheno_ut(jd - sw.deltat(jd), 1, 2)[1])
			);
		}
	}
	report.orbit[meta.names[id] ?? 'earth'] = { maxKm: Math.max(...pos), maxMps: Math.max(...vel) };
}
assert.ok(report.illumination < 0.001);
for (let center = start + meta.width; center < end; center += meta.width) {
	for (const jd of [center - 0.5, center, center + 0.5])
		for (let id = 0; id < 10; id++) {
			const a = state(jd - 1e-9, id, true),
				b = state(jd, id, true);
			for (const key of ['lat', 'distance', 'distanceSpeed', 'latSpeed', 'ra', 'dec']) {
				assert.ok(Math.abs(a[key] - b[key]) < 1e-6, key);
			}
		}
}
const km = [],
	mps = [];
for (const [id, jd, pos, vel] of JSON.parse(read('orbit-reference.json'))) {
	const r = orbit(jd, id);
	km.push(norm(r.position, pos) * 149597870.7);
	mps.push((norm(r.velocity, vel) * 149597870700) / 86400);
}
assert.equal(km.length, 1908);
report.horizons = { maxKm: Math.max(...km), maxMps: Math.max(...mps) };
assert.ok(report.horizons.maxKm < 25 && report.horizons.maxMps < 0.5);
console.log(report);
report.optionalBytes = ['orbits.bin', 'orbits.json'].reduce((v, file) => v + brotliCompressSync(read(file)).length, 0);
writeFileSync(dir + 'orbit-report.json', JSON.stringify(report, null, 2) + '\n');
