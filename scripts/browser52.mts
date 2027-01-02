// SPDX-License-Identifier: GPL-3.0-only
// Run sizuste/chronology in Chrome with real houses. Check its requests and compare it with Node.
// This needs the development dependencies, so it is not part of tests/, which also runs without them.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { chromium } from 'playwright-core';
import * as chronology from '../chronology.mjs';
import { futureHousesUT, historicalHousesUT } from '../index.mjs';

const root = new URL('../', import.meta.url);
const { exports } = JSON.parse(await readFile(new URL('package.json', root), 'utf8')) as {
	exports: Record<string, string>;
};
// Resolve the published subpath, so a wrong entry in package.json fails here.
const entry = exports['./chronology'].replace(/^\./, '');
const html = `<!doctype html><link rel="icon" href="data:,"><script type="importmap">${JSON.stringify({ imports: { 'sizuste/chronology': entry } })}</script>`;

let requests: string[] = [];
const server = createServer(async (req, res) => {
	const path = new URL(req.url ?? '/', 'http://localhost').pathname;
	if (path === '/') {
		res.writeHead(200, { 'Content-Type': 'text/html' }).end(html);
		return;
	}
	requests.push(path);
	try {
		if (!/^\/[\w./-]+\.(mjs|bin)$/.test(path)) throw Error('Unexpected path');
		const body = await readFile(new URL('.' + path, root));
		const type = path.endsWith('.mjs') ? 'text/javascript' : 'application/octet-stream';
		res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(body);
	} catch {
		res.writeHead(404).end();
	}
});
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const address = server.address();
assert(address && typeof address === 'object');
const origin = `http://127.0.0.1:${address.port}`;

/** Equal structure and values. Math functions may differ in the last bits between V8 versions. */
function close(actual: unknown, expected: unknown, path = 'result'): void {
	if (typeof actual === 'number' && typeof expected === 'number') {
		assert(Math.abs(actual - expected) <= 1e-8, `${path}: ${actual} in Chrome, ${expected} in Node`);
	} else if (actual && expected && typeof actual === 'object' && typeof expected === 'object') {
		assert.deepEqual(Object.keys(actual), Object.keys(expected), path);
		for (const [key, value] of Object.entries(expected))
			close((actual as Record<string, unknown>)[key], value, `${path}.${key}`);
	} else assert.equal(actual, expected, path);
}

type Chronology = typeof chronology;
type Houses = ReturnType<Chronology['createHistoricalHouses']>;
/** Runs unchanged in Node and in the page, so it may use only its arguments. */
function evaluate(c: Chronology, past: Houses, future: Houses) {
	const range = (x: chronology.HistoricalInstant, houses: Houses, known: 'UT1' | 'TT') =>
		c.houseUncertainty((ut, dt) => houses(ut, dt, 59.9, 30.3), {
			jdUT1: x.jdUT1,
			deltaTSeconds: x.deltaTSeconds,
			deltaTUncertaintySeconds: x.uncertaintySeconds,
			clockUncertaintySeconds: 600,
			known
		});
	const birth = c.historicalInstant('julian', 1850, 3, 3, 45000);
	const later = c.historicalInstant('gregorian', 2150, 3, 3, 45000, { deltaTSeconds: 200, uncertaintySeconds: 150 });
	const eclipse = c.historicalInstant('julian', c.astronomicalYear(585, 'BCE'), 5, 28, 43200);
	return {
		birth,
		later,
		eclipse,
		nasa: c.historicalDeltaT(eclipse.jdUT1, { model: '2006' }),
		inverse: c.historicalDeltaTFromTT(eclipse.jdTT),
		date: c.calendarFromJD('gregorian', eclipse.jdUT1),
		reform: c.convertCalendar({ year: 1582, month: 10, day: 5 }, 'julian', 'gregorian'),
		year: c.eraYear(-584),
		tt: c.tdbToTT(eclipse.jdTDB),
		ranges: (['UT1', 'TT'] as const).map((known) => [range(birth, past, known), range(later, future, known)])
	};
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const problems: string[] = [];
try {
	const page = await (await browser.newContext()).newPage();
	page.on('pageerror', (error) => problems.push(String(error)));
	page.on('request', (request) => {
		const url = request.url();
		if (!url.startsWith(origin) && !url.startsWith('data:')) problems.push('External request ' + url);
	});
	await page.goto(origin);
	// A string keeps TypeScript from resolving the browser's import map.
	await page.evaluate(`import('sizuste/chronology').then((module) => { globalThis.chronology = module; })`);
	const code = requests;
	requests = [];
	assert(code.includes(entry) && code.includes('/delta-t.mjs'));
	assert(code.every((path) => path.endsWith('.mjs')), 'Importing the module loaded data: ' + code);
	assert(!code.includes('/index.mjs') && !code.includes('/data/standalone.mjs'));

	const actual: unknown = await page.evaluate(`(async () => {
		const get = async (file) => {
			const response = await fetch('/data/' + file);
			if (!response.ok) throw Error('Could not load ' + file);
			return new Uint8Array(await response.arrayBuffer());
		};
		const past = chronology.createHistoricalHouses(await get('orientation29.bin'));
		const future = chronology.createFutureHouses(await get('rotation30.bin'));
		return (${evaluate})(chronology, past, future);
	})()`);
	assert.deepEqual(requests, ['/data/orientation29.bin', '/data/rotation30.bin']);
	close(actual, evaluate(chronology, historicalHousesUT, futureHousesUT));
	assert.deepEqual(problems, []);
	console.log(`Chronology passed in Chrome ${browser.version()}`);
} finally {
	await browser.close();
	server.close();
}
