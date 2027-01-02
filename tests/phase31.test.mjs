// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { extendedChartUT, extendedChartWithAspectsUT, extendedNodeTT, extendedAspects } from '../index.mjs';
test('off-grid positions and speeds agree with the DE440 node convention', () => {
	const rows = JSON.parse(readFileSync('tests/fixtures/nodes31.json', 'utf8'));
	assert.equal(rows.length, 1018);
	for (const row of rows)
		for (const [i, kind] of [
			[1, 'true'],
			[2, 'mean']
		]) {
			const node = extendedNodeTT(row[0], kind);
			assert.ok(Math.abs(node.lon - row[i]) * 3600 < 0.0003);
			assert.ok(Math.abs(node.speed - row[i + 2]) * 3600 < 0.001);
		}
});
for (const t of [2400000, 2500000])
	test('extended chart at ' + t, () => {
		const args = [t, 100, 40, 20];
		const original = extendedChartUT(...args);
		assert.equal(original.bodies.length, 15);
		assert.deepEqual(extendedChartWithAspectsUT(...args, { node: false }).bodies, original.bodies);
		for (const node of ['true', 'mean']) {
			const chart = extendedChartWithAspectsUT(...args, { node });
			const [n, s] = chart.bodies.slice(15);
			assert.equal(chart.bodies.length, 17);
			assert.equal(n.lon, extendedNodeTT(chart.jdTT, node).lon);
			assert.equal(s.lon, (n.lon + 180) % 360);
			assert.equal(n.speed, s.speed);
			assert.ok(n.house && s.house);
			assert.ok(chart.aspects.length);
			assert.ok(!chart.aspects.some((x) => x.a === 'north-node' && x.b === 'south-node'));
			assert.deepEqual(chart.aspects, extendedAspects(chart.bodies));
			const extra = extendedChartWithAspectsUT(...args, { node, aspects: { minor: true } });
			assert.ok(extra.aspects.length > chart.aspects.length);
		}
	});
