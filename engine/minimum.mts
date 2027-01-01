import type { Scalar } from './contracts.mjs';
// SPDX-License-Identifier: GPL-3.0-only
// Golden section works across block boundaries and keeps the search bracketed.
export function minimum(f: Scalar, a: number, b: number) {
	const k = (Math.sqrt(5) - 1) / 2;
	let x = b - k * (b - a),
		y = a + k * (b - a),
		u = f(x),
		v = f(y);
	for (let i = 0; i < 46 && b - a > 2e-9; i++) {
		if (u < v) {
			b = y;
			y = x;
			v = u;
			x = b - k * (b - a);
			u = f(x);
		} else {
			a = x;
			x = y;
			u = v;
			y = a + k * (b - a);
			v = f(y);
		}
	}
	return (a + b) / 2;
}
