// SPDX-License-Identifier: GPL-3.0-only
// Called only after the archive audit. No switch enables publication.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import pkg from '../package.json' with { type: 'json' };
import { packs } from '../packs.mjs';
const npm = process.env.npm_execpath;
assert(npm && pkg.private);
const tag = pkg.version.includes('-') ? 'next' : 'latest';
const names = [pkg.name, pkg.name + '-core', ...Object.keys(packs).map((group) => 'sizuste-data-' + group)];
for (const name of names) {
	const filename = resolve('.cache/release', name + '-' + pkg.version + '.tgz');
	const output = JSON.parse(
		execFileSync(
			process.execPath,
			[
				npm,
				'publish',
				filename,
				'--dry-run',
				'--offline',
				'--ignore-scripts',
				'--access',
				'public',
				'--tag',
				tag,
				'--registry=https://registry.npmjs.org/',
				'--json'
			],
			{ encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
		)
	);
	// npm versions differ on whether the report is keyed by package name.
	const report = output[name] ?? output;
	assert.equal(report.name, name);
	assert.equal(report.version, pkg.version);
	const bytes = readFileSync(filename);
	assert.equal(report.size, bytes.length);
	assert.equal(report.integrity, 'sha512-' + createHash('sha512').update(bytes).digest('base64'));
	console.log('Dry run', report.id, tag, report.size);
}
