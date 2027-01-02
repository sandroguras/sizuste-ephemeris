// SPDX-License-Identifier: GPL-3.0-only
// Full station census of Mercury through Pluto against JPL, for Sizuste and Swiss Ephemeris.
// The three lists are enumerated separately. JPL dates never seed either search.
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import assert from 'node:assert/strict';
import Swiss from 'swisseph-wasm';
import { historicalStationsTT, futureStationsTT } from '../index.mjs';

type Station = { id: number; jdTT: number; retrograde: boolean };
type Search = (id: number, start: number, end: number) => Station[];
type Match = { missing: Station[]; extra: Station[]; seconds: number[] };

const FLAGS = 258; // SEFLG_SWIEPH | SEFLG_SPEED
const STEP_DAYS = 5;
const TOLERANCE_DAYS = 2;
const ROUNDS = 6; // Even, so each engine runs first equally often.
const names = ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'];
const bodies = names.map((name, i) => ({ id: i + 2, name }));
const periods = [
	{ name: 'history', start: 2378527.5, end: 2415020.5, find: historicalStationsTT },
	{ name: 'future', start: 2488434.5, end: 2524228.5, find: futureStationsTT }
];
type Period = (typeof periods)[number];

const swiss = new Swiss() as unknown as {
	initSwissEph(): Promise<void>;
	SweModule: { ccall: (...args: unknown[]) => number };
	calc(t: number, id: number, flags: number): { longitudeSpeed: number };
};
await swiss.initSwissEph();
const module = swiss.SweModule,
	original = module.ccall;
let checkedCalls = 0;
module.ccall = function (...args) {
	const flags = original.apply(this, args);
	if (args[0] === 'swe_calc') {
		assert(flags >= 0 && (flags & 7) === 2, 'Swiss file fallback');
		checkedCalls++;
	}
	return flags;
};

function swissSpeed(jd: number, id: number): number {
	const speed = swiss.calc(jd, id, FLAGS).longitudeSpeed;
	assert(Number.isFinite(speed), 'Invalid Swiss speed');
	return speed;
}

/** Sign brackets every 5 days, then bisection to adjacent doubles, in [start, end). */
const swissStations: Search = (id, start, end) => {
	const found: Station[] = [];
	let left = start;
	let retrograde = swissSpeed(left, id) < 0;
	for (let i = 1; left < end; i++) {
		const right = Math.min(start + i * STEP_DAYS, end);
		const after = swissSpeed(right, id) < 0;
		if (after !== retrograde) {
			let lo = left,
				hi = right;
			for (;;) {
				const mid = lo + (hi - lo) / 2;
				if (mid <= lo || mid >= hi) break;
				if (swissSpeed(mid, id) < 0 === retrograde) lo = mid;
				else hi = mid;
			}
			if (hi < end) found.push({ id, jdTT: hi, retrograde: after });
		}
		retrograde = after;
		left = right;
	}
	return found;
};

const sizusteStations =
	(period: Period): Search =>
	(id, start, end) =>
		period.find(id, start, end).map(({ jdTT, retrograde }) => ({ id, jdTT, retrograde }));

const census = (search: Search, { start, end }: Period): Station[] =>
	bodies.flatMap(({ id }) => search(id, start, end));

function readReference(): Station[] {
	const rows: unknown = JSON.parse(readFileSync('tests/fixtures/stations30.json', 'utf8'));
	assert(Array.isArray(rows) && rows.length > 0, 'Empty station fixture');
	const stations = rows.map((row: unknown, i): Station => {
		assert(Array.isArray(row) && row.length === 3, `Invalid fixture row ${i}`);
		const [id, jdTT, retrograde] = row as unknown[];
		assert(typeof id === 'number' && Number.isInteger(id) && id >= 2 && id <= 9, `Invalid body in row ${i}`);
		assert(
			typeof jdTT === 'number' && periods.some((p) => jdTT >= p.start && jdTT < p.end),
			`Date outside both periods in row ${i}`
		);
		assert(typeof retrograde === 'boolean', `Invalid direction in row ${i}`);
		return { id, jdTT, retrograde };
	});
	for (let i = 1; i < stations.length; i++) {
		const a = stations[i - 1],
			b = stations[i];
		assert(a.id < b.id || (a.id === b.id && a.jdTT < b.jdTT), `Fixture not sorted at row ${i}`);
	}
	for (const { id, name } of bodies) {
		for (const p of periods) {
			assert(
				stations.some((s) => s.id === id && s.jdTT >= p.start && s.jdTT < p.end),
				`Fixture has no ${name} stations in ${p.name}`
			);
		}
	}
	return stations;
}

