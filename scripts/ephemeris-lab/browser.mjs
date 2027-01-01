// Serve only benchmark assets on loopback. No production bundle or user profile.
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { brotliCompressSync } from 'node:zlib';
import { chromium } from 'playwright-core';
const assets = new Map();
for (const [directory, files] of [
	['scripts/ephemeris-lab', ['longitude.mjs', 'timing.mjs']],
	['.cache/lab', ['series.bin', 'series.json']],
	['node_modules/swisseph-wasm', ['src/swisseph.js', 'wasm/swisseph.js', 'wasm/swisseph.wasm', 'wasm/swisseph.data']]
]) {
	for (const path of files) {
		const mime = path.endsWith('js')
			? 'text/javascript'
			: path.endsWith('wasm')
				? 'application/wasm'
				: 'application/octet-stream';
		assets.set('/' + path, { mime, data: brotliCompressSync(readFileSync(directory + '/' + path)) });
	}
}
const server = createServer((req, res) => {
	if (req.url === '/') {
		res.writeHead(200, { 'Content-Type': 'text/html' });
		res.end('<title>Motion lab</title>');
		return;
	}
	const file = assets.get(req.url);
	if (!file) {
		res.writeHead(404);
		res.end();
		return;
	}
	res.writeHead(200, {
		'Content-Type': file.mime,
		'Content-Encoding': 'br',
		'Cache-Control': 'no-store',
		'Content-Length': file.data.length
	});
	res.end(file.data);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
	browser = await chromium.launch({ channel: 'chrome', headless: true });
	const report = { version: browser.version() };
	for (const mobile of [false, true]) {
		const page = await browser.newPage({
			viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
			isMobile: mobile,
			hasTouch: mobile
		});
		if (mobile) {
			const session = await page.context().newCDPSession(page);
			await session.send('Emulation.setCPUThrottlingRate', { rate: 4 });
		}
		await page.goto('http://127.0.0.1:' + server.address().port);
		const run = await page.evaluate(async (mobile) => {
			const { benchmark } = await import('/timing.mjs');
			let state, sw;
			const cold = {};
			for (const name of mobile ? ['swiss', 'fast'] : ['fast', 'swiss']) {
				const start = performance.now();
				if (name === 'fast') {
					const [{ makeMotion }, meta, bytes] = await Promise.all([
						import('/longitude.mjs'),
						fetch('/series.json').then((r) => r.json()),
						fetch('/series.bin').then((r) => r.arrayBuffer())
					]);
					state = makeMotion(meta, new Uint8Array(bytes));
					for (let j = 0; j < 10; j++) state(2451545, j);
				} else {
					const { default: Swiss } = await import('/src/swisseph.js');
					sw = new Swiss();
					await sw.initSwissEph();
					for (let j = 0; j < 10; j++) sw.calc(2451545, j, 258);
				}
				cold[name] = performance.now() - start;
			}
			const bytes = { fast: 0, swiss: 0 };
			for (const entry of performance.getEntriesByType('resource')) {
				const path = new URL(entry.name).pathname;
				if (path === '/longitude.mjs' || path.startsWith('/series.')) bytes.fast += entry.encodedBodySize;
				if (path.startsWith('/src/') || path.startsWith('/wasm/')) bytes.swiss += entry.encodedBodySize;
			}
			for (let j = 0; j < 10; j++) {
				if (Math.abs(state(2451545, j).lon - sw.calc(2451545, j, 258).longitude) > 0.001)
					throw Error('Browser mismatch');
			}
			return { bytes, cold, ms: benchmark(state, sw) };
		}, mobile);
		report[mobile ? 'emulated4x' : 'desktop'] = run;
		console.log(run);
		await page.close();
	}
	writeFileSync('.cache/lab/browser.json', JSON.stringify(report, null, 2) + '\n');
} finally {
	await browser?.close();
	server.close();
}
