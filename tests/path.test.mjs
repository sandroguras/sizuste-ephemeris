import test from 'node:test';
import assert from 'node:assert/strict';
import { solarPathUT, solarMapUT, julianTT } from '../index.mjs';
import tracks from './fixtures/path25.json' with { type: 'json' };
import events from './fixtures/eclipses.json' with { type: 'json' };

const seed = 2460409.26;
test('all 454 solar events distinguish a central axis from partial and grazing eclipses', () => {
	let central = 0,
		offAxis = 0,
		hybrids = 0;
	for (const [tt, kind, gamma] of events.solar) {
		const t = tt - (julianTT(tt) - tt);
		const path = solarPathUT(t, 10);
		if (kind === 'partial') {
			assert.equal(path, null);
			continue;
		}
		if (!path) {
			assert(Math.abs(gamma) > 0.99);
			offAxis++;
			continue;
		}
		central++;
		if (path.kind !== kind) {
			assert.equal(kind, 'annular');
			assert.equal(path.kind, 'hybrid');
			hybrids++;
			assert.equal(solarPathUT(t, 10, { limbs: 'traditional' }).kind, kind);
		}
		for (const [i, p] of path.samples.entries()) {
			if (i) assert(p.jdUT > path.samples[i - 1].jdUT);
			assert(Number.isFinite(p.durationSeconds) && p.durationSeconds >= 0);
			assert(p.widthKm === null || (Number.isFinite(p.widthKm) && p.widthKm >= 0));
			for (const pt of [p.center, p.north, p.south])
				if (pt) assert(Math.abs(pt.lat) <= 90 && Math.abs(pt.lon) <= 180);
		}
	}
	assert.deepEqual([central, offAxis, hybrids], [291, 8, 3]);
});
test('NASA clock replay covers 478 epochs and both path edges where published', () => {
	let n = 0,
		edges = 0;
	const distance = ([lat, lon], p) =>
		12742.0176 *
		Math.asin(
			Math.hypot(
				Math.sin(((lat - p.lat) * Math.PI) / 360),
				Math.sqrt(Math.cos((lat * Math.PI) / 180) * Math.cos((p.lat * Math.PI) / 180)) *
					Math.sin(((lon - p.lon) * Math.PI) / 360)
			)
		);
	for (const { midnight, rows, deltaT, id } of tracks) {
		const p = solarPathUT(midnight + rows[Math.floor(rows.length / 2)][0] / 1440, 2, {
			deltaTSeconds: deltaT,
			limbs: 'traditional'
		});
		assert.equal(p.kind, { T: 'total', A: 'annular', H: 'hybrid' }[id.at(-1)]);
		for (const [minute, center, north, south, width, duration] of rows) {
			const s = p.samples.find((x) => Math.abs(x.jdUT - midnight - minute / 1440) < 1e-8);
			assert(s, id);
			n++;
			assert(distance(center, s.center) < 29);
			assert(Math.abs(s.durationSeconds - duration) < 0.54);
			if (north && south) assert(s.widthKm !== null && Math.abs(s.widthKm - width) < 2.8);
			const actual = [s.north, s.south].filter(Boolean);
			const expected = [north, south].filter(Boolean);
			assert.equal(actual.length, expected.length);
			// Hybrid catalog labels can reverse. Require two distinct matches.
			if (expected.length === 2 && distance(expected[0], actual[1]) < distance(expected[0], actual[0]))
				actual.reverse();
			expected.forEach((pt, i) => {
				assert(distance(pt, actual[i]) < 17);
				edges++;
			});
		}
	}
	assert.deepEqual([n, edges], [478, 950]);
});
test('site maps clip at sunset, preserve misses and flag grazing contacts', () => {
	const path = solarPathUT(seed);
	const [total, partial, hidden, setting, edge, miss] = solarMapUT(seed, [
		{ lat: 32.78, lon: -96.8 },
		{ lat: 40.71, lon: -74.01 },
		{ lat: 0, lon: 115 },
		{ lat: 48, lon: -10 },
		path.greatest.north,
		{ lat: -70, lon: 0 }
	]);
	assert.equal(total.maximumVisible.obscuration, 1);
	assert(total.visibleCentralSeconds > 230 && total.visibleCentralSeconds < 240);
	assert.equal(partial.centralSeconds, 0);
	assert(partial.peak.obscuration > 0.89 && partial.peak.obscuration < 0.91);
	assert.equal(hidden.maximumVisible, null);
	assert.equal(hidden.visibleSeconds, 0);
	assert(setting.visibleSeconds > 0 && setting.visibleSeconds < setting.durationSeconds);
	assert.equal(edge.grazing, true);
	assert.equal(miss, null);
	assert.equal(solarPathUT(seed + 14), null);
	for (const step of [0, 61, NaN]) assert.throws(() => solarPathUT(seed, step), RangeError);
	assert.throws(() => solarPathUT(seed, 2, { deltaTSeconds: Infinity }), RangeError);
});
