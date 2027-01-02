// Optional benchmark only. Both engines receive the same J2000 ICRS rows.
// References: ERFA for stars, JPL Horizons for asteroids. Run with Node 24.
import Swiss from 'swisseph-wasm';
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { starCatalog, fixedStarTT, asteroidTT, asteroids } from '../index.mjs';

type Engine = 'sizuste' | 'swiss';
type Point = [ra: number, dec: number];
type StarRow = [key: string, t: number, ra: number, dec: number, staticRa: number, staticDec: number];
type MinorRow = [t: number, ra: number, dec: number, ...rest: number[]];
type Missing = { id: string | number; t: number; reason: string };
interface SwissApi {
	SweModule: { FS: { writeFile(path: string, data: string | Uint8Array): void; mkdir(path: string): void } };
	initSwissEph(): Promise<void>;
	fixstar2(star: string, t: number, flags: number): Float64Array | null;
	calc(t: number, body: number, flags: number): { longitude: number; latitude: number };
}

const engines: Engine[] = ['sizuste', 'swiss'];
const ids = [8, 9, 11, 12, 15, 19, 29, 52];
const rounds = 15;
const flags = 2050; // SEFLG_SWIEPH | SEFLG_EQUATORIAL
const root = new URL('../', import.meta.url);
const load = (path: string) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));
const stars: StarRow[] = load('tests/fixtures/stars26.json');
const minor: [id: number, rows: MinorRow[]][] = load('tests/fixtures/minor26.json');

// Reject incomplete fixtures so a partial run cannot pass for a full one.
const catalog = starCatalog();
const keys = [...new Set(stars.map(([key]) => key))];
assert.equal(keys.length, 32, 'Expected 32 stars');
for (const key of keys) {
	assert.match(key, /^HYG\d+$/);
	assert(Object.hasOwn(catalog, key), 'Missing catalog star ' + key);
	const dates = stars.filter((r) => r[0] === key).map((r) => r[1]);
	assert(dates.length === 9 && new Set(dates).size === 9, 'Expected 9 dates for ' + key);
}
assert(stars.every((r) => r.length === 6 && r.slice(1).every(Number.isFinite)));
assert.deepEqual(
	minor.map(([id]) => id).sort((a, b) => a - b),
	ids
);
for (const [id, rows] of minor) {
	assert(Object.hasOwn(asteroids, id), 'Missing asteroid ' + id);
	assert(rows.length && rows.every((r) => r.slice(0, 3).every(Number.isFinite)));
}

const sw = new Swiss() as unknown as SwissApi;
await sw.initSwissEph();
const fs = sw.SweModule.FS;

// Swiss treats digits and commas in names specially. Map each digit to a letter.
const label = (key: string, still: boolean) =>
	(still ? 'Static' : 'Moving') + key.replace(/\d/g, (d) => String.fromCharCode(65 + Number(d)));
// The sign belongs to the whole angle and must survive when the degree field is zero.
function sexagesimal(value: number) {
	const a = Math.abs(value),
		b = Math.floor(a),
		c = Math.floor((a - b) * 60);
	return [(value < 0 ? '-' : '') + b, c, Math.max(0, (a - b - c / 60) * 3600).toFixed(12)];
}
const lines: string[] = [];
const labels = new Set<string>();
for (const key of keys) {
	const p = catalog[key];
	for (const still of [false, true]) {
		const code = label(key, still);
		assert(/^[A-Za-z]+$/.test(code) && !labels.has(code.toLowerCase()));
		labels.add(code.toLowerCase());
		lines.push(
			[
				code,
				code,
				'ICRS',
				...sexagesimal(p.ra / 15),
				...sexagesimal(p.dec),
				...(still ? [0, 0, 0] : [p.pmRa ?? 0, p.pmDec ?? 0, p.radialVelocity ?? 0]),
				p.parallax ?? 0,
				p.mag
			].join(',')
		);
	}
}
fs.writeFile('/sweph/sefstars.txt', lines.join('\n') + '\n');
fs.mkdir('/sweph/ast0');
for (const id of ids) {
	const file = 'se' + String(id).padStart(5, '0') + 's.se1';
	fs.writeFile('/sweph/ast0/' + file, readFileSync(new URL('.cache/swiss16/' + file, root)));
}

