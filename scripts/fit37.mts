// SPDX-License-Identifier: GPL-3.0-only
// Fit a frame offset from the existing Horizons grid, then locate changes
// in the Horizons bending convention around geometric ingress and egress.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { request } from './horizons30.mts';

const bytes = readFileSync('data/limb36.bin');
const samples = readFileSync('data/windows30.bin');
assert.equal(bytes.toString('ascii', 0, 8), 'SZLIMB36');
assert.equal(samples.toString('ascii', 0, 8), 'SZWIND30');
const lookup = new Map<string, number>();
for (let i = 8; i < samples.length; i += 208)
	lookup.set(samples.readUInt32LE(i) + '/' + samples.readDoubleLE(i + 4), i);
const gap = (x: number, y: number) => (((x - y + 540) % 360) - 180) * 3600;

function decode(i: number) {
	const id = bytes.readUInt32LE(i),
		t = bytes.readDoubleLE(i + 4);
	let j = i + 12;
	const series = [21, 11, 11].map((n) =>
		Array.from({ length: n }, (_, k) => {
			const v = k < 3 ? bytes.readDoubleLE(j) : bytes.readFloatLE(j);
			j += k < 3 ? 8 : 4;
			return v;
		})
	);
	const at = (x: number) => series.map((v) => v.reduce((sum, k, l) => sum + k * Math.cos(l * Math.acos(x / 2)), 0));
	const start = lookup.get(id + '/' + t);
	assert(start !== undefined);
	let xx = 0,
		xy = 0,
		sx = 0,
		sy = 0,
		n = 0;
	for (let k = -7; k <= 7; k++) {
		const x = k / 4,
			[a, b, c] = at(x);
		if (c < 1.05) continue;
		const y = gap(samples.readInt32LE(start + 12 + (24 + k) * 4) / 1e7, a + b / c);
		xx += x * x;
		xy += x * y;
		sx += x;
		sy += y;
		n++;
	}
	assert(n >= 2);
	const slope = (n * xy - sx * sy) / (n * xx - sx * sx),
		bias = (sy - slope * sx) / n;
	// Minimum of squared separation in a single conjunction window.
	let lo = -1.5,
		hi = 1.5;
	for (let k = 0; k < 45; k++) {
		const l = (2 * lo + hi) / 3,
			r = (lo + 2 * hi) / 3;
		if (at(l)[2] > at(r)[2]) lo = l;
		else hi = r;
	}
	const mid = (lo + hi) / 2;
	const edges: number[] = [];
	if (at(mid)[2] < 1) {
		for (const sign of [-1, 1]) {
			let inner = mid,
				outer = sign * 1.5;
			assert(at(outer)[2] > 1);
			for (let k = 0; k < 42; k++) {
				const x = (inner + outer) / 2;
				if (at(x)[2] < 1) inner = x;
				else outer = x;
			}
			edges.push((inner + outer) / 2);
		}
	}
	return { id, t, at, slope, bias, edges };
}
const models = Array.from({ length: (bytes.length - 8) / 276 }, (_, i) => decode(8 + i * 276));
const file = 'tests/fixtures/calibration37.json';
type Sample = [number, number, number];
const archive: Sample[] = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
const saved = new Map(archive.map(([id, t, l]) => [id + '/' + t, l]));
const training: Sample[] = [];
for (let id = 2; id <= 9; id++) {
	const events = models
		.filter((m) => m.id === id)
		.flatMap((m) =>
			m.edges.map((x, k) => {
				const rate = Math.abs(m.at(x + 0.0001)[2] - m.at(x - 0.0001)[2]) / 0.0002;
				return { m, k, x, span: Math.min(0.02, 0.006 / rate) };
			})
		)
		.filter(({ m, x }) => Math.abs(m.at(x)[1]) * 3600 > 0.005);
	if (!events.length) continue;
	for (const steps of [16, 8]) {
		const dates = events.flatMap((e) =>
			Array.from({ length: 2 * steps + 1 }, (_, i) => e.m.t + e.x + (e.span * (i - steps)) / steps)
		);
		const missing = dates.filter((t) => !saved.has(id + '/' + t));
		for (let i = 0; i < missing.length; i += 4000) {
			const batch = missing.slice(i, i + 4000);
			(await request(id, batch)).forEach(([, l], j) => saved.set(id + '/' + batch[j], l));
		}
		let index = 0;
		for (const e of events) {
			const { m, k } = e;
			let cut = -1;
			for (let i = 0; i <= 2 * steps; i++) {
				const t = dates[index++],
					x = t - m.t,
					l = saved.get(id + '/' + t);
				assert(l !== undefined);
				training.push([id, t, l]);
				const [a, b, c] = m.at(x);
				const y = gap(l, a) - m.bias - x * m.slope;
				const bent = Math.abs(y - (b / c) * 3600) < Math.abs(y);
				if (bent === (k === 0)) cut = i;
			}
			assert(cut >= 0 && cut < 2 * steps, 'unbracketed ' + id + ' ' + m.t + ' ' + k + ' ' + cut);
			e.x += (e.span * (cut + 0.5 - steps)) / steps;
			e.span /= steps;
			m.edges[k] = e.x;
		}
		console.log('calibrated', id, events.length, steps);
	}
}
const pack = Buffer.alloc(8 + models.length * 16);
pack.write('SZEDGE37');
models.forEach(({ bias, slope, edges }, i) => {
	const o = 8 + i * 16;
	pack.writeInt32LE(Math.round(bias * 1e6), o);
	pack.writeInt32LE(Math.round(slope * 1e6), o + 4);
	pack.writeFloatLE(edges[0] ?? 0, o + 8);
	pack.writeFloatLE(edges[1] ?? 0, o + 12);
});
writeFileSync('data/edge37.bin', pack);
writeFileSync(file, JSON.stringify(training) + '\n');
