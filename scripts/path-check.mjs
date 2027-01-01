// SPDX-License-Identifier: GPL-3.0-only
import Swiss from 'swisseph-wasm';
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import tracks from '../tests/fixtures/path25.json' with { type: 'json' };
import { solarPathUT, julianTT } from '../index.mjs';
const w = new Swiss();
await w.initSwissEph();
const rad = Math.PI / 180;
const km = ([lat, lon], p) =>
	12742.0176 *
	Math.asin(
		Math.min(
			1,
			Math.hypot(
				Math.sin(((lat - p.lat) * rad) / 2),
				Math.sqrt(Math.cos(lat * rad) * Math.cos(p.lat * rad)) * Math.sin(((lon - p.lon) * rad) / 2)
			)
		)
	);
const stats = (a) => {
	const b = a.filter(Number.isFinite).sort((x, y) => x - y);
	return {
		n: b.length,
		median: b[Math.ceil(b.length * 0.5) - 1],
		p95: b[Math.ceil(b.length * 0.95) - 1],
		max: b.at(-1)
	};
};
const seed = (t) => t.midnight + t.rows[Math.floor(t.rows.length / 2)][0] / 1440;
const report = {
	credit: "Eclipse Predictions by Fred Espenak, NASA's GSFC",
	node: process.version,
	arch: process.arch,
	comparator: 'swisseph-wasm 0.1.0 Moshier',
	tracks: []
};
const all = [];
for (const track of tracks) {
	const { id, midnight, rows, deltaT } = track;
	const path = solarPathUT(seed(track), 2);
	assert(path, id);
	const replay = solarPathUT(seed(track), 2, { limbs: 'traditional', deltaTSeconds: deltaT });
	assert(replay, id);
	const data = rows.map(([minute, center, north, south, width, duration]) => {
		const t = midnight + minute / 1440;
		const sample = path.samples.find((p) => Math.abs(p.jdUT - t) < 1e-8);
		const swiss = w.sol_eclipse_where(t, 4);
		const swissKm = swiss?.retFlag & 1 ? km(center, { lat: swiss.geopos[1], lon: swiss.geopos[0] }) : null;
		const centerKm = sample ? km(center, sample.center) : null;
		const edge = (p, q) => (p && q ? km(p, q) : null);
		const other = replay.samples.find((p) => Math.abs(p.jdUT - t) < 1e-8);
		const edges = [north, south].map((e) =>
			e && other ? Math.min(edge(e, other.north) ?? Infinity, edge(e, other.south) ?? Infinity) : null
		);
		const r = {
			minute,
			replayCenterKm: edge(center, other?.center),
			replayEdgesKm: edges,
			replayWidthKm: other?.widthKm != null ? Math.abs(width - other.widthKm) : null,
			replayDurationSeconds: other ? Math.abs(duration - other.durationSeconds) : null,
			centerKm,
			swissKm,
			northKm: edge(north, sample?.north),
			southKm: edge(south, sample?.south),
			widthKm: sample?.widthKm != null ? Math.abs(width - sample.widthKm) : null,
			durationSeconds: sample ? Math.abs(sample.durationSeconds - duration) : null,
			missing: ['north', 'south'].filter((k, i) => [north, south][i] && !sample?.[k]),
			extra: ['north', 'south'].filter((k, i) => ![north, south][i] && sample?.[k])
		};
		all.push(r);
		return r;
	});
	report.tracks.push({
		id,
		kind: path.kind,
		deltaT,
		modelTTminusUT: (julianTT(midnight) - midnight) * 86400,
		swissTTminusUT: w.deltat(midnight) * 86400,
		data
	});
}
const paired = all.filter((r) => r.centerKm !== null && r.swissKm !== null);
report.summary = {
	rows: all.length,
	centerMissing: all.filter((r) => r.centerKm === null).length,
	swissMissing: all.filter((r) => r.swissKm === null).length,
	missingEdges: all.flatMap((r) => r.missing).length,
	extraEdges: all.flatMap((r) => r.extra).length,
	pairedCenter: stats(paired.map((r) => r.centerKm)),
	pairedSwiss: stats(paired.map((r) => r.swissKm)),
	...Object.fromEntries(
		['northKm', 'southKm', 'durationSeconds', 'widthKm'].map((k) => [k, stats(all.map((r) => r[k]))])
	)
};
report.replay = {
	centerKm: stats(all.map((r) => r.replayCenterKm)),
	nearestBoundaryKm: stats(all.flatMap((r) => r.replayEdgesKm)),
	widthKm: stats(all.map((r) => r.replayWidthKm)),
	durationSeconds: stats(all.map((r) => r.replayDurationSeconds))
};
const warm = { sizuste: [], swiss: [] };
for (let i = 0; i < 22; i++)
	for (const k of i % 2 ? ['swiss', 'sizuste'] : ['sizuste', 'swiss']) {
		const start = performance.now();
		for (const track of tracks) {
			if (k === 'sizuste') solarPathUT(seed(track), 2);
			else for (const [minute] of track.rows) w.sol_eclipse_where(track.midnight + minute / 1440, 4);
		}
		if (i) warm[k].push(performance.now() - start);
	}
report.warmMs = warm;
console.log(report.summary, stats(warm.sizuste), stats(warm.swiss));
writeFileSync(
	'benchmarks/path25.json',
	JSON.stringify(report, (k, v) => (typeof v === 'number' ? Number(v.toFixed(6)) : v), 2) + '\n'
);
