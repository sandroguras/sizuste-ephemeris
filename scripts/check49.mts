// SPDX-License-Identifier: GPL-3.0-only
// Survey the frozen 0.48.0 outer planets against JPL Horizons on 96 fresh dates.
// This measures errors. It fits nothing and sets no accuracy target.
// The saved results are historical. By default only their integrity is checked, since the
// current runtime may be newer. Use --runtime <checkout> to recompute them with 0.48.0 or 0.49.0.
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { planetCenteredTT, orbitalDistancesTT } from '../index.mjs';

/** States are [id, x, y, z, vx, vy, vz, q, Q], pairs are [id, id, minimum, maximum]. */
export type Row = { tt: number; states: number[][]; pairs: number[][] };
export type Sample = { tt: number; error: number };
export type Summary = { median: number; p95: number; max: number; worstTT: number };
export type Metric = 'position' | 'velocity' | 'minimum' | 'maximum';
export type Planet = { name: string } & Record<Metric, Summary>;
export type Runtime = {
	planetCenteredTT: typeof planetCenteredTT;
	orbitalDistancesTT: typeof orbitalDistancesTT;
};
export type Audit = { version: string; epochs: number; planets: Planet[] };

/** The runtime in this checkout. */
export const live: Runtime = { planetCenteredTT, orbitalDistancesTT };
/** The built checkout named by --runtime, if any. */
export async function loadRuntime(): Promise<Runtime | undefined> {
	const i = process.argv.indexOf('--runtime');
	if (i < 0) return undefined;
	const path = process.argv[i + 1];
	assert.ok(path && !path.startsWith('--'), 'Missing --runtime path');
	return (await import(pathToFileURL(resolve(path, 'index.mjs')).href)) as Runtime;
}

const fixtures = new URL('../tests/fixtures/', import.meta.url),
	artifact = new URL('../benchmarks/audit49.json', import.meta.url);
const load = <T,>(path: URL): T => JSON.parse(readFileSync(path, 'utf8')) as T;

const version = '0.48.0',
	count = 96,
	start = 2415020.5,
	end = 2488434.5,
	earth = 14,
	ids = [2, 3, 4, 5, 6, 7, 8, 9, earth];
const outer: readonly (readonly [id: number, name: string])[] = [
	[5, 'Jupiter'],
	[6, 'Saturn'],
	[7, 'Uranus'],
	[8, 'Neptune'],
	[9, 'Pluto']
];
const km = 149597870.7,
	metres = km * 1000,
	mmps = (km * 1e6) / 86400,
	options = { mass: 'horizons' } as const;
export const metrics: readonly Metric[] = ['position', 'velocity', 'minimum', 'maximum'];
/**
 * Absolute tolerances for recomputing the artifact, in the unit of each metric.
 * They allow only for rounding differences between math libraries. One ulp at
 * Pluto's distance is 1 mm, and the bounds are reproducible to 1e-11 AU.
 */
export const tolerances: Readonly<Record<Metric, number>> = {
	position: 0.01,
	velocity: 1e-6,
	minimum: 0.002,
	maximum: 0.002
};

const key = (a: number, b: number) => `${Math.min(a, b)}-${Math.max(a, b)}`;
const allPairs = ids.flatMap((a, i) => ids.slice(i + 1).map((b) => key(a, b))).sort();
const distance = (a: number[], b: number[]) => Math.hypot(...a.map((x, i) => x - b[i]));

/** Epochs of every orbits*.json fixture from before `before`, found by listing the directory. */
export function priorEpochs(before = 49): Set<number> {
	const names = readdirSync(fixtures).filter((name) => {
		const phase = /^orbits(\d+).*\.json$/.exec(name)?.[1];
		return phase !== undefined && Number(phase) < before;
	});
	assert.ok(names.length >= 14, 'Missing prior orbit fixtures');
	return new Set(names.flatMap((name) => load<Row[]>(new URL(name, fixtures)).map((r) => r.tt)));
}

export function loadRows(name = 'orbits49.json'): Row[] {
	return load<Row[]>(new URL(name, fixtures));
}

export function validate(rows: Row[], prior: ReadonlySet<number>, expected = count): void {
	assert.ok(Array.isArray(rows), 'Invalid fixture');
	assert.equal(rows.length, expected, 'Invalid epoch count');
	const seen = new Set<number>();
	for (const { tt, states, pairs } of rows) {
		assert.ok(Number.isFinite(tt) && tt >= start && tt < end, 'Unsupported epoch ' + tt);
		assert.ok(!seen.has(tt), 'Repeated epoch ' + tt);
		assert.ok(!prior.has(tt), 'Epoch already used ' + tt);
		seen.add(tt);
		assert.deepEqual(
			states.map((r) => r[0]).sort((a, b) => a - b),
			ids,
			'Invalid bodies ' + tt
		);
		for (const r of states)
			assert.ok(
				r.length === 9 && r.every(Number.isFinite) && r[7] > 0 && r[7] < r[8],
				`Invalid state ${tt} ${r[0]}`
			);
		assert.deepEqual(pairs.map(([a, b]) => key(a, b)).sort(), allPairs, 'Invalid pairs ' + tt);
		for (const r of pairs)
			assert.ok(
				r.length === 4 && r.every(Number.isFinite) && r[2] >= 0 && r[2] < r[3],
				`Invalid bounds ${tt} ${r[0]} ${r[1]}`
			);
	}
}

