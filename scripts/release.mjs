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
const notices = ['LICENSE', 'NOTICE.md', 'data/STARS.md', 'docs/PROVENANCE.md'];
function pack(cwd) {
	const staged = JSON.parse(readFileSync(resolve(cwd, 'package.json'), 'utf8'));
	for (const key of ['private', 'scripts', 'devDependencies', 'files'])
		assert(!(key in staged), staged.name + ' ' + key);
	const [p] = JSON.parse(npm(cwd, 'pack', '--json', '--pack-destination', output));
	const paths = p.files.map((f) => f.path);
	assert(!paths.some((x) => /^(tests|benchmarks|node_modules|\.cache)\/|\.(wasm|se1|bsp)$/.test(x)), p.name);
	for (const file of ['README.md', ...notices]) assert(paths.includes(file), p.name + ' lacks ' + file);
	const archive = resolve(output, p.filename);
	manifest.push({
		name: p.name,
		version: staged.version,
		license: staged.license,
		filename: p.filename,
		bytes: p.size,
		raw: p.unpackedSize,
		sha256: createHash('sha256').update(readFileSync(archive)).digest('hex')
	});
	return { paths, archive };
}
// The root stays private. Only the staged copies carry publishable metadata.
const { files: _files, devDependencies: _dev, scripts: _scripts, private: isPrivate, ...rootMeta } = pkg;
assert.equal(isPrivate, true, 'Root package must be private');
const codeLicense = 'GPL-3.0-only';
const starLicense = pkg.license;
assert.match(starLicense, /^\(?GPL-3\.0-only AND CC-BY-SA-4\.0\)?$/, 'Root license must cover the star catalog');
const publishConfig = { access: 'public', registry: 'https://registry.npmjs.org/' };
const meta = { ...rootMeta, publishConfig };
const coreName = pkg.name + '-core';
// Each usage expression must run with core and the listed packs. The smoke tests check this.
const details = {
	motion: ['Geocentric planetary series and station corrections', 'positionTT(2451545, 1).lon'],
	orbits: ['Heliocentric planetary vectors and orbital elements', 'heliocentricTT(2451545, 4).position'],
	sky: ['Earth orientation, solar limb and lunar eclipse tables', 'siderealTimeUT(2451545, 0)'],
	stars: ['Star catalog adapted from HYG v4.1 and stellar corrections', "fixedStarTT(2451545, 'Spica').ra"],
	minor: ['Minor planets 5, 6, 7, 10, 16 and 433 for 1900–2100', 'asteroidTT(2451545, 433).lon'],
	minor26: ['Minor planets 8, 9, 11, 12, 15, 19, 29 and 52 for 1900–2100', 'asteroidTT(2451545, 8).lon'],
	early53: [
		'Planetary longitudes, lunar nodes and house orientation for 1600 to January 1800',
		'earlyLongitudeTT(2342032, 0).lon'
	],
	history28: ['Compact planetary longitudes for 1800–1899', 'historicalLongitudeTT(2400000, 0).lon'],
	future29: ['Compact planetary longitudes for 2101–2198', 'futureLongitudeTT(2500000, 0).lon'],
	rates29: ['Daily Mercury–Pluto grids for 1800–1899 and 2101–2198', 'futureStationsTT(2, 2500000, 2500365)'],
	orientation29: ['Earth orientation for houses in 1800–1899', 'historicalHousesUT(2400000, 5, 40, 20).cusps'],
	rotation30: ['Earth orientation for houses in 2101–2198', 'futureHousesUT(2500000, 100, 40, 20).cusps'],
	windows30: [
		'Solar conjunctions, limb corrections and planetary contact profiles',
		'boundaryLongitudeTT(2400000, 2).lon',
		['rates29']
	],
	minor30: ['Ceres, Pallas, Juno, Vesta and Chiron for 1800–1899 and 2101–2198', 'extendedMinorTT(2400000, 1).lon'],
	nodes31: ['True and mean lunar nodes for 1800–1899 and 2101–2198', 'extendedNodeTT(2400000).lon']
};
assert.deepEqual(Object.keys(details).sort(), Object.keys(packs).sort());
function readme(dir, name, description, groups, usage, license, note) {
	const install = [coreName, ...groups.map((g) => 'sizuste-data-' + g)].map((n) => n + '@' + pkg.version).join(' ');
	writeFileSync(
		resolve(dir, 'README.md'),
		`# ${name}

${description}.

## Install

Tested on Node.js 24 and Bun 1.4.2. Keep every Sizuste package at the same version.

\`\`\`sh
npm install --save-exact ${install}
\`\`\`

## Usage

\`\`\`js
import { ${usage.match(/^\w+/)[0]} } from '${coreName}';
console.log(${usage});
\`\`\`

${note}

## License

${license}. See [LICENSE](LICENSE), [NOTICE.md](NOTICE.md), [star data](data/STARS.md) and [provenance](docs/PROVENANCE.md).
`
	);
}
// Take the file list from the root allowlist without writing a second archive.
const [listing] = JSON.parse(npm('.', 'pack', '--json', '--dry-run'));
const source = listing.files.map((f) => f.path);
const fullDir = resolve(temp, 'full');
for (const file of source) if (file !== 'package.json') copy(fullDir, file);
json(resolve(fullDir, 'package.json'), meta);
const full = pack(fullDir);
assert.deepEqual([...full.paths].sort(), [...source].sort());
const coreDir = resolve(temp, 'core');
const optional = new Set(
	Object.values(packs)
		.flat()
		.map((f) => 'data/' + f)
);
const external = new Set(
	[
		...packs.minor26,
		...packs.early53,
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
// Core has no orbital tables, so it links to the notes on rebuilding and checking them. The full
// package, the data packs and the repository keep the complete text.
const provenance = readFileSync('docs/PROVENANCE.md', 'utf8');
const orbitNotes = provenance.indexOf('\n## Phase 42\n') + 1;
const laterNotes = provenance.indexOf('\n## Phase 52\n') + 1;
const lastNotes = provenance.indexOf('\n## Phase 54\n') + 1;
assert(orbitNotes > 0 && laterNotes > orbitNotes && lastNotes > laterNotes, 'Provenance sections not found');
const omitted = provenance.slice(orbitNotes, laterNotes) + provenance.slice(lastNotes);
assert.deepEqual(
	omitted.match(/^## .+$/gm),
	[42, 43, 44, 45, 46, 47, 48, 49, 50, 54].map((n) => '## Phase ' + n)
);
assert.doesNotMatch(omitted, /licen[cs]e|copyright|permission|courtesy|\bCC[- ]BY/i, 'Core must keep legal notices');
writeFileSync(
	resolve(coreDir, 'docs/PROVENANCE.md'),
	provenance.slice(0, orbitNotes) +
		'## Phases 42 to 50 and 54\n\nThese phases rebuilt and checked the orbital tables, which are in `sizuste-data-orbits`. See the [full notes](https://github.com/sandroguras/sizuste-ephemeris/blob/main/docs/PROVENANCE.md#phase-42).\n\n' +
		provenance.slice(laterNotes, lastNotes)
);
const coreDescription = 'Compact offline Western and Vedic chart engine with optional Sizuste data packs';
json(resolve(coreDir, 'package.json'), {
	...meta,
	name: coreName,
	description: coreDescription,
	license: codeLicense
});
readme(
	coreDir,
	coreName,
	coreDescription,
	[],
	"bodyPosition(2451545, 'moon', 'tropical')",
	codeLicense,
	'Charts from 1900 to 2100 need no other package. Other calculations name the missing `sizuste-data-*` pack in the error. See the [API guide](docs/API.md).'
);
const core = pack(coreDir);
assert(!core.paths.some((p) => optional.has(p)));
const extras = {};
for (const [group, files] of Object.entries(packs)) {
	const dir = resolve(temp, group);
	const name = 'sizuste-data-' + group;
	for (const f of files) copy(dir, 'data/' + f);
	for (const notice of notices) copy(dir, notice);
	const [summary, usage, needs = []] = details[group];
	const description = summary + ' for Sizuste Ephemeris';
	const license = group === 'stars' ? starLicense : codeLicense;
	json(resolve(dir, 'package.json'), {
		name,
		version: pkg.version,
		description,
		repository: pkg.repository,
		license,
		exports: { './data/*': './data/*' },
		publishConfig
	});
	readme(
		dir,
		name,
		description,
		[group, ...needs],
		usage,
		license,
		external.has('data/' + files[0])
			? `The full \`${pkg.name}@${pkg.version}\` package can replace core in the command above. Keep the listed data packs.`
			: `The full \`${pkg.name}@${pkg.version}\` package already includes these tables.`
	);
	extras[group] = pack(dir).archive;
}
// Run each generated example with just its advertised dependencies. The full
// integration tests below install many packs and could conceal a missing one.
for (const group of ['core', ...Object.keys(packs)]) {
	const dir = resolve(temp, 'example-' + group);
	mkdirSync(dir);
	json(resolve(dir, 'package.json'), { name: 'consumer', private: true, type: 'module' });
	const text = readFileSync(resolve(temp, group, 'README.md'), 'utf8');
	const names = text.match(/--save-exact (.+)/)[1].split(' ');
	const archives = names.map((spec) => {
		const entry = manifest.find((item) => item.name + '@' + item.version === spec);
		assert(entry, spec);
		return resolve(output, entry.filename);
	});
	npm(dir, 'install', ...archives);
	const example = text.split('```js\n')[1].split('```')[0];
	execFileSync(process.execPath, ['--input-type=module', '-e', example], { cwd: dir });
}
const {
	early53,
	history28,
	minor26,
	rates29,
	future29,
	orientation29,
	minor30,
	windows30,
	rotation30,
	nodes31,
	...bundled
} = extras;
const sample = `
 import assert from 'node:assert/strict';
 import * as s from 'PACKAGE';
 const site={lat:35,lon:-90};
 assert.equal(s.visibilityLimit(90,-18).loss,0);
 const c=s.buildChart({jdUT:2451545,...site,timeKnown:true,settings:{houseSystem:'placidus',node:'true',zodiac:'tropical'}});
 assert.equal(c.cusps.length,12);
 assert.equal(s.buildVedicChart({jdUT:2451545,...site,node:'true',day:null}).grahas.length,9);
 const unified=(jdUT,deltaTSeconds)=>({jdUT,deltaTSeconds,...site,timeKnown:true,settings:c.input.settings});
 assert.deepEqual(s.buildUnifiedChart(unified(2451545)).points,c.points);
 const old=s.historicalInstant('julian',s.astronomicalYear(585,'BCE'),5,28,43200);
 assert.equal(old.jdUT1,1507900);
 assert(old.uncertaintySeconds>0&&old.earliestTT<old.jdTT&&old.jdTT<old.latestTT);
 const born=s.historicalInstant('julian',1850,3,3,45000);
 const range=(houses,known)=>s.houseUncertainty(houses,{jdUT1:born.jdUT1,deltaTSeconds:born.deltaTSeconds,deltaTUncertaintySeconds:born.uncertaintySeconds,clockUncertaintySeconds:600,known});
`;
// Read the optional tables through the portable loader, as a browser application would.
const portable = `
 const {createUnifiedChart}=await import('PACKAGE/unified');
 const {readFile}=await import('node:fs/promises');
 const {packs}=await import(new URL('packs.mjs',import.meta.resolve('PACKAGE')));
 const charts=createUnifiedChart({
  load:(file)=>readFile(new URL(import.meta.resolve('sizuste-data-'+Object.keys(packs).find((k)=>packs[k].includes(file))+'/data/'+file))),
  standard:()=>import('PACKAGE/browser')
 });
 for(const input of [unified(2342032,9),unified(2378527.4999,18),unified(2400000,5),unified(2451545),unified(2500000,100)])
  assert.deepEqual(await charts.build(input),s.buildUnifiedChart(input));
 const c52=await import('PACKAGE/chronology');
 assert.deepEqual(c52.historicalInstant('julian',1850,3,3,45000),born);
 const houses52=c52.createHistoricalHouses(await readFile(new URL(import.meta.resolve('sizuste-data-orientation29/data/orientation29.bin'))));
 for(const known of ['UT1','TT'])
  assert.deepEqual(range((ut,dt)=>houses52(ut,dt,40,20),known),range((ut,dt)=>s.historicalHousesUT(ut,dt,40,20),known));
`;
const extended = `
 for(const sub of ['browser','unified','chronology','eclipses','events','stellar','sky','sidereal','observer','motion','stations'])await import('PACKAGE/'+sub);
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
	run(
		extended +
			installed26 +
			'assert.throws(()=>s.historicalLongitudeTT(2400000,0),/sizuste-data-history28/);assert.throws(()=>s.buildUnifiedChart(unified(2400000,5)),/sizuste-data-history28/);assert.throws(()=>s.buildUnifiedChart(unified(2500000,100)),/sizuste-data-future29/);'
	);
	npm(dir, 'install', history28);
	run('assert(Number.isFinite(s.historicalLongitudeTT(2400000,0).lon));');
	run(
		'assert.throws(()=>s.futureLongitudeTT(2500000,0),/sizuste-data-future29/);assert.throws(()=>s.historicalHousesUT(2400000,5,40,20),/sizuste-data-orientation29/);'
	);
	npm(dir, 'install', rates29, future29, orientation29);
	run(
		'assert.equal(s.historicalHousesUT(2400000,5,40,20).cusps.length,12);assert(s.futureStationsTT(2,2500000,2500365).length>0);assert(s.historicalStationsTT(2,2400000,2400365).length>0);const turned=range((ut,dt)=>s.historicalHousesUT(ut,dt,40,20),"UT1");assert(turned.mc.minus>2&&turned.mc.plus>2&&turned.cusps.length===12);'
	);
	run(
		'assert.throws(()=>s.extendedMinorTT(2400000,1),/sizuste-data-minor30/);assert.throws(()=>s.localSolarContactsTT(2458798,2458800,{lat:0,lon:0}),/sizuste-data-windows30/);assert.throws(()=>s.solarContactsTT(2458849,2458850),/sizuste-data-windows30/);assert.throws(()=>s.boundaryLongitudeTT(2400000,2),/sizuste-data-windows30/);assert.throws(()=>s.limbLongitudeTT(2400000,2),/sizuste-data-windows30/);assert.throws(()=>s.preciseLongitudeTT(2400000,2),/sizuste-data-windows30/);assert.throws(()=>s.futureHousesUT(2500000,100,40,20),/sizuste-data-rotation30/);'
	);
	npm(dir, 'install', windows30, rotation30, minor30);
	run(
		'assert.ok(s.planetCenteredTT(2451545,2,5).distance>3);assert.ok(s.orbitalDistancesTT(2451545,2,14).minimum>0);assert.equal(s.findGlobalOccultationsTT(2,2455862,2455863)[0].footprint.boundary.length,72);assert.equal(s.housesUT(2451545,40,10,s.houseCodes.G).cusps.length,36);assert.equal(s.siderealModes.length,47);assert.equal(s.localSolarContactsTT(2458798,2458800,{lat:0,lon:0})[0].id,2);assert.equal(s.solarContactsTT(2458798,2458800,2)[0].kind,"transit");assert.ok(Number.isFinite(s.boundaryLongitudeTT(2379364.3813476562,2).speed));assert.ok(Number.isFinite(s.limbLongitudeTT(2379364.3813476562,2).speed));assert.equal(s.extendedChartUT(2400000,5,40,20).bodies.length,15);assert.equal(s.extendedChartUT(2500000,100,40,20).bodies.length,15);'
	);
	run(
		'assert.equal(s.extendedChartWithAspectsUT(2400000,5,40,20,{node:false}).bodies.length,15);assert.throws(()=>s.extendedNodeTT(2400000),/sizuste-data-nodes31/);'
	);
	npm(dir, 'install', nodes31);
	run(
		'const chart=s.extendedChartWithAspectsUT(2500000,100,40,20);assert.equal(chart.bodies.length,17);assert(chart.aspects.length);'
	);
	run(
		'for(const f of [()=>s.earlyLongitudeTT(2342032,0),()=>s.earlyNodeTT(2342032),()=>s.earlyHousesUT(2342032,9,40,20),()=>s.buildUnifiedChart(unified(2342032,9))])assert.throws(f,/sizuste-data-early53/);'
	);
	npm(dir, 'install', early53);
	run(
		'const early=s.buildUnifiedChart(unified(2342032,9));assert.equal(early.points.length,15);assert(early.aspects.length);assert.deepEqual(early.unavailable,[...s.chartCoverage[0].unavailable]);assert(s.earlyStationsTT(2,2342000,2342365).length>0);assert.equal(s.earlyHousesUT(2342032,9,40,20).cusps.length,12);assert(Number.isFinite(s.earlyNodeTT(2342032,"mean").lon));'
	);
	run(portable);
	const api = readFileSync('tests/api.mts', 'utf8')
		.replaceAll("from '" + pkg.name + "'", "from '" + name + "'")
		.replaceAll("from '" + pkg.name + '/', "from '" + name + '/');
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
