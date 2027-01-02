// SPDX-License-Identifier: GPL-3.0-only
// Build the Phase 50 Saturn to Pluto system tracks and the Saturn and Pluto centers.
// It reads only the JPL grids from grid50.mjs, never a comparison fixture.
//   node scripts/grid50.mjs                     fetches the grids, if missing
//   node scripts/outer50.mjs center 9           writes .cache/lab/fit50-9.json
//   node scripts/saturn50.mjs                   writes .cache/lab/union50-6.json
//   node scripts/outer50.mjs pack [directory]   updates orbits.json and orbits.bin
// The released Saturn center comes from saturn50.mjs. `center 6 [terms]` writes the smaller
// trial fit50-6.json, which pack does not use.
import { readFileSync, writeFileSync } from 'node:fs';

const lab = '.cache/lab/',
	origin = 2415003.5,
	days = 73440,
	dayKm = 86400,
	angle = ((84381.448 / 3600) * Math.PI) / 180,
	cosE = Math.cos(angle),
	sinE = Math.sin(angle);
const rotate = (x, y, z) => [x, cosE * y + sinE * z, cosE * z - sinE * y];

function grid(name) {
	const b = readFileSync(lab + name + '.bin');
	return new Float64Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
}

/** Solve a symmetric positive system with diagonal scaling, for several right sides. */
function solve(G, sides, m, ridge = 0) {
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

// ---- Centers ----

/** Two-hour offsets in the J2000 ecliptic. Parts share an endpoint, which is dropped. */
function offsets(body) {
	const n = days * 12,
		t = new Float64Array(n),
		y = Array.from({ length: 6 }, () => new Float64Array(n));
	for (let part = 0, at = 0; part < 12; part++) {
		const g = grid(`center50-${body}-${part}`);
		for (let i = 0; i < g.length - 7; i += 7, at++) {
			if (Math.abs(g[i] - origin - at / 12) > 2e-8) throw Error('Invalid grid');
			t[at] = g[i] - 2451545;
			rotate(g[i + 1], g[i + 2], g[i + 3]).forEach((v, a) => (y[a][at] = v));
			rotate(g[i + 4], g[i + 5], g[i + 6]).forEach((v, a) => (y[a + 3][at] = v * dayKm));
		}
	}
	return { t, y };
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
					r = re[b] * C[k] - im[b] * S[k],
					m = re[b] * S[k] + im[b] * C[k];
				re[b] = re[a] - r;
				im[b] = im[a] - m;
				re[a] += r;
				im[a] += m;
			}
	}
}

/** Frequency of the strongest combined position and velocity peak. */
function strongest(y) {
	const N = 1 << 20,
		power = new Float64Array(N / 2);
	for (let c = 0; c < 6; c += 2) {
		const a = new Float64Array(N),
			b = new Float64Array(N);
		a.set(y[c]);
		b.set(y[c + 1]);
		fft(a, b);
		for (let k = 2; k < N / 2; k++) {
			const m = N - k;
			power[k] += a[k] ** 2 + b[k] ** 2 + a[m] ** 2 + b[m] ** 2;
		}
	}
	let best = 2;
	for (let k = 3; k < N / 2; k++) if (power[k] > power[best]) best = k;
	return (best * 24 * Math.PI) / N;
}

/** Deterministic spread of about 40,000 grid rows, one in each run of 22. */
function spread(n) {
	const rows = [];
	let seed = 50;
	for (let i = 0; i + 22 <= n; i += 22) {
		seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
		rows.push(i + ((seed >>> 16) % 22));
	}
	return rows;
}

/**
 * Joint least squares in the mean and all amplitudes, a day of velocity
 * weighted like a displacement. Given earlier amplitudes, also take one
 * Gauss-Newton step in the frequencies listed in `free`.
 */
