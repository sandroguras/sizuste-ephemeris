// SPDX-License-Identifier: GPL-3.0-only
// Compare Node and Bun on one machine. Run with node and bun on PATH: node scripts/cross35.mts
// Writes .cache/cross35.json, including after a mismatch, and then exits with status 1.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, release } from 'node:os';
import { fileURLToPath } from 'node:url';
import { extendedNodeTT, lunarContactsTT, preciseLongitudeTT } from '../index.mjs';

// Limits on the difference between runtimes, not accuracy claims.
const limits = {
	longitude: 1e-6, // arcsec
	speed: 1e-6, // arcsec/day
	peak: 1e-4 // seconds; one Julian day increment is about 4e-5 s at these dates
};
type Quantity = keyof typeof limits;
type Metadata = { version: string; engine: string; platform: string; arch: string };
// JSON turns a nonfinite number into null, which the comparison rejects.
type Output = { metadata: Metadata; states: (number | null)[][]; peaks: (number | null)[] };

const load = (name: string) =>
	JSON.parse(readFileSync(new URL(`../tests/fixtures/${name}.json`, import.meta.url), 'utf8'));
const epochs: number[][] = load('limb35');
const eclipses: { peak: number }[] = load('lunar-contacts');
assert.equal(epochs.length, 833, 'limb35 epoch count');
assert.equal(eclipses.length, 459, 'lunar eclipse count');

function evaluate(): Output {
	const { bun, node, v8, webkit } = process.versions;
	return {
		metadata: {
			version: bun ?? node,
			engine: bun ? `JavaScriptCore ${webkit}` : `V8 ${v8}`,
			platform: process.platform,
			arch: process.arch
		},
		states: epochs.map(([id, t]) =>
			[preciseLongitudeTT(t, id), extendedNodeTT(t, 'true'), extendedNodeTT(t, 'mean')].flatMap((s) => [
				s.lon,
				s.speed
			])
		),
		// The same quarter-day seeds as tests/phase21.test.mjs.
		peaks: eclipses.map(({ peak }) => lunarContactsTT(Math.round(peak * 4) / 4)?.times.peak ?? null)
	};
}

function run(runtime: 'node' | 'bun'): Output {
	const script = fileURLToPath(import.meta.url);
	const args = runtime === 'bun' ? ['--no-install', script, '--worker'] : [script, '--worker'];
	const output: Output = JSON.parse(execFileSync(runtime, args, { encoding: 'utf8', maxBuffer: 2 ** 26 }));
	assert.equal(output.metadata.engine.startsWith('JavaScriptCore'), runtime === 'bun', `${runtime} runtime identity`);
	assert.equal(output.states.length, epochs.length, `${runtime} state count`);
	assert(
		output.states.every((row) => row.length === 6),
		`${runtime} state width`
	);
	assert.equal(output.peaks.length, eclipses.length, `${runtime} peak count`);
	return output;
}

function compareRuntimes() {
	const node = run('node');
	const bun = run('bun');
	let nonfinite = 0;
	let mismatches = 0;
	const failures: string[] = [];
	function measure(quantity: Quantity) {
		return {
			unit: { longitude: 'arcsec', speed: 'arcsec/day', peak: 's' }[quantity],
			limit: limits[quantity],
			count: 0,
			max: 0,
			at: ''
		};
	}
	const scale = { longitude: 3600, speed: 3600, peak: 86400 };
	function add(
		result: ReturnType<typeof measure>,
		quantity: Quantity,
		a: number | null,
		b: number | null,
		at: string
	) {
		result.count++;
		if (typeof a !== 'number' || typeof b !== 'number' || !Number.isFinite(a) || !Number.isFinite(b)) {
			nonfinite++;
			failures.push(`${quantity} ${at}: node ${a}, bun ${b}`);
			return;
		}
		const difference = quantity === 'longitude' ? ((a - b + 540) % 360) - 180 : a - b;
		const error = Math.abs(difference) * scale[quantity];
		if (error > result.max) {
			result.max = error;
			result.at = at;
		}
		if (!(error <= limits[quantity])) {
			mismatches++;
			failures.push(`${quantity} ${at}: node ${a}, bun ${b}`);
		}
	}
	const measured = {
		preciseLongitude: measure('longitude'),
		preciseSpeed: measure('speed'),
		trueNodeLongitude: measure('longitude'),
		trueNodeSpeed: measure('speed'),
		meanNodeLongitude: measure('longitude'),
		meanNodeSpeed: measure('speed'),
		lunarPeak: measure('peak')
	};
	// The same order as each row of states.
	const columns = [
		measured.preciseLongitude,
		measured.preciseSpeed,
		measured.trueNodeLongitude,
		measured.trueNodeSpeed,
		measured.meanNodeLongitude,
		measured.meanNodeSpeed
	];
	epochs.forEach(([id, t], i) =>
		columns.forEach((result, k) =>
			add(result, k % 2 ? 'speed' : 'longitude', node.states[i][k], bun.states[i][k], `body ${id} TT ${t}`)
		)
	);
	eclipses.forEach(({ peak }, i) => add(measured.lunarPeak, 'peak', node.peaks[i], bun.peaks[i], `TT ${peak}`));

	const report = {
		passed: failures.length === 0,
		platform: process.platform,
		arch: process.arch,
		release: release(),
		cpu: cpus()[0]?.model ?? 'unknown',
		node: node.metadata,
		bun: bun.metadata,
		epochs: epochs.length,
		eclipses: eclipses.length,
		measured,
		nonfinite,
		mismatches,
		failures: failures.slice(0, 20)
	};
	const json = JSON.stringify(report);
	const folder = new URL('../.cache/', import.meta.url);
	mkdirSync(folder, { recursive: true });
	writeFileSync(new URL('cross35.json', folder), json + '\n');
	console.log(json);
	if (!report.passed) process.exitCode = 1;
}

if (process.argv.includes('--worker')) console.log(JSON.stringify(evaluate()));
else compareRuntimes();
