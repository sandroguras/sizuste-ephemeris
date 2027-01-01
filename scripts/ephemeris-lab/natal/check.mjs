import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import Swiss from 'swisseph-wasm';
import * as natal from '../../../.cache/lab/standalone.mjs';
import * as baseline from '../../../.cache/lab/baseline.mjs';
import { systems, norm } from './houses.mjs';
import { createNatal } from './engine.mjs';
const dir = '.cache/lab/';
const read = (file) => JSON.parse(readFileSync(dir + file));
const meta = read('natal.json'),
	bytes = readFileSync(dir + 'natal.bin');
const engine = createNatal(meta, bytes);
natal.initEphemeris(meta, bytes);
assert.throws(() => createNatal(meta, bytes.subarray(1)));
await baseline.initEphemeris();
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
const all = { asteroids: ['ceres', 'pallas', 'juno', 'vesta'], disabled: [], orbs: {} };
const names = meta.names.filter((body) => body !== 'true-node');
const ids = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 15, 17, 18, 19, 20];
const diff = (a, b) => Math.abs(norm(a - b + 180) - 180) * 3600;
const stats = (v) => {
	assert.ok(v.length && v.every(Number.isFinite));
	const a = v.toSorted((x, y) => x - y);
	return [a.length, ...[0.5, 0.95, 1].map((p) => a[Math.ceil(p * a.length) - 1])];
};
const report = {};
const test = read('natal-test.json');
assert.equal(test.length, 493);
for (const [key, fn] of Object.entries({
	natal: (jd, i) => engine.bodyTT(jd, names[i]).lon,
	swiss: (jd, i) => sw.calc(jd, ids[i], 258).longitude,
	swissCenters: (jd, i) => sw.calc(jd, ids[i], 258 + (i >= 5 && i <= 9 ? 1048576 : 0)).longitude
})) {
	const errors = test.map(({ jd, longitudes }) => longitudes.map((v, i) => diff(fn(jd, i), v)));
	report[key] = {
		all: stats(errors.flat()),
		worstPerChart: stats(errors.map((a) => Math.max(...a))),
		byBody: Object.fromEntries(names.map((name, i) => [name, stats(errors.map((row) => row[i]))]))
	};
}
assert.ok(report.natal.all[3] < 1);
report.aspectDifferences = [];
report.houses = {};
const latitudes = [0, 9, -18, 23.5, -33, 47, -61, 65, -66.49, 66.5, -69, 75, -81, 88];
const comparisons = {
	charts: 0,
	pointCount: 0,
	differentSigns: 0,
	differentHouses: 0,
	differentDirections: 0,
	differentAspectSets: 0,
	differentApplying: 0
};
const points = {};
const signature = (c) =>
	c.aspects
		.map((a) => [a.a, a.b, a.type].join('/'))
		.sort()
		.join(',');
for (const houseSystem of systems) {
	const errors = [];
	for (let i = 0; i < 280; i++) {
		const jdUT = meta.start + 0.123 + ((i * 401) % 73414);
		const lat = latitudes[i % latitudes.length],
			lon = ((i * 73) % 360) - 180;
		for (const zodiac of ['tropical', 'sidereal-lahiri']) {
			const settings = { houseSystem, zodiac, node: i % 3 ? 'true' : 'mean', advanced: all };
			const input = { jdUT, lat, lon, timeKnown: true, settings };
			const a = natal.buildChart(input),
				b = baseline.buildChart(input);
			assert.equal(a.points.length, 21);
			assert.equal(a.cusps.length, 12);
			assert.equal(a.houseSystemUsed, b.houseSystemUsed);
			for (let j = 0; j < 12; j++) errors.push(diff(a.cusps[j], b.cusps[j]));
			for (const [j, p] of a.points.entries()) {
				const q = b.points[j];
				assert.ok(Number.isFinite(p.lon) && Number.isFinite(p.speed) && p.house >= 1 && p.house <= 12);
				assert.equal(p.id, q.id);
				(points[p.id] ??= []).push(diff(p.lon, q.lon));
				comparisons.pointCount++;
				comparisons.differentSigns += Number(p.sign !== q.sign);
				comparisons.differentHouses += Number(p.house !== q.house);
				comparisons.differentDirections += Number(p.retrograde !== q.retrograde);
			}
			comparisons.charts++;
			if (signature(a) !== signature(b)) {
				comparisons.differentAspectSets++;
				const only = (x, y) =>
					x.aspects.filter((p) => !y.aspects.some((q) => p.a === q.a && p.b === q.b && p.type === q.type));
				report.aspectDifferences.push({ i, houseSystem, zodiac, natal: only(a, b), swiss: only(b, a) });
			} else if (
				a.aspects.some(
					(p) =>
						b.aspects.find((q) => q.a === p.a && q.b === p.b && q.type === p.type)?.applying !== p.applying
				)
			)
				comparisons.differentApplying++;
		}
	}
	report.houses[houseSystem] = stats(errors);
}
assert.equal(comparisons.differentSigns + comparisons.differentHouses + comparisons.differentDirections, 0);
report.comparison = comparisons;
report.pointDiff = Object.fromEntries(Object.entries(points).map(([k, v]) => [k, stats(v)]));
const vedic = [];
for (const c of JSON.parse(readFileSync('tests/reference/vedic.json'))) {
	const chart = natal.buildVedicChart({
		jdUT: Date.parse(c.utc) / 86400000 + 2440587.5,
		lat: c.lat,
		lon: c.lon,
		node: c.node,
		day: null
	});
	for (const [id, p] of Object.entries(c.points)) {
		const point = id === 'lagna' ? chart.lagna : chart.grahas.find((g) => g.id === id);
		const d = diff(point.lon, p.sign * 30 + p.deg + p.min / 60);
		assert.ok(d <= (id === 'lagna' ? 180 : 90));
		assert.deepEqual(point.nakshatras, [p.nakshatra]);
		assert.equal(point.pada, p.pada);
		vedic.push(d);
	}
}
report.vedic = stats(vedic);
for (const jdUT of [meta.start, 2451545, meta.end - 1 / 86400]) {
	const settings = { houseSystem: 'placidus', node: 'mean', zodiac: 'tropical' };
	const input = { jdUT, lat: 0, lon: 0, settings };
	const unknown = natal.buildChart({ ...input, timeKnown: false });
	assert.ok(unknown.points.length === 13 && unknown.cusps === null && unknown.points.every((p) => p.house === null));
	const advanced = { ...all, disabled: ['square'], orbs: { trine: 0 } };
	assert.ok(
		natal
			.buildChart({ ...input, timeKnown: true, settings: { ...settings, advanced } })
			.aspects.every((a) => a.type !== 'square' && (a.type !== 'trine' || a.orb === 0))
	);
}
writeFileSync(dir + 'chart-check.json', JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, (_, v) => (typeof v === 'number' ? +v.toFixed(4) : v)));
