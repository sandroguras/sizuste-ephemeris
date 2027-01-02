// SPDX-License-Identifier: GPL-3.0-only
// Refit the Uranus center for 0.50.0, as an offset from the Uranus system barycenter.
// The only measurements are the two-hour JPL Horizons training grids center50-7-0.bin to
// center50-7-11.bin from grid50.mjs. No comparison fixture is read. The v0.49.0 center in
// uranus50-seed.mjs supplies the starting lines and the rate of the four-day waveform.
//   node scripts/grid50.mjs 7                    fetches the grids, if missing
//   node scripts/uranus50.mjs [grid directory]   writes .cache/lab/fit50-7.json
//   node scripts/uranus50.mjs --pack             puts that center in data/orbits.json, nothing else
//   node scripts/uranus50.mjs [directory] --trial  compares sizes on held-out grid blocks
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { seed } from './uranus50-seed.mjs';

const origin = 2415003.5,
	days = 73440,
	parts = 12,
	dayKm = 86400,
	blockStart = -36538.5,
	degree = 16,
	angle = ((84381.448 / 3600) * Math.PI) / 180,
	cosE = Math.cos(angle),
	sinE = Math.sin(angle);
const rotate = (x, y, z) => [x, cosE * y + sinE * z, cosE * z - sinE * y];

/** Two-hour offsets in the J2000 ecliptic, km and km/day. Parts share an endpoint, which is dropped. */
export function offsets(directory) {
	const n = days * 12,
		t = new Float64Array(n),
		y = Array.from({ length: 6 }, () => new Float64Array(n));
	let at = 0;
	for (let part = 0; part < parts; part++) {
		const b = readFileSync(resolve(directory, `center50-7-${part}.bin`));
		const g = new Float64Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
		if (g.length !== (n / parts + 1) * 7) throw Error('Incomplete grid ' + part);
		for (let i = 0; i < g.length - 7; i += 7, at++) {
			if (!(Math.abs(g[i] - origin - at / 12) <= 2e-8)) throw Error('Invalid grid ' + part);
			// The exact grid time, free of the rounding in the Julian date.
			t[at] = origin - 2451545 + at / 12;
			rotate(g[i + 1], g[i + 2], g[i + 3]).forEach((v, a) => (y[a][at] = v));
			rotate(g[i + 4], g[i + 5], g[i + 6]).forEach((v, a) => (y[a + 3][at] = v * dayKm));
		}
	}
	return { t, y };
}

/** Four-day waveform basis, 32 values and daily rates at each of 48 phases, before rotation. */
const waveform = Array.from({ length: 48 }, (_, i) => {
	const x = i / 24 - 1,
		T = [1, x],
		D = [0, 1];
	for (let k = 2; k < degree; k++) {
		T[k] = 2 * x * T[k - 1] - T[k - 2];
		D[k] = 2 * T[k - 1] + 2 * x * D[k - 1] - D[k - 2];
	}
	return { T, D: D.map((v) => v / 2) };
});
function phase(time) {
	const steps = Math.round((time - blockStart) * 12),
		block = Math.floor(steps / 48);
	return { start: blockStart + 4 * block, ...waveform[steps - 48 * block] };
}

/** Grid minus model, for every row. */
export function residual({ t, y }, { mean, terms, block }) {
	const r = y.map((v, a) => (a < 3 ? v.map((x) => x - mean[a]) : v.slice()));
	for (const line of terms) subtract(r, t, line);
	for (let i = 0; i < t.length; i++) {
		const { start, T, D } = phase(t[i]),
			c = Math.cos(start * block.rate),
			s = Math.sin(start * block.rate);
		for (let d = 0; d < 3; d++)
			for (let k = 0; k < degree; k++) {
				const a = c * block.coeff[d * degree + k] + s * block.coeff[(d + 3) * degree + k];
				r[d][i] -= a * T[k];
				r[d + 3][i] -= a * D[k];
			}
	}
	return r;
}
function subtract(r, t, [w, ...A]) {
	for (let i = 0; i < t.length; i++) {
		const c = Math.cos(w * t[i]),
			s = Math.sin(w * t[i]);
		for (let d = 0; d < 3; d++) {
			r[d][i] -= A[d] * c + A[d + 3] * s;
			r[d + 3][i] -= w * (A[d + 3] * c - A[d] * s);
		}
	}
}

