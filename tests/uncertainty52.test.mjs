// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { houseUncertainty } from '../house-uncertainty.mjs';
import { historicalHousesUT, housesARMC } from '../index.mjs';

const { sigma } = JSON.parse(readFileSync(new URL('./fixtures/calendar52.json', import.meta.url), 'utf8'));
const signed = (x) => ((((x + 180) % 360) + 360) % 360) - 180;
const real =
	(lat, lon, system = 'placidus') =>
	(jdUT1, deltaT) =>
		historicalHousesUT(jdUT1, deltaT, lat, lon, system);
// Houses that depend on UT1 alone, for dates without an orientation table.
const spin =
	(lat, system = 'placidus') =>
	(jdUT1) =>
		housesARMC(360 * (0.779057273264 + (jdUT1 % 1) + 0.00273781191135448 * (jdUT1 - 2451545)), lat, 23.6, system);
const input = { jdUT1: 2396758.5, deltaTSeconds: 7, deltaTUncertaintySeconds: 1, known: 'UT1' };

test('a known UT1 makes Delta T errors almost irrelevant for houses', () => {
	const x = houseUncertainty(real(47, 28), { ...input, deltaTUncertaintySeconds: 430 });
	assert.equal(x.rotationDegrees, 0);
	for (const range of [x.asc, x.mc, x.vertex, ...x.cusps]) {
		assert.ok(range.minus < 1e-5 && range.plus < 1e-5);
	}
	assert.ok(x.mc.plus + x.mc.minus > 0);
	assert.equal(x.systemChanged, false);
});

test('a known TT turns Delta T errors into Earth rotation', () => {
	for (const [year, seconds, degrees] of sigma) {
		const x = houseUncertainty(spin(40), { ...input, known: 'TT', deltaTUncertaintySeconds: seconds });
		// NASA prints the same shift with 2 to 4 decimals, from unrounded sigma.
		assert.ok(Math.abs(x.rotationDegrees - degrees) < Math.max(0.006, 0.05 * degrees), `${year}: ${x.rotationDegrees}`);
	}
	const x = houseUncertainty(real(47, 28), { ...input, known: 'TT', deltaTUncertaintySeconds: 240 });
	// One sidereal day is 86164.09 s of UT1.
	assert.ok(Math.abs(x.rotationDegrees - (240 * 360) / 86164.0905) < 1e-6);
	assert.ok(x.mc.plus > 0.85 && x.mc.plus < 1.15);
});

test('the rotation matches ERFA apparent sidereal time from -1999 to 1900', () => {
	const erfa = JSON.parse(readFileSync(new URL('./fixtures/erfa52.json', import.meta.url), 'utf8'));
	for (const [jdUT1, deltaTSeconds, shift, degrees] of erfa.rotation) {
		const x = houseUncertainty(spin(40), { jdUT1, deltaTSeconds, deltaTUncertaintySeconds: shift, known: 'TT' });
		// A Julian date resolves 40 microseconds, or 2e-7 degrees of rotation.
		assert.ok(Math.abs(x.rotationDegrees - degrees) < 1e-6, `${jdUT1}: ${x.rotationDegrees} vs ${degrees}`);
	}
});

test('bounds contain direct evaluations at the limits and inside them', () => {
	for (const lat of [0, 40, 60, -55]) {
		const houses = real(lat, 28);
		const options = { ...input, known: 'TT', deltaTUncertaintySeconds: 600, clockUncertaintySeconds: 300 };
		const x = houseUncertainty(houses, options);
		const nominal = houses(input.jdUT1, 7);
		assert.deepEqual(x.nominal, nominal);
		for (let i = -12; i <= 12; i++) {
			const moved = houses(input.jdUT1 + (i * 75) / 86400, 7 - i * 50);
			for (const key of ['asc', 'mc', 'vertex']) {
				const shift = signed(moved[key] - nominal[key]);
				assert.ok(shift <= x[key].plus + 2e-4 && shift >= -x[key].minus - 2e-4, `${lat} ${key} ${i}`);
			}
			moved.cusps.forEach((cusp, k) => {
				const shift = signed(cusp - nominal.cusps[k]);
				assert.ok(shift <= x.cusps[k].plus + 2e-4 && shift >= -x.cusps[k].minus - 2e-4, `${lat} cusp ${k} ${i}`);
			});
		}
	}
});

