// SPDX-License-Identifier: GPL-3.0-only
// Install the release into clean projects outside the repository and run it there.
// Default: staged tarballs, offline. With --registry: the published packages, which must match those tarballs.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Item {
	name: string;
	version: string;
	filename: string;
	sha256: string;
}
export interface Expected {
	name: string;
	version: string;
	integrity: string;
}
const registry = 'https://registry.npmjs.org/';
const nodes = 'sizuste-data-nodes31';

const record = (v: unknown): Record<string, unknown> =>
	v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

export function useRegistry(args: string[]): boolean {
	if (args.length > 1 || (args.length === 1 && args[0] !== '--registry'))
		throw Error('Usage: node scripts/consumer33.mts [--registry]');
	return args.length === 1;
}

export function inside(parent: string, path: string): boolean {
	const rel = relative(parent, path);
	return rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel);
}

/** Keep npm and Node settings of the calling process away from the consumer. */
export function cleanEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
	return Object.fromEntries(
		Object.entries(env).filter(([key]) => !/^(npm_.*|node_path|node_options|init_cwd)$/i.test(key))
	);
}

export const integrity = (bytes: Uint8Array) => 'sha512-' + createHash('sha512').update(bytes).digest('base64');

/** Select the full package, core and the node pack at the exact root version. */
export function selectItems(manifest: unknown, root: { name: string; version: string }): [Item, Item, Item] {
	if (!Array.isArray(manifest)) throw Error('manifest is not an array');
	const rows = manifest.map(record);
	const pick = (label: string, match: (name: string) => boolean): Item => {
		const found = rows.filter((r) => match(String(r.name)));
		if (found.length !== 1) throw Error(`${label}: expected one manifest entry, found ${found.length}`);
		const { name, version, filename, sha256 } = found[0];
		if (version !== root.version)
			throw Error(`${name}: staged version is ${version}, expected ${root.version}. Run npm run pack:release`);
		const expected = `${String(name).replace(/^@/, '').replace('/', '-')}-${root.version}.tgz`;
		if (filename !== expected) throw Error(`${name}: filename is ${filename}, expected ${expected}`);
		return { name: String(name), version: root.version, filename: expected, sha256: String(sha256) };
	};
	return [
		pick(root.name, (name) => name === root.name),
		pick('core', (name) => name.endsWith('-core')),
		pick(nodes, (name) => name === nodes)
	];
}

/** The lockfile may contain only the expected packages, with the hashes of the local tarballs. */
export function checkLock(lock: unknown, expected: Expected[], fromRegistry: boolean): string[] {
	const packages = record(record(lock).packages);
	const errors: string[] = [];
	const paths = new Set(expected.map((e) => 'node_modules/' + e.name));
	for (const path of Object.keys(packages))
		if (path !== '' && !paths.has(path)) errors.push('unexpected locked package ' + path);
	for (const { name, version, integrity: hash } of expected) {
		const entry = record(packages['node_modules/' + name]);
		const source = fromRegistry ? `${registry}${name}/-/` : 'file:';
		if (entry.version !== version) errors.push(`${name}: locked version is ${entry.version}, expected ${version}`);
		if (entry.integrity !== hash) errors.push(`${name}: integrity differs from the local tarball`);
		if (!String(entry.resolved).startsWith(source)) errors.push(`${name}: resolved from ${entry.resolved}`);
		for (const key of Object.keys(entry))
			if (/dependencies$|^(link|inBundle|hasInstallScript)$/i.test(key)) errors.push(`${name}: locked ${key}`);
	}
	return errors;
}

/** Registry metadata can differ from the archive, so check the installed package.json as well. */
export function checkInstalled(pkg: unknown, { name, version }: Expected): string[] {
	const fields = record(pkg);
	const errors: string[] = [];
	if (fields.name !== name || fields.version !== version)
		errors.push(`${name}: installed ${fields.name}@${fields.version}`);
	for (const key of Object.keys(fields)) if (/dependencies$/i.test(key)) errors.push(`${name}: declares ${key}`);
	return errors;
}

/** Paths are relative to node_modules. */
export function checkTree(paths: string[], names: string[]): string[] {
	const errors: string[] = [];
	for (const path of paths.map((p) => p.replaceAll('\\', '/'))) {
		if (path === '.package-lock.json' || names.some((n) => n.startsWith(path + '/'))) continue;
		if (!names.some((n) => path === n || path.startsWith(n + '/'))) errors.push('unexpected path ' + path);
		else if (/(^|\/)node_modules(\/|$)|swisseph|\.(wasm|se1|bsp)$/i.test(path))
			errors.push('forbidden path ' + path);
	}
	return errors;
}

