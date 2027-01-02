// SPDX-License-Identifier: GPL-3.0-only
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

// The compact distribution includes the same checksum manifest as the full build.
export const packs: Record<string, readonly string[]> = {
	early53: ['early-longitude53.bin', 'early-windows53.bin', 'early-nodes53.bin', 'early-rotation53.bin'],
	minor30: ['past-minor30.bin', 'future-minor30.bin'],
	nodes31: ['past-nodes31.bin', 'future-nodes31.bin'],
	rotation30: ['rotation30.bin'],
	windows30: ['windows30.bin', 'limb36.bin', 'edge37.bin', 'contacts38.bin', 'local39.bin'],
	rates29: ['past-daily29.bin', 'future-daily29.bin'],
	future29: ['future29.bin'],
	orientation29: ['orientation29.bin'],
	history28: ['history28.bin'],
	motion: ['series.json', 'series.bin', 'stations.bin'],
	orbits: ['orbits.bin', 'orbits.json'],
	sky: ['orientation.bin', 'limbs.bin', 'lunar.bin'],
	stars: ['stars.json', 'stellar.bin'],
	minor: [5, 6, 7, 10, 16, 433].map((id) => 'minor-' + id + '.bin'),
	// Kept in git, but optional for both the full and core packages.
	minor26: [8, 9, 11, 12, 15, 19, 29, 52].map((id) => 'minor-' + id + '.bin')
};
export function readTable(file: string): Buffer {
	try {
		return readFileSync(new URL('./data/' + file, import.meta.url));
	} catch (error) {
		if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
		const group = Object.keys(packs).find((k) => packs[k].includes(file));
		if (!group) throw error;
		const name = 'sizuste-data-' + group;
		// Resolve data only. Never import third-party package code.
		const spec = name + '/data/' + file;
		let bytes: Buffer;
		try {
			bytes = readFileSync(new URL(import.meta.resolve(spec)));
		} catch (cause) {
			throw new Error('Missing ' + file + '. Install the matching ' + name + ' tarball.', { cause });
		}
		const sum = createHash('sha256').update(bytes).digest('hex');
		const manifest = readFileSync(new URL('./data/SHA256SUMS', import.meta.url), 'utf8');
		if (!manifest.split(/\r?\n/).includes(sum + '  data/' + file))
			throw Error('Data checksum mismatch for ' + spec);
		return bytes;
	}
}
