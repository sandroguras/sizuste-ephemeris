import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
const cache = '.cache/lab/';
const bundles = {
	standalone: ['standalone.mjs', 'natal.json', 'natal.bin'],
	baseline: ['baseline.mjs', 'src/swisseph.js', 'wasm/swisseph.js', 'wasm/swisseph.data', 'wasm/swisseph.wasm']
};
const assets = new Map();
const sizes = {};
for (const [name, files] of Object.entries(bundles)) {
	const size = { raw: 0, gzip: 0, br: 0 };
	for (const file of files) {
		const data = readFileSync((file.includes('/') ? 'node_modules/swisseph-wasm/' : cache) + file);
		const encoded = brotliCompressSync(data);
		size.raw += data.length;
		size.gzip += gzipSync(data, { level: 9 }).length;
		size.br += encoded.length;
		assets.set('/' + file, {
			name,
			encoded,
			type: file.endsWith('js')
				? 'text/javascript'
				: file.endsWith('wasm')
					? 'application/wasm'
					: 'application/octet-stream'
		});
	}
	sizes[name] = size;
}
const denied = [];
let active;
const server = createServer((req, res) => {
	if (req.url === '/') {
		res.writeHead(200, { 'Content-Type': 'text/html' });
		res.end(
			'<link rel="icon" href="data:,">' +
				(active === 'baseline'
					? '<script type="importmap">{"imports":{"swisseph-wasm":"/src/swisseph.js"}}</script>'
					: '')
		);
		return;
	}
	const item = assets.get(req.url);
	if (!item || item.name !== active) {
		denied.push(req.url);
		res.writeHead(404);
		res.end();
		return;
	}
	res.writeHead(200, {
		'Content-Type': item.type,
		'Content-Length': item.encoded.length,
		'Content-Encoding': 'br',
		'Cache-Control': 'no-store'
	});
	res.end(item.encoded);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
let browser;
try {
	browser = await chromium.launch({ channel: 'chrome', headless: true });
	const results = { version: browser.version(), sizes };
	for (const mobile of [false, true]) {
		const profile = mobile ? 'throttled' : 'desktop';
		const runs = { standalone: [], baseline: [] };
		for (let round = 0; round < 30; round++)
			for (const key of round % 2 ? ['baseline', 'standalone'] : ['standalone', 'baseline']) {
				active = key;
				const page = await browser.newPage({
					isMobile: mobile,
					viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }
				});
				await page.route('**/*', (route) =>
					new URL(route.request().url()).origin === origin ? route.continue() : route.abort()
				);
				if (mobile)
					await (
						await page.context().newCDPSession(page)
					).send('Emulation.setCPUThrottlingRate', { rate: 4 });
				await page.goto(origin);
				const run = await page.evaluate(
					async ({ key, round }) => {
						const sample = {
							jdUT: 2451545,
							lat: 37,
							lon: -33,
							timeKnown: true,
							settings: {
								zodiac: 'tropical',
								node: 'true',
								houseSystem: 'placidus',
								advanced: { asteroids: ['ceres', 'pallas', 'juno', 'vesta'], disabled: [], orbs: {} }
							}
						};
						const begin = performance.now();
						const moduleTask = import('/' + key + '.mjs');
						let engine;
						if (key === 'standalone') {
							const [lib, meta, data] = await Promise.all([
								moduleTask,
								fetch('/natal.json').then((r) => r.json()),
								fetch('/natal.bin').then((r) => r.arrayBuffer())
							]);
							engine = lib;
							engine.initEphemeris(meta, new Uint8Array(data));
						} else {
							engine = await moduleTask;
							await engine.initEphemeris();
						}
						const chart = engine.buildChart(sample);
						if (chart.points.length !== 21 || chart.cusps.length !== 12 || !chart.aspects.length)
							throw Error('Invalid natal chart');
						const cold = performance.now() - begin;
						// Chrome may enqueue the WASM data timing after the first chart resolves.
						for (
							let attempt = 0;
							attempt < 100 &&
							performance.getEntriesByType('resource').length < (key === 'baseline' ? 5 : 3);
							attempt++
						)
							await new Promise((resolve) => setTimeout(resolve, 5));
						const bytes = performance
							.getEntriesByType('resource')
							.reduce((s, e) => s + e.encodedBodySize, 0);
						const inputs = Array.from({ length: 2000 }, (_, i) => ({
							...sample,
							jdUT: 2415020.5 + ((i * 137 + round * 713) % 73413) + 0.375,
							lat: ((i * 31) % 129) - 64,
							lon: ((i * 59) % 360) - 180
						}));
						let sink = 0;
						function timed(count) {
							const start = performance.now();
							for (let i = 0; i < count; i++) {
								const c = engine.buildChart(inputs[i]);
								sink += c.points[12].lon + c.cusps[5] + c.aspects.length + c.points.at(-1).speed;
							}
							return performance.now() - start;
						}
						timed(500);
						const full = timed(inputs.length);
						for (const input of inputs)
							input.settings = { zodiac: 'tropical', node: 'mean', houseSystem: 'placidus' };
						timed(500);
						const standard = timed(inputs.length);
						if (!Number.isFinite(sink)) throw Error('Invalid result');
						return { cold, full, standard, bytes };
					},
					{ key, round }
				);
				assert.equal(run.bytes, sizes[key].br);
				runs[key].push(run);
				await page.close();
			}
		results[profile] = runs;
		console.log(profile, runs);
	}
	assert.deepEqual(denied, []);
	writeFileSync(cache + 'natal-browser.json', JSON.stringify(results, null, 2) + '\n');
} finally {
	await browser?.close();
	server.close();
}
