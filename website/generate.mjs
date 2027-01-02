// SPDX-License-Identifier: GPL-3.0-only
// Bake a finite almanac into a portable one-file preview. Date keys identify TT midnights.
import { readFileSync, writeFileSync } from 'node:fs';
import { positionTT } from '../index.mjs';
const file = new URL('index.html', import.meta.url);
const html = readFileSync(file, 'utf8');
const sky = {};
for (let day = Date.UTC(2027, 0, 1); day < Date.UTC(2028, 0, 1); day += 86400000) {
	const tt = 2440587.5 + day / 86400000;
	sky[new Date(day).toISOString().slice(0, 10)] = Array.from({ length: 10 }, (_, id) => {
		const { lon, lat, speed, distance } = positionTT(tt, id);
		return [lon, lat, speed, distance].map((n) => Number(n.toFixed(9)));
	});
}
const pattern = /const SKY\s*=\s*\{[^;]*\};/;
if (!pattern.test(html)) throw Error('SKY declaration missing');
writeFileSync(file, html.replace(pattern, 'const SKY = ' + JSON.stringify(sky) + ';'));
