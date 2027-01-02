// SPDX-License-Identifier: GPL-3.0-only
// Audit the built npm tarballs offline. Reads only: nothing is extracted, installed or published.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packs } from '../packs.mjs';

export interface Archive {
	bytes: number;
	sha256: string;
	entries: string[];
	pkg: unknown;
}
export interface Root {
	version: string;
	files: string[];
}
const fullName = 'sizuste-ephemeris';
const coreName = fullName + '-core';
const registry = 'https://registry.npmjs.org/';
const notices = ['LICENSE', 'NOTICE.md', 'README.md', 'data/STARS.md', 'docs/PROVENANCE.md'];
// Groups shipped inside the full package. Every other group is a separate install.
const bundled = ['motion', 'orbits', 'sky', 'stars', 'minor'];
const denied = /(^|\/)(\.[^/]*|tests|benchmarks|node_modules)(\/|$)|\.(wasm|se1|bsp|tgz|pem|key)$/i;

const dataFiles = (groups: string[]) => groups.flatMap((g) => packs[g].map((f) => 'data/' + f));
const groups = Object.keys(packs);
const optional = new Set(dataFiles(groups));
export const names = [fullName, coreName, ...groups.map((g) => 'sizuste-data-' + g)];

const record = (v: unknown): Record<string, unknown> =>
	v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

function unsafe(entry: string) {
	const parts = entry.split('/');
	return (
		parts[0] !== 'package' ||
		parts.length < 2 ||
		parts.some((p) => p === '' || p === '.' || p === '..') ||
		/[\\\x00-\x1f\x7f]/.test(entry)
	);
}

function published(path: string, root: Root) {
	if (path === 'package.json' || notices.includes(path)) return true;
	return root.files.some((f) => {
		const glob = f.replace(/^\//, '');
		return posix.matchesGlob(path, glob) || posix.matchesGlob(path, glob + '/**');
	});
}

export function checkPackage(name: string, archive: Archive, root: Root): string[] {
	const errors: string[] = [];
	const check = (ok: boolean, message: string) => {
		if (!ok) errors.push(name + ': ' + message);
	};
	const pkg = record(archive.pkg);
	const config = record(pkg.publishConfig);
	const license =
		name === fullName || name === 'sizuste-data-stars' ? '(GPL-3.0-only AND CC-BY-SA-4.0)' : 'GPL-3.0-only';
	check(pkg.name === name, 'package name is ' + pkg.name);
	check(pkg.version === root.version, 'version is ' + pkg.version);
	check(pkg.license === license, 'license is ' + pkg.license);
	check(config.access === 'public', 'publishConfig.access is not public');
	check(config.registry === registry, 'publishConfig.registry is ' + config.registry);
	for (const key of Object.keys(pkg))
		check(!/^(private|scripts)$|dependencies/i.test(key), 'forbidden package.json field ' + key);

	for (const entry of archive.entries) check(!unsafe(entry), 'unsafe path ' + JSON.stringify(entry));
	// Case-insensitive file systems would overwrite one of the pair.
	check(new Set(archive.entries.map((e) => e.toLowerCase())).size === archive.entries.length, 'duplicate paths');

	const paths = new Set(archive.entries.map((e) => e.replace(/^package\//, '')));
	const group = groups.find((g) => name === 'sizuste-data-' + g);
	const data = group ? dataFiles([group]) : name === fullName ? dataFiles(bundled) : [];
	const required = new Set(['package.json', ...notices, ...data]);
	for (const path of required) check(paths.has(path), 'missing ' + path);
	for (const path of paths) {
		if (required.has(path)) continue;
		const allowed = !group && !optional.has(path) && !denied.test(path) && published(path, root);
		check(allowed, 'unexpected file ' + path);
	}
	return errors;
}

export function audit(manifest: unknown, root: Root, read: (filename: string) => Archive): string[] {
	if (!Array.isArray(manifest)) return ['manifest is not an array'];
	const errors: string[] = [];
	const rows = manifest.map(record);
	for (const name of names) {
		const count = rows.filter((r) => r.name === name).length;
		if (count !== 1) errors.push(`${name}: expected one manifest entry, found ${count}`);
	}
	const contents = new Map<string, string[]>();
	for (const row of rows) {
		const name = String(row.name);
		if (!names.includes(name)) {
			errors.push('unexpected package ' + name);
			continue;
		}
		// Checked before the name reaches the file system or tar.
		const filename = `${name}-${root.version}.tgz`;
		if (row.filename !== filename) {
			errors.push(`${name}: filename is ${row.filename}, expected ${filename}`);
			continue;
		}
		try {
			const archive = read(filename);
			if (row.version !== root.version || row.license !== record(archive.pkg).license)
				errors.push(name + ': manifest metadata mismatch');
			if (row.bytes !== archive.bytes) errors.push(name + ': size mismatch');
			if (row.sha256 !== archive.sha256) errors.push(name + ': sha256 mismatch');
			errors.push(...checkPackage(name, archive, root));
			contents.set(name, archive.entries);
		} catch (error) {
			errors.push(`${name}: ${error instanceof Error ? error.message : error}`);
		}
	}
	const full = contents.get(fullName);
	const core = contents.get(coreName);
	if (full && core) {
		const expected = full.filter((e) => !optional.has(e.replace(/^package\//, ''))).sort();
		if (JSON.stringify(expected) !== JSON.stringify([...core].sort()))
			errors.push(coreName + ': files differ from the full package without data packs');
	}
	return errors;
}

export function readArchive(file: string): Archive {
	const buffer = readFileSync(file);
	const tar = (...args: string[]) => execFileSync('tar', args, { encoding: 'utf8', maxBuffer: 1 << 24 });
	if (
		tar('-tvzf', file)
			.trimEnd()
			.split('\n')
			.some((line) => !line.startsWith('-'))
	)
		throw Error('Only regular files are permitted');
	return {
		bytes: buffer.length,
		sha256: createHash('sha256').update(buffer).digest('hex'),
		entries: tar('-tzf', file).split(/\r?\n/).filter(Boolean),
		pkg: JSON.parse(tar('-xOf', file, 'package/package.json'))
	};
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
	const base = fileURLToPath(new URL('..', import.meta.url));
	const release = resolve(base, '.cache/release');
	const json = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));
	const root = json(resolve(base, 'package.json')) as Root;
	const errors = audit(json(resolve(release, 'manifest.json')), root, (f) => readArchive(resolve(release, f)));
	for (const error of errors) console.error(error);
	if (errors.length) process.exitCode = 1;
	else console.log(`Audited ${names.length} packages at ${root.version}`);
}