function amplitudes({ t, y }, rows, freq, free = [], prior) {
	const m = 2 * freq.length + 1,
		f = free.length,
		G = new Float64Array(m * m),
		K = new Float64Array(f * f),
		r = new Float64Array(f),
		sides = Array.from({ length: 3 }, () => new Float64Array(m)),
		H = Array.from({ length: 3 }, () => Array.from({ length: f }, () => new Float64Array(m))),
		a = new Float64Array(m),
		b = new Float64Array(m),
		da = new Float64Array(f),
		db = new Float64Array(f),
		T = days / 2;
	a[0] = 1;
	for (const i of rows) {
		for (let k = 0; k < freq.length; k++) {
			const w = freq[k],
				c = Math.cos(w * t[i]),
				s = Math.sin(w * t[i]);
			a[2 * k + 1] = c;
			a[2 * k + 2] = s;
			b[2 * k + 1] = -w * s;
			b[2 * k + 2] = w * c;
		}
		for (let p = 0; p < m; p++) {
			const ap = a[p],
				bp = b[p],
				row = p * m;
			for (let q = 0; q <= p; q++) G[row + q] += ap * a[q] + bp * b[q];
		}
		for (let d = 0; d < 3; d++) {
			const side = sides[d],
				p = y[d][i],
				v = y[d + 3][i];
			for (let q = 0; q < m; q++) side[q] += a[q] * p + b[q] * v;
			for (let j = 0; j < f; j++) {
				const k = free[j],
					c = a[2 * k + 1],
					s = a[2 * k + 2],
					C = prior[d][2 * k + 1],
					S = prior[d][2 * k + 2],
					turn = S * c - C * s,
					x = t[i] / T;
				da[j] = x * turn;
				db[j] = turn / T - x * freq[k] * (C * c + S * s);
				r[j] += da[j] * p + db[j] * v;
				const h = H[d][j];
				for (let q = 0; q < m; q++) h[q] += a[q] * da[j] + b[q] * db[j];
				for (let q = 0; q <= j; q++) K[j * f + q] += da[j] * da[q] + db[j] * db[q];
			}
		}
	}
	const ridge = 1e-14;
	if (!f) {
		const coef = solve(G, sides, m, ridge);
		let gain = 0;
		for (let d = 0; d < 3; d++) for (let q = 0; q < m; q++) gain += coef[d][q] * sides[d][q];
		// Increase in the squared residual without each line, from the 2 by 2
		// blocks of the inverse. This is exact for removing a single line.
		const cost = () => {
			const unit = Array.from({ length: m }, (_, i) => Float64Array.from({ length: m }, (_, j) => +(i === j)));
			const inverse = solve(G, unit, m, ridge);
			return freq.map((_, k) => {
				const i = 2 * k + 1,
					A = inverse[i][i],
					B = inverse[i][i + 1],
					C = inverse[i + 1][i + 1];
				const quadratic = (u, v) => (C * u * u - 2 * B * u * v + A * v * v) / (A * C - B * B);
				return coef.reduce((sum, c) => sum + quadratic(c[i], c[i + 1]), 0);
			});
		};
		return { coef, gain, cost };
	}
	// Eliminate the amplitudes, which do not couple between axes.
	for (let d = 0; d < 3; d++) {
		const X = solve(G, H[d], m, ridge);
		for (let j = 0; j < f; j++) {
			for (let q = 0; q < m; q++) r[j] -= X[j][q] * sides[d][q];
			for (let k = 0; k <= j; k++) for (let q = 0; q < m; q++) K[j * f + k] -= X[j][q] * H[d][k][q];
		}
	}
	const [step] = solve(K, [r], f, 1e-9);
	return { step: step.map((x) => Math.max(-1 / days, Math.min(1 / days, x / T))) };
}

function subtract({ t, y }, freq, coef) {
	const out = y.map((v) => v.slice());
	for (let d = 0; d < 3; d++) for (let i = 0; i < t.length; i++) out[d][i] -= coef[d][0];
	for (let k = 0; k < freq.length; k++) {
		const w = freq[k];
		for (let i = 0; i < t.length; i++) {
			const c = Math.cos(w * t[i]),
				s = Math.sin(w * t[i]);
			for (let d = 0; d < 3; d++) {
				const C = coef[d][2 * k + 1],
					S = coef[d][2 * k + 2];
				out[d][i] -= C * c + S * s;
				out[d + 3][i] -= w * (S * c - C * s);
			}
		}
	}
	return out;
}

function report(label, y) {
	const text = [0, 3].map((o) => {
		const e = Float64Array.from(y[o], (_, i) => Math.hypot(y[o][i], y[o + 1][i], y[o + 2][i])).sort();
		const scale = o ? 1e6 / dayKm : 1000;
		return [0.5, 0.95, 1].map((q) => (scale * e[Math.min(e.length - 1, Math.floor(q * e.length))]).toFixed(4)).join(' ');
	});
	console.log(label, '| m', text[0], '| mm/s', text[1]);
}

