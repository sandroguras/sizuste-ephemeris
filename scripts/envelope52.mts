// SPDX-License-Identifier: GPL-3.0-only
// Search for times at which houseUncertainty understates the movement of an angle.
// The truth is a scan of Swiss Ephemeris houses at 1-second steps over 30 minutes either way.
// The cusps of the two engines agree closely, so only the sampling of the sweep is tested.
import assert from 'node:assert/strict';
import Swiss from 'swisseph-wasm';
import { houseUncertainty } from '../house-uncertainty.mjs';
import { housesARMC } from '../index.mjs';

const swiss = new Swiss() as unknown as {
	initSwissEph(): Promise<void>;
	houses_armc(theta: number, lat: number, eps: number, code: string): { cusps: Float64Array; ascmc: Float64Array };
};
await swiss.initSwissEph();

const eps = 23.6;
const shift = 1800;
const mod = (x: number) => ((x % 360) + 360) % 360;
const signed = (x: number) => mod(x + 180) - 180;
const rotation = (jdUT1: number) => mod(360 * (0.779057273264 + (jdUT1 % 1) + 0.00273781191135448 * (jdUT1 - 2451545)));
const codes = { placidus: 'P', koch: 'K', regiomontanus: 'R', campanus: 'C' };
const names = ['asc', 'mc', 'vertex', ...Array.from({ length: 12 }, (_, i) => 'cusp ' + (i + 1))];
const rows = [];
for (const [system, code] of Object.entries(codes)) {
	for (const lat of [-66.39, -35, 8, 22, 40, 60, 66.3]) {
		const row = { system, lat, understated: 0, overstated: 0, angle: '', jumps: 0, calls: 0 };
		for (let hour = 0; hour < 24; hour += 2) {
			const jdUT1 = 2396758.5 + hour / 24;
			const range = houseUncertainty(
				(ut) => {
					row.calls++;
					return housesARMC(rotation(ut), lat, eps, system);
				},
				{ jdUT1, deltaTSeconds: 0, deltaTUncertaintySeconds: shift, known: 'TT' }
			);
			const at = (seconds: number): number[] => {
				const x = swiss.houses_armc(rotation(jdUT1 + seconds / 86400), lat, eps, code);
				return [x.ascmc[0]!, x.ascmc[1]!, x.ascmc[3]!, ...Array.from(x.cusps.slice(1, 13))];
			};
			const start = at(0);
			const low = start.map(() => 0);
			const high = start.map(() => 0);
			for (const direction of [-1, 1]) {
				let previous = start;
				const moved = start.map(() => 0);
				const side = start.map(() => 0);
				for (let i = 1; i <= shift; i++) {
					const now = at(direction * i);
					for (let k = 0; k < now.length; k++) {
						const d = signed(now[k]! - previous[k]!);
						// A jump of half a turn has no direction, so it counts to both sides.
						const jump = Math.abs(d) > 179;
						if (jump) {
							side[k] = 180 - side[k]!;
							row.jumps++;
						}
						moved[k]! += jump ? signed(d + 180) : d;
						low[k] = Math.min(low[k]!, moved[k]! - side[k]!);
						high[k] = Math.max(high[k]!, moved[k]! + side[k]!);
					}
					previous = now;
				}
			}
			[range.asc, range.mc, range.vertex, ...range.cusps].forEach((x, k) => {
				assert.ok(x);
				const missed = Math.max(high[k]! - x.plus, -low[k]! - x.minus);
				if (missed > row.understated) Object.assign(row, { understated: missed, angle: names[k] });
				row.overstated = Math.max(row.overstated, x.plus - high[k]!, x.minus + low[k]!);
			});
		}
		rows.push(row);
	}
}
console.table(rows);
for (const row of rows) {
	assert.ok(row.understated < 1e-4, `${row.system} ${row.lat}: ${row.angle} understated by ${row.understated} degrees`);
}
