// SPDX-License-Identifier: GPL-3.0-only
// Lossless storage for the optional minor26 tables.
// File: 4-byte magic, CRC-32 of the payload (little endian), Brotli payload.
// Payload: for each channel, four byte planes of zigzagged fourth differences modulo 2^32.
import { brotliCompressSync, brotliDecompressSync, constants, crc32 } from 'node:zlib';

const magic = 0x3732_4e4d; // "MN27" in little-endian order.
const header = 8;
const channels = 5;
const stride = channels * 4;
const order = 4;
const tableRows = 36724;

/** Compress a table of little-endian int32 rows with five channels each. */
export function packMinor(bytes: Uint8Array): Buffer {
	const rows = bytes.byteLength / stride;
	if (!Number.isInteger(rows) || rows < 1) throw RangeError('Invalid asteroid table');
	const input = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const planes = new Uint8Array(bytes.byteLength);
	// Int32Array stores reduce every difference modulo 2^32.
	const values = new Int32Array(rows);
	for (let c = 0; c < channels; c++) {
		for (let i = 0; i < rows; i++) values[i] = input.getInt32(i * stride + c * 4, true);
		for (let pass = 0; pass < order; pass++) for (let i = rows - 1; i > 0; i--) values[i] -= values[i - 1];
		const start = c * 4 * rows;
		for (let i = 0; i < rows; i++) {
			// Zigzag coding keeps the high planes zero for small negative differences.
			const z = (values[i] << 1) ^ (values[i] >> 31);
			for (let p = 0; p < 4; p++) planes[start + p * rows + i] = z >>> (8 * p);
		}
	}
	const payload = brotliCompressSync(planes, {
		params: {
			[constants.BROTLI_PARAM_QUALITY]: 6,
			[constants.BROTLI_PARAM_SIZE_HINT]: planes.length
		}
	});
	const packed = Buffer.alloc(header + payload.length);
	packed.writeUInt32LE(magic, 0);
	packed.writeUInt32LE(crc32(payload), 4);
	packed.set(payload, header);
	return packed;
}

/** Restore the exact bytes given to packMinor. Throws RangeError unless they hold `rows` rows. */
export function unpackMinor(packed: Uint8Array, rows = tableRows): Buffer {
	if (!Number.isSafeInteger(rows) || rows < 1) throw RangeError('Invalid asteroid row count');
	const size = rows * stride;
	const invalid = (cause?: unknown) => new RangeError('Invalid asteroid table', { cause });
	if (packed.byteLength <= header) throw invalid();
	const head = new DataView(packed.buffer, packed.byteOffset, header);
	const payload = packed.subarray(header);
	if (head.getUint32(0, true) !== magic || head.getUint32(4, true) !== crc32(payload)) throw invalid();
	let planes: Uint8Array;
	try {
		planes = brotliDecompressSync(payload, { maxOutputLength: size });
	} catch (error) {
		throw invalid(error);
	}
	if (planes.length !== size) throw invalid();

	const bytes = Buffer.alloc(size);
	const values = new Int32Array(rows);
	for (let c = 0; c < channels; c++) {
		const start = c * 4 * rows;
		for (let i = 0; i < rows; i++) {
			const at = start + i;
			const z =
				planes[at] | (planes[at + rows] << 8) | (planes[at + 2 * rows] << 16) | (planes[at + 3 * rows] << 24);
			values[i] = (z >>> 1) ^ -(z & 1);
		}
		for (let pass = 0; pass < order; pass++) for (let i = 1; i < rows; i++) values[i] += values[i - 1];
		for (let i = 0; i < rows; i++) bytes.writeInt32LE(values[i], i * stride + c * 4);
	}
	return bytes;
}