/** One row in each run of 14, about 63,000, by a fixed rule. `keep` can hold rows back. */
function spread(n, keep = () => true) {
	const rows = [];
	let state = 50;
	for (let i = 0; i + 14 <= n; i += 14) {
		state = (Math.imul(state, 1103515245) + 12345) >>> 0;
		const row = i + ((state >>> 16) % 14);
		if (keep(row)) rows.push(row);
	}
	return rows;
}

/** Cholesky factor of a symmetric positive matrix with diagonal scaling and a small ridge. */
function factor(G, m, ridge) {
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
	return (side) => {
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
	};
}

/**
 * Correct the mean, every amplitude and the waveform together at fixed frequencies, a day of
 * velocity weighted like a displacement. Many lines are almost degenerate, so a small ridge keeps
 * them near their present values. Returns the least squares cost of removing each line.
 */
function correct({ t }, rows, center, r) {
	const { mean, terms, block } = center,
		lines = terms.length,
		first = 1 + 2 * lines,
		m = first + 2 * degree,
		G = new Float64Array(m * m),
		sides = [0, 1, 2].map(() => new Float64Array(m)),
		a = new Float64Array(m),
		b = new Float64Array(m);
	a[0] = 1;
	for (const i of rows) {
		for (let k = 0; k < lines; k++) {
			const w = terms[k][0],
				c = Math.cos(w * t[i]),
				s = Math.sin(w * t[i]);
			a[2 * k + 1] = c;
			a[2 * k + 2] = s;
			b[2 * k + 1] = -w * s;
			b[2 * k + 2] = w * c;
		}
		const { start, T, D } = phase(t[i]),
			c = Math.cos(start * block.rate),
			s = Math.sin(start * block.rate);
		for (let k = 0; k < degree; k++) {
			a[first + k] = c * T[k];
			a[first + degree + k] = s * T[k];
			b[first + k] = c * D[k];
			b[first + degree + k] = s * D[k];
		}
		for (let p = 0; p < m; p++) {
			const ap = a[p],
				bp = b[p],
				row = p * m;
			for (let q = 0; q <= p; q++) G[row + q] += ap * a[q] + bp * b[q];
		}
		for (let d = 0; d < 3; d++) {
			const p = r[d][i],
				v = r[d + 3][i];
			for (let q = 0; q < m; q++) sides[d][q] += a[q] * p + b[q] * v;
		}
	}
	// Make each four-day waveform end with the value and rate at which the next one starts. With
	// cosine and sine parts A and B and a turn of four days, A(1) = c A(-1) + s B(-1) and
	// B(1) = c B(-1) - s A(-1). The weight far exceeds that of the grid rows.
	const turn = 4 * block.rate,
		c = Math.cos(turn),
		s = Math.sin(turn),
		weight = 1000 * rows.length;
	for (const part of ['T', 'D'])
		for (const swap of [false, true]) {
			const row = new Float64Array(2 * degree);
			for (let k = 0; k < degree; k++) {
				const left = waveform[0][part][k],
					right = left * (-1) ** (k + (part === 'D' ? 1 : 0));
				row[k] = swap ? s * left : right - c * left;
				row[degree + k] = swap ? right - c * left : -s * left;
			}
			for (let p = 0; p < 2 * degree; p++)
				for (let q = 0; q <= p; q++) G[(first + p) * m + first + q] += weight * row[p] * row[q];
			for (let d = 0; d < 3; d++) {
				let gap = 0;
				for (let k = 0; k < degree; k++)
					gap += row[k] * block.coeff[d * degree + k] + row[degree + k] * block.coeff[(d + 3) * degree + k];
				for (let q = 0; q < 2 * degree; q++) sides[d][first + q] -= weight * row[q] * gap;
			}
		}
	const solve = factor(G, m, 1e-11);
	sides.forEach((side, d) => {
		const x = solve(side);
		mean[d] += x[0];
		terms.forEach((term, k) => {
			term[1 + d] += x[2 * k + 1];
			term[4 + d] += x[2 * k + 2];
		});
		for (let k = 0; k < degree; k++) {
			block.coeff[d * degree + k] += x[first + k];
			block.coeff[(d + 3) * degree + k] += x[first + degree + k];
		}
	});
	return () =>
		terms.map((term, k) => {
			const unit = (j) => Float64Array.from({ length: m }, (_, q) => +(q === j)),
				i = 2 * k + 1,
				u = solve(unit(i)),
				v = solve(unit(i + 1)),
				[A, B, C] = [u[i], u[i + 1], v[i + 1]];
			let cost = 0;
			for (let d = 0; d < 3; d++) {
				const [x, y] = [term[1 + d], term[4 + d]];
				cost += (C * x * x - 2 * B * x * y + A * y * y) / (A * C - B * B);
			}
			return cost;
		});
}

