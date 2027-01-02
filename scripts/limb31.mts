// SPDX-License-Identifier: GPL-3.0-only
// Separate velocity model error from finite-difference error near solar conjunctions.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import Swiss from 'swisseph-wasm';
import { dailyLongitudeTT, preciseLongitudeTT } from '../index.mjs';
import { request } from './horizons30.mts';

const MODELS = ['daily', 'precise', 'swiss'] as const;
const STEPS = ['1/8', '1/32', '1/64'] as const;
type Model = (typeof MODELS)[number];
type Step = (typeof STEPS)[number];
type Stencil = [number, number, number, number, number];
type Position = { lon: number; speed: number };
type Errors = Record<Model, Record<Step, number>>;
type Case = { id: number; jdTT: number; reference: Record<Step, number>; speed: Errors; stencil: Errors };

const DAYS: Record<Step, number> = { '1/8': 1 / 8, '1/32': 1 / 32, '1/64': 1 / 64 };
// Both fine stencils share these samples, in units of 1/64 day.
const OFFSETS = [-4, -2, -1, 0, 1, 2, 4];
const WORST = 8;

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
/** Centered five-point derivative in arcsec/day, safe across 0 degrees. */
function derivative(lon: Stencil, h: number): number {
	const [a, b, , d, e] = lon.map((v) => gap(v, lon[2]));
	return ((a - 8 * b + 8 * d - e) / (12 * h)) * 3600;
}
function perStep(value: (step: Step) => number): Record<Step, number> {
	return { '1/8': value('1/8'), '1/32': value('1/32'), '1/64': value('1/64') };
}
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

const epochs = JSON.parse(readFileSync('tests/fixtures/velocity30.json', 'utf8')) as number[][];
assert.equal(epochs.length, 321, 'velocity30 epoch count');
assert(epochs.every((row) => row.length === 7 && row.every(Number.isFinite)));

mkdirSync('.cache', { recursive: true });
const fixture: number[][] = [];
for (const id of new Set(epochs.map((row) => row[0]))) {
	const group = epochs.filter((row) => row[0] === id);
	const rows = await request(
		id,
		group.flatMap(([, t]) => OFFSETS.map((k) => t + k / 64))
	);
	group.forEach(([, t], i) => {
		const start = i * OFFSETS.length;
		fixture.push([id, t, ...rows.slice(start, start + OFFSETS.length).map((row) => row[1])]);
	});
}
assert.equal(fixture.length, epochs.length);

const coarse = new Map(epochs.map(([id, t, ...lon]) => [`${id}:${t}`, lon]));
let maxCenterDifference = 0;
const cases = fixture.map(([id, t, ...fine]): Case => {
	const wide = coarse.get(`${id}:${t}`);
	assert(wide && wide.length === 5 && fine.length === 7);
	const difference = Math.abs(gap(fine[3], wide[2])) * 3600;
	maxCenterDifference = Math.max(maxCenterDifference, difference);
	// A larger change means the two reference series came from different JPL solutions.
	assert(difference < 0.001, `JPL center changed for body ${id} at ${t}`);

	const samples: Record<Step, Stencil> = {
		'1/8': [wide[0], wide[1], wide[2], wide[3], wide[4]],
		'1/32': [fine[0], fine[1], fine[3], fine[5], fine[6]],
		'1/64': [fine[1], fine[2], fine[3], fine[4], fine[5]]
	};
	const reference = perStep((step) => derivative(samples[step], DAYS[step]));
	const speed = perModel((name) => {
		const value = models[name](t, id).speed * 3600;
		return perStep((step) => value - reference[step]);
	});
	// The same stencil on model longitudes cancels most of the truncation error.
	const stencil = perModel((name) =>
		perStep((step) => {
			const h = DAYS[step];
			const at = (k: number) => models[name](t + k * h, id).lon;
			return derivative([at(-2), at(-1), at(0), at(1), at(2)], h) - reference[step];
		})
	);
	return { id, jdTT: t, reference, speed, stencil };
});

const roundSteps = (x: Record<Step, number>) => perStep((step) => round(x[step]));
const roundErrors = (x: Errors) => perModel((name) => roundSteps(x[name]));
function worst(name: Model, step: Step) {
	return [...cases]
		.sort((a, b) => Math.abs(b.speed[name][step]) - Math.abs(a.speed[name][step]))
		.slice(0, WORST)
		.map(({ id, jdTT, reference, speed, stencil }) => ({
			id,
			jdTT,
			reference: roundSteps(reference),
			speedError: roundErrors(speed),
			stencilError: roundErrors(stencil)
		}));
}
const summary = (kind: 'speed' | 'stencil') =>
	perModel((name) =>
		Object.fromEntries(STEPS.map((step) => [step, stats(cases.map((row) => row[kind][name][step]))]))
	);

const report = {
	velocityUnit: 'arcsec/day',
	stepUnit: 'TT day',
	epochs: cases.length,
	swissCallsVerified: verifiedCalls,
	maxCenterDifferenceArcsec: round(maxCenterDifference),
	// JPL prints 1e-7 degrees. Each of four samples can be wrong by half a digit.
	referenceRoundingBound: perStep((step) => round(((0.5e-7 * 18) / (12 * DAYS[step])) * 3600)),
	referenceChange: {
		'1/8 to 1/32': stats(cases.map((row) => row.reference['1/8'] - row.reference['1/32'])),
		'1/32 to 1/64': stats(cases.map((row) => row.reference['1/32'] - row.reference['1/64']))
	},
	speedError: summary('speed'),
	stencilError: summary('stencil'),
	// Signed errors, model minus JPL, ranked by speed error at each step.
	worst: perModel((name) => Object.fromEntries(STEPS.map((step) => [step, worst(name, step)])))
};

writeFileSync(
	'tests/fixtures/limb31.json',
	JSON.stringify({ columns: ['id', 'jdTT', ...OFFSETS.map((k) => `lon${k < 0 ? '' : '+'}${k}/64`)], rows: fixture }) +
		'\n'
);
writeFileSync('benchmarks/limb31.json', JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ ...report, worst: perModel((name) => report.worst[name]['1/32'][0]) }, null, 2));
