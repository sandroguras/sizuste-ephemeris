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
const unpublishedAt = '2027-01-01T12:00:00.000Z';
const day = 86_400_000;
const now = Date.parse(unpublishedAt) + day;
const tombstone = (name, change = {}, status = 200) => ({
	status,
	body: { name, time: { unpublished: { time: unpublishedAt, versions: ['0.9.0', '1.0.0'], ...change } } }
});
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
	return { ...(await run(release.manifest, root, (f) => release.archives[f], lookup, now, verify)), calls };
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

test('run separates placeholders, retry candidates and collisions', async () => {
	const replies = {
		[names[0]]: live(names[0], '0.0.0-stage'),
		[names[1]]: tombstone(names[1]),
		[names[2]]: live(names[2], '9.9.9')
	};
	const reply = (name) => replies[name] ?? missing;
	const { states, errors } = await check(reply, false);
	assert.deepEqual(
		states.slice(0, 3).map((s) => s.state),
		['placeholder', 'retry-candidate', 'new']
	);
	assert.equal(states.length, 15);
	assert.deepEqual(errors, [`${names[2]}: name is taken without ${version}, found 9.9.9`]);
	const verified = await check(reply, true);
	assert.deepEqual(verified.states, []);
	assert.equal(verified.errors.length, 16);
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
	'an empty document': [{ status: 200, body: { name } }, /no versions/],
	'an active document with status 404': [{ ...live(name), status: 404 }, /unrecognized 404/],
	'a 404 error with package data': [{ status: 404, body: { error: 'Not found', name } }, /unrecognized 404/],
	'versions as an array': [edit((b) => (b.versions = [version])), /malformed versions/],
	'time as a string': [edit((b) => (b.time = unpublishedAt)), /malformed time/],
	'null dist-tags': [edit((b) => (b['dist-tags'] = null)), /malformed dist-tags/],
	'a dangling dist-tag': [edit((b) => (b['dist-tags'].beta = '8.0.0')), /dist-tag beta/],
	'a placeholder beside another version': [
		edit((b) => (b.versions = { '0.0.0-stage': {}, '9.9.9': {} }) && (b['dist-tags'] = {})),
		/name is taken/
	],
	'a similar placeholder': [live(name, '0.0.0-stage.1'), /name is taken/],
	'mismatched placeholder metadata': [
		edit((b) => (b.versions = { '0.0.0-stage': {} }) && (b['dist-tags'] = {})),
		/version metadata/
	],
	'an unpublished version of an active package': [
		{ status: 200, body: { ...live(name, '0.0.0-stage').body, time: { [version]: unpublishedAt } } },
		/can never be reused/
	],
	'an active package with an unpublish record': [
		edit((b) => (b.time = tombstone(name).body.time)),
		/both active and unpublished/
	],
	'a tombstone with dist-tags': [
		{ status: 200, body: { ...tombstone(name).body, 'dist-tags': { latest: version } } },
		/both active and unpublished/
	],
	'reuse of an unpublished version': [tombstone(name, { versions: ['1.0.0', version] }), /can never be reused/],
	'a tombstone missing the published version': [
		{ status: 200, body: { name, time: { ...tombstone(name).body.time, [version]: unpublishedAt } } },
		/can never be reused/
	],
	'a null unpublish record': [{ status: 200, body: { name, time: { unpublished: null } } }, /malformed time\.unpublished/],
	'a tombstone for another package': [tombstone(name, { name: 'other' }), /another package/],
	'no unpublish time': [tombstone(name, { time: undefined }), /malformed unpublish time/],
	'a numeric unpublish time': [tombstone(name, { time: 0 }), /malformed unpublish time/],
	'an unpublish time without a zone': [tombstone(name, { time: '2026-01-01T12:00:00' }), /malformed unpublish time/],
	'an impossible unpublish date': [tombstone(name, { time: '2026-02-30T12:00:00.000Z' }), /malformed unpublish time/],
	'no unpublished versions': [tombstone(name, { versions: undefined }), /malformed unpublished versions/],
	'empty unpublished versions': [tombstone(name, { versions: [] }), /malformed unpublished versions/],
	'an invalid unpublished version': [tombstone(name, { versions: ['one'] }), /malformed unpublished versions/],
	'a non-string unpublished version': [tombstone(name, { versions: [1] }), /malformed unpublished versions/],
	'repeated unpublished versions': [tombstone(name, { versions: ['1.0.0', '1.0.0'] }), /malformed unpublished versions/],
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
			assert.throws(() => inspect(name, version, integrity(name), reply, now, verify), expected);
	});

test('a new version waits exactly 24 hours after unpublishing', () => {
	const look = (clock, verify = false, reply = tombstone(name)) =>
		inspect(name, version, integrity(name), reply, clock, verify);
	for (const clock of [now - day, now - 1])
		assert.throws(() => look(clock), /less than 24 hours ago, retry after 2027-01-02T12:00:00\.000Z/);
	assert.throws(() => look(now - day - 1), /in the future/);
	assert.throws(() => look(NaN), /in the future/);
	for (const status of [200, 404]) {
		const reply = tombstone(name, {}, status);
		for (const clock of [now, now + day]) assert.equal(look(clock, false, reply), 'retry-candidate');
		assert.throws(() => look(now, true, reply), /not published, package was unpublished/);
	}
	const reused = tombstone(name, { versions: [version] });
	assert.throws(() => look(now + 365 * day, false, reused), /can never be reused/);
});

test('a placeholder passes preflight only', () => {
	const look = (verify) => inspect(name, version, integrity(name), live(name, '0.0.0-stage'), now, verify);
	assert.equal(look(false), 'placeholder');
	assert.throws(() => look(true), /not published, only the 0\.0\.0-stage placeholder/);
});

test('only verify checks the dist-tag', () => {
	for (const [v, tag, other] of [
		[version, 'latest', 'next'],
		['1.2.3-rc.1', 'next', 'latest']
	]) {
		const look = (t, verify) => inspect(name, v, integrity(name), live(name, v, t), now, verify);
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
