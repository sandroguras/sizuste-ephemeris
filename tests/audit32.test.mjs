// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { packs } from '../packs.mjs';
import { audit, names, readArchive } from '../scripts/audit32.mts';

const { files } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const root = { version: '1.2.3', files };
const full = 'sizuste-ephemeris';
const core = full + '-core';
const stars = 'sizuste-data-stars';
const motion = 'sizuste-data-motion';
const common = ['package.json', 'LICENSE', 'NOTICE.md', 'README.md', 'data/STARS.md', 'docs/PROVENANCE.md'];
const code = ['index.mjs', 'engine/index.mts', 'data/natal.bin', 'scripts/ephemeris-lab/natal/engine.mjs'];

// Synthetic release, so no built archives or dependencies are needed.
function fixture() {
	const archives = {};
	for (const name of names) {
		const data =
			name === core
				? []
				: name === full
					? ['motion', 'orbits', 'sky', 'stars', 'minor'].flatMap((g) => packs[g])
					: packs[name.slice('sizuste-data-'.length)];
		const paths = [...common, ...(name.startsWith(full) ? code : []), ...data.map((f) => 'data/' + f)];
		archives[name] = {
			bytes: 10,
			sha256: 'a'.repeat(64),
			entries: paths.map((p) => 'package/' + p),
			pkg: {
				name,
				version: root.version,
				license: name === full || name === stars ? '(GPL-3.0-only AND CC-BY-SA-4.0)' : 'GPL-3.0-only',
				publishConfig: { access: 'public', registry: 'https://registry.npmjs.org/' }
			}
		};
	}
	const manifest = names.map((name) => ({
		name,
		version: root.version,
		license: archives[name].pkg.license,
		filename: `${name}-${root.version}.tgz`,
		bytes: 10,
		sha256: 'a'.repeat(64)
	}));
	return { archives, manifest };
}
function run({ archives, manifest }) {
	return audit(manifest, root, (filename) => archives[filename.slice(0, -`-${root.version}.tgz`.length)]);
}

test('a complete release passes', () => {
	assert.deepEqual(run(fixture()), []);
});

test('the manifest must be an array', () => {
	assert.deepEqual(run({ ...fixture(), manifest: {} }), ['manifest is not an array']);
});

const remove = (list, item) => list.splice(list.indexOf(item), 1);
const cases = {
	'bad manifest license': [(r) => (r.manifest[0].license = 'MIT'), /manifest metadata mismatch/],
	'missing package': [(r) => r.manifest.pop(), /expected one manifest entry, found 0/],
	'duplicate package': [(r) => r.manifest.push(r.manifest[0]), /expected one manifest entry, found 2/],
	'unknown package': [(r) => r.manifest.push({ name: 'sizuste-data-other' }), /unexpected package/],
	'filename traversal': [(r) => (r.manifest[0].filename = '../x.tgz'), /filename is/],
	'wrong size': [(r) => r.manifest[0].bytes++, /size mismatch/],
	'wrong digest': [(r) => (r.manifest[0].sha256 = 'b'.repeat(64)), /sha256 mismatch/],
	'unreadable archive': [(r) => delete r.archives[full], /^sizuste-ephemeris: /],
	'wrong name': [(r) => (r.archives[core].pkg.name = full), /package name is/],
	'wrong version': [(r) => (r.archives[core].pkg.version = '1.2.4'), /version is/],
	'full license': [(r) => (r.archives[full].pkg.license = 'GPL-3.0-only'), /license is/],
	'stars license': [(r) => (r.archives[stars].pkg.license = 'GPL-3.0-only'), /license is/],
	'core license': [(r) => (r.archives[core].pkg.license = '(GPL-3.0-only AND CC-BY-SA-4.0)'), /license is/],
	'no publishConfig': [(r) => delete r.archives[core].pkg.publishConfig, /publishConfig\.access/],
	'restricted access': [(r) => (r.archives[core].pkg.publishConfig.access = 'restricted'), /publishConfig\.access/],
	'other registry': [
		(r) => (r.archives[core].pkg.publishConfig.registry = 'https://registry.npmjs.org'),
		/publishConfig\.registry/
	],
	'pack file in core': [(r) => r.archives[core].entries.push('package/data/series.bin'), /unexpected file/],
	'external pack in full': [(r) => r.archives[full].entries.push('package/data/history28.bin'), /unexpected file/],
	'pack file missing from full': [
		(r) => remove(r.archives[full].entries, 'package/data/series.bin'),
		/missing data\/series\.bin/
	],
	'pack file missing from its package': [
		(r) => remove(r.archives[motion].entries, 'package/data/series.bin'),
		/missing data\/series\.bin/
	],
	'code in a data package': [(r) => r.archives[motion].entries.push('package/index.mjs'), /unexpected file/],
	'core differs from full': [(r) => remove(r.archives[core].entries, 'package/index.mjs'), /files differ/],
	'duplicate path': [(r) => r.archives[core].entries.push('package/license'), /duplicate paths/]
};
for (const field of ['private', 'scripts', 'dependencies', 'devDependencies', 'bundleDependencies'])
	cases['field ' + field] = [(r) => (r.archives[core].pkg[field] = false), /forbidden package\.json field/];
for (const notice of common.slice(1))
	cases['missing ' + notice] = [(r) => remove(r.archives[motion].entries, 'package/' + notice), /: missing /];
for (const path of ['/etc/passwd', 'other/x', 'package', 'package/../x', 'package/./x', 'package//x', 'package/a\\b'])
	cases['unsafe ' + path] = [(r) => r.archives[core].entries.push(path), /unsafe path/];
for (const path of ['.env', 'docs/.env', 'BACKLOG.md', 'tests/api.mts', 'docs/private.key', 'scripts/release.mjs'])
	cases['private ' + path] = [(r) => r.archives[full].entries.push('package/' + path), /unexpected file/];

for (const [name, [change, expected]] of Object.entries(cases))
	test('rejects ' + name, () => {
		const release = fixture();
		change(release);
		const errors = run(release);
		assert(
			errors.some((e) => expected.test(e)),
			errors.join('\n') || 'No failure reported'
		);
	});

test('reads a real tarball without extracting it', (t) => {
	const dir = mkdtempSync(join(tmpdir(), 'audit32-'));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	mkdirSync(join(dir, 'package'));
	writeFileSync(join(dir, 'package/package.json'), '{"name":"sample"}');
	writeFileSync(join(dir, 'package/LICENSE'), 'text');
	const entries = ['package/package.json', 'package/LICENSE'];
	// COPYFILE_DISABLE stops macOS tar from adding ._ metadata files.
	execFileSync('tar', ['-czf', 'sample.tgz', ...entries], {
		cwd: dir,
		env: { ...process.env, COPYFILE_DISABLE: '1' }
	});
	const file = join(dir, 'sample.tgz');
	const buffer = readFileSync(file);
	assert.deepEqual(readArchive(file), {
		bytes: buffer.length,
		sha256: createHash('sha256').update(buffer).digest('hex'),
		entries,
		pkg: { name: 'sample' }
	});
});
