// SPDX-License-Identifier: GPL-3.0-only
// Direct Horizons queries on each side of each predicted switch, never on fit samples.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { request } from './horizons30.mts';

const limbs = readFileSync('data/limb36.bin'),
	edges = readFileSync('data/edge37.bin');
const fit = JSON.parse(readFileSync('tests/fixtures/calibration37.json', 'utf8')) as number[][];
const keys = new Set(fit.map(([id, t]) => id + '/' + t.toFixed(7)));
type Point = [number, number, 'inside' | 'outside' | 'transition', number];
const pairs: Point[] = [],
	fades: Point[] = [];
for (let i = 8, j = 8; i < limbs.length; i += 276, j += 16) {
	const id = limbs.readUInt32LE(i),
		center = limbs.readDoubleLE(i + 4);
	const a = edges.readFloatLE(j + 8),
		b = edges.readFloatLE(j + 12);
	if (a < b) {
		assert((b - a) * 86400 > 240);
		for (const [t, sign] of [
			[a, 1],
			[b, -1]
		])
			for (const seconds of [5, 30, 120]) {
				// Shift both sides together by 0.125 s if the pair touches a calibration epoch.
				let delta = seconds / 86400;
				while (
					fit.some(
						([body, jd]) => body === id && Math.abs(Math.abs(jd - (center + t)) - delta) * 86400 < 0.05
					)
				)
					delta += 0.125 / 86400;
				assert(delta * 86400 < seconds + 2);
				pairs.push([id, center + t + sign * delta, 'inside', 0], [id, center + t - sign * delta, 'outside', 0]);
			}
	}
	for (const sign of [-1, 1])
		fades.push([id, center + sign * (1.5 + (((((i - 8) / 276) * 139) % 512) + 0.5) / 1024), 'transition', 0]);
}
const points = [...pairs, ...fades];
for (const [id, t] of points) {
	assert(!keys.has(id + '/' + t.toFixed(7)));
	assert(!Number.isInteger(t * 4));
}
for (let id = 2; id <= 9; id++) {
	const sorted = points.filter((p) => p[0] === id).sort((a, b) => a[1] - b[1]);
	const values = await request(
		id,
		sorted.map((p) => p[1])
	);
	sorted.forEach((point, i) => {
		point[3] = values[i][1];
	});
	console.log(id, values.length);
}
writeFileSync('tests/fixtures/boundary37.json', JSON.stringify(points) + '\n');
