// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { packs } from '../packs.mjs';
import { names as audited } from '../scripts/audit32.mts';
import { distTag, fetchDocument, hashArchive, inspect, packageNames, run } from '../scripts/registry33.mts';

const { files } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const version = '1.2.3';
const root = { name: audited[0], version, files };
const names = packageNames(root.name);
const integrity = (name) => 'sha512-' + name;
const missing = { status: 404, body: { error: 'Not found' } };
const live = (name, v = version, tag = distTag(v)) => ({
	status: 200,
	body: {
		name,
		'dist-tags': { [tag]: v },
		versions: { [v]: { name, version: v, dist: { integrity: integrity(name) } } }
	}
});

// Synthetic release that passes the archive audit.
function fixture() {
	const common = ['package.json', 'LICENSE', 'NOTICE.md', 'README.md', 'data/STARS.md', 'docs/PROVENANCE.md'];
	const bundled = ['motion', 'orbits', 'sky', 'stars', 'minor'].flatMap((g) => packs[g]);
	const archives = {};
	const manifest = names.map((name) => {
		const data = name === names[0] ? bundled : name === names[1] ? [] : packs[name.slice('sizuste-data-'.length)];
		const both = name === names[0] || name === 'sizuste-data-stars';
		const license = both ? '(GPL-3.0-only AND CC-BY-SA-4.0)' : 'GPL-3.0-only';
		const filename = `${name}-${version}.tgz`;
		const common64 = { bytes: 10, sha256: 'a'.repeat(64) };
		archives[filename] = {
			...common64,
			integrity: integrity(name),
			entries: [...common, ...data.map((f) => 'data/' + f)].map((p) => 'package/' + p),
			pkg: {
				name,
				version,
				license,
				publishConfig: { access: 'public', registry: 'https://registry.npmjs.org/' }
			}
		};
		return { name, version, license, filename, ...common64 };
	});
	return { archives, manifest };
}
async function check(reply, verify, change = () => {}) {
	const release = fixture();
	change(release);
	const calls = [];
	const lookup = async (name) => {
		calls.push(name);
		return reply(name);
	};
	return { ...(await run(release.manifest, root, (f) => release.archives[f], lookup, verify)), calls };
}

test('derives the 16 package names', () => {
	assert.equal(names.length, 16);
	assert.deepEqual(names, audited);
	assert.deepEqual(packageNames('sizuste').slice(0, 2), ['sizuste', 'sizuste-core']);
});

test('preflight accepts new names and a matching partial publication', async () => {
	const result = await check((name) => (name === names[2] ? live(name) : missing), false);
	assert.deepEqual(result.errors, []);
	assert.deepEqual([...result.calls].sort(), [...names].sort());
	assert.deepEqual(
		result.states,
		names.map((name) => ({ name, state: name === names[2] ? 'published' : 'new' }))
	);
});

test('verify needs every package', async () => {
	assert.deepEqual((await check((name) => live(name), true)).errors, []);
	const partial = await check((name) => (name === names[2] ? missing : live(name)), true);
	assert.deepEqual(partial.errors, [names[2] + ': not published']);
});

test('a network error fails only its package but fails the run', async () => {
	const result = await check((name) => {
		if (name === names[0]) throw Error('offline');
		return missing;
	}, false);
	assert.deepEqual(result.errors, [names[0] + ': offline']);
	assert.equal(result.states.length, 15);
});

for (const [label, change] of Object.entries({
	'a missing package': (r) => r.manifest.pop(),
	'a wrong digest': (r) => (r.manifest[0].sha256 = 'b'.repeat(64)),
	'an unreadable archive': (r) => delete r.archives[r.manifest[0].filename]
}))
	test(`sends no request after ${label}`, async () => {
		const result = await check(() => missing, false, change);
		assert(result.errors.length);
		assert.deepEqual(result.calls, []);
	});

const name = names[0];
const edit = (change) => {
	const reply = live(name);
	change(reply.body);
	return reply;
};
for (const [label, [reply, expected]] of Object.entries({
	collision: [live(name, '9.9.9'), /name is taken .*9\.9\.9/],
	'unpublished name': [{ status: 200, body: { name } }, /no versions/],
	'different bytes': [edit((b) => (b.versions[version].dist.integrity = 'sha512-other')), /different bytes/],
	'missing integrity': [edit((b) => delete b.versions[version].dist), /different bytes/],
	'mismatched version metadata': [edit((b) => (b.versions[version].version = '9.9.9')), /version metadata/],
	'another document': [edit((b) => (b.name = 'other')), /registry document/],
	'malformed body': [{ status: 200, body: null }, /registry document/],
	'unknown 404': [{ status: 404, body: {} }, /unrecognized 404/],
	'rate limit': [{ status: 429, body: {} }, /HTTP status 429/],
	'server error': [{ status: 500, body: {} }, /HTTP status 500/]
}))
	test('rejects ' + label, () => {
		for (const verify of [false, true])
			assert.throws(() => inspect(name, version, integrity(name), reply, verify), expected);
	});

test('only verify checks the dist-tag', () => {
	for (const [v, tag, other] of [
		[version, 'latest', 'next'],
		['1.2.3-rc.1', 'next', 'latest']
	]) {
		const look = (t, verify) => inspect(name, v, integrity(name), live(name, v, t), verify);
		assert.equal(look(tag, true), 'published');
		assert.equal(look(other, false), 'published');
		assert.throws(() => look(other, true), new RegExp('dist-tag ' + tag));
	}
});

test('requests are anonymous GETs to the public registry', async (t) => {
	const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ error: 'Not found' }, { status: 404 }));
	assert.deepEqual(await fetchDocument(name), missing);
	const [url, options] = mock.mock.calls[0].arguments;
	assert.equal(url, 'https://registry.npmjs.org/' + name);
	assert.equal(options.method ?? 'GET', 'GET');
	assert.equal(options.redirect, 'error');
	assert(!new Headers(options.headers).has('authorization'));
	mock.mock.mockImplementation(async () => new Response('<html>', { status: 404 }));
	await assert.rejects(fetchDocument(name), SyntaxError);
});

test('hashes a real tarball with sha512', (t) => {
	const dir = mkdtempSync(join(tmpdir(), 'registry33-'));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	mkdirSync(join(dir, 'package'));
	writeFileSync(join(dir, 'package/package.json'), '{"name":"sample"}');
	execFileSync('tar', ['-czf', 'sample.tgz', 'package/package.json'], {
		cwd: dir,
		env: { ...process.env, COPYFILE_DISABLE: '1' }
	});
	const file = join(dir, 'sample.tgz');
	const digest = createHash('sha512').update(readFileSync(file)).digest('base64');
	assert.equal(hashArchive(file).integrity, 'sha512-' + digest);
});
