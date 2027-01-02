// SPDX-License-Identifier: GPL-3.0-only
// Compare the readers and Swiss with planet-center references at original and fresh conjunction epochs.
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import Swiss from 'swisseph-wasm';
import { dailyLongitudeTT, preciseLongitudeTT } from '../index.mjs';

const MODELS = ['daily', 'precise', 'swiss'] as const;
type Model = (typeof MODELS)[number];
type Position = { lon: number; speed: number };
type Errors = Record<Model, number>;
type Case = {
	id: number;
	jdTT: number;
	minSolarRadii: number;
	behindSun: boolean;
	old: boolean;
	correction: Position;
	position: Errors;
	speed: Errors;
	uncorrectedSpeed: Errors;
};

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
/** Absolute statistics. Fresh epochs may leave a region empty. */
function stats(values: number[]) {
	assert(values.every(Number.isFinite));
	if (!values.length) return { count: 0, median: null, p95: null, max: null };
	const x = values.map(Math.abs).sort((a, b) => a - b);
	return {
		count: x.length,
		median: round((x[(x.length - 1) >> 1] + x[x.length >> 1]) / 2),
		p95: round(x[Math.ceil(0.95 * x.length) - 1]),
		max: round(x[x.length - 1])
	};
}

const load = (name: string) => JSON.parse(readFileSync(`tests/fixtures/${name}.json`, 'utf8')) as number[][];
const cases = load('limb35').map((row, i): Case => {
	assert(row.length === 9 && row.every(Number.isFinite), `limb35 row ${i}`);
	const [id, jdTT, baseLon, baseSpeed, lon, speed, minSolarRadii, behindSun, old] = row;
	assert(minSolarRadii > 0 && [behindSun, old].every((x) => x === 0 || x === 1), `limb35 row ${i}`);
	const at = perModel((name) => models[name](jdTT, id));
	return {
		id,
		jdTT,
		minSolarRadii,
		behindSun: behindSun === 1,
		old: old === 1,
		correction: { lon: gap(lon, baseLon) * 3600, speed: (speed - baseSpeed) * 3600 },
		position: perModel((name) => gap(at[name].lon, lon) * 3600),
		speed: perModel((name) => (at[name].speed - speed) * 3600),
		uncorrectedSpeed: perModel((name) => (at[name].speed - baseSpeed) * 3600)
	};
});
const originals = cases.filter((x) => x.old),
	fresh = cases.filter((x) => !x.old);
assert.deepEqual(
	originals.map((x) => [x.id, x.jdTT]),
	load('velocity30').map((row) => row.slice(0, 2)),
	'limb35 original epochs'
);
assert(fresh.length, 'limb35 has no fresh epochs');

const region = (rows: Case[]) => ({
	position: perModel((name) => stats(rows.map((x) => x.position[name]))),
	speed: perModel((name) => stats(rows.map((x) => x.speed[name]))),
	uncorrectedSpeed: perModel((name) => stats(rows.map((x) => x.uncorrectedSpeed[name])))
});
const regions = (rows: Case[]) => ({
	outside: region(rows.filter((x) => x.minSolarRadii > 1)),
	justOutside: region(rows.filter((x) => x.minSolarRadii > 1 && x.minSolarRadii <= 3)),
	farther: region(rows.filter((x) => x.minSolarRadii > 3)),
	disk: region(rows.filter((x) => x.minSolarRadii <= 1)),
	all: region(rows)
});
const bodies = [...new Set(cases.map((x) => x.id))].sort((a, b) => a - b);
const roundErrors = (x: Errors) => perModel((name) => round(x[name]));

const report = {
	note: 'Independent models with different conventions. Differences are not an accuracy ranking.',
	positionUnit: 'arcsec',
	velocityUnit: 'arcsec/day',
	epochs: { original: originals.length, fresh: fresh.length },
	swissCallsVerified: verifiedCalls,
	// Planet center minus system barycenter, over original and fresh epochs.
	corrections: Object.fromEntries(
		bodies.map((id) => {
			const rows = cases.filter((x) => x.id === id);
			return [
				id,
				{
					position: stats(rows.map((x) => x.correction.lon)),
					speed: stats(rows.map((x) => x.correction.speed))
				}
			];
		})
	),
	// position and speed use the corrected reference, uncorrectedSpeed the barycenter.
	original: regions(originals),
	fresh: regions(fresh),
	// Signed differences, model minus corrected reference, ranked by precise speed.
	worstFreshOutside: fresh
		.filter((x) => x.minSolarRadii > 1)
		.sort((a, b) => Math.abs(b.speed.precise) - Math.abs(a.speed.precise))
		.slice(0, WORST)
		.map(({ id, jdTT, minSolarRadii, behindSun, speed, uncorrectedSpeed }) => ({
			id,
			jdTT,
			minSolarRadii: round(minSolarRadii),
			behindSun,
			speed: roundErrors(speed),
			uncorrectedSpeed: roundErrors(uncorrectedSpeed)
		}))
};

writeFileSync('benchmarks/limb35.json', JSON.stringify(report, null, 2) + '\n');
console.log(
	JSON.stringify(
		{
			epochs: report.epochs,
			corrections: report.corrections,
			originalOutside: report.original.outside,
			freshOutside: report.fresh.outside,
			worstFreshOutside: report.worstFreshOutside
		},
		null,
		2
	)
);
