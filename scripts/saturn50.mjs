// SPDX-License-Identifier: GPL-3.0-only
// Refit the Phase 50 Saturn center, as an offset from the Saturn system barycenter.
// The only measurements are the JPL Horizons training grids .cache/lab/center50-6-0.bin to
// center50-6-11.bin from grid50.mjs. No comparison fixture is read. The frequencies and the
// starting amplitudes are in saturn50-seed.mjs, which also gives their origin.
//   node scripts/grid50.mjs 6       fetches the grids, if missing
//   node scripts/saturn50.mjs       writes .cache/lab/union50-6.json
import { readFileSync, writeFileSync } from 'node:fs';
import { seed } from './saturn50-seed.mjs';

const lab = new URL('../.cache/lab/', import.meta.url),
	origin = 2415003.5,
	days = 73440,
	parts = 12,
	dayKm = 86400,
	angle = ((84381.448 / 3600) * Math.PI) / 180,
	cosE = Math.cos(angle),
	sinE = Math.sin(angle);
const rotate = (x, y, z) => [x, cosE * y + sinE * z, cosE * z - sinE * y];

/** Two-hour offsets in the J2000 ecliptic, km and km/day. Parts share an endpoint, which is dropped. */
function offsets() {
	const n = days * 12,
		t = new Float64Array(n),
		y = Array.from({ length: 6 }, () => new Float64Array(n));
	let at = 0;
	for (let part = 0; part < parts; part++) {
		const b = readFileSync(new URL(`center50-6-${part}.bin`, lab));
		const g = new Float64Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
		if (g.length !== (n / parts + 1) * 7) throw Error('Incomplete grid ' + part);
		for (let i = 0; i < g.length - 7; i += 7, at++) {
			if (!(Math.abs(g[i] - origin - at / 12) <= 2e-8)) throw Error('Invalid grid ' + part);
			t[at] = g[i] - 2451545;
			rotate(g[i + 1], g[i + 2], g[i + 3]).forEach((v, a) => (y[a][at] = v));
			rotate(g[i + 4], g[i + 5], g[i + 6]).forEach((v, a) => (y[a + 3][at] = v * dayKm));
		}
	}
	return { t, y };
}

/** Deterministic spread of about 40,000 grid rows, one in each run of 22. */
function spread(n) {
	const rows = [];
	let state = 50;
	for (let i = 0; i + 22 <= n; i += 22) {
		state = (Math.imul(state, 1103515245) + 12345) >>> 0;
		rows.push(i + ((state >>> 16) % 22));
	}
	return rows;
}

/** Solve a symmetric positive system with diagonal scaling, for several right sides. */
function solve(G, sides, m, ridge) {
	const L = new Float64Array(m * m),
		D = Float64Array.from({ length: m }, (_, i) => 1 / Math.sqrt(G[i * m + i]));
	for (let i = 0; i < m; i++)
		for (let j = 0; j <= i; j++) {
			let s = G[i * m + j] * D[i] * D[j] + (i === j ? ridge : 0);
			for (let k = 0; k < j; k++) s -= L[i * m + k] * L[j * m + k];
			if (i !== j) L[i * m + j] = s / L[j * m + j];
			else if (s > 0) L[i * m + i] = Math.sqrt(s);
			else throw Error('Singular system');
		}
	return sides.map((side) => {
		const x = new Float64Array(m);
		for (let i = 0; i < m; i++) {
			let s = side[i] * D[i];
			for (let k = 0; k < i; k++) s -= L[i * m + k] * x[k];
			x[i] = s / L[i * m + i];
		}
		for (let i = m - 1; i >= 0; i--) {
			let s = x[i];
			for (let k = i + 1; k < m; k++) s -= L[k * m + i] * x[k];
			x[i] = s / L[i * m + i];
		}
		return x.map((v, i) => v * D[i]);
	});
}

/** Grid minus model, for every row. */
function residual({ t, y }, { mean, terms }) {
	const r = y.map((v, a) => (a < 3 ? v.map((x) => x - mean[a]) : v.slice()));
	for (const [w, ...A] of terms)
		for (let i = 0; i < t.length; i++) {
			const c = Math.cos(w * t[i]),
				s = Math.sin(w * t[i]);
			for (let d = 0; d < 3; d++) {
				r[d][i] -= A[d] * c + A[d + 3] * s;
				r[d + 3][i] -= w * (A[d + 3] * c - A[d] * s);
			}
		}
	return r;
}

/**
 * Correct the mean and every amplitude by joint least squares at fixed frequencies, a day of
 * velocity weighted like a displacement. The lines near Titan's rate are almost degenerate, so a
 * small ridge keeps them near the starting amplitudes. The second pass removes rounding error.
 */
export function fit(data, start) {
	const { t } = data,
		rows = spread(t.length),
		center = structuredClone(start),
		{ mean, terms } = center,
		m = 1 + 2 * terms.length;
	for (let pass = 0; pass < 2; pass++) {
		const r = residual(data, center),
			G = new Float64Array(m * m),
			sides = [0, 1, 2].map(() => new Float64Array(m)),
			a = new Float64Array(m),
			b = new Float64Array(m);
		a[0] = 1;
		for (const i of rows) {
			terms.forEach(([w], k) => {
				const c = Math.cos(w * t[i]),
					s = Math.sin(w * t[i]);
				a[2 * k + 1] = c;
				a[2 * k + 2] = s;
				b[2 * k + 1] = -w * s;
				b[2 * k + 2] = w * c;
			});
			for (let p = 0; p < m; p++) for (let q = 0; q <= p; q++) G[p * m + q] += a[p] * a[q] + b[p] * b[q];
			for (let d = 0; d < 3; d++) for (let q = 0; q < m; q++) sides[d][q] += a[q] * r[d][i] + b[q] * r[d + 3][i];
		}
		solve(G, sides, m, 1e-12).forEach((x, d) => {
			mean[d] += x[0];
			terms.forEach((term, k) => {
				term[1 + d] += x[2 * k + 1];
				term[4 + d] += x[2 * k + 2];
			});
		});
	}
	// Amplitudes to 0.1 mm.
	const round = (x) => Number(x.toFixed(7));
	return { mean: mean.map(round), terms: terms.map(([w, ...A]) => [Number(w.toFixed(13)), ...A.map(round)]) };
}

/** Median, 95th percentile and maximum over the whole grid, in m and mm/s. */
export function summary(data, center) {
	const r = residual(data, center);
	return [0, 3].map((o) => {
		const e = Float64Array.from(r[o], (_, i) => Math.hypot(r[o][i], r[o + 1][i], r[o + 2][i])).sort(),
			scale = o ? 1e6 / dayKm : 1000;
		return [0.5, 0.95, 1].map((q) => scale * e[Math.min(e.length - 1, Math.floor(q * e.length))]);
	});
}

export { offsets, seed };

if (import.meta.main) {
	const data = offsets(),
		center = fit(data, seed),
		[position, velocity] = summary(data, center).map((v) => v.map((x) => x.toFixed(4)).join(' '));
	writeFileSync(new URL('union50-6.json', lab), JSON.stringify(center));
	console.log(`Saturn center, ${center.terms.length} terms | m ${position} | mm/s ${velocity}`);
}
