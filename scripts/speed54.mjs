// SPDX-License-Identifier: GPL-3.0-only
// Warm and first-call timings of single heliocentric states, for 0.49.0, 0.50.0, 0.53.0, this
// checkout and stock Swiss WASM. Each planet gets its own process, and the engines take turns inside it.
//   node scripts/speed54.mjs [--write]
// The older releases are read from git history, which needs a full clone. Every engine has its own
// module graph, so they share no type feedback. Run it on an idle computer.
// It fails unless a warm call is faster than in all four others for each planet from Jupiter on.
import { registerHooks } from 'node:module';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { cpus, loadavg } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { relative, resolve } from 'node:path';
import assert from 'node:assert/strict';

const self = fileURLToPath(import.meta.url),
	root = resolve(self, '../..');
const commits = {
	'0.49.0': '9f16c0ae0b175b85eefedd435d0ada7d174b1182',
	'0.50.0': 'e4370cf71487e5c872f2ac4529ce67b36b6faa28',
	'0.53.0': 'cac99f265881ce5886cc3b44805157e751b9c321'
};
const versions = [...Object.keys(commits), 'current'],
	planets = { Mercury: 2, Venus: 3, Mars: 4, Jupiter: 5, Saturn: 6, Uranus: 7, Neptune: 8, Pluto: 9 };
const rounds = 41,
	starts = 15,
	count = 2000;
const epoch = (i) => 2415100 + ((i * 7919.123) % 73000);
const quantile = (a, q) => a.toSorted((x, y) => x - y)[Math.floor(q * (a.length - 1))];
const [mode, ...args] = process.argv.slice(2);

