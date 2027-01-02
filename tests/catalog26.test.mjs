import { test } from 'node:test';
import assert from 'node:assert/strict';
import { starCatalog, lookupStar, fixedStarTT, findStarOccultations } from '../index.mjs';
import { createLookup, designationKeys } from '../catalog.mjs';
import { parseCsv, readHyg, extendCatalog } from '../scripts/catalog26.mts';

const star = (name, aliases) => ({ name, mag: 1, ra: 0, dec: 0, ...(aliases && { aliases }) });

test('catalog numbers, Bayer and Flamsteed forms identify the same stars', () => {
	const cases = {
		Sirius: [
			'HYG32263',
			'hyg 32263',
			'HIP 32349',
			'hip32349',
			'HD 48915',
			'HR 2491',
			'α CMa',
			'αCMa',
			'Alp CMa',
			'alpha canis majoris',
			'9 CMa',
			'9 Alpha Canis Majoris',
			'  SIRIUS '
		],
		Spica: ['HIP 65474', 'HD 116658', 'HR 5056', 'α Virginis', 'Alpha Vir', '67 Vir', '67 Virginis'],
		Vega: ['HIP 91262', 'HD 172167', 'HR 7001', 'Alpha Lyrae', '3 Lyr'],
		Betelgeuse: ['HIP 27989', 'HD 39801', 'HR 2061', 'Alpha Orionis', '58 Ori'],
		Alcyone: ['Eta Tauri', 'η Tau', '25 Tau'],
		Gam2Vel: ['Gamma-2 Velorum', 'γ² Vel', 'gam2 vel'],
		'31Del And': ['Delta Andromedae', '31 And', '31 Delta Andromedae'],
		"Barnard's Star": ['Barnard’s Star', 'barnards star'],
		Bélénos: ['Belenos']
	};
	for (const [name, queries] of Object.entries(cases)) {
		const expected = lookupStar(name);
		assert.equal(expected.row.name, name);
		assert.equal(starCatalog()[expected.key], expected.row);
		for (const query of queries) assert.equal(lookupStar(query).key, expected.key, query);
	}
});

test('star APIs share the lookup', () => {
	assert.deepEqual(fixedStarTT(2451545, 'HIP 65474'), fixedStarTT(2451545, 'Spica'));
	assert.deepEqual(
		findStarOccultations('67 Virginis', 2451545, 2451910),
		findStarOccultations('Spica', 2451545, 2451910)
	);
});

test('every unique name and stored alias resolves to its own row', () => {
	const rows = Object.entries(starCatalog());
	assert.ok(rows.length > 1000);
	const counts = new Map();
	for (const [, { name }] of rows) counts.set(name.toLowerCase(), (counts.get(name.toLowerCase()) ?? 0) + 1);
	for (const [key, row] of rows) {
		assert.equal(lookupStar(key).key, key);
		if (counts.get(row.name.toLowerCase()) === 1) assert.equal(lookupStar(row.name).key, key, row.name);
		for (const alias of row.aliases ?? []) assert.equal(lookupStar(alias).key, key, alias);
	}
	assert.deepEqual(
		[...counts].filter(([, n]) => n > 1),
		[['p eridani', 2]]
	);
});

test('shipped astrometry is preserved', () => {
	const { aliases, ...row } = starCatalog().HYG32263;
	assert.ok(Object.isFrozen(aliases));
	assert.deepEqual(row, {
		name: 'Sirius',
		mag: -1.44,
		ra: 101.2872137209755,
		dec: -16.716115780693563,
		pmRa: -546.01,
		pmDec: -1223.08,
		parallax: 379.2044291077319,
		radialVelocity: -9.4
	});
});

test('unknown, conflicting and ambiguous text is rejected', () => {
	for (const query of [
		'',
		' ',
		'constructor',
		'__proto__',
		'p Eridani',
		'HD 0',
		'HIP',
		'HIP 32349 5',
		'32349',
		'Alpha',
		'CMa',
		'67 Alpha Canis Majoris',
		'Sirius Я',
		null,
		undefined,
		32349
	])
		assert.throws(() => lookupStar(query), RangeError, String(query));
});

test('Tau and Del work as both letters and constellations', () => {
	assert.deepEqual(designationKeys('Tau Tau'), ['bayer tau tau']);
	assert.deepEqual(designationKeys('18 Tau'), ['flamsteed 18 tau']);
	assert.deepEqual(designationKeys('Delta Del'), ['bayer del del']);
	assert.deepEqual(designationKeys('96 G. Psc'), []);
});

test('lookup does not choose between shared designations or numbered components', () => {
	const find = createLookup({
		HYG1: star('One', ['HD 10', 'Alp-1 Cen']),
		HYG2: star('Two', ['HD 10', 'Alp-2 Cen'])
	});
	assert.equal(find('HD 10'), null);
	assert.equal(find('Alpha Centauri'), null);
	assert.equal(find('α¹ Cen'), 'HYG1');
	assert.equal(find('Alpha 2 Centauri'), 'HYG2');
});

test('CSV quoting follows RFC 4180', () => {
	assert.deepEqual(parseCsv('a,"b"\r\n"x, ""y""","line\nbreak"\r\n,\n'), [
		['a', 'b'],
		['x, "y"', 'line\nbreak'],
		['', '']
	]);
	assert.deepEqual(parseCsv('a,b\n1,'), [
		['a', 'b'],
		['1', '']
	]);
	assert.throws(() => parseCsv('a,"b"c\n'), /Malformed/);
});

test('generation preserves shipped rows and omits colliding designations', () => {
	const header = 'id,hip,hd,hr,bf,proper,dist,pmra,pmdec,rv,mag,rarad,decrad,bayer,flam,con,comp_primary';
	const source = readHyg(
		[
			header,
			'0,,,,,Sol,0,0,0,0,-26.7,0,0,,,,0',
			'1,11,21,31,1Alp And,,10,1,2,3,8,1,1,Alp,1,And,1',
			'2,12,21,32,1Alp And,,10,,,,4,1,1,Alp,2,And,2',
			'3,13,23,33,Bet And,"Quoted, Star",100000,,,,5,1,1,Bet,3,And,3',
			'4,14,24,,Bet And,,10,,,,9,1,1,Bet,,And,3',
			'5,15,25,,Gam And,,10,,,,5,1,1,Gam,,And,5',
			'6,16,26,,Gam And,,10,,,,5.01,1,1,Gam,,And,6'
		].join('\n')
	);
	const previous = { HYG1: { ...star('1Alp And'), ra: 12 } };
	const { stars, dropped } = extendCatalog(source, previous);
	assert.deepEqual(Object.keys(stars), ['HYG1', 'HYG2', 'HYG3', 'HYG5']);
	assert.deepEqual(stars.HYG1, { ...previous.HYG1, aliases: ['HIP 11', 'HR 31', '1 And'] });
	assert.equal(stars.HYG2.name, 'HYG2');
	assert.equal(stars.HYG2.parallax, 100);
	assert.equal(stars.HYG3.name, 'Quoted, Star');
	assert.equal(stars.HYG3.parallax, 0);
	assert.ok(stars.HYG3.aliases.includes('Bet And'));
	assert.ok(!stars.HYG5.aliases.includes('Gam And'));
	assert.deepEqual(dropped, ['HYG1 HD 21', 'HYG1 Alp And', 'HYG2 HD 21', 'HYG2 Alp And', 'HYG5 Gam And']);
	assert.deepEqual(extendCatalog(source, stars).stars, stars);
	assert.throws(() => extendCatalog(source, { HYG99: star('Lost') }), /missing/);
});
