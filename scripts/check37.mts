// SPDX-License-Identifier: GPL-3.0-only
// Compare the boundary and limb readers and Swiss on both sides of the solar disk edge.
// --gate fails unless the boundary reader beats Swiss on positions and on displacements across the edge.
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import assert from 'node:assert/strict';
import Swiss from 'swisseph-wasm';
import { boundaryLongitudeTT, limbLongitudeTT } from '../index.mjs';

const { gate } = parseArgs({ options: { gate: { type: 'boolean', default: false } } }).values;

const MODELS = ['boundary', 'limb', 'swiss'] as const;
const GROUPS = ['inside', 'outside', 'transition'] as const;
const METRICS = ['median', 'p95', 'max'] as const;
type Model = (typeof MODELS)[number];
type Group = (typeof GROUPS)[number];
type Values = Record<Model, number>;
/** Signed errors, model minus reference, with the epoch they belong to. */
type Row = { id: number; jdTT: number; error: Values };
type Sample = Row & { group: Group; reference: number; lon: Values };
type Crossing = Row & { insideJdTT: number; outsideJdTT: number; displacement: Values & { reference: number } };
type WideRate = Row & { minSolarRadii: number; rate: Values & { reference: number } };

const MIN_CROSSINGS = 100;
const WIDE_CROSSINGS = 7;
const WORST = 5;