// The strongest lines drift over decades. Describe each with a fixed comb of
// frequencies over 1.5 times the span, and the mean with its slow harmonics.
// Every other line comes from the residual spectrum.
const models = {
	6: { terms: 72, extra: 12, slow: 4, combs: [[0.394043, 8], [0.0792, 4]] },
	9: { terms: 42, extra: 12, slow: 4, combs: [[0.983712, 9]] }
};

function fitCenter(body, terms = models[body].terms, extra = models[body].extra) {
	const { slow, combs } = models[body],
		data = offsets(body),
		rows = spread(data.t.length),
		space = (2 * Math.PI) / (1.5 * days);
	let freq = [];
	for (let k = 1; k <= slow; k++) freq.push(k * space);
	for (const [w, half] of combs) for (let k = -half; k <= half; k++) freq.push(w + k * space);
	const fixed = freq.length;
	const fit = () => amplitudes(data, rows, freq).coef;
	// Accept a frequency step only if the amplitudes then explain more.
	const refine = (count) => {
		const free = freq.map((_, k) => k).slice(fixed);
		let now = amplitudes(data, rows, freq);
		for (let i = 0; i < count; i++) {
			const { step } = amplitudes(data, rows, freq, free, now.coef);
			let accepted = false;
			for (let size = 1; size > 0.05 && !accepted; size /= 3) {
				const trial = freq.slice();
				free.forEach((k, j) => (trial[k] += size * step[j]));
				const next = amplitudes(data, rows, trial);
				accepted = next.gain > now.gain;
				if (accepted) [freq, now] = [trial, next];
			}
			if (!accepted) break;
		}
		return now;
	};
	let coef = fit(),
		residual = subtract(data, freq, coef);
	while (freq.length < terms + extra) {
		// Resolve a few lines against the running residual, then refit them all.
		const found = [];
		for (let i = 0; i < 4 && freq.length + found.length < terms + extra; i++) {
			const line = [strongest(residual)],
				part = { t: data.t, y: residual };
			for (let k = 0; k < 3; k++)
				line[0] += amplitudes(part, rows, line, [0], amplitudes(part, rows, line).coef).step[0];
			residual = subtract(part, line, amplitudes(part, rows, line).coef);
			found.push(line[0]);
		}
		freq.push(...found);
		coef = fit();
		residual = subtract(data, freq, coef);
	}
	report('search ' + freq.length, residual);
	let state = refine(2);
	// Drop the lines that matter least, a few at a time.
	while (freq.length > terms) {
		const cost = state.cost();
		const order = freq.map((_, k) => k).slice(fixed).sort((i, j) => cost[i] - cost[j]);
		const drop = new Set(order.slice(0, Math.min(freq.length - terms, 4)));
		freq = freq.filter((_, k) => !drop.has(k));
		state = refine(1);
	}
	refine(10);
	freq = freq.map((w) => Number(w.toFixed(13)));
	coef = fit();
	// Amplitudes to 0.1 mm.
	coef = coef.map((c) => c.map((x) => Number(x.toFixed(7))));
	report('final ' + freq.length, subtract(data, freq, coef));
	return {
		mean: coef.map((c) => c[0]),
		terms: freq.map((w, k) => [w, ...coef.map((c) => c[2 * k + 1]), ...coef.map((c) => c[2 * k + 2])])
	};
}

// ---- System tracks ----

/** Daily heliocentric system states, as planet minus center offset, in km and km/day. */
function system(body) {
	const planet = grid('planet50-' + body),
		out = new Float64Array((days + 1) * 6);
	for (let part = 0; part < 12; part++) {
		const c = grid(`center50-${body}-${part}`);
		for (let i = 0; i < c.length; i += 84) {
			const day = (part * days) / 12 + i / 84,
				k = day * 7;
			if (Math.abs(c[i] - planet[k]) > 2e-8) throw Error('Mismatched grids');
			const d = [1, 2, 3, 4, 5, 6].map((a) => planet[k + a] - c[i + a]);
			out.set(rotate(d[0], d[1], d[2]), day * 6);
			out.set(rotate(d[3], d[4], d[5]).map((x) => x * dayKm), day * 6 + 3);
		}
	}
	return out;
}

