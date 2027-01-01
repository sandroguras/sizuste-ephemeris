// Run with Node 24 alongside the three generated assets.
import { readFileSync } from 'node:fs';
import { initEphemeris, buildChart, buildVedicChart } from './standalone.mjs';
const read = (file) => readFileSync(new URL(file, import.meta.url));
initEphemeris(JSON.parse(read('natal.json')), read('natal.bin'));
const input = { jdUT: 2451545, lat: 37, lon: -33 };
const chart = buildChart({
	...input,
	timeKnown: true,
	settings: {
		zodiac: 'tropical',
		node: 'true',
		houseSystem: 'placidus',
		advanced: { asteroids: ['ceres', 'pallas', 'juno', 'vesta'], disabled: [], orbs: {} }
	}
});
const vedic = buildVedicChart({ ...input, node: 'true', day: null });
if (chart.points.length !== 21 || chart.cusps.length !== 12 || !chart.aspects.length || vedic.grahas.length !== 9)
	throw Error('Chart smoke test failed');
console.log('Offline natal and Vedic checks passed.');