/** One-to-one match in date order. Stations of one kind are months apart, so this is unambiguous. */
function match(reference: Station[], found: Station[]): Match {
	const result: Match = { missing: [], extra: [], seconds: [] };
	for (const { id } of bodies) {
		for (const retrograde of [false, true]) {
			const pick = (list: Station[]) =>
				list.filter((s) => s.id === id && s.retrograde === retrograde).sort((a, b) => a.jdTT - b.jdTT);
			const a = pick(reference),
				b = pick(found);
			let i = 0,
				j = 0;
			while (i < a.length && j < b.length) {
				const days = b[j].jdTT - a[i].jdTT;
				if (Math.abs(days) <= TOLERANCE_DAYS) {
					result.seconds.push(Math.abs(days) * 86400);
					i++;
					j++;
				} else if (days > 0) result.missing.push(a[i++]);
				else result.extra.push(b[j++]);
			}
			result.missing.push(...a.slice(i));
			result.extra.push(...b.slice(j));
		}
	}
	return result;
}

function stats(values: number[]) {
	assert(values.every(Number.isFinite));
	if (!values.length) return { median: null, p95: null, max: null };
	const x = values.toSorted((a, b) => a - b);
	return {
		median: (x[(x.length - 1) >> 1] + x[x.length >> 1]) / 2,
		p95: x[Math.ceil(0.95 * x.length) - 1],
		max: x[x.length - 1]
	};
}

function summarize(reference: Station[], found: Station[]) {
	const { missing, extra, seconds } = match(reference, found);
	assert.equal(seconds.length + missing.length, reference.length);
	assert.equal(seconds.length + extra.length, found.length);
	return {
		reference: reference.length,
		found: found.length,
		matched: seconds.length,
		missing,
		extra,
		absoluteSeconds: stats(seconds)
	};
}

const reference = readReference();
const lists = periods.map((period) => ({
	period,
	reference: reference.filter((s) => s.jdTT >= period.start && s.jdTT < period.end),
	sizuste: census(sizusteStations(period), period),
	swiss: census(swissStations, period)
}));
assert(checkedCalls > 0, 'Swiss fallback check did not run');

type Lists = Pick<(typeof lists)[number], 'reference' | 'sizuste' | 'swiss'>;
const compare = (x: Lists) => ({
	sizuste: summarize(x.reference, x.sizuste),
	swiss: summarize(x.reference, x.swiss)
});
const onlyBody = (x: Lists, id: number): Lists => ({
	reference: x.reference.filter((s) => s.id === id),
	sizuste: x.sizuste.filter((s) => s.id === id),
	swiss: x.swiss.filter((s) => s.id === id)
});
const report = (x: Lists) => ({
	aggregate: compare(x),
	bodies: Object.fromEntries(bodies.map(({ id, name }) => [name, compare(onlyBody(x, id))]))
});
const both: Lists = {
	reference,
	sizuste: lists.flatMap((x) => x.sizuste),
	swiss: lists.flatMap((x) => x.swiss)
};

// Every Swiss call above was checked. Remove the check so that it does not slow the timed runs.
module.ccall = original;
const engines = {
	sizuste: () => periods.map((p) => census(sizusteStations(p), p).length),
	swiss: () => periods.map((p) => census(swissStations, p).length)
};
type Engine = keyof typeof engines;
const expected: Record<Engine, number[]> = {
	sizuste: lists.map((x) => x.sizuste.length),
	swiss: lists.map((x) => x.swiss.length)
};
function timed(engine: Engine): number {
	const start = performance.now();
	const counts = engines[engine]();
	const elapsed = performance.now() - start;
	assert.deepEqual(counts, expected[engine]);
	return elapsed;
}
timed('sizuste');
timed('swiss');
const samples: Record<Engine, number[]> = { sizuste: [], swiss: [] };
for (let round = 0; round < ROUNDS; round++) {
	const order: Engine[] = round % 2 ? ['swiss', 'sizuste'] : ['sizuste', 'swiss'];
	for (const engine of order) samples[engine].push(timed(engine));
}
const timing = (ms: number[]) => ({ medianMs: stats(ms).median, minMs: Math.min(...ms), maxMs: Math.max(...ms), ms });

const output = {
	method: {
		reference: 'tests/fixtures/stations30.json (JPL)',
		toleranceDays: TOLERANCE_DAYS,
		p95: 'nearest rank',
		sizuste: 'historicalStationsTT and futureStationsTT over each full period',
		swiss: `flag ${FLAGS}, speed sign every ${STEP_DAYS} days, bisection to adjacent doubles`,
		checkedSwissCalls: checkedCalls
	},
	history: report(lists[0]),
	future: report(lists[1]),
	both: report(both),
	timing: {
		workload: 'All eight bodies over both periods, warm, each engine with its own search',
		node: process.version,
		platform: `${process.platform}-${process.arch}`,
		rounds: ROUNDS,
		order: 'alternating',
		sizuste: timing(samples.sizuste),
		swiss: timing(samples.swiss)
	}
};
writeFileSync('benchmarks/census30.json', JSON.stringify(output, null, 2) + '\n');

for (const [name, section] of Object.entries({
	history: output.history,
	future: output.future,
	both: output.both
})) {
	for (const engine of ['sizuste', 'swiss'] as const) {
		const { missing, extra, absoluteSeconds, ...counts } = section.aggregate[engine];
		console.log(name, engine, { ...counts, missing: missing.length, extra: extra.length, ...absoluteSeconds });
	}
}
console.log('Median ms', { sizuste: output.timing.sizuste.medianMs, swiss: output.timing.swiss.medianMs });
