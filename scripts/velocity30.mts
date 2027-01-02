// SPDX-License-Identifier: GPL-3.0-only
// Reserve one off-grid epoch near every eighth conjunction, including blend regions.
import { readFileSync, writeFileSync } from 'node:fs';
import { request } from './horizons30.mts';
const bytes = readFileSync('data/windows30.bin');
const result: number[][] = [];
for (let id = 2; id <= 9; id++) {
	const times: number[] = [];
	let index = 0;
	for (let pos = 8; pos < bytes.length; pos += 208) {
		if (bytes.readUInt32LE(pos) !== id || index++ % 8 !== 0) continue;
		const jd = bytes.readDoubleLE(pos + 4) + [-4.5625, -1.0625, -0.3125, 0.1875, 0.8125, 4.4375][times.length % 6];
		if ((jd > 2378528 && jd < 2415020) || (jd > 2488435 && jd < 2524228)) times.push(jd);
	}
	const rows = await request(
		id,
		times.flatMap((t) => [-2, -1, 0, 1, 2].map((k) => t + k / 8))
	);
	times.forEach((jd, i) => result.push([id, jd, ...rows.slice(5 * i, 5 * i + 5).map((r) => r[1])]));
}
writeFileSync('tests/fixtures/velocity30.json', JSON.stringify(result) + '\n');
