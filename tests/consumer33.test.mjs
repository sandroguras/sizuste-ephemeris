// SPDX-License-Identifier: GPL-3.0-only
// Synthetic input only: no installed dependencies, archives or network needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import {
	checkInstalled,
	checkLock,
	checkTree,
	cleanEnv,
	inside,
	integrity,
	selectItems,
	useRegistry
} from '../scripts/consumer33.mts';

const version = '1.2.3';
const core = 'sizuste-ephemeris-core';
const nodes = 'sizuste-data-nodes31';
const row = (name, filename = `${name}-${version}.tgz`) => ({ name, version, filename, sha256: 'a'.repeat(64) });
const manifest = (full = row('sizuste-ephemeris')) => [full, row(core), row(nodes), row('sizuste-data-motion')];
const root = { name: 'sizuste-ephemeris', version };

test('accepts only the registry switch', () => {
	assert.equal(useRegistry([]), false);
	assert.equal(useRegistry(['--registry']), true);
	for (const args of [['--publish'], ['--registry', 'x'], ['--registry=https://example.com']])
		assert.throws(() => useRegistry(args), /Usage/);
});

test('selects exact packages, also after a rename', () => {
	assert.deepEqual(
		selectItems(manifest(), root).map((i) => i.name),
		[root.name, core, nodes]
	);
	const name = '@scope/ephemeris';
	const [full] = selectItems(manifest(row(name, `scope-ephemeris-${version}.tgz`)), { name, version });
	assert.equal(full.filename, 'scope-ephemeris-1.2.3.tgz');
});

test('rejects stale, missing, duplicate and unsafe manifest entries', () => {
	assert.throws(() => selectItems({}, root), /not an array/);
	assert.throws(() => selectItems(manifest(), { ...root, version: '1.2.4' }), /staged version is 1\.2\.3/);
	assert.throws(() => selectItems(manifest().slice(1), root), /found 0/);
	assert.throws(() => selectItems([...manifest(), row(core)], root), /found 2/);
	assert.throws(() => selectItems(manifest(row(root.name, '../x.tgz')), root), /filename is/);
});

test('computes npm integrity', () => {
	assert.equal(
		integrity(Buffer.from('abc')),
		'sha512-3a81oZNherrMQXNJriBBMRLm+k6JqX6iCp7u5ktV05ohkpkqJ0/BqDa6PCOj/uu9RU1EI2Q86A4qmslPpUyknw=='
	);
});

test('detects paths inside the repository', () => {
	const repo = resolve('/work/repo');
	for (const path of ['/work/repo', '/work/repo/.cache/x', '/work/repo/..x'])
		assert(inside(repo, resolve(path)), path);
	for (const path of ['/work', '/work/repo-other', '/tmp/x']) assert(!inside(repo, resolve(path)), path);
});

test('removes inherited npm and module settings', () => {
	assert.deepEqual(
		cleanEnv({
			PATH: '/bin',
			HTTPS_PROXY: 'http://proxy',
			npm_config_registry: 'x',
			NPM_TOKEN: 'x',
			NODE_PATH: 'x',
			NODE_OPTIONS: 'x',
			INIT_CWD: 'x'
		}),
		{ PATH: '/bin', HTTPS_PROXY: 'http://proxy' }
	);
});

const expected = [core, nodes].map((name) => ({ name, version, integrity: integrity(Buffer.from(name)) }));
function lock(fromRegistry) {
	const packages = { '': { name: 'consumer' } };
	for (const { name, integrity } of expected)
		packages['node_modules/' + name] = {
			version,
			resolved: fromRegistry
				? `https://registry.npmjs.org/${name}/-/${name}-${version}.tgz`
				: `file:../${name}-${version}.tgz`,
			integrity,
			license: 'GPL-3.0-only'
		};
	return { lockfileVersion: 3, packages };
}

test('accepts a matching lockfile in both modes', () => {
	for (const mode of [true, false]) assert.deepEqual(checkLock(lock(mode), expected, mode), []);
});

const key = 'node_modules/' + core;
for (const [name, change, message] of [
	['extra package', (p) => (p['node_modules/swisseph-wasm'] = { version: '0.1.0' }), /unexpected locked package/],
	['nested package', (p) => (p[key + '/node_modules/x'] = { version }), /unexpected locked package/],
	['missing package', (p) => delete p[key], /locked version is undefined/],
	['other version', (p) => (p[key].version = '1.2.4'), /locked version is 1\.2\.4/],
	['other bytes', (p) => (p[key].integrity = integrity(Buffer.from('x'))), /integrity differs/],
	['missing integrity', (p) => delete p[key].integrity, /integrity differs/],
	['other registry', (p) => (p[key].resolved = 'https://example.com/x.tgz'), /resolved from/],
	['local source', (p) => (p[key].resolved = 'file:../x.tgz'), /resolved from/],
	['link', (p) => (p[key].link = true), /locked link/],
	['install script', (p) => (p[key].hasInstallScript = true), /locked hasInstallScript/],
	['dependency', (p) => (p[key].dependencies = { x: '1' }), /locked dependencies/],
	['optional peer', (p) => (p[key].peerDependencies = { x: '1' }), /locked peerDependencies/]
])
	test('lockfile check rejects ' + name, () => {
		const value = lock(true);
		change(value.packages);
		assert.match(checkLock(value, expected, true).join('\n'), message);
	});

test('lockfile check rejects malformed input and registry packages in offline mode', () => {
	assert(checkLock(null, expected, true).length);
	assert.match(checkLock(lock(true), expected, false).join('\n'), /resolved from/);
});

test('checks installed package metadata', () => {
	const [item] = expected;
	assert.deepEqual(checkInstalled({ name: core, version }, item), []);
	assert.match(checkInstalled({ name: core, version: '1.2.4' }, item).join(), /installed/);
	for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies', 'bundleDependencies'])
		assert.match(checkInstalled({ name: core, version, [field]: {} }, item).join(), /declares/);
});

test('checks the installed tree', () => {
	const names = [core, '@scope/data'];
	const good = ['.package-lock.json', core, core + '/index.mjs', '@scope', '@scope/data', '@scope\\data\\x.bin'];
	assert.deepEqual(checkTree(good, names), []);
	for (const path of ['swisseph-wasm', '.bin', '@scope/other', core + '-extra/index.mjs'])
		assert.match(checkTree([path], names).join(), /unexpected path/, path);
	for (const path of ['node_modules/x', 'lib/swisseph.js', 'x.wasm', 'data/sepl.se1', 'de440.bsp'])
		assert.match(checkTree([`${core}/${path}`], names).join(), /forbidden path/, path);
});
