// Reorder the original signed byte planes without changing any coefficients.
// A page carries the previous prefix sum for each finite-difference pass.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { expand } from './engine.mjs';
import { pathToFileURL } from 'node:url';
export function paginate(meta, bytes) {
	const { blocks, n, scale, orders, sizes, patchCount } = meta;
	const pageSize = 306;
	const plane = expand(meta, bytes);
	const chunks = [],
		pages = [];
	const data = new DataView(bytes.buffer, bytes.byteOffset + bytes.length - patchCount * 120);
	let offset = 0;
	const seeds = new Int32Array(orders.flat().reduce((a, b) => a + b, 0));
	for (let start = 0; start < blocks; start += pageSize) {
		const length = Math.min(blocks - start, pageSize);
		const page = { offset, length, patchCount: 0 };
		const raw = new Uint8Array(Math.ceil((length * sizes.reduce((a, b) => a + b, 0)) / 32) * 32);
		const prefix = Buffer.alloc(seeds.length * 4);
		let cursor = 0,
			idx = 0;
		for (let k = 0; k < n; k++)
			for (let ch = 0; ch < scale.length; ch++) {
				const size = sizes[k * scale.length + ch];
				const values = new Int32Array(length);
				for (let b = 0; b < size; b++) {
					const from = (cursor + b) * blocks + start;
					raw.set(plane.subarray(from, from + length), (cursor + b) * length);
				}
				for (let j = 0; j < length; j++) {
					let word = 0;
					for (let b = size - 1; b >= 0; b--) word = (word << 8) | raw[(cursor + b) * length + j];
					const shift = 32 - size * 8;
					values[j] = (word << shift) >> shift;
				}
				cursor += size;
				for (let pass = 0; pass < orders[ch][k]; pass++) {
					prefix.writeInt32LE(seeds[idx], idx * 4);
					values[0] += seeds[idx];
					for (let i = 1; i < length; i++) values[i] += values[i - 1];
					seeds[idx++] = values[length - 1];
				}
			}
		const flags = Buffer.alloc(raw.length / 32),
			bits = [],
			rest = [];
		for (let i = 0; i < flags.length; i++) {
			const row = raw.subarray(i * 32, i * 32 + 32);
			if (row.every((v) => v === 0 || v === 255)) {
				flags[i] = 1;
				for (let j = 0; j < 32; j += 8) {
					let mask = 0;
					for (let b = 0; b < 8; b++) mask |= (row[j + b] & 1) << b;
					bits.push(mask);
				}
			} else rest.push(row);
		}
		const patches = [];
		for (let i = 0; i < patchCount; i++) {
			const key = data.getFloat64(i * 120, true),
				block = key % blocks;
			if (block >= start && block < start + length) {
				const row = Buffer.from(
					bytes.subarray(
						bytes.length - patchCount * 120 + i * 120,
						bytes.length - patchCount * 120 + i * 120 + 120
					)
				);
				row.writeDoubleLE(Math.floor(key / blocks) * length + block - start, 0);
				patches.push(row);
			}
		}
		page.patchCount = patches.length;
		const chunk = Buffer.concat([prefix, flags, Buffer.from(bits), ...rest, ...patches]);
		chunks.push(chunk);
		offset += chunk.length;
		pages.push(page);
	}
	return [{ ...meta, pageSize, pages }, Buffer.concat(chunks)];
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const [meta, data] = paginate(JSON.parse(readFileSync('data/natal.json')), readFileSync('data/natal.bin'));
	const dir = '.cache/lab/';
	mkdirSync(dir, { recursive: true });
	writeFileSync(dir + 'natal.json', JSON.stringify(meta));
	writeFileSync(dir + 'natal.bin', data);
}