test('clock errors add to Delta T errors only when TT is known', () => {
	const both = { deltaTUncertaintySeconds: 100, clockUncertaintySeconds: 60 };
	const rate = 360 / 86164.0905;
	const ut = houseUncertainty(real(47, 28), { ...input, ...both });
	const tt = houseUncertainty(real(47, 28), { ...input, ...both, known: 'TT' });
	assert.ok(Math.abs(ut.rotationDegrees - 60 * rate) < 1e-7);
	assert.ok(Math.abs(tt.rotationDegrees - 160 * rate) < 1e-7);
});

test('zero uncertainty gives zero ranges', () => {
	for (const known of ['UT1', 'TT']) {
		const x = houseUncertainty(real(47, 28), { ...input, known, deltaTUncertaintySeconds: 0 });
		for (const range of [x.asc, x.mc, x.vertex, ...x.cusps]) assert.deepEqual(range, { minus: 0, plus: 0 });
	}
});

test('ranges are unwrapped beyond half a turn', () => {
	const x = houseUncertainty(spin(0), { ...input, known: 'TT', deltaTUncertaintySeconds: 43200 });
	assert.ok(Math.abs(x.mc.plus - 180) < 3 && Math.abs(x.mc.minus - 180) < 3);
	assert.ok(x.asc.plus + x.asc.minus > 355);
});

test('whole-sign cusps report a jump even for a small error', () => {
	// Find a time shortly before the ascendant enters a new sign.
	const houses = real(47, 28, 'whole-sign');
	let jdUT1 = input.jdUT1;
	while (houses(jdUT1, 7).asc % 30 < 29.9) jdUT1 += 10 / 86400;
	const x = houseUncertainty(houses, { ...input, jdUT1, clockUncertaintySeconds: 120 });
	assert.ok(Math.abs(x.cusps[0].plus - 30) < 1e-9);
	assert.ok(x.asc.plus < 2);
});

test('reports a change of house system inside the interval', () => {
	const houses = (jdUT1) => ({
		asc: 10,
		mc: 280,
		vertex: 200,
		cusps: [10],
		systemUsed: jdUT1 > input.jdUT1 ? 'porphyry' : 'placidus'
	});
	assert.equal(houseUncertainty(houses, { ...input, clockUncertaintySeconds: 1 }).systemChanged, true);
	assert.equal(houseUncertainty(houses, input).systemChanged, false);
});

test('an angle that is undefined inside the interval has no range', () => {
	// Gauquelin sectors have 36 cusps and fall back to 12 near the poles.
	const houses = (jdUT1) =>
		jdUT1 > input.jdUT1
			? { asc: 10, mc: 280, vertex: NaN, cusps: [10, 40], systemUsed: 'porphyry' }
			: { asc: 10, mc: 280, vertex: 200, cusps: [10, 20, 30], systemUsed: 'gauquelin' };
	const x = houseUncertainty(houses, { ...input, clockUncertaintySeconds: 1 });
	assert.equal(x.vertex, null);
	assert.deepEqual(x.cusps, [{ minus: 0, plus: 0 }, { minus: 0, plus: 20 }, null]);
	assert.deepEqual(x.asc, { minus: 0, plus: 0 });
});

test('the sweep does not hide an unsupported date', () => {
	const edge = { ...input, jdUT1: 2378527.5 + 30 / 86400, known: 'TT' };
	assert.throws(() => houseUncertainty(real(47, 28), { ...edge, deltaTUncertaintySeconds: 60 }), /Unsupported UT1 date/);
});

test('rejects invalid input', () => {
	for (const [key, values] of Object.entries({
		jdUT1: [NaN, '1'],
		deltaTSeconds: [NaN, undefined],
		deltaTUncertaintySeconds: [-1, NaN, undefined],
		clockUncertaintySeconds: [-1, NaN, '1'],
		known: ['TDB', undefined]
	})) {
		for (const value of values) {
			assert.throws(() => houseUncertainty(spin(40), { ...input, [key]: value }), {
				name: 'RangeError',
				message: new RegExp('Invalid ' + key)
			});
		}
	}
	// More than half a day either way leaves every house possible.
	assert.throws(
		() => houseUncertainty(spin(40), { ...input, known: 'TT', deltaTUncertaintySeconds: 43000, clockUncertaintySeconds: 201 }),
		/more than half a day/
	);
});
