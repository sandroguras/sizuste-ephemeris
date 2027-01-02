// SPDX-License-Identifier: GPL-3.0-only
const unitsPerDegree = 1e7;
export const halfTurn = 180 * unitsPerDegree;
const turn = 2 * halfTurn;

/** One synchronous workspace per reader. Input is a run of signed 1e-7 degree samples. */
export function createGridInterpolator(points: 10 | 14, stride: 1 | 2 = 1) {
	const p = new Float64Array(points);
	const d = new Float64Array(points);
	return (values: Int32Array, start: number, t: number, step: number) => {
		// Overwrite every slot before use. Only scalars leave this function.
		p[0] = 0;
		d.fill(0);
		const base = values[start];
		for (let i = 1; i < points; i++) {
			const at = start + i * stride;
			let change = values[at] - values[at - stride];
			if (change >= halfTurn) change -= turn;
			else if (change < -halfTurn) change += turn;
			p[i] = p[i - 1] + change;
		}
		// Neville's recurrence and its derivative. No divisor depends on t, so dates
		// that fall exactly on a sample need no special case.
		for (let m = 1; m < points; m++) {
			for (let i = 0; i < points - m; i++) {
				const left = t - i;
				const right = left - m;
				d[i] = (left * d[i + 1] + p[i + 1] - right * d[i] - p[i]) / m;
				p[i] = (left * p[i + 1] - right * p[i]) / m;
			}
		}

		const lon = ((((base + p[0]) / unitsPerDegree) % 360) + 360) % 360;
		return { lon, speed: d[0] / step / unitsPerDegree };
	};
}
