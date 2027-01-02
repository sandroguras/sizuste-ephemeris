// SPDX-License-Identifier: GPL-3.0-only
// Run sizuste/unified in Chrome. Check every request it makes and compare its charts with Node.
// This needs the development dependencies, so it is not part of tests/, which also runs without them.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { chromium, type Page } from 'playwright-core';
import { buildUnifiedChart, type UnifiedChartInput } from '../index.mjs';
import type { ChartDataFile, UnifiedCharts } from '../unified.mjs';

const root = new URL('../', import.meta.url);
const { exports } = JSON.parse(await readFile(new URL('package.json', root), 'utf8')) as {
	exports: Record<string, string>;
};
// Resolve the published subpaths, so a wrong entry in package.json fails here.
const imports = Object.fromEntries(
	['unified', 'browser'].map((name) => ['sizuste/' + name, exports['./' + name].replace(/^\./, '')])
);
const html = `<!doctype html><link rel="icon" href="data:,"><script type="importmap">${JSON.stringify({ imports })}</script>`;

let requests: string[] = [];
const missing: string[] = [];
const server = createServer(async (req, res) => {
	const path = new URL(req.url ?? '/', 'http://localhost').pathname;
	if (path === '/') {
		res.writeHead(200, { 'Content-Type': 'text/html' }).end(html);
		return;
	}
	requests.push(path);
	try {
		if (!/^\/[\w./-]+\.(mjs|json|bin)$/.test(path)) throw Error('Unexpected path');
		const body = await readFile(new URL('.' + path, root));
		const type = path.endsWith('.mjs') ? 'text/javascript' : 'application/octet-stream';
		// Without a cache every repeated load would reach this server.
		res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(body);
	} catch {
		missing.push(path);
		res.writeHead(404).end();
	}
});
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const address = server.address();
assert(address && typeof address === 'object');
const origin = `http://127.0.0.1:${address.port}`;

const settings = { zodiac: 'tropical', houseSystem: 'placidus', node: 'true' } as const;
const input = (jdUT: number, deltaTSeconds?: number, timeKnown = true): UnifiedChartInput => ({
	jdUT,
	lat: 41.7,
	lon: 44.8,
	timeKnown,
	settings,
	...(deltaTSeconds === undefined ? {} : { deltaTSeconds })
});
/** Requests since the last call, in alphabetical order. */
function take(): string[] {
	const seen = requests.sort();
	requests = [];
	return seen;
}
const data = (...files: string[]) => files.map((f) => '/data/' + f).sort();
const standardFiles = data('standalone.mjs', 'natal.json', 'natal.bin');
const past = ['history28.bin', 'past-daily29.bin', 'past-minor30.bin', 'past-nodes31.bin'];
const future = ['future29.bin', 'future-daily29.bin', 'future-minor30.bin', 'future-nodes31.bin'];

/** Equal structure and values. Math functions may differ in the last bits between V8 versions. */
function close(actual: unknown, expected: unknown, path = 'chart'): void {
	if (typeof actual === 'number' && typeof expected === 'number') {
		assert(Math.abs(actual - expected) <= 1e-8, `${path}: ${actual} in Chrome, ${expected} in Node`);
	} else if (actual && expected && typeof actual === 'object' && typeof expected === 'object') {
		assert.deepEqual(Object.keys(actual), Object.keys(expected), path);
		for (const [key, value] of Object.entries(expected))
			close((actual as Record<string, unknown>)[key], value, `${path}.${key}`);
	} else assert.equal(actual, expected, path);
}

