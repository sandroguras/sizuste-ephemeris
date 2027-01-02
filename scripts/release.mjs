// SPDX-License-Identifier: GPL-3.0-only
// Build local npm tarballs and exercise them without network or lifecycle scripts.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { packs } from '../packs.mjs';
import pkg from '../package.json' with { type: 'json' };
const output = resolve('.cache/release');
mkdirSync(output, { recursive: true });
const temp = mkdtempSync(resolve('.cache/check-release-'));
const json = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
const manifest = [];
function copy(root, path) {
	const file = resolve(root, path);
	mkdirSync(dirname(file), { recursive: true });
	copyFileSync(path, file);
}
function npm(cwd, ...args) {
	return execFileSync(
		process.execPath,
		[process.env.npm_execpath, ...args, '--ignore-scripts', '--offline', '--no-audit', '--no-fund'],
		{ cwd, encoding: 'utf8' }
	);
}
function pack(cwd) {
	const [p] = JSON.parse(npm(cwd, 'pack', '--json', '--pack-destination', output));
	const paths = p.files.map((f) => f.path);
	assert(!paths.some((x) => /^(tests|benchmarks|node_modules|\.cache)\/|\.(wasm|se1|bsp)$/.test(x)), p.name);
	const archive = resolve(output, p.filename);
	manifest.push({
		name: p.name,
		filename: p.filename,
		bytes: p.size,
		raw: p.unpackedSize,
		sha256: createHash('sha256').update(readFileSync(archive)).digest('hex')
	});
	return { paths, archive };
}
const full = pack('.');
const coreDir = resolve(temp, 'core');
const optional = new Set(
	Object.values(packs)
		.flat()
		.map((f) => 'data/' + f)
);
const external = new Set(
	[
		...packs.minor26,
		...packs.history28,
		...packs.rates29,
		...packs.future29,
		...packs.orientation29,
		...packs.minor30,
		...packs.windows30,
		...packs.nodes31,
		...packs.rotation30
	].map((f) => 'data/' + f)
);
for (const file of optional) assert.equal(full.paths.includes(file), !external.has(file), file);
for (const file of full.paths) if (file !== 'package.json' && !optional.has(file)) copy(coreDir, file);
const coreName = 'sizuste-ephemeris-core';
const { files, devDependencies, scripts, ...meta } = pkg;
json(resolve(coreDir, 'package.json'), { ...meta, name: coreName, private: true });
const core = pack(coreDir);
assert(!core.paths.some((p) => optional.has(p)));
const extras = {};
for (const [group, files] of Object.entries(packs)) {
	const dir = resolve(temp, group);
	const name = 'sizuste-data-' + group;
	for (const f of files) copy(dir, 'data/' + f);
	for (const notice of ['LICENSE', 'data/STARS.md', 'docs/PROVENANCE.md']) copy(dir, notice);
	json(resolve(dir, 'package.json'), {
		name,
		private: true,
		version: pkg.version,
		repository: pkg.repository,
		license: group === 'stars' ? 'SEE LICENSE IN data/STARS.md' : pkg.license,
		exports: { './data/*': './data/*' }
	});
	extras[group] = pack(dir).archive;
}
const { history28, minor26, rates29, future29, orientation29, minor30, windows30, rotation30, nodes31, ...bundled } =
	extras;
