// SPDX-License-Identifier: GPL-3.0-only
// House ranges against true bounds from a dense scan with a separate implementation.
// Nothing here uses the geometry of the engine. The cusps follow their definitions: Placidus by
// bisection of the semiarc condition, Regiomontanus by the house circles through the horizon points.
import test from 'node:test';
import assert from 'node:assert/strict';
import { houseUncertainty } from '../house-uncertainty.mjs';
import { housesARMC } from '../index.mjs';

const rad = Math.PI / 180;
const eps = 23.6;
const sin = (x) => Math.sin(x * rad);
const cos = (x) => Math.cos(x * rad);
const tan = (x) => Math.tan(x * rad);
const atan2 = (y, x) => Math.atan2(y, x) / rad;
const mod = (x) => ((x % 360) + 360) % 360;
const signed = (x) => mod(x + 180) - 180;
const rotation = (jdUT1) => mod(360 * (0.779057273264 + (jdUT1 % 1) + 0.00273781191135448 * (jdUT1 - 2451545)));

/** Ecliptic longitude that rises on the horizon of latitude `pole` when `ra` is on the meridian. */
const rising = (ra, pole) => mod(atan2(cos(ra), -(sin(ra) * cos(eps) + tan(pole) * sin(eps))));
const culminating = (ra) => mod(atan2(sin(ra), cos(ra) * cos(eps)));

/** Ecliptic longitude at `part` of the semidiurnal arc east of the meridian, or beyond 1, below it. */
function placidus(theta, lat, part) {
	const excess = (lon) => {
		const ra = atan2(sin(lon) * cos(eps), cos(lon));
		const dec = Math.asin(sin(eps) * sin(lon)) / rad;
		const day = Math.acos(-tan(lat) * tan(dec)) / rad;
		const target = part <= 1 ? part * day : day + (part - 1) * (180 - day);
		return mod(ra - theta) - target;
	};
	let low = culminating(theta);
	let high = low + 180;
	// Start just inside, because the right ascension wraps at the meridian itself.
	low += 1e-9;
	high -= 1e-9;
	for (let i = 0; i < 45; i++) {
		const middle = (low + high) / 2;
		if (excess(middle) < 0) low = middle;
		else high = middle;
	}
	return mod((low + high) / 2);
}

/** Ecliptic longitude on the house circle that meets the equator `angle` east of the meridian. */
function regiomontanus(theta, lat, angle) {
	const pole = Math.atan(tan(lat) * sin(angle)) / rad;
	return rising(theta + angle - 90, pole);
}

function reference(theta, lat, system) {
	const asc = rising(theta, lat);
	const mc = culminating(theta);
	// The prime vertical meets the ecliptic twice. The vertex is the point west of the meridian,
	// so in the tropics it can jump by half a turn.
	let vertex = rising(theta + 180, Math.sign(lat) * 90 - lat);
	if (signed(vertex - mc) > 0) vertex = mod(vertex + 180);
	const four =
		system === 'placidus'
			? [1 / 3, 2 / 3, 4 / 3, 5 / 3].map((part) => placidus(theta, lat, part))
			: [30, 60, 120, 150].map((angle) => regiomontanus(theta, lat, angle));
	return [asc, mc, vertex, ...four];
}
/** The same angles from the engine, with cusps 11, 12, 2 and 3. */
const pick = (x) => [x.asc, x.mc, x.vertex, x.cusps[10], x.cusps[11], x.cusps[1], x.cusps[2]];
const names = ['asc', 'mc', 'vertex', 'cusp 11', 'cusp 12', 'cusp 2', 'cusp 3'];

const sites = [-60, -35, 0.5, 15, 40, 51.5, 60, 66];
const dates = [1538433.5, 2086302.75, 2378530.1, 2396758.5, 2409041.9];

