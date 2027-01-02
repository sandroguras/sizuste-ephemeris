// SPDX-License-Identifier: GPL-3.0-only
// Run sizuste/unified in Chrome on all four periods and across their boundaries. Each period starts in a
// new page, so its exact downloads are known. The page checks every table against data/SHA256SUMS.
// This needs the development dependencies, so it is not part of tests/, which also runs without them.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { chromium, type Page } from 'playwright-core';
import { buildUnifiedChart, chartCoverage, historicalInstant, type UnifiedChartInput } from '../index.mjs';
import type { UnifiedCharts } from '../unified.mjs';

const root = new URL('../', import.meta.url);
const { exports } = JSON.parse(await readFile(new URL('package.json', root), 'utf8')) as {
	exports: Record<string, string>;
};
// Resolve the published subpaths, so a wrong entry in package.json fails here.
const imports = Object.fromEntries(
	['unified', 'browser', 'chronology', 'history'].map((name) => [
		'sizuste/' + name,
		exports['./' + name].replace(/^\./, '')
	])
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
		if (!/^\/[\w./-]+\.(mjs|json|bin)$/.test(path) && path !== '/data/SHA256SUMS') throw Error('Unexpected path');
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

/** Requests since the last call, in alphabetical order. */
function take(): string[] {
	const seen = requests.sort();
	requests = [];
	return seen;
}
const data = (...files: string[]) => files.map((f) => '/data/' + f).sort();
const isStandard = (jd: number) => jd >= 2415020.5 && jd < 2488434.5;
const input = (jdUT: number, deltaTSeconds = 18, timeKnown = true): UnifiedChartInput => ({
	jdUT,
	lat: 48.85,
	lon: 2.35,
	timeKnown,
	settings: { zodiac: 'tropical', houseSystem: 'placidus', node: 'true' },
	...(isStandard(jdUT) ? {} : { deltaTSeconds })
});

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
/** Open a page with a new engine. Creating it must load code and the checksum list only. */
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
		const sums = (await (await fetch('/data/SHA256SUMS')).text()).split(/\\r?\\n/);
		globalThis.get = async (file) => {
			const response = await fetch('/data/' + file);
			if (!response.ok) throw Error('Could not load ' + file);
			const bytes = new Uint8Array(await response.arrayBuffer());
			const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
			const hex = Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('');
			if (file.endsWith('.bin') && !sums.includes(hex + '  data/' + file)) throw Error('Checksum mismatch ' + file);
			return bytes;
		};
		globalThis.charts = createUnifiedChart({
			load: get,
			standard: async () => {
				const engine = await import('sizuste/browser');
				const [meta, binary] = await Promise.all([get('natal.json'), get('natal.bin')]);
				engine.initEphemeris(JSON.parse(new TextDecoder().decode(meta)), binary);
				return engine;
			}
		});
	})()`);
	const code = take();
	assert(code.includes('/early53.mjs') && !code.includes('/data/standalone.mjs'));
	assert(code.every((p) => p.endsWith('.mjs') || p === '/data/SHA256SUMS'), 'Creating the engine loaded data: ' + code);
	return page;
}
async function build(page: Page, request: UnifiedChartInput) {
	const chart = await page.evaluate((x) => (globalThis as Scope).charts.build(x), request);
	close(chart, buildUnifiedChart(request));
	return chart;
}

const early = ['early-longitude53.bin', 'early-windows53.bin', 'early-nodes53.bin'];
const past = ['history28.bin', 'past-daily29.bin', 'past-minor30.bin', 'past-nodes31.bin', 'windows30.bin'];
const future = ['future29.bin', 'future-daily29.bin', 'future-minor30.bin', 'future-nodes31.bin', 'windows30.bin'];
const downloads: Record<string, [without: string[], houses: string[]]> = {
	early: [early, ['early-rotation53.bin']],
	historical: [past, ['orientation29.bin']],
	standard: [['standalone.mjs', 'natal.json', 'natal.bin'], []],
	future: [future, ['rotation30.bin']]
};

try {
	for (const { period, start, end, unavailable } of chartCoverage) {
		const page = await open();
		const [without, houses] = downloads[period];
		const middle = Math.floor((start + end) / 2) + 0.3;
		await build(page, input(middle, 18, false));
		assert.deepEqual(take(), data(...without), period + ' chart without a time');
		const chart = await build(page, input(middle));
		assert.deepEqual(take(), data(...houses), period + ' chart with a time');
		assert.equal(chart.period, period);
		assert.deepEqual(chart.unavailable, unavailable);
		// The whole period needs nothing else, up to and across its boundaries.
		for (const jd of [start, start + 20 / 86400, start + 3000.7, end - 300.2, end - 20 / 86400])
			for (const deltaT of jd < start + 1 ? [0, 50] : [-50, 0, ...(period === 'future' ? [] : [18, 50])])
				await build(page, input(jd, deltaT));
		assert.deepEqual(take(), [], 'later ' + period + ' charts');
		await page.context().close();
	}

	// One page that visits every period, as a birth chart application would.
	const page = await open();
	const list = [2378527.5, 2415020.5, 2488434.5].flatMap((at) => [input(at - 1e-4, 18), input(at, 18)]);
	const charts = await page.evaluate((x) => Promise.all(x.map((y) => (globalThis as Scope).charts.build(y))), list);
	charts.forEach((chart, i) => close(chart, buildUnifiedChart(list[i])));
	const all = new Set(Object.values(downloads).flat(2));
	assert.deepEqual(take(), data(...all), 'every table once');

	// Calendar, Delta T, chart and house range of an early date, all in the page.
	const born = historicalInstant('julian', 1685, 3, 21, 20000);
	const result = (await page.evaluate(`(async () => {
		const c = await import('sizuste/chronology');
		const { createEarlyHouses } = await import('sizuste/history');
		const t = c.historicalInstant('julian', 1685, 3, 21, 20000);
		const houses = createEarlyHouses(await get('early-rotation53.bin'));
		const range = c.houseUncertainty((ut, dt) => houses(ut, dt, 48.85, 2.35), {
			jdUT1: t.jdUT1, deltaTSeconds: t.deltaTSeconds, deltaTUncertaintySeconds: t.uncertaintySeconds,
			clockUncertaintySeconds: 600, known: 'UT1'
		});
		return { t, cusps: range.nominal.cusps, turn: range.rotationDegrees };
	})()`)) as { t: typeof born; cusps: number[]; turn: number };
	close(result.t, born);
	close(result.cusps, buildUnifiedChart(input(born.jdUT1, born.deltaTSeconds)).cusps);
	assert(result.turn > 2.5 && result.turn < 2.51);

	assert.deepEqual(missing, []);
	assert.deepEqual(problems, []);
	console.log(`All chart periods from 1600 to 2198 passed in Chrome ${browser.version()}`);
} finally {
	await browser.close();
	server.close();
}