const sample = `
 import assert from 'node:assert/strict';
 import * as s from 'PACKAGE';
 const site={lat:35,lon:-90};
 assert.equal(s.visibilityLimit(90,-18).loss,0);
 const c=s.buildChart({jdUT:2451545,...site,timeKnown:true,settings:{houseSystem:'placidus',node:'true',zodiac:'tropical'}});
 assert.equal(c.cusps.length,12);
 assert.equal(s.buildVedicChart({jdUT:2451545,...site,node:'true',day:null}).grahas.length,9);
`;
const extended = `
 for(const sub of ['browser','eclipses','events','stellar','sky','sidereal','observer','motion','stations'])await import('PACKAGE/'+sub);
 assert.equal(s.solarPathUT(2460409.26,10).kind,"total");
 assert.equal(s.solarMapUT(2460409.26,[{lat:32.78,lon:-96.8}])[0].maximumVisible.obscuration,1);
 assert(Number.isFinite(s.visibilityUT(2451545,"Sirius",site).altitude));
 assert(Number.isFinite(s.positionTT(2451545,1).lon));
 assert(Number.isFinite(s.orbitalElementsTT(2451545,8).period));
 assert.equal(s.localLunarEclipseUT(2459891.96,site).type,'total');
 assert(Number.isFinite(s.fixedStarTT(2451545,'Spica').ra));
 assert(Number.isFinite(s.asteroidTT(2451545,433).lon));
`;
const ids26 = packs.minor26.map((f) => Number(f.match(/\d+/)[0]));
const missing26 = `
 for(const id of ${JSON.stringify(ids26)})assert.throws(()=>s.asteroidTT(2451545,id),/sizuste-data-minor26/);
`;
const installed26 = `
 for(const id of ${JSON.stringify(ids26)})assert(Number.isFinite(s.asteroidTT(2451545,id).lon));
`;
for (const [name, archive] of [
	[pkg.name, full.archive],
	[coreName, core.archive]
]) {
	const dir = resolve(temp, 'consumer-' + name);
	mkdirSync(dir);
	json(resolve(dir, 'package.json'), { name: 'consumer', private: true, type: 'module' });
	npm(dir, 'install', archive);
	const run = (code) =>
		execFileSync(process.execPath, ['--input-type=module', '-e', (sample + code).replaceAll('PACKAGE', name)], {
			cwd: dir
		});
	if (name === coreName) {
		run('assert.throws(()=>s.positionTT(2451545,1),/sizuste-data-motion/);');
		npm(dir, 'install', ...Object.values(bundled));
	}
	// Everything else must work without the optional Phase 26 pack.
	run(extended + missing26);
	npm(dir, 'install', minor26);
	run(extended + installed26 + 'assert.throws(()=>s.historicalLongitudeTT(2400000,0),/sizuste-data-history28/);');
	npm(dir, 'install', history28);
	run('assert(Number.isFinite(s.historicalLongitudeTT(2400000,0).lon));');
	run(
		'assert.throws(()=>s.futureLongitudeTT(2500000,0),/sizuste-data-future29/);assert.throws(()=>s.historicalHousesUT(2400000,5,40,20),/sizuste-data-orientation29/);'
	);
	npm(dir, 'install', rates29, future29, orientation29);
	run(
		'assert.equal(s.historicalHousesUT(2400000,5,40,20).cusps.length,12);assert(s.futureStationsTT(2,2500000,2500365).length>0);assert(s.historicalStationsTT(2,2400000,2400365).length>0);'
	);
	run(
		'assert.throws(()=>s.extendedMinorTT(2400000,1),/sizuste-data-minor30/);assert.throws(()=>s.preciseLongitudeTT(2400000,2),/sizuste-data-windows30/);assert.throws(()=>s.futureHousesUT(2500000,100,40,20),/sizuste-data-rotation30/);'
	);
	npm(dir, 'install', windows30, rotation30, minor30);
	run(
		'assert.equal(s.extendedChartUT(2400000,5,40,20).bodies.length,15);assert.equal(s.extendedChartUT(2500000,100,40,20).bodies.length,15);'
	);
	run(
		'assert.equal(s.extendedChartWithAspectsUT(2400000,5,40,20,{node:false}).bodies.length,15);assert.throws(()=>s.extendedNodeTT(2400000),/sizuste-data-nodes31/);'
	);
	npm(dir, 'install', nodes31);
	run(
		'const chart=s.extendedChartWithAspectsUT(2500000,100,40,20);assert.equal(chart.bodies.length,17);assert(chart.aspects.length);'
	);
	const api = readFileSync('tests/api.mts', 'utf8').replaceAll(pkg.name, name);
	writeFileSync(resolve(dir, 'api.mts'), api);
	execFileSync(
		process.execPath,
		[
			resolve('node_modules/typescript/bin/tsc'),
			'--strict',
			'--noEmit',
			'--target',
			'es2023',
			'--module',
			'nodenext',
			'api.mts'
		],
		{ cwd: dir, stdio: 'inherit' }
	);
	if (name === coreName) {
		writeFileSync(resolve(dir, 'node_modules/sizuste-data-minor/data/minor-433.bin'), 'corrupt');
		run('assert.throws(()=>s.asteroidTT(2451545,433),/checksum mismatch/);');
	}
}
assert(manifest[0].bytes < 19000000 && manifest[1].bytes < 1800000, 'Archive size budget exceeded');
json(resolve(output, 'manifest.json'), manifest);
console.table(manifest.map(({ name, bytes, raw }) => ({ name, bytes, raw })));
