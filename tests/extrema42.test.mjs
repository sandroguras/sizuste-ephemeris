// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { ellipseExtrema } from '../extrema42.mjs';

const mu = 0.01720209895 ** 2;
const rad = Math.PI / 180;
const tau = 2 * Math.PI;

// Elements are [a, e, inclination, node, argument of perihelion], radians.
function frame([a, e, inc, node, peri]) {
	const ci = Math.cos(inc),
		si = Math.sin(inc),
		cn = Math.cos(node),
		sn = Math.sin(node),
		cp = Math.cos(peri),
		sp = Math.sin(peri);
	const b = a * Math.sqrt(1 - e * e);
	return {
		e,
		P: [cn * cp - sn * sp * ci, sn * cp + cn * sp * ci, sp * si].map((x) => x * a),
		Q: [-cn * sp - sn * cp * ci, -sn * sp + cn * cp * ci, cp * si].map((x) => x * b)
	};
}
function state(elements, E = 1, gm = mu) {
	const { e, P, Q } = frame(elements);
	const c = Math.cos(E),
		s = Math.sin(E);
	const rate = Math.sqrt(gm / elements[0] ** 3) / (1 - e * c);
	return {
		position: P.map((p, i) => p * (c - e) + Q[i] * s),
		velocity: P.map((p, i) => rate * (Q[i] * c - p * s))
	};
}
function near(actual, expected, tolerance, label = '') {
	assert(Math.abs(actual - expected) <= tolerance, `${label} ${actual} differs from ${expected}`);
}
function check(a, b, minimum, maximum, tolerance = 1e-11) {
	for (const [Ea, Eb] of [
		[0, 0],
		[1, 4],
		[3, 2.2]
	]) {
		const result = ellipseExtrema(state(a, Ea), state(b, Eb), mu, mu);
		near(result.minimum, minimum, tolerance, 'minimum');
		near(result.maximum, maximum, tolerance, 'maximum');
	}
}

// Independent reference without derivatives: nested golden-section searches,
// seeded from every local minimum of a scan.
function golden(f, lo, hi, n) {
	const g = (Math.sqrt(5) - 1) / 2;
	let x = hi - g * (hi - lo),
		y = lo + g * (hi - lo),
		fx = f(x),
		fy = f(y),
		best = Math.min(fx, fy);
	for (let i = 0; i < n; i++) {
		if (fx < fy) {
			hi = y;
			y = x;
			fy = fx;
			x = hi - g * (hi - lo);
			fx = f(x);
		} else {
			lo = x;
			x = y;
			fx = fy;
			y = lo + g * (hi - lo);
			fy = f(y);
		}
		best = Math.min(best, fx, fy);
	}
	return best;
}
function search(f, count, n) {
	const h = tau / count;
	const values = Array.from({ length: count }, (_, i) => f(i * h));
	let best = Math.min(...values);
	for (let i = 0; i < count; i++) {
		if (values[i] <= values[(i + count - 1) % count] && values[i] <= values[(i + 1) % count]) {
			best = Math.min(best, golden(f, (i - 1) * h, (i + 1) * h, n));
		}
	}
	return best;
}
function reference(a, b) {
	const p = frame(a),
		q = frame(b);
	const solve = (sign) => {
		const outer = (u) => {
			const c = Math.cos(u) - p.e,
				s = Math.sin(u);
			const x = p.P[0] * c + p.Q[0] * s,
				y = p.P[1] * c + p.Q[1] * s,
				z = p.P[2] * c + p.Q[2] * s;
			return search(
				(v) => {
					const k = Math.cos(v) - q.e,
						l = Math.sin(v);
					const dx = x - q.P[0] * k - q.Q[0] * l,
						dy = y - q.P[1] * k - q.Q[1] * l,
						dz = z - q.P[2] * k - q.Q[2] * l;
					return sign * (dx * dx + dy * dy + dz * dz);
				},
				60,
				65
			);
		};
		return Math.sqrt(Math.abs(search(outer, 180, 65)));
	};
	return { minimum: solve(1), maximum: solve(-1) };
}
function compare(a, b, label) {
	const expected = reference(a, b),
		result = ellipseExtrema(state(a, 0.7), state(b, 5), mu, mu);
	near(result.minimum, expected.minimum, 1e-10, label + ' minimum');
	near(result.maximum, expected.maximum, 1e-10, label + ' maximum');
}

test('circles meet their extremes on the common node at any inclination', () => {
	for (const inc of [0, 1e-12, 1e-9, 1e-6, 1e-3, 0.3, Math.PI / 2, 3]) {
		check([1, 0, 0, 0, 0], [2, 0, inc, 0.8, 0], 1, 3);
		check([1, 0, 0, 0, 0], [1, 0, inc, 0.8, 0], 0, 2);
	}
});