export function summary(values: readonly Sample[]): Summary {
	assert.ok(values.length > 0 && values.every((v) => Number.isFinite(v.error)), 'Invalid samples');
	const sorted = values.toSorted((a, b) => a.error - b.error);
	const n = sorted.length,
		worst = sorted[n - 1];
	return {
		median: (sorted[Math.floor((n - 1) / 2)].error + sorted[Math.floor(n / 2)].error) / 2,
		p95: sorted[Math.ceil(n * 0.95) - 1].error,
		max: worst.error,
		/** TT Julian day of the maximum. */
		worstTT: worst.tt
	};
}

/** Metres, mm/s, then km for the two Earth distance bounds. */
export function residuals({ tt, states, pairs }: Row, id: number, runtime = live): Record<Metric, number> {
	const reference = states.find((r) => r[0] === id),
		bounds = pairs.find(([a, b]) => key(a, b) === key(id, earth));
	assert.ok(reference && bounds, `Missing reference ${tt} ${id}`);
	const s = runtime.planetCenteredTT(tt, id, 0),
		r = runtime.orbitalDistancesTT(tt, id, earth, options);
	return {
		position: metres * distance(s.position, reference.slice(1, 4)),
		velocity: mmps * distance(s.velocity, reference.slice(4, 7)),
		minimum: km * Math.abs(r.minimum - bounds[2]),
		maximum: km * Math.abs(r.maximum - bounds[3])
	};
}

export function audit(rows: Row[], runtime = live, label = version): Audit {
	const planets = outer.map(([id, name]): Planet => {
		const errors = rows.map((row) => ({ tt: row.tt, ...residuals(row, id, runtime) }));
		const stats = (metric: Metric) => summary(errors.map((e) => ({ tt: e.tt, error: e[metric] })));
		return {
			name,
			position: stats('position'),
			velocity: stats('velocity'),
			minimum: stats('minimum'),
			maximum: stats('maximum')
		};
	});
	return { version: label, epochs: rows.length, planets };
}

/** Require the exact schema, equal dates and errors equal to within rounding. */
export function verify(committed: Audit, current: Audit): void {
	assert.deepEqual(Object.keys(committed), ['version', 'epochs', 'planets'], 'Artifact fields');
	assert.equal(committed.version, current.version, 'Artifact version');
	assert.equal(committed.epochs, current.epochs, 'Artifact epochs');
	assert.deepEqual(
		committed.planets.map((p) => p.name),
		current.planets.map((p) => p.name),
		'Artifact planets'
	);
	for (const [i, planet] of committed.planets.entries()) {
		assert.deepEqual(Object.keys(planet), ['name', ...metrics], planet.name + ' fields');
		for (const metric of metrics) {
			const label = `${planet.name} ${metric}`,
				saved = planet[metric],
				now = current.planets[i][metric];
			assert.deepEqual(Object.keys(saved), ['median', 'p95', 'max', 'worstTT'], label + ' fields');
			for (const stat of ['median', 'p95', 'max'] as const)
				assert.ok(
					Number.isFinite(saved[stat]) && Math.abs(saved[stat] - now[stat]) <= tolerances[metric],
					`${label} ${stat}: saved ${saved[stat]}, computed ${now[stat]}`
				);
			assert.equal(saved.worstTT, now.worstTT, label + ' worstTT');
		}
	}
}

/** Check a saved audit without recomputing any error. */
export function inspect(saved: Audit, rows: Row[], label = version): void {
	verify(saved, saved);
	assert.equal(saved.version, label, 'Artifact version');
	assert.equal(saved.epochs, rows.length, 'Artifact epochs');
	assert.deepEqual(
		saved.planets.map((p) => p.name),
		outer.map(([, name]) => name),
		'Artifact planets'
	);
	for (const planet of saved.planets)
		for (const metric of metrics) {
			const { median, p95, max, worstTT } = planet[metric];
			assert.ok(0 <= median && median <= p95 && p95 <= max, `${planet.name} ${metric} order`);
			assert.ok(
				rows.some((r) => r.tt === worstTT),
				`${planet.name} ${metric} worstTT`
			);
		}
}

if (import.meta.main) {
	const rows = loadRows();
	validate(rows, priorEpochs());
	const saved = load<Audit>(artifact),
		runtime = await loadRuntime();
	inspect(saved, rows);
	if (runtime) verify(saved, audit(rows, runtime));
	console.table(
		Object.fromEntries(
			saved.planets.flatMap((planet) => metrics.map((metric) => [`${planet.name}/${metric}`, planet[metric]]))
		)
	);
	console.log(runtime ? 'Recomputed with the given runtime' : 'Historical results, not recomputed');
}
