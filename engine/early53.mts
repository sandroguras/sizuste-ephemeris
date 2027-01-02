// SPDX-License-Identifier: GPL-3.0-only
// Tropical longitudes, lunar nodes and houses for 1600-01-01 to 1800-02-01 (end excluded).
// File "SZLONG53": signature, uint32 track count, uint32 zero, then one directory entry per track
// (uint32 ID, uint32 sample count, float64 first JD TT, float64 step in days), then the int32
// samples of all tracks in the same order. Longitudes are signed, in units of 1e-7 degree.
// All numbers are little endian. IDs: 0 (Sun) to 9 (Pluto), 10 mean node, 11 true node.
import { createGridInterpolator, halfTurn } from './longitude-grid.mjs';
import { createRotationHouses, type RotationHouses } from './rotation.mjs';

/** 1600-01-01, inclusive. */
const firstDate = 2305447.5;
/** 1800-02-01, exclusive. The history28 range starts here. */
const endDate = 2378527.5;
const signature = 'SZLONG53';
const headerSize = 16;
const entrySize = 24;
// Polynomial of degree 13 through the 14 nearest samples.
const points = 14;

type Longitude = { lon: number; speed: number };
interface Track {
	first: number;
	step: number;
	values: Int32Array;
}

function decode(bytes: Uint8Array, name: string, ids: readonly number[]): Map<number, Track> {
	const fail = (reason: string) => RangeError(`Invalid ${name} data: ${reason}`);
	if (!(bytes instanceof Uint8Array)) throw fail('expected a Uint8Array');
	const size = bytes.byteLength;
	if (size < headerSize) throw fail('truncated');
	for (let i = 0; i < signature.length; i++) {
		if (bytes[i] !== signature.charCodeAt(i)) throw fail('wrong signature');
	}
	const view = new DataView(bytes.buffer, bytes.byteOffset, size);
	if (view.getUint32(8, true) !== ids.length || view.getUint32(12, true) !== 0) throw fail('bad header');
	let offset = headerSize + ids.length * entrySize;
	if (size < offset) throw fail('truncated');
	const tracks = new Map<number, Track>();
	for (const [index, id] of ids.entries()) {
		const entry = headerSize + index * entrySize;
		const count = view.getUint32(entry + 4, true);
		const first = view.getFloat64(entry + 8, true);
		const step = view.getFloat64(entry + 16, true);
		if (view.getUint32(entry, true) !== id) throw fail(`expected track ${id}`);
		if (!Number.isFinite(first) || !(step > 0 && step <= 32) || count < points) throw fail(`bad track ${id}`);
		if (count * 4 > size - offset) throw fail('truncated');
		// Every window of samples must be centred on its date.
		const margin = (points / 2) * step;
		if (first > firstDate - margin || first + step * (count - 1) < endDate + margin) {
			throw fail(`incomplete coverage for track ${id}`);
		}
		// A copy keeps the result independent of later changes to the input.
		const values = new Int32Array(count);
		for (let i = 0; i < count; i++) {
			const value = view.getInt32(offset + i * 4, true);
			if (value < -halfTurn || value > halfTurn) throw fail(`longitude out of range in track ${id}`);
			values[i] = value;
		}
		offset += count * 4;
		tracks.set(id, { first, step, values });
	}
	if (offset !== size) throw fail('trailing bytes');
	return tracks;
}

function createReader(bytes: Uint8Array, name: string, ids: readonly number[]) {
	const tracks = decode(bytes, name, ids);
	const interpolate = createGridInterpolator(points);
	return (jdTT: number, id: number): Longitude => {
		const track = tracks.get(id);
		if (!Number.isFinite(jdTT) || jdTT < firstDate || jdTT >= endDate || !track) {
			throw RangeError('Unsupported date or body');
		}
		const position = (jdTT - track.first) / track.step;
		const start = Math.floor(position) - points / 2 + 1;
		return interpolate(track.values, start, position - start, track.step);
	};
}

/**
 * Create a longitude reader for the Sun (0) to Pluto (9) from early-longitude53.bin. It takes a TT
 * Julian date in [2305447.5, 2378527.5) and behaves like the reader from createHistory.
 * Pass it to createSolarWindow with early-windows53.bin to refine planets near the Sun.
 */
export function createEarlyLongitudes(bytes: Uint8Array): (jdTT: number, id: number) => { lon: number; speed: number } {
	return createReader(bytes, 'early longitude', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
}

/** Create a reader for the ascending lunar node from early-nodes53.bin, like createExtendedNodes. */
export function createEarlyNodes(
	bytes: Uint8Array
): (jdTT: number, kind?: 'true' | 'mean') => { lon: number; speed: number } {
	const read = createReader(bytes, 'early nodes', [10, 11]);
	return (jdTT, kind = 'true') => {
		if (kind !== 'true' && kind !== 'mean') throw RangeError('Invalid node kind');
		return read(jdTT, kind === 'mean' ? 10 : 11);
	};
}

/** Create a house calculator from early-rotation53.bin, like createHistoricalHouses. */
export function createEarlyHouses(bytes: Uint8Array): RotationHouses {
	return createRotationHouses(bytes, { signature: 'SZROTA53', firstDate, endDate });
}
