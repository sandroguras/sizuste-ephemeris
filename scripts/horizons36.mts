// SPDX-License-Identifier: GPL-3.0-only
// Direct apparent ecliptic longitude cross-check at every new exterior near-limb epoch.
import { readFileSync, writeFileSync } from 'node:fs';
import { request } from './horizons30.mts';
const rows = JSON.parse(readFileSync('tests/fixtures/limb36.json', 'utf8')) as number[][];
const output: number[][] = [];
for (let id = 2; id <= 9; id++) {
	const dates = rows.filter((r) => !r[8] && r[0] === id && r[6] > 1 && r[6] <= 3).map((r) => r[1]);
	if (!dates.length) continue;
	const samples = await request(
		id,
		dates.flatMap((jd) => [-16, -12, -8, -4, -2, -1, 0, 1, 2, 4, 8, 12, 16].map((k) => jd + k / 256))
	);
	dates.forEach((jd, i) => output.push([id, jd, ...samples.slice(13 * i, 13 * i + 13).map((r) => r[1])]));
	console.log(id, dates.length);
}
writeFileSync('tests/fixtures/horizons36.json', JSON.stringify(output) + '\n');
