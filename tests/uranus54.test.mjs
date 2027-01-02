// SPDX-License-Identifier: GPL-3.0-only
// The Phase 54 Uranus center. Limits are about 1.3 to 2 times the errors measured after the model
// was frozen, so they catch a regression and are not accuracy targets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { orbitalDistancesTT, planetCenteredTT } from '../index.mjs';
import { makeHeliocentric } from '../scripts/ephemeris-lab/longitude.mjs';

const json = (path) => JSON.parse(readFileSync(new URL('../' + path, import.meta.url), 'utf8'));
const natal = json('data/natal.json'),
	meta = json('data/orbits.json'),
	center = meta.centers[7],
	waveforms = [center.block, ...(center.blocks ?? [])];
const first = 2415020.5,
	end = 2488434.5,
	km = 149597870.7,
	mmps = (km * 1e6) / 86400;
const norm = (v) => Math.hypot(...v);
function below(actual, limit, label) {
	assert.ok(actual < limit, `${label}: ${actual} is not below ${limit}`);
}

test('the Uranus center has 150 lines and three waveforms', () => {
	assert.equal(center.terms.length, 150);
	assert.equal(waveforms.length, 3);
	for (const { rate, coeff } of waveforms) {
		assert.ok(Number.isFinite(rate) && coeff.every(Number.isFinite));
		assert.equal(coeff.length, 96);
	}
	// Close lines may not grow into large canceling amplitudes.
	below(Math.max(...center.terms.flatMap((r) => r.slice(1).map(Math.abs))), 200, 'largest amplitude km');
});

for (const name of ['orbits49.json', 'orbits50.json'])
	test('Uranus stays close to JPL on ' + name, () => {
		for (const { tt, states, pairs } of json('tests/fixtures/' + name)) {
			const own = states.find((r) => r[0] === 7),
				pair = pairs.find(([a, b]) => Math.min(a, b) === 7 && Math.max(a, b) === 14),
				s = planetCenteredTT(tt, 7, 0),
				r = orbitalDistancesTT(tt, 7, 14, { mass: 'horizons' });
			below(1000 * km * norm(s.position.map((x, i) => x - own[i + 1])), 6, tt + ' position m');
			below(mmps * norm(s.velocity.map((x, i) => x - own[i + 4])), 0.1, tt + ' velocity mm/s');
			below(km * Math.abs(r.minimum - pair[2]), 45, tt + ' minimum km');
			below(km * Math.abs(r.maximum - pair[3]), 45, tt + ' maximum km');
		}
	});

/** The waveforms written out with plain cosines: km and km/day at one end of a four-day block. */
function edge(block, x) {
	const start = -36538.5 + 4 * block,
		out = [0, 0, 0, 0, 0, 0];
	for (const { rate, coeff } of waveforms)
		for (let axis = 0; axis < 3; axis++)
			for (let k = 0; k < 16; k++) {
				const a = Math.cos(start * rate) * coeff[16 * axis + k] + Math.sin(start * rate) * coeff[48 + 16 * axis + k];
				out[axis] += a * x ** k;
				out[axis + 3] += (a * k * k * x ** (k + 1)) / 2;
			}
	return out;
}

test('the waveforms join in position and velocity at every block boundary', () => {
	for (let i = 0; i < 18360; i++) {
		const a = edge(i, 1),
			b = edge(i + 1, -1),
			d = a.map((v, k) => v - b[k]);
		below(norm(d.slice(0, 3)) * 1e6, 0.1, `block ${i} mm`);
		below((norm(d.slice(3)) * 1e6) / 86400, 1e-4, `block ${i} mm/s`);
	}
});

// With an all-zero track table, the orbit function returns the center alone.
const engine = (model) => {
	const { fixed } = makeHeliocentric(natal, { ...meta, centers: { 7: model } }, new Uint8Array(meta.nutationOffset + 73431 * 4));
	return (tt) => {
		const { position, velocity } = fixed(tt, 7);
		return [...position, ...velocity].map((v) => v * km);
	};
};

test('the engine adds every waveform, and position and velocity belong together', () => {
	const none = { mean: [0, 0, 0], terms: [] },
		all = engine({ ...none, block: center.block, blocks: center.blocks }),
		each = waveforms.map((block) => engine({ ...none, block })),
		h = 1 / 64;
	for (let i = 0; i < 4000; i++) {
		// At least 0.1 days inside a block. Acceleration may jump at a boundary, which spoils the differences.
		const raw = first + 1 + ((i * 7919.123) % (end - first - 8)) - 2415006.5,
			t = 2415006.5 + 4 * Math.floor(raw / 4) + 0.1 + (3.8 * (raw % 4)) / 4,
			s = all(t),
			sum = each.map((f) => f(t)).reduce((a, b) => a.map((v, k) => v + b[k]));
		below(Math.max(...s.map((v, k) => Math.abs(v - sum[k]))), 1e-9, t + ' sum km');
		assert.ok(each.every((f) => norm(f(t)) > 0));
		const [a, b, x, y] = [-2, -1, 1, 2].map((k) => all(t + k * h));
		const error = s.slice(3).map((v, k) => (a[k] - 8 * b[k] + 8 * x[k] - y[k]) / (12 * h) - v);
		below((norm(error) * 1e6) / 86400, 0.01, t + ' derivative mm/s');
	}
});
