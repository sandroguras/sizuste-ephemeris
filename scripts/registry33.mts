// SPDX-License-Identifier: GPL-3.0-only
// Compare the audited tarballs with the public npm registry. Anonymous GET requests only, nothing is published.
// Default: preflight before the first publication. --verify: every version and its dist-tag must be live.
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packs } from '../packs.mjs';
import { audit, readArchive, type Archive, type Root } from './audit32.mts';

export interface Package extends Root {
	name: string;
}
export interface Hashed extends Archive {
	integrity: string;
}
export interface Reply {
	status: number;
	body: unknown;
}
export type State = 'new' | 'published';
export interface Result {
	states: { name: string; state: State }[];
	errors: string[];
}

const registry = 'https://registry.npmjs.org/';
const record = (v: unknown): Record<string, unknown> =>
	v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export const packageNames = (name: string) => [
	name,
	name + '-core',
	...Object.keys(packs).map((group) => 'sizuste-data-' + group)
];
export const distTag = (version: string) => (version.includes('-') ? 'next' : 'latest');

export function hashArchive(file: string): Hashed {
	const archive = readArchive(file);
	const bytes = readFileSync(file);
	if (createHash('sha256').update(bytes).digest('hex') !== archive.sha256)
		throw Error('archive changed while reading');
	return { ...archive, integrity: 'sha512-' + createHash('sha512').update(bytes).digest('base64') };
}

// Throws unless the reply proves that the name is unused or holds these exact bytes.
export function inspect(name: string, version: string, integrity: string, reply: Reply, verify: boolean): State {
	const body = record(reply.body);
	if (reply.status === 404) {
		// A proxy or captive portal can also answer 404.
		if (typeof body.error !== 'string' || !/not.?found/i.test(body.error)) throw Error('unrecognized 404 response');
		if (verify) throw Error('not published');
		return 'new';
	}
	if (reply.status !== 200) throw Error('unexpected HTTP status ' + reply.status);
	if (body.name !== name) throw Error('unrecognized registry document');
	const versions = record(body.versions);
	if (!Object.hasOwn(versions, version))
		throw Error(`name is taken without ${version}, found ${Object.keys(versions).join(', ') || 'no versions'}`);
	const entry = record(versions[version]);
	if (entry.name !== name || entry.version !== version) throw Error('unrecognized version metadata');
	const actual = record(entry.dist).integrity;
	if (actual !== integrity) throw Error(`${version} has different bytes, integrity ${actual}, expected ${integrity}`);
	const tag = distTag(version);
	const tagged = record(body['dist-tags'])[tag];
	if (verify && tagged !== version) throw Error(`dist-tag ${tag} is ${tagged}, expected ${version}`);
	return 'published';
}

export async function run(
	manifest: unknown,
	root: Package,
	read: (filename: string) => Hashed,
	lookup: (name: string) => Promise<Reply>,
	verify = false
): Promise<Result> {
	const hashes = new Map<string, string>();
	const errors = audit(manifest, root, (filename) => {
		const archive = read(filename);
		hashes.set(filename, archive.integrity);
		return archive;
	});
	const expected = packageNames(root.name).map((name) => ({
		name,
		integrity: hashes.get(`${name}-${root.version}.tgz`)
	}));
	for (const { name, integrity } of expected) if (!integrity) errors.push(name + ': no audited archive');
	if (hashes.size !== expected.length)
		errors.push(`expected ${expected.length} audited archives, found ${hashes.size}`);
	if (errors.length) return { states: [], errors };

	const states: Result['states'] = [];
	await Promise.all(
		expected.map(async ({ name, integrity }) => {
			try {
				const reply = await lookup(name);
				states.push({ name, state: inspect(name, root.version, integrity!, reply, verify) });
			} catch (error) {
				errors.push(`${name}: ${message(error)}`);
			}
		})
	);
	const order = expected.map((e) => e.name);
	states.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
	return { states, errors: errors.sort() };
}

// Node's fetch does not read .npmrc, so no token can be sent.
export async function fetchDocument(name: string): Promise<Reply> {
	const response = await fetch(registry + encodeURIComponent(name), {
		headers: { accept: 'application/json', 'cache-control': 'no-cache' },
		redirect: 'error',
		signal: AbortSignal.timeout(30_000)
	});
	return { status: response.status, body: await response.json() };
}

async function main(args: string[]) {
	if (args.length > 1 || (args.length === 1 && args[0] !== '--verify'))
		throw Error('Usage: node scripts/registry33.mts [--verify]');
	const verify = args.length === 1;
	const base = fileURLToPath(new URL('..', import.meta.url));
	const release = resolve(base, '.cache/release');
	const json = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));
	const root = json(resolve(base, 'package.json')) as Package;
	const manifest = json(resolve(release, 'manifest.json'));
	const { states, errors } = await run(
		manifest,
		root,
		(f) => hashArchive(resolve(release, f)),
		fetchDocument,
		verify
	);
	for (const { name, state } of states) console.log(`${state.padEnd(9)} ${name}@${root.version}`);
	for (const error of errors) console.error(error);
	if (errors.length) process.exitCode = 1;
	else if (verify) console.log(`Verified ${states.length} packages with dist-tag ${distTag(root.version)}`);
	else console.log(`Preflight passed for ${states.length} packages. A 404 does not reserve a name.`);
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)))
	await main(process.argv.slice(2)).catch((error: unknown) => {
		console.error(message(error));
		process.exitCode = 1;
	});
