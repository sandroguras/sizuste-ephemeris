// SPDX-License-Identifier: GPL-3.0-only
// Compare the audited tarballs with the public npm registry. Anonymous GET requests only, nothing is published.
// Default: preflight before the first publication. Collisions, reused versions and unpublish cooldowns fail.
// --verify: every version and its dist-tag must be live.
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
export type State = 'new' | 'published' | 'placeholder' | 'retry-candidate';
export interface Result {
	states: { name: string; state: State }[];
	errors: string[];
}

const registry = 'https://registry.npmjs.org/';
const placeholder = '0.0.0-stage';
const cooldown = 24 * 60 * 60 * 1000;
const semver = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.+-]+)?$/;
const notes: Record<State, string> = {
	new: 'not found, name not reserved',
	published: 'matches the audited archive',
	placeholder: `only ${placeholder} exists, ownership not verified`,
	'retry-candidate': 'unreserved retry candidate, ownership not guaranteed'
};
const isRecord = (v: unknown): v is Record<string, unknown> =>
	v !== null && typeof v === 'object' && !Array.isArray(v);
const record = (v: unknown): Record<string, unknown> => (isRecord(v) ? v : {});
// An absent section is empty, any other type is malformed.
const section = (v: unknown, label: string): Record<string, unknown> => {
	if (v === undefined) return {};
	if (!isRecord(v)) throw Error('malformed ' + label);
	return v;
};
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

// Checks time.unpublished. Throws unless a different version may be tried after the cooldown.
function inspectTombstone(name: string, version: string, value: unknown, now: number): string {
	const gone = section(value, 'time.unpublished');
	if (Object.hasOwn(gone, 'name') && gone.name !== name) throw Error('unpublish record names another package');
	const { time, versions } = gone;
	const at = typeof time === 'string' ? Date.parse(time) : NaN;
	if (typeof time !== 'string' || Number.isNaN(at) || new Date(at).toISOString() !== time)
		throw Error('malformed unpublish time');
	if (
		!Array.isArray(versions) ||
		!versions.length ||
		!versions.every((v) => typeof v === 'string' && semver.test(v)) ||
		new Set(versions).size !== versions.length
	)
		throw Error('malformed unpublished versions');
	if (versions.includes(version)) throw Error(`${version} was unpublished and can never be reused`);
	// Negated so that an invalid clock fails too.
	if (!(at <= now)) throw Error('unpublish time is in the future');
	if (!(now - at >= cooldown))
		throw Error(`unpublished less than 24 hours ago, retry after ${new Date(at + cooldown).toISOString()}`);
	return time;
}

// Throws unless the reply is consistent and nothing in it blocks publishing this version.
export function inspect(
	name: string,
	version: string,
	integrity: string,
	reply: Reply,
	now: number,
	verify: boolean
): State {
	const body = record(reply.body);
	if (reply.status === 404 && !['name', 'versions', 'time', 'dist-tags'].some((key) => Object.hasOwn(body, key))) {
		// A proxy or captive portal can also answer 404.
		if (typeof body.error !== 'string' || !/not.?found/i.test(body.error)) throw Error('unrecognized 404 response');
		if (verify) throw Error('not published');
		return 'new';
	}
	if (reply.status !== 200 && reply.status !== 404) throw Error('unexpected HTTP status ' + reply.status);
	if (body.name !== name) throw Error('unrecognized registry document');
	const versions = section(body.versions, 'versions');
	const time = section(body.time, 'time');
	const tags = section(body['dist-tags'], 'dist-tags');
	const found = Object.keys(versions);

	if (Object.hasOwn(time, 'unpublished')) {
		if (found.length || Object.keys(tags).length) throw Error('inconsistent document, both active and unpublished');
		const at = inspectTombstone(name, version, time.unpublished, now);
		if (Object.hasOwn(time, version)) throw Error(`${version} was published before and can never be reused`);
		if (verify) throw Error('not published, package was unpublished at ' + at);
		return 'retry-candidate';
	}
	if (reply.status === 404) throw Error('unrecognized 404 response');
	if (!found.length) throw Error('malformed document, no versions and no unpublish record');
	for (const [tag, v] of Object.entries(tags))
		if (typeof v !== 'string' || !Object.hasOwn(versions, v)) throw Error(`dist-tag ${tag} has no matching version`);
	const entry = (v: string) => {
		const data = record(versions[v]);
		if (data.name !== name || data.version !== v) throw Error('unrecognized version metadata');
		return data;
	};

	if (!Object.hasOwn(versions, version)) {
		// npm keeps the time entry of a single unpublished version.
		if (Object.hasOwn(time, version)) throw Error(`${version} was unpublished and can never be reused`);
		if (found.length > 1 || found[0] !== placeholder)
			throw Error(`name is taken without ${version}, found ${found.join(', ')}`);
		entry(placeholder);
		if (verify) throw Error(`not published, only the ${placeholder} placeholder exists`);
		return 'placeholder';
	}
	const actual = record(entry(version).dist).integrity;
	if (actual !== integrity) throw Error(`${version} has different bytes, integrity ${actual}, expected ${integrity}`);
	const tag = distTag(version);
	if (verify && tags[tag] !== version) throw Error(`dist-tag ${tag} is ${tags[tag]}, expected ${version}`);
	return 'published';
}

export async function run(
	manifest: unknown,
	root: Package,
	read: (filename: string) => Hashed,
	lookup: (name: string) => Promise<Reply>,
	now: number,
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
				states.push({ name, state: inspect(name, root.version, integrity!, reply, now, verify) });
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
		Date.now(),
		verify
	);
	for (const { name, state } of states)
		console.log(`${state.padEnd(15)} ${name}@${root.version} (${notes[state]})`);
	for (const error of errors) console.error(error);
	if (errors.length) process.exitCode = 1;
	else if (verify) console.log(`Verified ${states.length} packages with dist-tag ${distTag(root.version)}`);
	else console.log(`Preflight passed for ${states.length} packages. It does not reserve names or prove ownership.`);
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)))
	await main(process.argv.slice(2)).catch((error: unknown) => {
		console.error(message(error));
		process.exitCode = 1;
	});