/** In-place radix-2 FFT. */
function fft(re, im) {
	const n = re.length;
	for (let i = 1, j = 0; i < n; i++) {
		let b = n >> 1;
		for (; j & b; b >>= 1) j ^= b;
		j ^= b;
		if (i < j) {
			[re[i], re[j]] = [re[j], re[i]];
			[im[i], im[j]] = [im[j], im[i]];
		}
	}
	for (let len = 2; len <= n; len <<= 1) {
		const h = len >> 1,
			C = Float64Array.from({ length: h }, (_, k) => Math.cos((2 * Math.PI * k) / len)),
			S = Float64Array.from({ length: h }, (_, k) => -Math.sin((2 * Math.PI * k) / len));
		for (let i = 0; i < n; i += len)
			for (let k = 0; k < h; k++) {
				const a = i + k,
					b = a + h,
					x = re[b] * C[k] - im[b] * S[k],
					z = re[b] * S[k] + im[b] * C[k];
				re[b] = re[a] - x;
				im[b] = im[a] - z;
				re[a] += x;
				im[a] += z;
			}
	}
}

/** Strongest line of the residual over `rows`, refined by Newton steps and fitted alone. */
function strongest(t, r, rows, allowed) {
	const N = 1 << 20,
		power = new Float64Array(N / 2);
	for (let c = 0; c < 6; c += 2) {
		const a = new Float64Array(N),
			b = new Float64Array(N);
		for (let i = 0; i < t.length; i++)
			if (allowed(i)) {
				a[i] = r[c][i];
				b[i] = r[c + 1][i];
			}
		fft(a, b);
		for (let k = 1; k < N / 2; k++) power[k] += a[k] ** 2 + b[k] ** 2 + a[N - k] ** 2 + b[N - k] ** 2;
	}
	let best = 1;
	for (let k = 2; k < N / 2; k++) if (power[k] > power[best]) best = k;
	let w = (best * 24 * Math.PI) / N;
	const limit = 1 / days;
	// Maximize the power of the line in continuous frequency.
	for (let step = 0; step < 5; step++) {
		let slope = 0,
			curve = 0;
		for (let c = 0; c < 6; c++) {
			const F = [0, 0, 0, 0, 0, 0];
			for (const i of rows) {
				const C = Math.cos(w * t[i]) * r[c][i],
					S = Math.sin(w * t[i]) * r[c][i],
					x = t[i];
				F[0] += C;
				F[1] += S;
				F[2] -= x * S;
				F[3] += x * C;
				F[4] -= x * x * C;
				F[5] -= x * x * S;
			}
			slope += 2 * (F[0] * F[2] + F[1] * F[3]);
			curve += 2 * (F[2] ** 2 + F[3] ** 2 + F[0] * F[4] + F[1] * F[5]);
		}
		if (curve >= 0) break;
		w += Math.max(-limit, Math.min(limit, -slope / curve));
	}
	const g = [0, 0, 0],
		sides = [0, 1, 2].map(() => [0, 0]);
	for (const i of rows) {
		const c = Math.cos(w * t[i]),
			s = Math.sin(w * t[i]);
		g[0] += c * c + w * w * s * s;
		g[1] += c * s - w * w * c * s;
		g[2] += s * s + w * w * c * c;
		for (let d = 0; d < 3; d++) {
			sides[d][0] += c * r[d][i] - w * s * r[d + 3][i];
			sides[d][1] += s * r[d][i] + w * c * r[d + 3][i];
		}
	}
	const det = g[0] * g[2] - g[1] ** 2;
	return [
		w,
		...sides.map(([x, y]) => (g[2] * x - g[1] * y) / det),
		...sides.map(([x, y]) => (g[0] * y - g[1] * x) / det)
	];
}