const swiss = new Swiss() as unknown as {
	initSwissEph(): Promise<void>;
	SweModule: { ccall: (...args: unknown[]) => number };
	calc(t: number, id: number, flags: number): { longitude: number };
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

const models: Record<Model, (t: number, id: number) => number> = {
	boundary: (t, id) => boundaryLongitudeTT(t, id).lon,
	limb: (t, id) => limbLongitudeTT(t, id).lon,
	swiss: (t, id) => {
		const before = verifiedCalls;
		const { longitude } = swiss.calc(t, id, 258);
		assert(verifiedCalls > before, 'Swiss flags were not checked');
		return longitude;
	}
};

const gap = (x: number, y: number) => ((x - y + 540) % 360) - 180;
const round = (x: number) => Number(x.toFixed(10));
function perModel<T>(value: (model: Model) => T): Record<Model, T> {
	return { boundary: value('boundary'), limb: value('limb'), swiss: value('swiss') };
}
function longitudes(t: number, id: number) {
	const lon = perModel((name) => models[name](t, id));
	assert(Object.values(lon).every(Number.isFinite), `Invalid longitude for ${id} at ${t}`);
	return lon;
}

const load = (name: string): unknown => JSON.parse(readFileSync(`tests/fixtures/${name}.json`, 'utf8'));
const isGroup = (x: unknown): x is Group => GROUPS.some((group) => group === x);
const samples = (load('boundary37') as [number, number, unknown, number][]).map((row, i): Sample => {
	const label = `boundary37 row ${i}`;
	assert(row.length === 4, label);
	const [id, jdTT, group, reference] = row;
	assert(Number.isInteger(id) && id >= 2 && id <= 9 && Number.isFinite(jdTT) && Number.isFinite(reference), label);
	assert(isGroup(group), `${label} group`);
	const lon = longitudes(jdTT, id);
	return { id, jdTT, group, reference, lon, error: perModel((name) => gap(lon[name], reference) * 3600) };
});
assert.equal(new Set(samples.map((x) => `${x.id}:${x.jdTT}`)).size, samples.length, 'boundary37 repeats an epoch');

const firstTransition = samples.findIndex((x) => x.group === 'transition');
const edge = firstTransition < 0 ? samples : samples.slice(0, firstTransition);
const transition = samples.slice(edge.length);
assert(
	transition.every((x) => x.group === 'transition'),
	'boundary37 transition rows must be last'
);
assert(edge.length > 0 && edge.length % 2 === 0, 'boundary37 inside and outside rows must form pairs');

// Displacement is outside minus inside. Its absolute error does not depend on that direction.
const crossings: Crossing[] = [];
for (let i = 0; i < edge.length; i += 2) {
	const pair = edge.slice(i, i + 2);
	const inside = pair.find((x) => x.group === 'inside'),
		outside = pair.find((x) => x.group === 'outside');
	assert(inside && outside && inside.id === outside.id, `boundary37 rows ${i} and ${i + 1} are not a crossing`);
	const reference = gap(outside.reference, inside.reference);
	const displacement = perModel((name) => gap(outside.lon[name], inside.lon[name]));
	crossings.push({
		id: inside.id,
		jdTT: (inside.jdTT + outside.jdTT) / 2,
		insideJdTT: inside.jdTT,
		outsideJdTT: outside.jdTT,
		displacement: { ...perModel((name) => displacement[name] * 3600), reference: reference * 3600 },
		error: perModel((name) => gap(displacement[name], reference) * 3600)
	});
}

// The same nine-point stencil, with a 1/64 day step, is applied to every source.
// It spans the disk edge, so it measures apparent motion over an interval, not an instantaneous speed.
const WEIGHTS = [672, -168, 32, -3] as const;
/** Rate in degrees per day from longitudes at -4 to 4 steps. */
const wideRate = (lon: number[]) =>
	(64 * WEIGHTS.reduce((sum, weight, i) => sum + weight * gap(lon[5 + i], lon[3 - i]), 0)) / 840;
// Positions of the stencil in the 13 Horizons samples at -16, -12, -8, -4, -2, -1, 0, 1, 2, 4, 8, 12, 16 (1/256 day).
const STENCIL = [0, 1, 2, 3, 6, 9, 10, 11, 12] as const;
const horizons = load('horizons36') as number[][];
const geometry = load('geometry36') as number[][];
assert.equal(geometry.length, horizons.length, 'geometry36 and horizons36 lengths');
const wide = horizons.flatMap((row, i): WideRate[] => {
	assert(row.length === 15 && row.every(Number.isFinite), `horizons36 row ${i}`);
	const [id, jdTT, ...observed] = row;
	const [geometryId, geometryTT, minSolarRadii] = geometry[i];
	assert(geometryId === id && geometryTT === jdTT && minSolarRadii > 0, `geometry36 row ${i}`);
	if (minSolarRadii > 1) return [];
	const reference = wideRate(STENCIL.map((k) => observed[k])) * 3600;
	const at = STENCIL.map((_, k) => longitudes(jdTT + (k - 4) / 64, id));
	const rate = perModel((name) => wideRate(at.map((lon) => lon[name])) * 3600);
	return [
		{ id, jdTT, minSolarRadii, rate: { ...rate, reference }, error: perModel((name) => rate[name] - reference) }
	];
});
assert.equal(wide.length, WIDE_CROSSINGS, 'Wide stencils crossing the disk');

/** Unrounded statistics of absolute errors, null for an empty group. */
function measure(rows: Row[], model: Model) {
	if (!rows.length) return null;
	const sorted = [...rows].sort((a, b) => Math.abs(a.error[model]) - Math.abs(b.error[model]));
	const x = sorted.map((row) => Math.abs(row.error[model]));
	return {
		mean: x.reduce((sum, value) => sum + value, 0) / x.length,
		median: (x[(x.length - 1) >> 1] + x[x.length >> 1]) / 2,
		p95: x[Math.ceil(0.95 * x.length) - 1],
		max: x[x.length - 1],
		worst: sorted[sorted.length - 1]
	};
}
function stats(rows: Row[], model: Model) {
	const m = measure(rows, model);
	if (!m) return { count: 0, median: null, p95: null, max: null, mean: null, worst: null };
	return {
		count: rows.length,
		median: round(m.median),
		p95: round(m.p95),
		max: round(m.max),
		mean: round(m.mean),
		worst: { id: m.worst.id, jdTT: m.worst.jdTT, error: round(m.worst.error[model]) }
	};
}
const summarize = (rows: Row[]) => perModel((name) => stats(rows, name));
const roundAll = <K extends string>(x: Record<K, number>) =>
	Object.fromEntries(Object.entries<number>(x).map(([key, value]) => [key, round(value)])) as Record<K, number>;
/** Largest errors of the boundary reader first. */
const worst = <T extends Row>(rows: T[]) =>
	[...rows].sort((a, b) => Math.abs(b.error.boundary) - Math.abs(a.error.boundary)).slice(0, WORST);

const inside = edge.filter((x) => x.group === 'inside'),
	outside = edge.filter((x) => x.group === 'outside');
const describeSample = ({ id, jdTT, group, error }: Sample) => ({ id, jdTT, group, error: roundAll(error) });
const describeCrossing = ({ id, insideJdTT, outsideJdTT, displacement, error }: Crossing) => ({
	id,
	insideJdTT,
	outsideJdTT,
	displacement: roundAll(displacement),
	error: roundAll(error)
});
const describeWide = ({ id, jdTT, minSolarRadii, rate, error }: WideRate) => ({
	id,
	jdTT,
	minSolarRadii: round(minSolarRadii),
	rate: roundAll(rate),
	error: roundAll(error)
});

// Three spans per event. The midpoint is within a millisecond of the stored switch.
const events = new Set(crossings.map((r) => r.id + '/' + r.jdTT.toFixed(7)));
assert.equal(events.size, 450);
assert.equal(crossings.length, events.size * 3);
const spans = [5, 30, 120].map((seconds) => {
	const pairs = crossings.filter((r) => Math.abs(Math.abs(r.insideJdTT - r.outsideJdTT) * 43200 - seconds) < 2);
	assert.equal(pairs.length, events.size);
	return { seconds, displacement: summarize(pairs) };
});
const report = {
	spans,
	note: 'Statistics use absolute errors. Listed errors are signed, model minus reference. Combined positions are inside and outside rows without transition rows. Displacement is outside minus inside longitude. Wide rates apply one nine-point stencil across the disk edge to every source and are an apparent interval metric, not an instantaneous speed. Horizons longitudes are rounded to 1e-7 degree.',
	positionUnit: 'arcsec',
	displacementUnit: 'arcsec',
	wideRateUnit: 'arcsec/day',
	counts: {
		crossings: events.size,
		pairs: crossings.length,
		inside: inside.length,
		outside: outside.length,
		transition: transition.length,
		wideDiskCrossings: wide.length
	},
	swissCallsVerified: verifiedCalls,
	position: {
		combined: summarize(edge),
		inside: summarize(inside),
		outside: summarize(outside),
		transition: summarize(transition)
	},
	// The worst jdTT of a displacement is the midpoint of its pair.
	displacement: summarize(crossings),
	wideDiskRate: summarize(wide),
	// Ranked by the boundary reader's error, with every model at the same epoch.
	worst: {
		position: worst(edge).map(describeSample),
		transition: worst(transition).map(describeSample),
		displacement: worst(crossings).map(describeCrossing)
	},
	wideDiskCases: wide.map(describeWide)
};
writeFileSync('benchmarks/boundary37.json', JSON.stringify(report, null, 2) + '\n');

console.log(`Crossings: ${events.size}, pairs: ${crossings.length}, transition epochs: ${transition.length}`);
console.log(`Swiss file calls verified: ${verifiedCalls}`);
for (const [name, rows] of [
	['Combined boundary position (arcsec)', edge],
	['Inside position (arcsec)', inside],
	['Outside position (arcsec)', outside],
	['Transition position (arcsec)', transition],
	['Displacement across the edge (arcsec)', crossings],
	['Wide rate across the disk, Horizons (arcsec/day)', wide]
] as [string, Row[]][]) {
	console.log(`\n${name}`);
	console.table(
		MODELS.map((model) => {
			const { count, median, p95, max, mean } = stats(rows, model);
			return { model, count, median, p95, max, mean };
		})
	);
}

if (gate) {
	const failures: string[] = [];
	if (events.size < MIN_CROSSINGS) failures.push(`${events.size} crossings, need ${MIN_CROSSINGS}`);
	// Compare unrounded values so that rounding cannot decide the result.
	for (const [label, rows] of [
		['position', edge],
		['displacement', crossings],
		['wide matched interval', wide],
		['transition', transition]
	] as [string, Row[]][]) {
		const boundary = measure(rows, 'boundary'),
			reference = measure(rows, 'swiss');
		assert(boundary && reference, `No ${label} rows`);
		for (const metric of METRICS)
			if (!(boundary[metric] < reference[metric]))
				failures.push(
					`${label} ${metric}: boundary ${boundary[metric]} is not below Swiss ${reference[metric]}`
				);
	}
	if (failures.length) {
		console.error(`\nGate failed\n${failures.map((x) => `- ${x}`).join('\n')}`);
		process.exitCode = 1;
	} else console.log(`\nGate passed on ${events.size} crossings (${crossings.length} pairs)`);
}
