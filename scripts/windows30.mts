// SPDX-License-Identifier: GPL-3.0-only
// Select every solar conjunction on the daily grids, independently of the validation samples.
import { readFileSync, writeFileSync } from 'node:fs';
import { request } from './horizons30.mts';
import { createDaily, createFuture, createHistory } from '../history.mjs';
const parts = [Buffer.from('SZWIND30')];
const wrap = (x: number) => ((x + 540) % 360) - 180;
for (const past of [true, false]) {
	const at = createDaily(
		readFileSync('data/' + (past ? 'past' : 'future') + '-daily29.bin'),
		past ? 'past' : 'future'
	);
	const sun = past
		? createHistory(readFileSync('data/history28.bin'))
		: createFuture(readFileSync('data/future29.bin'));
	const start = past ? 2378527.5 : 2488434.5,
		end = past ? 2415020.5 : 2524228.5;
	for (let id = 2; id <= 9; id++) {
		const centers: number[] = [];
		let prev = wrap(at(start, id).lon - sun(start, 0).lon);
		for (let t = start + 1; t < end; t++) {
			const d = wrap(at(t, id).lon - sun(t, 0).lon);
			if (d < 0 !== prev < 0 && Math.abs(d - prev) < 180) centers.push(t - 0.5);
			prev = d;
		}
		for (let i = 0; i < centers.length; i += 120) {
			const group = centers.slice(i, i + 120);
			const rows = await request(
				id,
				group.flatMap((t) => Array.from({ length: 49 }, (_, k) => t + (k - 24) / 4))
			);
			group.forEach((t, j) => {
				const bytes = Buffer.alloc(208);
				bytes.writeUInt32LE(id);
				bytes.writeDoubleLE(t, 4);
				for (let k = 0; k < 49; k++)
					bytes.writeInt32LE(Math.round(wrap(rows[j * 49 + k][1]) * 1e7), 12 + k * 4);
				parts.push(bytes);
			});
		}
		console.log(past, id, centers.length);
	}
}
const sorted = parts
	.slice(1)
	.sort((a, b) => a.readUInt32LE() - b.readUInt32LE() || a.readDoubleLE(4) - b.readDoubleLE(4));
writeFileSync('data/windows30.bin', Buffer.concat([parts[0], ...sorted]));