// The node reference is a row of tests/fixtures/nodes31.json. Without the pack the
// lookup must fail. Success would mean that tables came from outside the project.
const program = (name: string, hasNodes: boolean) => `
import assert from 'node:assert/strict';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as s from ${JSON.stringify(name)};
const modules = join(dirname(fileURLToPath(import.meta.url)), 'node_modules') + sep;
const local = (spec) => assert(fileURLToPath(import.meta.resolve(spec)).startsWith(modules), spec);
local(${JSON.stringify(name)});
const chart = s.buildChart({
	jdUT: 2451545, lat: 35, lon: -90, timeKnown: true,
	settings: { houseSystem: 'placidus', node: 'true', zodiac: 'tropical' }
});
assert.equal(chart.cusps.length, 12);
assert(chart.cusps.every(Number.isFinite) && chart.points.every((p) => Number.isFinite(p.lon)));
assert(Math.abs(chart.points[0].lon - 280.37) < 0.02, 'Sun at J2000');
${
	hasNodes
		? `local('${nodes}/data/past-nodes31.bin');
assert(Math.abs(s.extendedNodeTT(2378598.8).lon - 27.523555278693745) < 1e-7);
assert(Math.abs(s.extendedNodeTT(2378598.8, 'mean').lon - 27.82615373978024) < 1e-7);
assert(Number.isFinite(s.extendedNodeTT(2500000).lon));`
		: `assert.throws(() => s.extendedNodeTT(2400000), /${nodes}/);`
}
`;

function main() {
	const fromRegistry = useRegistry(process.argv.slice(2));
	const bun = Boolean(process.versions.bun);
	if (bun && fromRegistry) throw Error('Run the npm registry integrity check in Node.');
	const base = realpathSync(fileURLToPath(new URL('..', import.meta.url)));
	const release = resolve(base, '.cache/release');
	const json = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));
	const root = json(resolve(base, 'package.json')) as { name: string; version: string };
	const items = selectItems(json(resolve(release, 'manifest.json')), root);
	const staged = items.map((item) => {
		const archive = resolve(release, item.filename);
		const bytes = readFileSync(archive);
		if (createHash('sha256').update(bytes).digest('hex') !== item.sha256)
			throw Error(item.filename + ': sha256 differs from the manifest');
		return { name: item.name, version: item.version, integrity: integrity(bytes), archive };
	});
	const [full, core, pack] = staged;

	const env = cleanEnv(process.env);
	if (bun) env.BUN_CONFIG_NO_INSTALL = '1';
	const cli = process.env.npm_execpath;
	const temp = realpathSync(mkdtempSync(resolve(tmpdir(), 'consumer33-')));
	try {
		if (inside(base, temp)) throw Error('Temporary directory is inside the repository: ' + temp);
		// Empty files replace the user and global npm configuration.
		const configs = ['user', 'global'].map((kind) => {
			const file = resolve(temp, kind + '.npmrc');
			writeFileSync(file, '');
			return `--${kind}config=${file}`;
		});
		const layouts = { full: [full], core: [core, pack] };
		for (const [label, group] of Object.entries(layouts)) {
			const dir = resolve(temp, label);
			mkdirSync(dir);
			writeFileSync(
				resolve(dir, 'package.json'),
				JSON.stringify({ name: 'consumer', version: '1.0.0', private: true, type: 'module' })
			);
			const args = [
				'install',
				...group.map((p) => (fromRegistry ? `${p.name}@${p.version}` : p.archive)),
				'--save-exact',
				'--ignore-scripts',
				'--no-audit',
				'--no-fund',
				'--registry=' + registry,
				'--cache=' + resolve(temp, 'cache-' + label),
				...configs,
				...(fromRegistry ? [] : ['--offline'])
			];
			if (bun) {
				// Only audited local tarballs, no global links, scripts or remote dependencies.
				execFileSync(
					process.execPath,
					[
						'add',
						'--ignore-scripts',
						'--no-progress',
						'--registry=http://127.0.0.1:1',
						...group.map((p) => p.archive)
					],
					{
						cwd: dir,
						env: { ...env, BUN_INSTALL_CACHE_DIR: resolve(dir, 'cache') },
						stdio: 'inherit'
					}
				);
			} else {
				execFileSync(cli ? process.execPath : 'npm', cli ? [cli, ...args] : args, {
					cwd: dir,
					env,
					stdio: 'inherit'
				});
			}
			const modules = resolve(dir, 'node_modules');
			const errors = [
				...(bun ? [] : checkLock(json(resolve(dir, 'package-lock.json')), group, fromRegistry)),
				...checkTree(
					readdirSync(modules, { recursive: true, encoding: 'utf8' }),
					group.map((p) => p.name)
				),
				...group.flatMap((p) => checkInstalled(json(resolve(modules, p.name, 'package.json')), p))
			];
			if (errors.length) throw Error(label + ':\n' + errors.join('\n'));

			// Nothing from the packages runs before the checks above pass.
			writeFileSync(resolve(dir, 'check.mjs'), program(group[0].name, label === 'core'));
			execFileSync(process.execPath, bun ? ['--no-install', 'check.mjs'] : ['check.mjs'], {
				cwd: dir,
				env,
				stdio: 'inherit'
			});
			console.log('Passed', label, group.map((p) => `${p.name}@${p.version}`).join(' '));
		}
	} finally {
		rmSync(temp, { recursive: true, force: true });
	}
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) main();
