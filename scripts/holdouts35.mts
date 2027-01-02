// SPDX-License-Identifier: GPL-3.0-only
// Choose new off-grid validation epochs near solar conjunctions, away from every velocity30 epoch.
// Needs only Node and committed files, so it also runs before npm ci.
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Body ID and Julian date TT. */
export type Epoch = [id: number, jdTT: number];

/** Date ranges of windows30.bin, JD TT: the 1800s, then 2101 to 2198. */
export const INTERVALS = [
	[2378527.5, 2415020.5],
	[2488434.5, 2524228.5]
] as const;
/** Most epochs per body and interval. */
export const PICKS = 32;
/** A window this close to an old epoch of the same body is excluded, in days. */
export const EXCLUSION = 6;
/** Windows closer than this to an interval end are skipped, so stencils around an epoch stay in range. */
export const EDGE = 2;

const signature = 'SZWIND30';
const recordSize = 208;
// Offsets are odd multiples of 1/1024 day, from 31/1024 (0.030) to 613/1024 (0.599).
// Window centres are whole numbers, so an odd numerator keeps every epoch off all coarser dyadic grids,
// including the daily and 0.25 day samples and the 1/16 day positions of velocity30.
const denominator = 1024;
const smallest = 31;
const magnitudes = 292;
const groups = 16;

/** Body and centre of every record in windows30.bin, in file order. */
export function readCenters(bytes: Uint8Array): Epoch[] {
	const size = bytes.byteLength - signature.length;
	if (size <= 0 || size % recordSize !== 0) throw RangeError('Invalid window data: wrong size');
	for (let i = 0; i < signature.length; i++)
		if (bytes[i] !== signature.charCodeAt(i)) throw RangeError('Invalid window data: wrong signature');
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	return Array.from({ length: size / recordSize }, (_, r): Epoch => {
		const offset = signature.length + r * recordSize;
		const id = view.getUint32(offset, true);
		const center = view.getFloat64(offset + 4, true);
		if (id < 2 || id > 9) throw RangeError(`Invalid window data: bad body in record ${r}`);
		if (!Number.isInteger(center) || !INTERVALS.some(([start, end]) => center > start && center < end))
			throw RangeError(`Invalid window data: bad centre in record ${r}`);
		return [id, center];
	});
}

/** Sorted centres of one body and interval that are usable and independent of the old epochs. */
export function remainingCenters(
	centers: readonly Epoch[],
	old: readonly (readonly number[])[],
	id: number,
	interval: number
): number[] {
	const [start, end] = INTERVALS[interval];
	const used = old.filter((row) => row[0] === id).map((row) => row[1]);
	return centers
		.filter(([body, t]) => body === id && t - EDGE >= start && t + EDGE <= end)
		.map(([, t]) => t)
		.filter((t) => used.every((jd) => Math.abs(t - jd) > EXCLUSION))
		.sort((a, b) => a - b);
}

/**
 * One index from each of min(count, PICKS) equal strata of 0 to count - 1.
 * The position inside a stratum varies, because a fixed stride could lock onto one type
 * of conjunction: inferior and superior ones alternate for Mercury and Venus.
 */
export function stratify(count: number, group: number): number[] {
	const strata = Math.min(count, PICKS);
	return Array.from({ length: strata }, (_, i) => {
		const low = Math.floor((i * count) / strata);
		const high = Math.floor(((i + 1) * count) / strata);
		return low + Math.floor((((19 * i + 7 * group) % PICKS) * (high - low)) / PICKS);
	});
}

/** Signed offset in days of pick i. Signs alternate, and 32 picks spread over the whole range of sizes. */
export function offsetOf(i: number, group: number): number {
	const rank = (13 * i) % PICKS;
	const level = Math.floor(((rank * groups + group) * magnitudes) / (PICKS * groups));
	return (((i + group) % 2 === 0 ? 1 : -1) * (smallest + 2 * level)) / denominator;
}

/** New epochs for bodies 2 to 9 in both intervals, ordered by body and then date. */
export function selectEpochs(centers: readonly Epoch[], old: readonly (readonly number[])[]): Epoch[] {
	const result: Epoch[] = [];
	for (let id = 2; id <= 9; id++)
		for (let interval = 0; interval < INTERVALS.length; interval++) {
			const group = (id - 2) * INTERVALS.length + interval;
			const remaining = remainingCenters(centers, old, id, interval);
			stratify(remaining.length, group).forEach((index, i) =>
				result.push([id, remaining[index] + offsetOf(i, group)])
			);
		}
	return result;
}

function main() {
	const path = (file: string) => fileURLToPath(new URL('../' + file, import.meta.url));
	const old = JSON.parse(readFileSync(path('tests/fixtures/velocity30.json'), 'utf8')) as number[][];
	const epochs = selectEpochs(readCenters(readFileSync(path('data/windows30.bin'))), old);
	writeFileSync(path('tests/fixtures/epochs35.json'), JSON.stringify(epochs) + '\n');
	for (let id = 2; id <= 9; id++) {
		const counts = INTERVALS.map(
			([start, end]) => epochs.filter(([body, t]) => body === id && t > start && t < end).length
		);
		console.log(`body ${id}: ${counts.join(' + ')}`);
	}
	console.log(`${epochs.length} epochs`);
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) main();
