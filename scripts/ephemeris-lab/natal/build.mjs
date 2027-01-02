// Compile the same chart and aspect code twice. Only the ephemeris import changes.
import { build } from 'esbuild';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { mkdirSync, copyFileSync } from 'node:fs';
// Keep this text fixed, with no date or version, so that every build gives the same bytes.
const banner =
	'/*! Copyright Sandro Guras | SPDX-License-Identifier: GPL-3.0-only | https://github.com/sandroguras/sizuste-ephemeris */';
mkdirSync('.cache/lab', { recursive: true });
if (!process.argv.includes('--generated')) {
	for (const file of ['natal.json', 'natal.bin']) copyFileSync('data/' + file, '.cache/lab/' + file);
}
for (const standalone of [true, false]) {
	const result = await build({
		stdin: {
			contents:
				"export {buildChart} from './src/lib/astro/chart.ts';export {buildVedicChart} from './src/lib/vedic/chart.ts';export {initEphemeris,bodyPosition,houseData" +
				(standalone ? ',skyFrame' : '') +
				"} from '$lib/astro/ephemeris';",
			resolveDir: process.cwd()
		},
		alias: { $lib: resolve('src/lib') },
		bundle: true,
		format: 'esm',
		platform: 'browser',
		minify: true,
		metafile: true,
		banner: standalone ? { js: banner } : {},
		external: standalone ? [] : ['swisseph-wasm'],
		outfile: '.cache/lab/' + (standalone ? 'standalone' : 'baseline') + '.mjs',
		plugins: standalone
			? [
					{
						name: 'natal',
						setup(builder) {
							builder.onResolve({ filter: /^(\.\/|\$lib\/astro\/)ephemeris$/ }, () => ({
								path: resolve('scripts/ephemeris-lab/natal/engine.mjs')
							}));
						}
					}
				]
			: []
	});
	if (standalone) {
		assert.ok(
			Object.keys(result.metafile.inputs).every(
				(x) => !x.includes('swisseph') && !x.endsWith('astro/ephemeris.ts')
			)
		);
		assert.ok(Object.values(result.metafile.outputs).every((x) => !x.imports.length));
	}
}
copyFileSync('.cache/lab/standalone.mjs', 'data/standalone.mjs');