const rad = Math.PI / 180;
const masPerRad = 3600000 / rad;
const sep = ([a, b]: Point, [c, d]: Point) =>
	2 *
	Math.asin(
		Math.hypot(
			Math.sin(((b - d) * rad) / 2),
			Math.sqrt(Math.cos(b * rad) * Math.cos(d * rad)) * Math.sin(((a - c) * rad) / 2)
		)
	) *
	masPerRad;
const xyz = ([ra, dec]: Point) => [
	Math.cos(ra * rad) * Math.cos(dec * rad),
	Math.sin(ra * rad) * Math.cos(dec * rad),
	Math.sin(dec * rad)
];
// Error in the vector displacement of the moving star from its static twin.
function motionError(moving: Point, still: Point, refMoving: Point, refStill: Point) {
	const [a, b, c, d] = [moving, still, refMoving, refStill].map(xyz);
	return Math.hypot(...a.map((x, i) => x - b[i] - (c[i] - d[i]))) * masPerRad;
}
function stats(values: number[]) {
	const x = [...values].sort((a, b) => a - b),
		n = x.length;
	assert(n && x.every(Number.isFinite), 'No finite samples');
	return {
		n,
		min: x[0],
		median: (x[Math.floor((n - 1) / 2)] + x[Math.floor(n / 2)]) / 2,
		p95: x[Math.ceil(0.95 * n) - 1],
		max: x[n - 1]
	};
}

const still = new Map(
	keys.map((key) => [key, Object.freeze({ ...catalog[key], pmRa: 0, pmDec: 0, radialVelocity: 0 })])
);
type StarCall = {
	t: number;
	moving: string;
	fixed: string;
	row: (typeof catalog)[string];
	fixedRow: (typeof catalog)[string];
};
const starCall = (key: string, t: number): StarCall => ({
	t,
	moving: label(key, false),
	fixed: label(key, true),
	row: catalog[key],
	fixedRow: still.get(key)!
});
function star(engine: Engine, c: StarCall, fixed: boolean): Point {
	if (engine === 'swiss') {
		const p = sw.fixstar2(fixed ? c.fixed : c.moving, c.t, flags);
		if (!p) throw Error('Swiss star unavailable');
		return [p[0], p[1]];
	}
	const p = fixedStarTT(c.t, fixed ? c.fixedRow : c.row);
	return [p.ra, p.dec];
}
function asteroid(engine: Engine, id: number, t: number): Point {
	if (engine === 'swiss') {
		const p = sw.calc(t, 10000 + id, flags);
		return [p.longitude, p.latitude];
	}
	const p = asteroidTT(t, id);
	return [p.ra, p.dec];
}
// A failed call is unavailable, never a zero or a dropped error sample.
function attempt<T>(missing: Missing[], id: string | number, t: number, run: () => T): T | null {
	try {
		return run();
	} catch (error) {
		missing.push({ id, t, reason: error instanceof Error ? error.message : String(error) });
		return null;
	}
}
const perEngine = <T,>(make: (engine: Engine) => T): Record<Engine, T> => ({
	sizuste: make('sizuste'),
	swiss: make('swiss')
});
// Statistics use only rows that both engines can answer.
const availability = (total: number, paired: number, missing: Record<Engine, Missing[]>) => ({
	total,
	paired,
	unavailable: perEngine((e) => ({ count: missing[e].length, rows: missing[e] }))
});