test('a circle and an ellipse with its apsides in the circle plane', () => {
	for (const inc of [0, 1e-8, 0.02, 1.2]) {
		for (const e of [1e-12, 1e-8, 1e-5, 0.05, 0.25, 0.6, 0.9, 0.97]) {
			// Apsides on the node: the focal distances bound every separation.
			check([5, 0, 0, 0, 0], [2, e, inc, 1.1, 0], 5 - 2 * (1 + e), 5 + 2 * (1 + e));
			const inner = 1 - e;
			check([inner, 0, 0, 0, 0], [2, e, inc, 1.1, 0], inner, inner + 2 * (1 + e));
		}
	}
});

test('identical ellipses touch and span the major axis', () => {
	for (const e of [0, 1e-9, 0.01, 0.2, 0.7]) {
		const orbit = [1.5, e, 0.1, 0.4, 2];
		check(orbit, orbit, 0, 3);
	}
});

test('opposed coplanar ellipses cross and span both aphelia', () => {
	for (const e of [0.01, 0.2, 0.7]) {
		check([1.5, e, 0.1, 0.4, 2], [1.5, e, 0.1, 0.4, 2 + Math.PI], 0, 3 * (1 + e));
	}
});

test('planet-like pairs match a derivative-free search', () => {
	// Approximate mean elements: a, e, inclination, node, longitude of perihelion.
	const planets = [
		[0.38709927, 0.20563593, 7.00497902, 48.33076593, 77.45779628],
		[0.72333566, 0.00677672, 3.39467605, 76.67984255, 131.60246718],
		[1.00000261, 0.01671123, 0, 0, 102.93768193],
		[1.52371034, 0.0933941, 1.84969142, 49.55953891, -23.94362959],
		[5.202887, 0.04838624, 1.30439695, 100.47390909, 14.72847983],
		[9.53667594, 0.05386179, 2.48599187, 113.66242448, 92.59887831],
		[19.18916464, 0.04725744, 0.77263783, 74.01692503, 170.9542763],
		[30.06992276, 0.00859048, 1.77004347, 131.78422574, 44.96476227],
		[39.48211675, 0.2488273, 17.14001206, 110.30393684, 224.06891629]
	].map(([a, e, inc, node, peri]) => [a, e, inc * rad, node * rad, (peri - node) * rad]);
	for (let i = 0; i < planets.length; i++)
		for (let j = i + 1; j < planets.length; j++) compare(planets[i], planets[j], `${i}-${j}`);
});

test('varied synthetic pairs match a derivative-free search', () => {
	let seed = 42;
	const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
	for (let i = 0; i < 30; i++) {
		// Every third pair is nearly coplanar.
		const tilt = i % 3 ? 1.5 : 1e-4;
		const orbit = () => [0.7 + random(), 0.65 * random(), tilt * random(), tau * random(), tau * random()];
		compare(orbit(), orbit(), 'pair ' + i);
	}
});

test('results ignore phase, argument order and how mu and speed combine', () => {
	const a = [1, 0.1, 0.05, 1, 2],
		b = [1.6, 0.3, 0.2, 3, 0.5];
	const expected = ellipseExtrema(state(a, 0), state(b, 0), mu, mu);
	for (let E = 0.3; E < tau; E += 0.7) {
		const first = state(a, E, mu),
			second = state(b, 2 * E, 1.001 * mu);
		const before = structuredClone([first, second]);
		for (const result of [
			ellipseExtrema(first, second, mu, 1.001 * mu),
			ellipseExtrema(second, first, 1.001 * mu, mu)
		]) {
			near(result.minimum, expected.minimum, 1e-12);
			near(result.maximum, expected.maximum, 1e-12);
		}
		assert.deepEqual([first, second], before);
	}
});

test('invalid states and unbound orbits are rejected', () => {
	const good = state([1, 0.1, 0.1, 0, 0]);
	const speed = Math.sqrt(mu);
	const rejects = (bad, ...args) => {
		const gm = args.length ? args[0] : mu;
		assert.throws(() => ellipseExtrema(bad, good, gm, mu), RangeError);
		assert.throws(() => ellipseExtrema(good, bad, mu, gm), RangeError);
	};
	for (const gm of [0, -mu, NaN, Infinity, undefined, '1']) rejects(good, gm);
	rejects(undefined);
	rejects(null);
	rejects({});
	rejects({ position: [1, 0, 0] });
	rejects({ position: [1, 0], velocity: [0, speed] });
	rejects({ position: [1, 0, NaN], velocity: [0, speed, 0] });
	rejects({ position: [1, 0, 0], velocity: [0, Infinity, 0] });
	rejects({ position: [1, 0, 0], velocity: ['0', speed, 0] });
	// At the focus, falling straight in, at rest, parabolic and hyperbolic.
	rejects({ position: [0, 0, 0], velocity: [0, speed, 0] });
	rejects({ position: [1, 2, 3], velocity: [-0.1 * speed, -0.2 * speed, -0.3 * speed] });
	rejects({ position: [1, 0, 0], velocity: [0, 0, 0] });
	rejects({ position: [1, 0, 0], velocity: [0, Math.SQRT2 * speed, 0] });
	rejects({ position: [1, 0, 0], velocity: [0, 1.5 * speed, 0] });
});
