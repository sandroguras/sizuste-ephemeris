// Synthetic chart trial shared by browser drivers and the local test page.
export const trial = async ({ key, round }) => {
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
		attempt < 100 && performance.getEntriesByType('resource').length < (key === 'baseline' ? 5 : 3);
		attempt++
	)
		await new Promise((resolve) => setTimeout(resolve, 5));
	const bytes = performance.getEntriesByType('resource').reduce((s, e) => s + e.encodedBodySize, 0);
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
	for (const input of inputs) input.settings = { zodiac: 'tropical', node: 'mean', houseSystem: 'placidus' };
	timed(500);
	const standard = timed(inputs.length);
	if (!Number.isFinite(sink)) throw Error('Invalid result');
	return { cold, full, standard, bytes };
};
