// SPDX-License-Identifier: GPL-3.0-only
// Compare the readers and Swiss with an independent reference near solar conjunctions.
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import Swiss from 'swisseph-wasm';
import { dailyLongitudeTT, preciseLongitudeTT } from '../index.mjs';

const MODELS = ['daily', 'precise', 'swiss'] as const;
type Model = (typeof MODELS)[number];
type Position = { lon: number; speed: number };
type Errors = Record<Model, number>;
type Case = { id: number; jdTT: number; convergence: number; horizons: number; position: Errors; speed: Errors };

const WORST = 5;

const swiss = new Swiss() as unknown as {
	initSwissEph(): Promise<void>;
	SweModule: { ccall: (...args: unknown[]) => number };
	calc(t: number, id: number, flags: number): { longitude: number; longitudeSpeed: number };
};
await swiss.initSwissEph();
const module = swiss.SweModule,
	original = module.ccall;
let verifiedCalls = 0;
module.ccall = function (...args) {
	const flags = original.apply(this, args);
	if (args[0] === 'swe_calc') {
		assert(flags >= 0 && (flags & 7) === 2, 'Swiss file fallback');
		verifiedCalls++;
	}
	return flags;
};

const models: Record<Model, (t: number, id: number) => Position> = {
	daily: dailyLongitudeTT,
	precise: preciseLongitudeTT,
	swiss: (t, id) => {
		const before = verifiedCalls;
		const { longitude, longitudeSpeed } = swiss.calc(t, id, 258);
		assert(verifiedCalls > before, 'Swiss flags were not checked');
		return { lon: longitude, speed: longitudeSpeed };
	}
};

const gap = (x: number, y: number) => ((x - y + 540) % 360) - 180;
const round = (x: number) => Number(x.toFixed(6));
function perModel<T>(value: (model: Model) => T): Record<Model, T> {
	return { daily: value('daily'), precise: value('precise'), swiss: value('swiss') };
}
function stats(values: number[]) {
	assert(values.length && values.every(Number.isFinite));
	const x = values.map(Math.abs).sort((a, b) => a - b);
	return {
		count: x.length,
		median: round((x[(x.length - 1) >> 1] + x[x.length >> 1]) / 2),
		p95: round(x[Math.ceil(0.95 * x.length) - 1]),
		max: round(x[x.length - 1])
	};
}

const load = (name: string) => JSON.parse(readFileSync(`tests/fixtures/${name}.json`, 'utf8')) as number[][];
const reference = load('limb34');
const epochs = load('velocity30');
assert.equal(epochs.length, 321, 'velocity30 epoch count');
assert.equal(reference.length, epochs.length, 'limb34 epoch count');

const cases = reference.map((row, i): Case => {
	assert(row.length === 5 && row.every(Number.isFinite), `limb34 row ${i}`);
	assert.deepEqual(row.slice(0, 2), epochs[i].slice(0, 2), `limb34 epoch ${i}`);
	const [id, jdTT, longitude, fine, coarse] = row;
	const at = perModel((name) => models[name](jdTT, id));
	return {
		id,
		jdTT,
		convergence: (fine - coarse) * 3600,
		// velocity30 rows are [id, jdTT, five longitudes], so the center is column 4.
		horizons: gap(longitude, epochs[i][4]) * 3600,
		position: perModel((name) => gap(at[name].lon, longitude) * 3600),
		speed: perModel((name) => (at[name].speed - fine) * 3600)
	};
});

const bodies = [...new Set(cases.map((row) => row.id))];
const summary = (value: (row: Case) => number) => ({
	total: stats(cases.map(value)),
	byBody: Object.fromEntries(bodies.map((id) => [id, stats(cases.filter((row) => row.id === id).map(value))]))
});
const roundErrors = (x: Errors) => perModel((name) => round(x[name]));

// rows are [central separation / solar radius, minimum sampled ratio, farther than Sun].
const geometry = load('limb34-geometry');
assert.equal(geometry.length, cases.length);
assert(geometry.every(([r, m, b]) => r >= m && m > 0 && (b === 0 || b === 1)));
const outside = cases.filter((_, i) => geometry[i][1] > 1);
const overlapping = cases.filter((_, i) => geometry[i][1] <= 1);
const report = {
	outsideDiskSpeed: perModel((name) => stats(outside.map((x) => x.speed[name]))),
	diskSamples: overlapping.map((x) => ({
		id: x.id,
		jdTT: x.jdTT,
		behindSun: geometry[cases.indexOf(x)][2] === 1,
		speed: roundErrors(x.speed)
	})),

	note: 'Independent models with different conventions. Differences are not an accuracy ranking.',
	positionUnit: 'arcsec',
	velocityUnit: 'arcsec/day',
	epochs: cases.length,
	swissCallsVerified: verifiedCalls,
	reference: {
		// |fine - coarse| speed, arcsec/day.
		convergence: summary((row) => row.convergence),
		// Reference longitude minus Horizons, arcsec.
		horizonsPosition: summary((row) => row.horizons)
	},
	position: perModel((name) => summary((row) => row.position[name])),
	speed: perModel((name) => summary((row) => row.speed[name])),
	// Signed differences, model minus reference, ranked by precise speed.
	worstPrecise: [...cases]
		.sort((a, b) => Math.abs(b.speed.precise) - Math.abs(a.speed.precise))
		.slice(0, WORST)
		.map(({ id, jdTT, convergence, horizons, position, speed }) => ({
			id,
			jdTT,
			convergence: round(convergence),
			horizonsPosition: round(horizons),
			position: roundErrors(position),
			speed: roundErrors(speed)
		}))
};

writeFileSync('benchmarks/limb34.json', JSON.stringify(report, null, 2) + '\n');
console.log(
	JSON.stringify(
		{
			convergence: report.reference.convergence.total,
			horizonsPosition: report.reference.horizonsPosition.total,
			position: perModel((name) => report.position[name].total),
			speed: perModel((name) => report.speed[name].total),
			worstPrecise: report.worstPrecise
		},
		null,
		2
	)
);
