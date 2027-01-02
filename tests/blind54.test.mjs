// SPDX-License-Identifier: GPL-3.0-only
// The Phase 54 blind dates, opened once for the frozen 0.54.0 model. They are no longer blind and
// guard against regressions. Needs no development dependency.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as live from '../index.mjs';
import { priorEpochs, validate } from '../scripts/check49.mts';
import { centers, engine, loadProtocol, loadReport, lost, sealed } from '../scripts/blind54.mjs';
import { differences, losses, refitted, regressions, score, summarize } from '../scripts/score54.mjs';

const rows = sealed('fixture'),
	report = loadReport(),
	protocol = loadProtocol(),
	now = summarize(score(engine(live), centers(rows)));

test('the sealed fixture is complete and shares no date with an earlier one', () => {
	validate(rows, priorEpochs(54), 251);
	assert.equal(report.fixture.sha256, protocol.seal.fixture.sha256);
	const bary = sealed('barycenters');
	assert.deepEqual(bary.map((r) => r.tt), rows.map((r) => r.tt));
});

test('the dates match the commitment, one in each time stratum', () => {
	const { commitment, epochsTDB, originals } = protocol,
		{ startTDB: start, endTDB: end, count } = commitment;
	const text = epochsTDB.map((t) => t.toFixed(9) + '\n').join('');
	assert.equal(createHash('sha256').update(text).digest('hex'), commitment.epochsSha256);
	assert.equal(protocol.seal.commitmentSha256, originals['commitment.json']);
	epochsTDB.forEach((t, k) => {
		assert.equal(Math.floor(((t - start) * count) / (end - start)), k);
		// TDB and TT differ by less than 2 ms.
		assert.ok(Math.abs(t - rows[k].tt) < 0.002 / 86400 + 1e-9);
	});
});

test('the model was frozen before the set was opened, and the set was opened once', () => {
	const { commitment, seal, freeze, opened } = protocol;
	assert.equal(opened.length, 1);
	const times = [commitment.committedAt, seal.sealedAt, freeze.frozenAt, opened[0].openedAt].map(Date.parse);
	assert.ok(times.every((t, i) => Number.isFinite(t) && (!i || t > times[i - 1])));
	for (const sha of [opened[0].candidate, report.runtimes.candidate.sha256]) assert.equal(sha, freeze.sha256);
});

test('the current runtime reproduces the blind result', () => {
	assert.deepEqual(differences(report.centers.candidate, now), []);
});

test('no statistic is worse than in 0.50.0 or 0.53.0, and Jupiter and Uranus improve in all of them', () => {
	for (const version of ['v0.50.0', 'v0.53.0']) assert.deepEqual(regressions(report.centers[version], now), []);
	// The check must notice an unchanged refitted planet and a worse one.
	const old = report.centers['v0.53.0'];
	assert.equal(regressions(old, old).length, 24);
	const worse = structuredClone(now);
	worse.Saturn.maximum.p95 += 0.01;
	assert.equal(regressions(old, worse).length, 1);
});

test('the saved report keeps every loss on single dates', () => {
	const of = (name) => report.losses['candidate vs ' + name];
	const total = (l) => l.dates.reduce((n, d) => n + d.of, 0);
	assert.deepEqual([lost(of('v0.53.0')), lost(of('v0.53.0'), refitted), total(of('v0.53.0'))], [382, 294, 8534]);
	assert.equal(lost(of('v0.49.0')), 1821);
	assert.equal(lost(of('Swiss centers, satellite files')), 31);
	assert.equal(lost(of('Swiss barycenters, no satellite files')), 5);
	assert.equal(lost(of('Swiss native distances, barycenters')), 0);
	// Against 0.49.0, ten statistics of the inner planets are worse, by rounding only.
	const { statistics } = of('v0.49.0');
	assert.equal(statistics.length, 10);
	assert.ok(statistics.every((s) => s.rounding && ['Mercury', 'Venus', 'Earth', 'Mars'].includes(s.name)));
});

test('a loss is counted once per date, and a tie is none', () => {
	const sample = (...errors) => ({ Mars: { position: errors.map((error, tt) => ({ tt, error })) } });
	const { statistics, dates } = losses(sample(1, 2, 5), sample(1, 3, 4));
	assert.equal(dates[0].lost, 1);
	assert.deepEqual(dates[0].worst, { tt: 2, ours: 5, theirs: 4 });
	assert.deepEqual(statistics.map((s) => s.stat), ['p95', 'max']);
});

test('the published records hold no local path', () => {
	for (const name of ['blind54', 'protocol54'])
		assert.doesNotMatch(
			readFileSync(new URL(`../benchmarks/${name}.json`, import.meta.url), 'utf8'),
			/\/(Users|home|private|tmp)\/|[A-Z]:\\/
		);
});