const starMissing = perEngine((): Missing[] => []);
const apparent = perEngine((): number[] => []);
const motion = perEngine((): number[] => []);
const starCalls: StarCall[] = [];
for (const [key, t, ra, dec, staticRa, staticDec] of stars) {
	const call = starCall(key, t);
	const got = perEngine((e) =>
		attempt(starMissing[e], key, t, (): [Point, Point] => [star(e, call, false), star(e, call, true)])
	);
	if (!got.sizuste || !got.swiss) continue;
	starCalls.push(call);
	for (const e of engines) {
		const [moving, fixed] = got[e]!;
		apparent[e].push(sep([ra, dec], moving));
		motion[e].push(motionError(moving, fixed, [ra, dec], [staticRa, staticDec]));
	}
}

const minorMissing = perEngine((): Missing[] => []);
const minorErrors = perEngine(() => new Map(ids.map((id): [number, number[]] => [id, []])));
const minorCalls: [id: number, t: number][] = [];
for (const [id, rows] of minor)
	for (const [t, ra, dec] of rows) {
		const got = perEngine((e) => attempt(minorMissing[e], id, t, () => asteroid(e, id, t)));
		if (!got.sizuste || !got.swiss) continue;
		minorCalls.push([id, t]);
		for (const e of engines) minorErrors[e].get(id)!.push(sep([ra, dec], got[e]!));
	}

// Time exactly the paired calls above. Setup and reference matching are excluded.
const tasks: Record<'stars' | 'asteroids', { calls: number; run: (engine: Engine) => number }> = {
	stars: {
		calls: starCalls.length * 2,
		run: (e) => {
			let total = 0;
			for (const c of starCalls) total += star(e, c, false)[0] + star(e, c, true)[0];
			return total;
		}
	},
	asteroids: {
		calls: minorCalls.length,
		run: (e) => {
			let total = 0;
			for (const [id, t] of minorCalls) total += asteroid(e, id, t)[0];
			return total;
		}
	}
};
function measure({ calls, run }: (typeof tasks)['stars']) {
	assert(calls > 0, 'No paired calls to time');
	const runs = perEngine((): number[] => []);
	// Round -1 is the untimed warmup. The leading engine alternates each round.
	for (let i = -1; i < rounds; i++)
		for (const e of i % 2 ? [...engines].reverse() : engines) {
			const start = performance.now();
			const total = run(e);
			const elapsed = performance.now() - start;
			assert(Number.isFinite(total) && total > 0);
			if (i >= 0) runs[e].push(elapsed);
		}
	const summary = perEngine((e) => {
		const ms = stats(runs[e]);
		return { ms, medianMicrosecondsPerCall: (ms.median * 1000) / calls, runs: runs[e] };
	});
	return { calls, rounds, swissToSizusteMedian: summary.swiss.ms.median / summary.sizuste.ms.median, ...summary };
}

const report = {
	stars: {
		reference: 'ERFA',
		...availability(stars.length, starCalls.length, starMissing),
		...perEngine((e) => ({ apparentMas: stats(apparent[e]), motionMas: stats(motion[e]) }))
	},
	asteroids: {
		reference: 'JPL Horizons',
		...availability(
			minor.reduce((n, [, rows]) => n + rows.length, 0),
			minorCalls.length,
			minorMissing
		),
		...perEngine((e) => ({
			positionMas: stats([...minorErrors[e].values()].flat()),
			byId: Object.fromEntries([...minorErrors[e]].map(([id, x]) => [id, stats(x)]))
		}))
	},
	warm: { stars: measure(tasks.stars), asteroids: measure(tasks.asteroids) }
};
writeFileSync(new URL('benchmarks/catalog26.json', root), JSON.stringify(report, null, 2) + '\n');

for (const kind of ['stars', 'asteroids'] as const) {
	const { total, paired, unavailable } = report[kind];
	console.log(kind, {
		total,
		paired,
		sizusteMissing: unavailable.sizuste.count,
		swissMissing: unavailable.swiss.count
	});
}
for (const e of engines) {
	console.log(e, { ...report.stars[e], asteroidMas: report.asteroids[e].positionMas });
	console.log(e, 'warm ms', { stars: report.warm.stars[e].ms, asteroids: report.warm.asteroids[e].ms });
}
