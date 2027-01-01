// Run a localhost benchmark in a normal Safari tab without WebDriver.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { trial } from './trial.mjs';
export function nativeRun(family, count, bundles, sizes) {
	const token = '/' + randomUUID(),
		assets = new Set();
	const { promise, resolve, reject } = Promise.withResolvers();
	let bytes = 0,
		step = 0,
		origin;
	const desktop = { standalone: [], baseline: [] };
	const key = () => ['standalone', 'baseline', 'baseline', 'standalone'][step % 4];
	const result = { family, mode: 'fresh no-store pages, shared profile', sizes, desktop };
	return {
		get active() {
			return key();
		},
		record(url, length) {
			bytes += length;
			assets.add(url);
		},
		serve(req, res) {
			if (req.url === '/favicon.ico') {
				res.writeHead(204).end();
				return true;
			}
			if (req.url !== token + '/' + step) return false;
			res.setHeader('Cache-Control', 'no-store');
			res.setHeader('Content-Type', 'text/html; charset=UTF-8');
			if (req.method === 'POST') {
				if (req.headers.origin !== origin || Number(req.headers['content-length']) > 2048) {
					res.writeHead(403).end();
					return true;
				}
				let data = '';
				req.on('data', (c) => {
					if (data.length < 2048) data += c;
				});
				req.on('end', () => {
					try {
						const { run, version, index, error } = JSON.parse(data);
						if (
							error ||
							index !== step ||
							!run ||
							!['cold', 'standard', 'full'].every((k) => Number.isFinite(run[k]) && run[k] > 0)
						)
							throw Error(error || 'Invalid trial');
						if (!bundles[key()].every((f) => assets.has('/' + f))) throw Error('Incomplete asset transfer');
						result.version = String(version).match(/(?:Chrome|Version)\/[\d.]+/)?.[0] ?? 'Safari';
						desktop[key()].push({
							cold: run.cold,
							full: run.full,
							standard: run.standard,
							bytes: run.bytes,
							serverBytes: bytes
						});
						step++;
						res.end(step === count * 2 ? 'done' : 'next');
						if (step === count * 2) resolve(result);
					} catch (e) {
						res.writeHead(400).end('error');
						reject(e);
					}
				});
				return true;
			}
			assets.clear();
			bytes = 0;
			const params = JSON.stringify({ key: key(), round: Math.floor(step / 2) });
			res.end(`<!doctype html><title>Sizuste browser tests</title><link rel="icon" href="data:,">
 <script type="importmap">{"imports":{"swisseph-wasm":"/src/swisseph.js"}}</script>
 <body style="font:20px system-ui;margin:10%"><h1>Sizuste</h1><p>Running synthetic chart trial ${step + 1} of ${count * 2}…</p>
 <script type="module">
 const response={index:${step},version:navigator.userAgent.replace('Version/4.0','').match(/(?:Chrome|Version)\\/[\\d.]+/)?.[0]};
 try{response.run=await (${trial.toString()})(${params});}catch(e){response.error=e.message}
 const msg=await (await fetch(location.href,{method:'POST',body:JSON.stringify(response)})).text();
 if(msg==='next')location.replace(String(${JSON.stringify(token)})+'/'+(response.index+1));else document.querySelector('p').textContent=msg==='done'?'Benchmark complete. You can close this tab.':'Trial failed.';
 </script>`);
			return true;
		},
		async run(url) {
			origin = url;
			const adb = (...args) => execFileSync('adb', ['-s', process.env.ANDROID_SERIAL, ...args]);
			const port = 'tcp:' + new URL(url).port;
			if (family === 'android') {
				if (!process.env.ANDROID_SERIAL?.startsWith('emulator-')) throw Error('Select an Android emulator');
				adb('reverse', port, port);
				adb(
					'shell',
					'am',
					'start',
					'-a',
					'android.intent.action.VIEW',
					'-d',
					url + token + '/0',
					'-n',
					'org.sizuste.trials/.Trial'
				);
			} else if (family === 'safari') execFileSync('open', ['-g', '-a', 'Safari', url + token + '/0']);
			else execFileSync('xcrun', ['simctl', 'openurl', 'booted', url + token + '/0']);
			const timer = setTimeout(() => reject(Error('Timed out after ' + step + ' trials')), 240000);
			try {
				return await promise;
			} finally {
				clearTimeout(timer);
				if (family === 'android') adb('reverse', '--remove', port);
			}
		}
	};
}