type Scope = typeof globalThis & { charts: UnifiedCharts };
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const problems: string[] = [];
/** Open a page with a new engine. Creating it must load code only. */
async function open(): Promise<Page> {
	const page = await (await browser.newContext()).newPage();
	page.on('pageerror', (error) => problems.push(String(error)));
	page.on('request', (request) => {
		const url = request.url();
		if (!url.startsWith(origin) && !url.startsWith('data:')) problems.push('External request ' + url);
	});
	await page.goto(origin);
	// A string keeps TypeScript from resolving the browser's import map.
	await page.evaluate(`(async () => {
		const { createUnifiedChart } = await import('sizuste/unified');
		const get = async (file) => {
			const response = await fetch('/data/' + file);
			if (!response.ok) throw Error('Could not load ' + file);
			return response;
		};
		globalThis.charts = createUnifiedChart({
			load: async (file) => new Uint8Array(await (await get(file)).arrayBuffer()),
			standard: async () => {
				const engine = await import('sizuste/browser');
				const [meta, binary] = await Promise.all([get('natal.json'), get('natal.bin')]);
				engine.initEphemeris(await meta.json(), new Uint8Array(await binary.arrayBuffer()));
				return engine;
			}
		});
	})()`);
	const code = take();
	assert(code.includes('/unified.mjs') && code.includes('/data/chart-core.mjs'));
	assert(!code.includes('/data/standalone.mjs'));
	assert(code.every((p) => p.endsWith('.mjs')), 'Creating the engine loaded data: ' + code);
	return page;
}
async function build(page: Page, request: UnifiedChartInput) {
	const chart = await page.evaluate((x) => (globalThis as Scope).charts.build(x), request);
	close(chart, buildUnifiedChart(request));
}
const files = (page: Page, request: UnifiedChartInput): Promise<ChartDataFile[]> =>
	page.evaluate((x) => (globalThis as Scope).charts.files(x), request);

try {
	// One page that starts with standard dates and then visits both extended periods.
	const page = await open();
	assert.deepEqual(await files(page, input(2451545)), []);
	assert.deepEqual(take(), []);
	await build(page, input(2451545));
	assert.deepEqual(take(), standardFiles, 'first standard chart');
	for (const jd of [2415020.5, 2441317.5, 2460000.25, 2488434.4]) await build(page, input(jd));
	await build(page, input(2451545, undefined, false));
	assert.deepEqual(take(), [], 'later standard charts');

	const code = await page.evaluate(
		(x) =>
			(globalThis as Scope).charts.build(x).then(
				() => 'built',
				(error) => error.code
			),
		input(2400000)
	);
	assert.equal(code, 'DELTA_T_REQUIRED');
	assert.deepEqual(take(), [], 'invalid input');

	const unknown = input(2400000, 5, false);
	assert.deepEqual(data(...(await files(page, unknown))), data(...past, 'windows30.bin'));
	assert.deepEqual(take(), [], 'listing files');
	await build(page, unknown);
	assert.deepEqual(take(), data(...past, 'windows30.bin'), 'historical chart without a time');
	await build(page, input(2400000, 5));
	assert.deepEqual(take(), data('orientation29.bin'), 'historical chart with a time');
	for (const jd of [2378527.5, 2379364.3813476562, 2415020.49]) await build(page, input(jd, 5));
	assert.deepEqual(take(), [], 'later historical charts');

	// Concurrent charts share their loads. The solar windows are already loaded.
	const pair = [input(2488434.5, 100), input(2524228.4, 100)];
	const charts = await page.evaluate(
		(list) => Promise.all(list.map((x) => (globalThis as Scope).charts.build(x))),
		pair
	);
	charts.forEach((chart, i) => close(chart, buildUnifiedChart(pair[i])));
	assert.deepEqual(take(), data(...future, 'rotation30.bin'), 'future charts');
	await build(page, input(2451545));
	assert.deepEqual(take(), [], 'standard chart after the others');

	// New pages that only need one extended period never load the standard engine or the other period.
	for (const [request, expected] of [
		[input(2400000, 5), data(...past, 'windows30.bin', 'orientation29.bin')],
		[input(2500000, 100), data(...future, 'windows30.bin', 'rotation30.bin')]
	] as const) {
		const fresh = await open();
		await build(fresh, request);
		assert.deepEqual(take(), expected);
	}
	assert.deepEqual(missing, []);
	assert.deepEqual(problems, []);
	console.log(`Unified charts passed in Chrome ${browser.version()}`);
} finally {
	await browser.close();
	server.close();
}