/** Chebyshev segments from least squares over daily positions and velocities. */
function segments(data, width, n, start) {
	const blocks = 73416 / width,
		radius = width / 2 + 1,
		stride = 3 * blocks,
		coeff = new Float64Array(stride * n);
	if (!Number.isInteger(blocks)) throw Error('The width must divide the span');
	for (let block = 0; block < blocks; block++) {
		const middle = start - origin + (block + 0.5) * width,
			G = new Float64Array(n * n),
			sides = [0, 1, 2].map(() => new Float64Array(n));
		for (let day = Math.ceil(middle - radius); day <= middle + radius; day++) {
			const x = (day - middle) / radius,
				T = [1, x],
				D = [0, 1 / radius];
			for (let k = 2; k < n; k++) {
				T[k] = 2 * x * T[k - 1] - T[k - 2];
				D[k] = (2 * T[k - 1]) / radius + 2 * x * D[k - 1] - D[k - 2];
			}
			// Chebyshev weight, softened at the ends, spreads the error evenly.
			const weight = 1 / Math.sqrt(1.03 - x * x);
			for (let i = 0; i < n; i++) {
				for (let j = 0; j <= i; j++) G[i * n + j] += weight * (T[i] * T[j] + D[i] * D[j]);
				for (let a = 0; a < 3; a++)
					sides[a][i] += weight * (T[i] * data[day * 6 + a] + D[i] * data[day * 6 + 3 + a]);
			}
		}
		solve(G, sides, n).forEach((x, a) => coeff.set(x, (a * blocks + block) * n));
	}
	// Signed little-endian byte planes by degree, at 0.1 mm resolution.
	const sizes = [],
		planes = [];
	for (let k = 0; k < n; k++) {
		const values = Array.from({ length: stride }, (_, j) => Math.round(coeff[j * n + k] * 1e7));
		const peak = values.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
		let size = 1;
		while (peak >= 2 ** (8 * size - 1)) size++;
		const plane = Buffer.alloc(size * stride);
		values.forEach((v, j) => {
			let rest = BigInt(v);
			for (let b = 0; b < size; b++, rest >>= 8n) plane[b * stride + j] = Number(BigInt.asUintN(8, rest));
		});
		sizes.push(size);
		planes.push(plane);
	}
	return { track: { width, n, blocks, sizes }, bytes: Buffer.concat(planes) };
}

function packAll(dir) {
	const meta = JSON.parse(readFileSync(dir + '/orbits.json', 'utf8')),
		old = readFileSync(dir + '/orbits.bin'),
		start = meta.start;
	const uranus = system(7);
	const relative = (body) => system(body).map((x, i) => x - uranus[i]);
	// The Sun's short-period motion is common to every planet. Resolve it once,
	// in the Uranus track, and store the others as smooth differences.
	const built = {
		6: segments(relative(6), 168, 10, start),
		7: segments(uranus, 56, 16, start),
		8: segments(relative(8), 228, 11, start),
		9: segments(relative(9), 228, 11, start)
	};
	const order = Object.keys(meta.tracks).sort((a, b) => meta.tracks[a].offset - meta.tracks[b].offset);
	const chunks = [];
	let at = 0;
	for (const [i, id] of order.entries()) {
		const { offset } = meta.tracks[id],
			end = meta.tracks[order[i + 1]]?.offset ?? meta.nutationOffset;
		const bytes = built[id]?.bytes ?? old.subarray(offset, end);
		if (built[id]) meta.tracks[id] = { ...built[id].track, offset: at, ...(id === '7' ? {} : { relativeTo: 7 }) };
		else meta.tracks[id].offset = at;
		chunks.push(bytes);
		at += bytes.length;
	}
	chunks.push(old.subarray(meta.nutationOffset));
	meta.nutationOffset = at;
	const centers = { 6: 'union50-6', 9: 'fit50-9' };
	for (const [body, name] of Object.entries(centers))
		meta.centers[body] = JSON.parse(readFileSync(`${lab}${name}.json`, 'utf8'));
	writeFileSync(dir + '/orbits.bin', Buffer.concat(chunks));
	writeFileSync(dir + '/orbits.json', JSON.stringify(meta) + '\n');
}

const [mode, target, count, surplus, name = `fit50-${target}`] = process.argv.slice(2);
if (mode === 'center' && models[target])
	writeFileSync(
		`${lab}${name}.json`,
		JSON.stringify(fitCenter(target, count ? Number(count) : undefined, surplus ? Number(surplus) : undefined))
	);
else if (mode === 'pack') packAll(target ?? 'data');
else throw Error('Usage: outer50.mjs center 6|9 [terms] | pack [directory]');
