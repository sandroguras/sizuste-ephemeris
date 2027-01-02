// SPDX-License-Identifier: GPL-3.0-only
// The license banner of the committed browser bundle. Reads the file only, so no bundler is needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const banner =
	'/*! Copyright Sandro Guras | SPDX-License-Identifier: GPL-3.0-only | https://github.com/sandroguras/sizuste-ephemeris */';
const bundle = readFileSync(new URL('../data/standalone.mjs', import.meta.url), 'utf8');

test('the browser bundle starts with the exact license banner', () => {
	// An exact match also keeps dates, versions and local paths out of the banner.
	assert.equal(bundle.slice(0, bundle.indexOf('\n')), banner);
});

test('the browser bundle has the banner once, followed by code', () => {
	assert.equal(bundle.split('SPDX-License-Identifier').length - 1, 1);
	assert.ok(bundle.slice(banner.length).trim().length > 0);
});
