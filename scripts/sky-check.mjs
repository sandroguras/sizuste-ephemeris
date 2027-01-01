// SPDX-License-Identifier: GPL-3.0-only
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { nextLunarApsis } from '../events.mjs';
import Swiss from 'swisseph-wasm';
import * as sz from '../index.mjs';
const sw = new Swiss();
await sw.initSwissEph();
const fixture = (name) => JSON.parse(readFileSync('tests/fixtures/' + name + '.json'));
const times = fixture('solar-time'),
	rotations = fixture('rotations'),
	refraction = fixture('refraction');
const quantile = (v, q) => v.sort((a, b) => a - b)[Math.ceil(q * v.length) - 1];
const stats = (v) => [0.5, 0.95, 1].map((q) => quantile([...v], q));
const report = {
	node: process.version,
	arch: process.arch,
	comparator: 'swisseph-wasm 0.1.0',
	absoluteDeviation: 'median, p95, max',
	measurements: {}
};
function compare(name, unit, rows, first, second, error) {
	const values = [first, second].map((f) => rows.map((row) => Math.abs(error(f(row), row))));
	assert(values.flat().every(Number.isFinite));
	let sink = 0;
	const durations = [[], []];
	for (let round = 0; round < 16; round++)
		for (const i of round % 2 ? [0, 1] : [1, 0]) {
			const fn = i ? second : first;
			const t = performance.now();
			for (const row of rows) {
				const v = fn(row);
				sink += typeof v === 'number' ? v : v[0];
			}
			const elapsed = performance.now() - t;
			if (round) durations[i].push(elapsed);
		}
	assert(Number.isFinite(sink));
	const result = (i) => ({ error: stats(values[i]), medianBatchMs: quantile(durations[i], 0.5) });
	report.measurements[name] = { unit, n: rows.length, sizuste: result(0), swiss: result(1) };
	console.log(
		name,
		...[0, 1].flatMap((i) => [...result(i).error, result(i).medianBatchMs].map((x) => x.toPrecision(4)))
	);
}
compare(
	'GAST',
	'arcsec',
	times,
	([t]) => sz.siderealTimeUT(t),
	([t]) => sw.sidtime(t) * 15,
	(v, [, g]) => (v - g) * 3600
);
compare(
	'equation',
	'seconds',
	times,
	([t]) => sz.equationOfTime(t),
	([t]) => sw.time_equ(t) * 86400,
	(v, [, , e]) => v - e
);
const local = times.map(([t, , eq], i) => {
	const lon = ((i * 71) % 360) - 180,
		mean = t + lon / 360;
	return [mean, lon, mean + eq / 86400];
});
compare(
	'meanToApparent',
	'seconds',
	local,
	([m, l]) => sz.meanToApparent(m, l),
	([m, l]) => sw.lmt_to_lat(m, l),
	(v, [, , a]) => (v - a) * 86400
);
compare(
	'apparentToMean',
	'seconds',
	local,
	([, l, a]) => sz.apparentToMean(a, l),
	([, l, a]) => sw.lat_to_lmt(a, l),
	(v, [m]) => (v - m) * 86400
);
const rotate = ([v, e]) => sz.rotateSky(v, e),
	baseline = ([v, e]) => sw.cotrans_sp(v, e);
compare(
	'rotation',
	'arcsec',
	rotations,
	rotate,
	baseline,
	([x, y], [, , [a, b]]) => Math.hypot((x - a) * Math.cos((b * Math.PI) / 180), y - b) * 3600
);
compare(
	'rotationRates',
	'arcsec/day',
	rotations,
	rotate,
	baseline,
	(v, [, , r]) => Math.hypot(v[3] - r[3], v[4] - r[4]) * 3600
);
const horizon = rotations.map(([v, , , m, lat, az, alt], i) => {
	const [t, g] = times[i];
	return [v, t, ((m - g + 540) % 360) - 180, lat, az, alt];
});
compare(
	'horizon',
	'arcsec',
	horizon,
	([v, t, l, b]) => sz.toHorizon(v[0], v[1], sz.siderealTimeUT(t, l), b),
	([v, t, l, b]) => {
		const r = sw.azalt(t, 1, [l, b, 0], 1013.25, 15, v);
		return [(r.azimuth + 180) % 360, r.trueAltitude];
	},
	([x, y], [, , , , a, b]) => Math.hypot((((x - a + 540) % 360) - 180) * Math.cos((b * Math.PI) / 180), y - b) * 3600
);
const atm = new Map(
	refraction.map(([pressure, celsius, height]) => [pressure, sz.atmosphere({ pressure, celsius, height })])
);
compare(
	'refraction',
	'arcsec',
	refraction,
	([p, , , a]) => atm.get(p).bending(a),
	([p, t, h, a]) => sw.refrac_extended(a, h, p, t, 0.0065, 1).refraction,
	(v, [, , , , r]) => (v - r) * 3600
);
for (const key of ['sun', 'moon', 'node']) {
	const rows = fixture('crossings').filter(([kind]) => kind === key);
	compare(
		key + 'Crossing',
		'seconds',
		rows,
		([, t, x]) => (key === 'node' ? sz.nextMoonNodeTT(t).jdTT : sz.nextLongitudeTT(t, key === 'moon' ? 1 : 0, x)),
		([, t, x]) =>
			key === 'node' ? sw.mooncross_node(t, 2).jd : key === 'sun' ? sw.solcross(x, t, 2) : sw.mooncross(x, t, 2),
		(v, [, , , r]) => (v - r) * 86400
	);
}
const swissState = (t, id) => {
	const v = sw.calc(t, id, 258);
	return { distanceSpeed: v.distanceSpeed, distance: v.distance };
};
compare(
	'lunarApsis',
	'seconds',
	fixture('apsides'),
	([t]) => sz.nextLunarApsisTT(t).jdTT,
	([t]) => nextLunarApsis(swissState, t).jdTT,
	(v, [, r]) => (v - r) * 86400
);
// Use the C contract (20 output doubles and a separate error string).
// Reuse buffers in the Swiss timing to avoid wrapper allocation overhead.
const wasm = sw.SweModule;
const output = wasm._malloc(20 * 8),
	message = wasm._malloc(256);
function swissDisk(t, id, j) {
	const rc = wasm.ccall(
		'swe_pheno',
		'number',
		['number', 'number', 'number', 'number', 'number'],
		[t, id, 2, output, message]
	);
	if (rc < 0) throw Error('Swiss pheno failed');
	return wasm.HEAPF64[(output >> 3) + j];
}
for (const [name, i, j] of [
	['elongation', 2, 2],
	['phaseAngle', 3, 0],
	['diameter', 4, 3]
]) {
	compare(
		name,
		'arcsec',
		fixture('disks'),
		([t, id]) => sz.phenomenaTT(t, id)[name],
		([t, id]) => swissDisk(t, id, j),
		(v, row) => (v - row[i]) * 3600
	);
}
wasm._free(output);
wasm._free(message);
writeFileSync('benchmarks/sky.json', JSON.stringify(report, null, 2) + '\n');
