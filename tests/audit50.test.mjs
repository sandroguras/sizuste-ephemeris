// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { audit, inspect, live, loadRows, residuals, validate, verify } from '../scripts/check49.mts';
import {
	assertChanged,
	earlierEpochs,
	freshRows,
	goals,
	loadAudit,
	neptuneLimit,
	regressions,
	versions
} from '../scripts/check50.mts';

const rows = freshRows(),
	prior = earlierEpochs(),
	baseline = loadAudit('baseline');
const outer = [5, 6, 7, 8, 9],
	metrics = ['position', 'velocity', 'minimum', 'maximum'];
const find = (a, name) => a.planets.find((p) => p.name === name);

test('the 96 dates are stratified and absent from every earlier fixture', () => {
	validate(rows, prior);
	for (const { tt } of loadRows()) assert.ok(prior.has(tt), 'Phase 49 dates count as used');
	const width = 73414 / 96,
		slack = 1e-7;
	for (const [k, { tt }] of rows.entries()) {
		const low = 2415020.5 + k * width;
		assert.ok(tt >= low - slack && tt < low + width + slack, 'stratum ' + k);
	}
});

test('the frozen baseline is complete', () => inspect(baseline, rows, versions.baseline));

test('targets reject ties, misses and the unchanged baseline', () => {
	const better = structuredClone(baseline);
	for (const [name, metric] of [
		['Saturn', 'position'],
		['Pluto', 'minimum'],
		['Pluto', 'maximum']
	])
		for (const stat of ['median', 'p95', 'max']) find(better, name)[metric][stat] *= 0.5;
	for (const metric of ['minimum', 'maximum']) find(better, 'Neptune')[metric].max = neptuneLimit - 1;
	const missed = (a) =>
		goals(baseline, a)
			.filter((g) => !g.pass)
			.map((g) => g.goal);
	assert.equal(goals(baseline, better).length, 11);
	assert.deepEqual(missed(better), []);
	for (const [name, metric, stat, value] of [
		['Saturn', 'position', 'p95', find(baseline, 'Saturn').position.p95],
		['Pluto', 'maximum', 'max', Infinity],
		['Pluto', 'minimum', 'median', NaN],
		['Neptune', 'maximum', 'max', neptuneLimit]
	]) {
		const copy = structuredClone(better);
		find(copy, name)[metric][stat] = value;
		assert.deepEqual(missed(copy), [`${name} ${metric} ${stat}`]);
	}
	assert.throws(() => assertChanged(baseline, { ...baseline, version: versions.current }), /0\.49\.0 results/);

	const worse = structuredClone(baseline);
	find(worse, 'Uranus').velocity.p95 += 1;
	assert.deepEqual(
		regressions(baseline, worse).map((r) => r.statistic),
		['Uranus velocity p95']
	);
});

test('the historical 0.50.0 audit is intact and rejects altered values', () => {
	// CI recomputes this file with the 0.50.0 release. Later runtimes are measured by later audits.
	const text = readFileSync(new URL('../benchmarks/audit50.json', import.meta.url)),
		saved = loadAudit('current');
	assert.equal(createHash('sha256').update(text).digest('hex'), '1855f9690b62a30ba75ef00fd32d6f90869866bc768e36d58c5ee5a3552fe6ab');
	inspect(saved, rows, versions.current);
	for (const damage of [
		(a) => (a.version = versions.baseline),
		(a) => a.planets.pop(),
		(a) => (a.planets[0].position.median += 0.1),
		(a) => (a.planets[2].minimum.p95 = null)
	]) {
		const copy = structuredClone(saved);
		damage(copy);
		assert.throws(() => verify(copy, saved), assert.AssertionError);
	}
});

test('the current runtime differs from the baseline and its worst dates are reported correctly', () => {
	const current = audit(rows, live, 'checkout');
	assertChanged(baseline, current);
	for (const [i, planet] of current.planets.entries())
		for (const metric of metrics) {
			const row = rows.find((r) => r.tt === planet[metric].worstTT);
			assert.equal(residuals(row, outer[i])[metric], planet[metric].max, planet.name + ' ' + metric);
		}
});

// One test per target, so that a miss is reported by name.
for (const { goal } of goals(baseline, baseline))
	test('target: ' + goal, () => {
		const { actual, limit, pass } = goals(baseline, audit(rows, live, 'checkout')).find((g) => g.goal === goal);
		assert.ok(pass, `${goal}: ${actual} is not below ${limit}`);
	});