/** Extremes of the reference over the interval, unwrapped outward from the middle. */
function trueBounds(jdUT1, lat, system, shift, samples) {
	const start = reference(rotation(jdUT1), lat, system);
	const low = start.map(() => 0);
	const high = start.map(() => 0);
	for (const direction of [-1, 1]) {
		let previous = start;
		const moved = start.map(() => 0);
		const side = start.map(() => 0);
		for (let i = 1; i <= samples; i++) {
			const now = reference(rotation(jdUT1 + (direction * shift * i) / samples / 86400), lat, system);
			now.forEach((angle, k) => {
				const d = signed(angle - previous[k]);
				// Half a turn has no direction, so it counts to both sides.
				const jump = Math.abs(d) > 179;
				if (jump) side[k] = 180 - side[k];
				moved[k] += jump ? signed(d + 180) : d;
				low[k] = Math.min(low[k], moved[k] - side[k]);
				high[k] = Math.max(high[k], moved[k] + side[k]);
			});
			previous = now;
		}
	}
	return { low, high };
}

test('a fast turn near the polar circle is not missed', () => {
	// A fixed step of 60 s understated the ascendant here by 0.077 degrees.
	const lat = -66.4;
	const shift = 3600;
	const houses = (ut) => housesARMC(rotation(ut), lat, eps, 'regiomontanus');
	const input = { jdUT1: 2396758.5, deltaTSeconds: 0, deltaTUncertaintySeconds: shift, known: 'TT' };
	const range = houseUncertainty(houses, input);
	// At this latitude the ecliptic can coincide with the horizon, where the ascendant jumps to the
	// opposite point. A scan of 1 s falls 0.002 degrees short there, so this one uses 0.05 s.
	const { low, high } = trueBounds(input.jdUT1, lat, 'regiomontanus', shift, 72000);
	pick(range).forEach(({ minus, plus }, k) => {
		assert.ok(Math.abs(plus - high[k]) < 1e-4, `${names[k]}: ${plus} vs ${high[k]}`);
		assert.ok(Math.abs(minus + low[k]) < 1e-4, `${names[k]}: ${minus} vs ${-low[k]}`);
	});
});

for (const system of ['placidus', 'regiomontanus']) {
	test(`the separate ${system} implementation agrees with the engine`, () => {
		for (const lat of sites) {
			for (let theta = 0.7; theta < 360; theta += 7.3) {
				const own = pick(housesARMC(theta, lat, eps, system));
				reference(theta, lat, system).forEach((angle, k) => {
					assert.ok(Math.abs(signed(angle - own[k])) < 1e-6, `${lat} ${theta} ${names[k]}: ${angle} vs ${own[k]}`);
				});
			}
		}
	});

	// 6 s is the Delta T uncertainty in 1800, 431 s in -500, 200 s in 1000. One hour is a vague record.
	for (const shift of [6, 200, 431, 3600]) {
		test(`${system} ranges equal the true bounds for an error of ${shift} s`, (t) => {
			let missed = 0;
			let excess = 0;
			for (const jdUT1 of dates) {
				for (const lat of sites) {
					const range = houseUncertainty((ut) => housesARMC(rotation(ut), lat, eps, system), {
						jdUT1,
						deltaTSeconds: 0,
						deltaTUncertaintySeconds: shift,
						known: 'TT'
					});
					const { low, high } = trueBounds(jdUT1, lat, system, shift, Math.max(12, Math.ceil(shift / 10)));
					pick(range).forEach(({ minus, plus }, k) => {
						missed = Math.max(missed, high[k] - plus, -low[k] - minus);
						excess = Math.max(excess, plus - high[k], minus + low[k]);
						const label = `${jdUT1} ${lat} ${names[k]}: ${-minus} to ${plus}, true ${low[k]} to ${high[k]}`;
						// Never narrower than the truth, and not padded.
						assert.ok(high[k] <= plus + 1e-5 && low[k] >= -minus - 1e-5, 'Too narrow ' + label);
						assert.ok(plus <= high[k] + 1e-3 && minus <= -low[k] + 1e-3, 'Too wide ' + label);
					});
				}
			}
			t.diagnostic(`missed at most ${missed.toExponential(1)} degrees, exceeded by at most ${excess.toExponential(1)}`);
		});
	}
}
