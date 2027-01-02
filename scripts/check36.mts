// SPDX-License-Identifier: GPL-3.0-only
// Compare the limb and precise readers and Swiss with planet-center references at previous and fresh epochs.
// --gate fails unless the limb reader beats Swiss on fresh epochs just outside the solar disk.
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import assert from 'node:assert/strict';
import Swiss from 'swisseph-wasm';
import { limbLongitudeTT, preciseLongitudeTT } from '../index.mjs';

const { gate } = parseArgs({ options: { gate: { type: 'boolean', default: false } } }).values;

const MODELS = ['limb', 'precise', 'swiss'] as const;
const QUANTITIES = ['position', 'speed'] as const;
const METRICS = ['median', 'p95', 'max'] as const;
type Model = (typeof MODELS)[number];
type Quantity = (typeof QUANTITIES)[number];
type Position = { lon: number; speed: number };
type Errors = Record<Model, number>;
type Case = {
	id: number;
	jdTT: number;
	minSolarRadii: number;
	behindSun: boolean;
	previous: boolean;
	position: Errors;
	speed: Errors;
};

const PREVIOUS = 833;
const MIN_FRESH_NEAR = 100;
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
	limb: limbLongitudeTT,
	precise: preciseLongitudeTT,
	swiss: (t, id) => {
		const before = verifiedCalls;
		const { longitude, longitudeSpeed } = swiss.calc(t, id, 258);
		assert(verifiedCalls > before, 'Swiss flags were not checked');
		return { lon: longitude, speed: longitudeSpeed };
	}
};

const gap = (x: number, y: number) => ((x - y + 540) % 360) - 180;
const round = (x: number) => Number(x.toFixed(10));
function perModel<T>(value: (model: Model) => T): Record<Model, T> {
	return { limb: value('limb'), precise: value('precise'), swiss: value('swiss') };
}

const load = (name: string) => JSON.parse(readFileSync(`tests/fixtures/${name}.json`, 'utf8')) as number[][];
const cases = load('limb36').map((row, i): Case => {
	assert(row.length === 9 && row.every(Number.isFinite), `limb36 row ${i}`);
	const [id, jdTT, , , lon, speed, minSolarRadii, behindSun, previous] = row;
	assert(minSolarRadii > 0 && [behindSun, previous].every((x) => x === 0 || x === 1), `limb36 row ${i}`);
	const at = perModel((name) => models[name](jdTT, id));
	const position = perModel((name) => gap(at[name].lon, lon) * 3600);
	const speedError = perModel((name) => (at[name].speed - speed) * 3600);
	assert([...Object.values(position), ...Object.values(speedError)].every(Number.isFinite), `limb36 result ${i}`);
	return {
		id,
		jdTT,
		minSolarRadii,
		behindSun: behindSun === 1,
		previous: previous === 1,
		position,
		speed: speedError
	};
});
const previous = cases.filter((x) => x.previous),
	fresh = cases.filter((x) => !x.previous);
assert.equal(previous.length, PREVIOUS, 'limb36 previous epoch count');
assert.deepEqual(
	previous.map((x) => [x.id, x.jdTT]),
	load('limb35').map((row) => row.slice(0, 2)),
	'limb36 previous epochs'
);
assert(fresh.length, 'limb36 has no fresh epochs');
assert.equal(new Set(cases.map((x) => `${x.id}:${x.jdTT}`)).size, cases.length, 'limb36 repeats an epoch');

const describe = ({ id, jdTT, minSolarRadii, behindSun }: Case) => ({
	id,
	jdTT,
	minSolarRadii: round(minSolarRadii),
	behindSun
});
/** Unrounded statistics of absolute errors, null for an empty region. */
function measure(rows: Case[], quantity: Quantity, model: Model) {
	if (!rows.length) return null;
	const sorted = [...rows].sort((a, b) => Math.abs(a[quantity][model]) - Math.abs(b[quantity][model]));
	const x = sorted.map((row) => Math.abs(row[quantity][model]));
	return {
		mean: x.reduce((sum, value) => sum + value, 0) / x.length,
		median: (x[(x.length - 1) >> 1] + x[x.length >> 1]) / 2,
		p95: x[Math.ceil(0.95 * x.length) - 1],
		max: x[x.length - 1],
		worst: sorted[sorted.length - 1]
	};
}
function stats(rows: Case[], quantity: Quantity, model: Model) {
	const m = measure(rows, quantity, model);
	if (!m) return { count: 0, mean: null, median: null, p95: null, max: null, worst: null };
	return {
		count: rows.length,
		mean: round(m.mean),
		median: round(m.median),
		p95: round(m.p95),
		max: round(m.max),
		// Signed difference, model minus reference.
		worst: { ...describe(m.worst), error: round(m.worst[quantity][model]) }
	};
}

