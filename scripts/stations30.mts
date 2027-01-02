// SPDX-License-Identifier: GPL-3.0-only
// Independent JPL station reference. Deliberately imports nothing from the engine.
import { request } from './horizons30.mts';
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

type Row = [jdTT: number, longitude: number];
type Station = [id: number, jdTT: number, retrograde: boolean];
interface Candidate {
	range: string;
	rough: number;
	center: number;
	retrograde: boolean;
}

const RANGES = [
	['past', 2378527.5, 2415020.5],
	['future', 2488434.5, 2524228.5]
] as const;
const GRID = 3;
const STEP = 0.25;
const OFFSETS = [-2, -1, 0, 1, 2];
const BATCH = 6000; // A multiple of OFFSETS.length, so no station is split.
const ROUNDS = 5;

const wrap = (degrees: number): number => ((((degrees + 180) % 360) + 360) % 360) - 180;
// Binary fractions of a day keep the requested epochs exact in decimal text.
const snap = (jd: number): number => Math.round(jd * 64) / 64;

function scan(id: number, range: string, start: number, end: number): Candidate[] {
	const file = `.cache/census30/${id}-${range}.json`;
	const rows = JSON.parse(readFileSync(file, 'utf8')) as Row[];
	assert(rows.length > 2, `${file}: too short`);
	assert(rows[0][0] <= start - 6 && rows[rows.length - 1][0] >= end + 6, `${file}: no padding`);
	const motion = rows.slice(1).map(([jd, lon], i) => {
		assert(Math.abs(jd - rows[i][0] - GRID) < 1e-7, `${file}: bad spacing at ${jd}`);
		const moved = wrap(lon - rows[i][1]);
		assert(Number.isFinite(moved) && Math.abs(moved) < 30, `${file}: bad motion at ${jd}`);
		return moved;
	});
	const found: Candidate[] = [];
	for (let i = 1; i < motion.length; i++) {
		const before = motion[i - 1];
		const after = motion[i];
		// Zero counts as direct, so a flat interval still gives exactly one reversal.
		if (before < 0 === after < 0) continue;
		// Vertex of the parabola through the three samples, always within half a grid step.
		const rough = rows[i][0] - (GRID * (before + after)) / (2 * (after - before));
		found.push({ range, rough, center: snap(rough), retrograde: after < 0 });
	}
	return found;
}

/** Station offset in days from the centre, or whether it lies outside the five samples. */
function refine(rows: Row[], retrograde: boolean, label: string): { offset: number; inside: boolean } {
	const y = rows.map(([, lon]) => wrap(lon - rows[2][1]));
	const odd1 = (y[3] - y[1]) / 2;
	const odd2 = (y[4] - y[0]) / 2;
	const even1 = (y[3] + y[1]) / 2;
	const even2 = (y[4] + y[0]) / 2;
	const c3 = (odd2 - 2 * odd1) / 6;
	const c1 = odd1 - c3;
	const c4 = (even2 - 4 * even1) / 12;
	const c2 = even1 - c4;
	// Turning retrograde is a longitude maximum; flip signs so speed always rises through zero.
	const sign = retrograde ? -1 : 1;
	const speed = (s: number): number => sign * (c1 + s * (2 * c2 + s * (3 * c3 + s * 4 * c4)));
	for (const s of OFFSETS) {
		const acceleration = sign * (2 * c2 + s * (6 * c3 + s * 12 * c4));
		assert(acceleration > 0, `${label}: wrong direction or no simple station`);
	}
	let lo = -2;
	let hi = 2;
	if (speed(lo) >= 0 || speed(hi) <= 0) {
		const shift = Math.max(-GRID, Math.min(GRID, (-c1 / (2 * c2)) * STEP));
		return { offset: shift, inside: false };
	}
	for (let i = 0; i < 60; i++) {
		const middle = (lo + hi) / 2;
		if (speed(middle) < 0) lo = middle;
		else hi = middle;
	}
	return { offset: ((lo + hi) / 2) * STEP, inside: true };
}

const output: Station[] = [];
for (let id = 2; id <= 9; id++) {
	let pending = RANGES.flatMap(([range, start, end]) => scan(id, range, start, end));
	const solved: (Candidate & { jdTT: number })[] = [];
	for (let round = 1; pending.length; round++) {
		assert(round <= ROUNDS, `body ${id}: ${pending.length} stations not bracketed`);
		pending.sort((a, b) => a.center - b.center);
		const dates = pending.flatMap(({ center }) => OFFSETS.map((k) => center + k * STEP));
		const rows: Row[] = [];
		for (let i = 0; i < dates.length; i += BATCH) {
			rows.push(...(await request(id, dates.slice(i, i + BATCH))));
		}
		const retry: Candidate[] = [];
		pending.forEach((candidate, i) => {
			const label = `body ${id} near ${candidate.center}`;
			const samples = rows.slice(i * OFFSETS.length, (i + 1) * OFFSETS.length);
			const { offset, inside } = refine(samples, candidate.retrograde, label);
			const jdTT = candidate.center + offset;
			assert(Math.abs(jdTT - candidate.rough) < GRID, `${label}: drifted from the grid reversal`);
			if (inside) solved.push({ ...candidate, jdTT });
			else retry.push({ ...candidate, center: snap(jdTT) });
		});
		if (retry.length) console.log(`body ${id}: recentring ${retry.length}`);
		pending = retry;
	}
	for (const [range, start, end] of RANGES) {
		const stations = solved.filter((s) => s.range === range).sort((a, b) => a.jdTT - b.jdTT);
		stations.forEach((station, i) => {
			if (!i) return;
			const previous = stations[i - 1];
			assert(station.jdTT - previous.jdTT > GRID, `body ${id}: duplicate at ${station.jdTT}`);
			assert(
				station.retrograde !== previous.retrograde,
				`body ${id}: directions do not alternate at ${station.jdTT}`
			);
		});
		const kept = stations.filter(({ jdTT }) => jdTT >= start && jdTT < end);
		assert(kept.length, `body ${id}: no ${range} stations`);
		output.push(...kept.map(({ jdTT, retrograde }): Station => [id, jdTT, retrograde]));
		console.log(id, range, kept.length);
	}
}
output.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
writeFileSync('tests/fixtures/stations30.json', JSON.stringify(output) + '\n');
console.log(`${output.length} stations`);