const blobs = new Map();
function source(version, path) {
	if (version === 'current') return readFileSync(resolve(root, path));
	const key = commits[version] + ':' + path;
	if (!blobs.has(key)) blobs.set(key, execFileSync('git', ['show', key], { cwd: root, maxBuffer: 1 << 28 }));
	return blobs.get(key);
}
const entry = `import { makeHeliocentric } from './scripts/ephemeris-lab/longitude.mjs';
import { relativeState } from './relative42.mjs';
export function open(natal, meta, bytes) {
	const orbit = makeHeliocentric(natal, meta, bytes);
	return (t, id) => relativeState(orbit.fixed, t, id, 0).position[0];
}`;
/** Everything that reads files or git, so that only the work of the engine is timed later. */
async function prepare(version) {
	const { open } = await import(pathToFileURL(resolve(root, 'entry54.mjs')).href + '?v=' + version);
	const json = (name) => JSON.parse(source(version, `data/${name}.json`).toString());
	const inputs = [json('natal'), json('orbits'), new Uint8Array(source(version, 'data/orbits.bin'))];
	return () => open(...inputs);
}
if (mode === 'warm' || mode === 'first')
	registerHooks({
		resolve(specifier, context, next) {
			if (/^file:.*\?v=/.test(specifier)) return { url: specifier, shortCircuit: true };
			const v = context.parentURL && new URL(context.parentURL).searchParams.get('v');
			if (!v || !/^\.\.?\//.test(specifier)) return next(specifier, context);
			const url = new URL(specifier, context.parentURL);
			url.search = '?v=' + v;
			return { url: url.href, shortCircuit: true };
		},
		load(url, context, next) {
			const v = new URL(url).searchParams.get('v');
			if (!v) return next(url, context);
			const path = relative(root, fileURLToPath(new URL(url)));
			return { format: 'module', source: path === 'entry54.mjs' ? entry : source(v, path), shortCircuit: true };
		}
	});
const child = (...list) =>
	JSON.parse(execFileSync(process.execPath, ['--no-warnings', self, ...list.map(String)], { encoding: 'utf8' }));

if (mode === 'first') {
	// Table decoding, center setup and one state, after the modules and files are in memory.
	const open = await prepare(args[0]),
		began = performance.now();
	open()(epoch(1), Number(args[1]));
	console.log(JSON.stringify(performance.now() - began));
} else if (mode === 'warm') {
	const id = Number(args[0]),
		engines = {};
	for (const v of versions) engines[v] = (await prepare(v))();
	const { default: Swiss } = await import('swisseph-wasm');
	const sw = new Swiss();
	await sw.initSwissEph();
	// Heliocentric geometric J2000 XYZ with speed, as in check42.mts.
	const flags = 8 | 2048 | 2 | 16 | 32 | 64 | 256 | 4096 | 131072;
	engines.swiss = (t, body) => sw.calc(t, body, flags).longitude;
	const names = Object.keys(engines),
		samples = names.map(() => []);
	const time = (state) => {
		const began = performance.now();
		let sum = 0;
		for (let i = 0; i < count; i++) sum += state(epoch(i), id);
		assert.ok(Number.isFinite(sum));
		return ((performance.now() - began) * 1000) / count;
	};
	for (let i = 0; i < rounds + 6; i++)
		for (let k = 0; k < names.length; k++) {
			const j = (i + k) % names.length,
				value = time(engines[names[j]]);
			if (i >= 6) samples[j].push(value);
		}
	console.log(JSON.stringify(Object.fromEntries(names.map((name, j) => [name, samples[j]]))));
} else {
	const load = loadavg(),
		warm = {},
		first = {};
	for (const [name, id] of Object.entries(planets)) {
		const samples = child('warm', id),
			ratio = (base) => {
				const all = samples.current.map((x, i) => x / samples[base][i]);
				return [0.25, 0.5, 0.75].map((q) => +quantile(all, q).toFixed(3));
			};
		warm[name] = {
			us: Object.fromEntries(Object.entries(samples).map(([k, v]) => [k, +quantile(v, 0.5).toFixed(3)])),
			// Quartiles of the paired ratio within each round.
			ratio: Object.fromEntries([...Object.keys(commits), 'swiss'].map((base) => [base, ratio(base)]))
		};
	}
	const total = (key) => Object.values(warm).reduce((sum, { us }) => sum + us[key], 0);
	for (const name of ['Jupiter', 'Saturn', 'Uranus']) {
		const samples = versions.map(() => []);
		for (let i = 0; i < starts; i++)
			for (let k = 0; k < versions.length; k++) {
				const j = (i + k) % versions.length;
				samples[j].push(child('first', versions[j], planets[name]));
			}
		first[name] = Object.fromEntries(versions.map((v, j) => [v, +quantile(samples[j], 0.5).toFixed(3)]));
	}
	const row = ({ us, ratio }) => ({
		...us,
		...Object.fromEntries(Object.entries(ratio).map(([k, v]) => ['vs ' + k, `${v[1]} [${v[0]}, ${v[2]}]`]))
	});
	console.table(Object.fromEntries(Object.entries(warm).map(([name, r]) => [name, row(r)])));
	const totals = Object.fromEntries([...versions, 'swiss'].map((v) => [v, +total(v).toFixed(2)]));
	console.log('sum of the eight medians, us', totals);
	console.log('first call in a new process, ms');
	console.table(first);
	const result = {
		node: process.version,
		cpu: cpus()[0].model,
		load: [load, loadavg()].map((x) => x.map((v) => +v.toFixed(1))),
		rounds,
		starts,
		warm,
		totals,
		firstCallMs: first
	};
	console.log(result.load);
	if (process.argv.includes('--write'))
		writeFileSync(resolve(root, 'benchmarks/speed54.json'), JSON.stringify(result, null, 2) + '\n');
	// The upper quartile must be below one, so that noise alone rarely decides.
	for (const name of ['Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'])
		for (const [base, ratio] of Object.entries(warm[name].ratio))
			assert.ok(ratio[2] < 1, `${name} is not faster than ${base}: ${ratio}`);
}