const isNear = (x: Case) => x.minSolarRadii > 1 && x.minSolarRadii <= 3;
const region = (rows: Case[]) => ({
	count: rows.length,
	position: perModel((name) => stats(rows, 'position', name)),
	speed: perModel((name) => stats(rows, 'speed', name))
});
const regions = (rows: Case[]) => ({
	outside: region(rows.filter((x) => x.minSolarRadii > 1)),
	justOutside: region(rows.filter(isNear)),
	farther: region(rows.filter((x) => x.minSolarRadii > 3)),
	disk: region(rows.filter((x) => x.minSolarRadii <= 1)),
	all: region(rows)
});
const bodies = [...new Set(cases.map((x) => x.id))].sort((a, b) => a - b);
const freshNear = fresh.filter(isNear);
const roundErrors = (x: Errors) => perModel((name) => round(x[name]));
/** Largest limb errors with every model at the same epoch. */
const worst = (rows: Case[], quantity: Quantity) =>
	[...rows]
		.sort((a, b) => Math.abs(b[quantity].limb) - Math.abs(a[quantity].limb))
		.slice(0, WORST)
		.map((x) => ({ ...describe(x), position: roundErrors(x.position), speed: roundErrors(x.speed) }));

// Horizons observer longitudes are rounded to 1e-7 degree. Their finite-difference
// rates cannot resolve the lowest errors on the unrounded reference.
const wider: Case[] = [];
const direct = load('horizons36').map(([id, t, m4, m3, m2, m1, a, b, c, d, e, p1, p2, p3, p4], i): Case => {
	const row = freshNear[i];
	assert(row && id === row.id && t === row.jdTT);
	const speed = ((8 * gap(d, b) - gap(e, a)) * 256) / 12;
	const at = perModel((name) => models[name](t, id));
	const wideRate = (64 * (672 * gap(p1, m1) - 168 * gap(p2, m2) + 32 * gap(p3, m3) - 3 * gap(p4, m4))) / 840;
	const position = perModel((name) => gap(at[name].lon, c) * 3600);
	wider.push({ ...row, position, speed: perModel((name) => (at[name].speed - wideRate) * 3600) });
	return { ...row, position, speed: perModel((name) => (at[name].speed - speed) * 3600) };
});
assert.equal(direct.length, freshNear.length);
const geometry = load('geometry36');
assert.equal(geometry.length, wider.length);
const wideExterior = wider.filter((row, i) => {
	const [id, t, radius] = geometry[i];
	assert(id === row.id && t === row.jdTT && radius > 0);
	return radius > 1;
});
const report = {
	horizonsWideExterior: region(wideExterior),
	horizonsObserver: region(direct),
	horizonsWide: region(wider),
	note: 'The fit and unrounded validation share a model with disjoint sample times. Horizons observer results use separately rounded positions and a different frame convention.',
	positionUnit: 'arcsec',
	velocityUnit: 'arcsec/day',
	epochs: { all: cases.length, previous: previous.length, fresh: fresh.length },
	swissCallsVerified: verifiedCalls,
	// Regions by minimum separation in solar radii: disk <= 1 < justOutside <= 3 < farther.
	all: regions(cases),
	previous: regions(previous),
	fresh: regions(fresh),
	freshJustOutsideByBody: Object.fromEntries(bodies.map((id) => [id, region(freshNear.filter((x) => x.id === id))])),
	// Signed differences, model minus reference, ranked by limb error.
	worstFreshJustOutside: {
		position: worst(freshNear, 'position'),
		speed: worst(freshNear, 'speed')
	}
};

writeFileSync('benchmarks/limb36.json', JSON.stringify(report, null, 2) + '\n');

const table = (rows: Case[]) =>
	QUANTITIES.flatMap((quantity) =>
		MODELS.map((model) => {
			const { count, mean, median, p95, max } = stats(rows, quantity, model);
			return { quantity, model, count, mean, median, p95, max };
		})
	);
console.log(`Epochs: ${cases.length} (${previous.length} previous, ${fresh.length} fresh)`);
console.log(`Swiss file calls verified: ${verifiedCalls}`);
for (const [name, rows] of [
	['All', cases],
	['Previous', previous],
	['Fresh', fresh]
] as const) {
	console.log(`\n${name}, just outside the disk (arcsec, arcsec/day)`);
	console.table(table(rows.filter(isNear)));
}
console.log('\nWorst fresh just outside, by limb speed error');
console.log(JSON.stringify(report.worstFreshJustOutside.speed, null, 2));

if (gate) {
	const failures: string[] = [];
	if (freshNear.length < MIN_FRESH_NEAR)
		failures.push(`${freshNear.length} fresh justOutside epochs, need ${MIN_FRESH_NEAR}`);
	// Compare unrounded values so that rounding cannot decide the result.
	for (const [label, cases] of [
		['unrounded', freshNear],
		['Horizons', direct]
	] as const)
		for (const quantity of QUANTITIES) {
			const limb = measure(cases, quantity, 'limb'),
				reference = measure(cases, quantity, 'swiss');
			if (!limb || !reference) continue;
			for (const metric of METRICS)
				if (!(limb[metric] < reference[metric]))
					failures.push(
						`${label} ${quantity} ${metric}: limb ${limb[metric]} is not below Swiss ${reference[metric]}`
					);
		}
	if (failures.length) {
		console.error(`\nGate failed\n${failures.map((x) => `- ${x}`).join('\n')}`);
		process.exitCode = 1;
	} else console.log(`\nGate passed on ${freshNear.length} fresh justOutside epochs`);
}
