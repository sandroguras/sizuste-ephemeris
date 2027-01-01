import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, globSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { brotliCompressSync } from 'node:zlib';
import { createNatal } from './ephemeris-lab/natal/engine.mjs';
import * as api from '../index.mjs';
const json = (file) => JSON.parse(readFileSync(file));
const meta = json('data/natal.json');
const model = createNatal(meta, readFileSync('data/natal.bin'));
const names = meta.names.filter((x) => x !== 'true-node');
const values = json('tests/fixtures/natal-test.json')
	.flatMap(({ jd, longitudes }) =>
		names.map((name, i) => Math.abs(((model.bodyTT(jd, name).lon - longitudes[i] + 540) % 360) - 180) * 3600)
	)
	.sort((a, b) => a - b);
const ref = json('benchmarks/chart-check.json');
assert.equal(values.length, 7395);
const stats = [values[3697], values[Math.floor(values.length * 0.95)], values.at(-1)];
console.log('JPL median, p95, maximum arcseconds', stats);
stats.forEach((v, i) => assert(v <= ref.natal.all[i + 1] + 1e-7 && v < ref.swiss.all[i + 1], 'longitude regression'));
const files = ['standalone.mjs', 'natal.json', 'natal.bin'].map((f) => readFileSync('.cache/lab/' + f));
const total = (fn) => files.reduce((n, f) => n + fn(f).length, 0);
const raw = total((f) => f),
	br = total((f) => brotliCompressSync(f));
console.log({ raw, br });
assert(raw <= 2617012 && br <= 1411282, 'chart payload regression');
const matrix = readFileSync('docs/COMPATIBILITY.md', 'utf8');
for (const [prefix, count] of [
	['swe_', 107],
	['SEFLG_', 27]
]) {
	const list = matrix
		.split('\n')
		.filter((line) => line.startsWith('| `' + prefix))
		.map((line) => line.split('`')[1]);
	assert.equal(list.length, count, prefix);
	assert.equal(new Set(list).size, count);
}
const pkg = json('package.json');
const snapshot = {
	exports: pkg.exports,
	types: pkg.types,
	root: Object.keys(api).sort(),
	declarations: Object.fromEntries(
		globSync(['*.d.mts', 'scripts/ephemeris-lab/**/*.d.mts', 'data/*.d.mts', 'data/*.d.ts'])
			.sort()
			.map((f) => [f, createHash('sha256').update(readFileSync(f)).digest('hex')])
	)
};
const path = 'docs/api-snapshot.json';
if (process.argv.includes('--update')) writeFileSync(path, JSON.stringify(snapshot, null, 2) + '\n');
assert.deepEqual(snapshot, json(path), 'Review API changes before running node scripts/gates.mjs --update');
const guide = readFileSync('docs/API.md', 'utf8');
for (const name of snapshot.root) assert(guide.includes('`' + name + '`'), name);
