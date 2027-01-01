import * as old from '../.cache/parity22/index.mjs';
import * as now from '../index.mjs';
import assert from 'node:assert/strict';
let count = 0;
for (const name of Object.keys(old)) assert.ok(Object.hasOwn(now, name), name);
for (let n = 0; n < 201; n++) {
	const t = 2415020.5 + 365.24 * (n + 0.23),
		lat = (n % 116) - 58,
		lon = ((17 * n) % 360) - 180;
	const chart = { jdUT: t, lat, lon };
	function compare(name, ...args) {
		assert.deepEqual(now[name](...args), old[name](...args), name);
		count++;
	}
	compare('buildChart', {
		...chart,
		timeKnown: true,
		settings: { houseSystem: 'placidus', node: 'true', zodiac: 'tropical' }
	});
	compare('buildVedicChart', { ...chart, node: 'true', day: null });
	compare('julianTT', t);
	compare('housesUT', t, lat, lon);
	compare('fixedStarTT', t, 'Sirius');
	for (let i = 0; i < 10; i++) {
		compare('positionTT', t, i, true);
		compare('horizontalPosition', t, i, { lat, lon });
		if (i >= 2) compare('orbitalElementsTT', t, i);
	}
}
console.log(count, 'identical results');