/** Add `extra` lines from the residual spectrum, then drop the least useful down to `size`. */
export function fit(data, start, { extra, size, keep = () => true }) {
	const { t } = data,
		rows = spread(t.length, keep),
		center = structuredClone(start);
	const pass = () => correct(data, rows, center, residual(data, center));
	pass();
	for (let found = 0; found < extra; ) {
		const r = residual(data, center);
		for (let i = 0; i < 6 && found < extra; i++, found++) {
			const line = strongest(t, r, rows, keep);
			subtract(r, t, line);
			center.terms.push(line);
		}
		pass();
	}
	let cost = pass();
	while (center.terms.length > size) {
		const all = cost(),
			order = all.map((_, k) => k).sort((a, b) => all[a] - all[b]),
			drop = new Set(order.slice(0, Math.min(4, center.terms.length - size)));
		center.terms = center.terms.filter((_, k) => !drop.has(k));
		cost = pass();
	}
	pass();
	// Amplitudes to 0.1 mm, like the other centers. The waveform keeps its finer resolution.
	const round = (x) => Number(x.toFixed(7));
	return {
		mean: center.mean.map(round),
		terms: center.terms.map(([w, ...A]) => [Number(w.toFixed(13)), ...A.map(round)]),
		block: { rate: center.block.rate, coeff: center.block.coeff.map((x) => Number(x.toFixed(8))) }
	};
}

/** Median, 95th percentile and maximum over the chosen rows, in m and mm/s. */
export function summary(data, center, keep = () => true) {
	const r = residual(data, center),
		rows = Array.from(data.t, (_, i) => i).filter(keep);
	return [0, 3].map((o) => {
		const scale = o ? 1e6 / dayKm : 1000,
			e = Float64Array.from(rows, (i) => scale * Math.hypot(r[o][i], r[o + 1][i], r[o + 2][i])).sort();
		return [0.5, 0.95, 1].map((q) => e[Math.min(e.length - 1, Math.floor(q * e.length))]);
	});
}
const text = (s) => s.map((v) => v.map((x) => x.toFixed(4)).join(' ')).join(' | mm/s ');

/**
 * The only size in --trial that clearly lowers the maximum on held-out grid blocks. A Uranus call
 * takes about 40% longer than with the 103 terms of v0.49.0. Refitting at 103 terms kept the speed
 * but left a larger worst position error than v0.49.0 on the audit dates.
 */
const chosen = { extra: 40, size: 143 };

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
	const args = process.argv.slice(2),
		trial = args.includes('--trial'),
		packing = args.includes('--pack'),
		data = packing ? undefined : offsets(args.find((x) => !x.startsWith('--')) ?? '.cache/lab');
	if (packing) {
		const path = 'data/orbits.json',
			meta = JSON.parse(readFileSync(path, 'utf8'));
		meta.centers[7] = JSON.parse(readFileSync('.cache/lab/fit50-7.json', 'utf8'));
		writeFileSync(path, JSON.stringify(meta) + '\n');
	} else if (trial) {
		// Hold back every third 200-day block. The seed saw all of them, so its figure is optimistic.
		const held = (i) => Math.floor(i / 2400) % 3 === 1,
			keep = (i) => !held(i);
		console.log('v0.49.0 held out | m', text(summary(data, seed, held)));
		for (const option of [
			{ extra: 0, size: 103 },
			{ extra: 20, size: 103 },
			{ extra: 40, size: 103 },
			{ extra: 20, size: 123 },
			{ extra: 40, size: 123 },
			{ extra: 40, size: 143 },
			{ extra: 70, size: 103 },
			{ extra: 100, size: 103 },
			{ extra: 100, size: 123 },
			{ extra: 100, size: 143 }
		]) {
			const center = fit(data, seed, { ...option, keep });
			console.log(
				JSON.stringify(option), JSON.stringify(center).length, 'bytes | held out m',
				text(summary(data, center, held)), '|| fitted m', text(summary(data, center, keep))
			);
		}
	} else {
		const center = fit(data, seed, chosen);
		writeFileSync('.cache/lab/fit50-7.json', JSON.stringify(center));
		console.log(`Uranus center, ${center.terms.length} terms | m`, text(summary(data, center)));
	}
}
