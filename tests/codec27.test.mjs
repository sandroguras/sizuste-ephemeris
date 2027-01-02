import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { brotliCompressSync, crc32 } from 'node:zlib';
import { packMinor, unpackMinor } from '../minor-codec.mjs';

// SHA-256 of the uncompressed Phase 26 tables. These must never change.
const archived = {
	8: 'a680c9d6297ff4121606f319f2a3cd31cd67ccfb8ca045ca7d5e481ccf619a0a',
	9: '8c03cc727500a8e8751aabc4ad10f4c007ccdfcf01f51c3251852a82eab60394',
	11: 'bdd7700cca760d339c49962238f92a4b6b26f2a9ac62ec0d33c83f41847a6a78',
	12: '6640034ee80b95f16499563def964f165bfb9488ca490e37922a1125e2d6f467',
	15: '4a9d52dd36f1371e18e92b3d1e0780bfff0304e2130ed877e1ff7da415e65011',
	19: '3d541d48470e496148684cfe66194412cfc9efdfff4906554589db38b89ae4e2',
	29: 'b5f17ee5093855e500587ac9565d64968e8a1ed18b11341a816b5352cb0d8b9d',
	52: '2f6799e4dca7a124ef3f839928ebb1bfcb7f0ac6ce791e14c0d77d8f6179d972'
};
const fullSize = 36724 * 20;
const invalid = { name: 'RangeError', message: 'Invalid asteroid table' };

function table(rows, value) {
	const bytes = Buffer.alloc(rows * 20);
	for (let i = 0; i < rows; i++) for (let c = 0; c < 5; c++) bytes.writeInt32LE(value(i, c), i * 20 + c * 4);
	return bytes;
}
// Smooth signed angles that cross zero and wrap from +180 to -180 degrees.
const angles = (rows) =>
	table(rows, (i, c) => {
		const x = -170 - i * 0.37 * (c + 1) + 5 * Math.sin(i / 40);
		return Math.round((((((x + 180) % 360) + 360) % 360) - 180) * 1e7);
	});
function frame(payload) {
	const head = Buffer.alloc(8);
	head.write('MN27', 'latin1');
	head.writeUInt32LE(crc32(payload), 4);
	return Buffer.concat([head, payload]);
}

test('Phase 27 codec restores every archived minor26 table exactly', () => {
	for (const [id, sum] of Object.entries(archived)) {
		const file = readFileSync(new URL('../data/minor-' + id + '.bin', import.meta.url));
		// Accept the table before and after the pack is regenerated.
		const raw = file.length === fullSize ? file : unpackMinor(file);
		assert.equal(raw.length, fullSize);
		assert.equal(createHash('sha256').update(raw).digest('hex'), sum, 'minor-' + id);
		let negative = false;
		for (let i = 0; i < raw.length && !negative; i += 20) negative = raw.readInt32LE(i) < 0;
		assert.ok(negative, 'expected negative longitudes');
		const packed = packMinor(raw);
		assert.ok(packed.length < raw.length);
		assert.ok(unpackMinor(packed).equals(raw), 'minor-' + id);
	}
});
test('Phase 27 codec handles signed wraps, int32 limits and short tables', () => {
	const extremes = [-2147483648, 2147483647, -1, 0, 1, -1800000000, 1800000000];
	for (const rows of [1, 2, 3, 4, 5, 6, 1000]) {
		for (const raw of [angles(rows), table(rows, (i, c) => extremes[(i * 3 + c) % 7])]) {
			const before = Buffer.from(raw);
			assert.ok(unpackMinor(packMinor(raw), rows).equals(before));
			assert.ok(raw.equals(before), 'input must not change');
		}
	}
	// Views at odd offsets must not read neighbouring bytes.
	const raw = angles(50);
	const shifted = new Uint8Array(raw.length + 6).fill(255);
	shifted.set(raw, 3);
	const packed = packMinor(shifted.subarray(3, 3 + raw.length));
	const moved = new Uint8Array(packed.length + 6).fill(255);
	moved.set(packed, 3);
	assert.ok(unpackMinor(moved.subarray(3, 3 + packed.length), 50).equals(raw));
});
test('Phase 27 codec rejects corrupt, truncated and oversized data', () => {
	const rows = 200;
	const packed = packMinor(angles(rows));
	for (let i = 0; i < packed.length; i++) {
		const bad = Buffer.from(packed);
		bad[i] ^= 1 << (i % 8);
		assert.throws(() => unpackMinor(bad, rows), invalid, 'flipped byte ' + i);
		assert.throws(() => unpackMinor(packed.subarray(0, i), rows), invalid, 'truncated at ' + i);
	}
	assert.throws(() => unpackMinor(Buffer.concat([packed, Buffer.alloc(1)]), rows), invalid);
	for (const count of [rows - 1, rows + 1, undefined]) assert.throws(() => unpackMinor(packed, count), invalid);

	// A valid checksum must not bypass the stream and length checks.
	const size = rows * 20;
	assert.equal(unpackMinor(frame(brotliCompressSync(Buffer.alloc(size))), rows).length, size);
	for (const length of [0, size - 1, size + 1, 1 << 24])
		assert.throws(() => unpackMinor(frame(brotliCompressSync(Buffer.alloc(length))), rows), invalid);
	assert.throws(() => unpackMinor(frame(packed.subarray(8, -1)), rows), invalid);
	assert.throws(() => unpackMinor(frame(Buffer.from('not brotli')), rows), invalid);

	for (const length of [0, 19, 21]) assert.throws(() => packMinor(Buffer.alloc(length)), invalid);
	for (const count of [0, -1, 1.5, NaN]) assert.throws(() => unpackMinor(packed, count), RangeError);
});
