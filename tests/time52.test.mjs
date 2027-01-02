// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calendarFromJD, calendarToJD } from '../calendar.mjs';
import { tdbMinusTT, tdbToTT, ttToTDB, ttToUT1, ut1ToTT } from '../time-scales.mjs';
import { historicalDeltaT, historicalDeltaTFromTT } from '../delta-t.mjs';
import { historicalInstant } from '../historical-instant.mjs';
import { historicalTT, julianTT } from '../index.mjs';

const load = (name) => JSON.parse(readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8'));
const fixture = load('calendar52.json');
const erfa = load('erfa52.json');
const atYear = (y) => 2451545 + (y - 2000) * 365.25;
const nasa = { model: '2006' };

test('calendar dates match ERFA', () => {
	assert.ok(erfa.calendar.length >= 400);
	for (const [jd, year, month, day] of erfa.calendar) {
		assert.equal(calendarToJD('gregorian', year, month, day), jd);
		assert.deepEqual(calendarFromJD('gregorian', jd), { year, month, day, seconds: 0 });
	}
});

test('TDB minus TT matches the full ERFA series', (t) => {
	let modern = 0;
	let ancient = 0;
	for (const [jd, seconds] of erfa.tdb) {
		const error = Math.abs(tdbMinusTT(jd) - seconds);
		if (jd >= 2305447.5) modern = Math.max(modern, error);
		else ancient = Math.max(ancient, error);
	}
	t.diagnostic(`max ${(modern * 1e6).toFixed(1)} us in 1600-2200, ${(ancient * 1e6).toFixed(1)} us in -2000-1600`);
	assert.ok(modern > 0 && modern < 15e-6);
	assert.ok(ancient < 100e-6);
});

test('TDB and TT conversions are inverse', () => {
	for (const jd of [990923.5, 1507900.13, 2378527.5, 2451545, 2488069.9]) {
		assert.ok(Math.abs(tdbToTT(ttToTDB(jd)) - jd) < 1e-9);
		assert.ok(Math.abs((ttToTDB(jd) - jd) * 86400 - tdbMinusTT(jd)) < 5e-5);
	}
});

test('UT1 and TT conversions add and remove Delta T', () => {
	assert.equal(ut1ToTT(2400000.5, 43200), 2400001);
	assert.equal(ttToUT1(2400001, 43200), 2400000.5);
	assert.equal(ut1ToTT(2400000.5, -43200), 2400000);
	for (const f of [ut1ToTT, ttToUT1]) {
		assert.throws(() => f(NaN, 0), /Invalid Julian date/);
		assert.throws(() => f(2400000, NaN), /Invalid deltaTSeconds/);
	}
	for (const f of [tdbMinusTT, ttToTDB, tdbToTT]) assert.throws(() => f(Infinity), /Invalid Julian date/);
});

test('the NASA model is the default and the only model', () => {
	for (let jd = 990923.5; jd < 2458484; jd += 9973.3) {
		assert.deepEqual(historicalDeltaT(jd), historicalDeltaT(jd, nasa));
	}
	for (const model of ['2020', '2016', '', null, 2006, 'constructor']) {
		assert.throws(() => historicalDeltaT(2400000, { model }), /Invalid model/);
	}
});

// The spread table was widened to cover the USNO series. Only the 0.3 s limit is separate.
test('the model stays near the IERS and USNO series', (t) => {
	for (const [name, count] of [
		['iers', 60],
		['usno', 80]
	]) {
		// From 2005 the IERS rows are the model itself, so they are checked below.
		const rows = erfa[name].filter(([jdTT]) => jdTT < 2453371);
		assert.ok(rows.length >= count);
		let largest = 0;
		for (const [jdTT, expected] of rows) {
			const { deltaTSeconds, uncertaintySeconds } = historicalDeltaTFromTT(jdTT);
			const gap = Math.abs(deltaTSeconds - expected);
			assert.ok(gap <= uncertaintySeconds, `${jdTT}: ${deltaTSeconds} vs ${expected}`);
			largest = Math.max(largest, gap);
		}
		if (name === 'iers') assert.ok(largest < 0.3);
		t.diagnostic(`${name}: max ${largest.toFixed(3)} s`);
	}
});

test('observed values from 2005 to 2018 are copied correctly and interpolate well', (t) => {
	const rows = erfa.iers.filter(([jdTT]) => jdTT > 2453200);
	assert.equal(rows.length, 30);
	for (const [jdTT, expected] of rows.slice(1)) {
		const { deltaTSeconds } = historicalDeltaTFromTT(jdTT);
		assert.ok(Math.abs(deltaTSeconds - expected) < 0.001, `${jdTT}: ${deltaTSeconds} vs ${expected}`);
	}
	// Leaving out each row in turn doubles the gap and still stays within the stated uncertainty.
	let largest = 0;
	for (let i = 1; i + 1 < rows.length; i++) {
		largest = Math.max(largest, Math.abs((rows[i - 1][1] + rows[i + 1][1]) / 2 - rows[i][1]));
	}
	t.diagnostic(`left-out rows: max ${largest.toFixed(3)} s`);
	assert.ok(largest < historicalDeltaT(2458484).uncertaintySeconds);
});

test('observed values match UT1 - UTC published by the IERS', (t) => {
	// Read from the IERS itself, not from the Skyfield copy: TT - UT1 = 32.184 + (TAI - UTC) - (UT1 - UTC).
	const official = load('iers52.json');
	const copied = erfa.iers.filter(([jdTT]) => jdTT > 2453200);
	assert.equal(official.ut1.length, 30);
	assert.equal(copied.length, 30);
	let largest = 0;
	official.ut1.forEach(([mjd, ut1MinusUTC], i) => {
		const taiMinusUTC = official.leap.findLast(([start]) => mjd >= start)[1];
		const expected = 32.184 + taiMinusUTC - ut1MinusUTC;
		const [jdTT, skyfield] = copied[i];
		// The same instant, and the same value to the last digit.
		assert.ok(Math.abs((jdTT - 2400000.5 - mjd) * 86400 - 32.184 - taiMinusUTC) < 0.001, String(mjd));
		assert.ok(Math.abs(skyfield - expected) < 1e-7, `${mjd}: ${skyfield} vs ${expected}`);
		if (mjd < 53371) return; // The first row is before 2005, where the polynomial applies.
		const gap = Math.abs(historicalDeltaTFromTT(jdTT).deltaTSeconds - expected);
		largest = Math.max(largest, gap);
		assert.ok(gap < 0.001, `${mjd}: ${gap}`);
	});
	t.diagnostic(`model: max ${largest.toFixed(6)} s`);
});

test('observed values agree with UTC, which stays within 0.9 s of UT1', () => {
	// A separate source: the leap seconds in julianTT.
	for (let jd = 2453371.5; jd < 2458484.5; jd += 30.3) {
		const clock = (julianTT(jd) - jd) * 86400;
		assert.ok(Math.abs(historicalDeltaT(jd).deltaTSeconds - clock) < 0.9, String(jd));
	}
});

test('the 2006 model reproduces the NASA eclipse catalog with its lunar acceleration', () => {
	for (const [year, month, day, seconds, expected] of fixture.canon) {
		const jdTT = calendarToJD('1582', year, month, day, seconds);
		const options = { ...nasa, lunarAcceleration: -25.858 };
		const { deltaTSeconds } = historicalDeltaTFromTT(jdTT, options);
		// The catalog prints whole seconds. NASA counts years in calendar months from the middle of
		// each month, which differs from our continuous year by up to 0.1.
		const ahead = historicalDeltaTFromTT(jdTT + 36.5, options).deltaTSeconds;
		const limit = 1 + Math.abs(ahead - deltaTSeconds);
		assert.ok(limit < 3.5);
		assert.ok(Math.abs(deltaTSeconds - expected) <= limit, `${year}-${month}: ${deltaTSeconds} vs ${expected}`);
	}
});

test('the 2006 model follows the Morrison and Stephenson table within its error', () => {
	for (const [year, expected, sigma] of fixture.table) {
		const { deltaTSeconds } = historicalDeltaT(atYear(year), nasa);
		// Values are rounded to 10 s before 1700. NASA changed the value for -500 to 17203.7.
		assert.ok(Math.abs(deltaTSeconds - expected) <= Math.min(sigma, 15), `${year}: ${deltaTSeconds} vs ${expected}`);
	}
});

test('the published error reproduces the NASA table', () => {
	for (const [year, expected] of fixture.sigma) {
		const { publishedErrorSeconds, uncertaintySeconds } = historicalDeltaT(atYear(year));
		const rounding = expected < 1 ? 0.01 : 0.6;
		assert.ok(Math.abs(publishedErrorSeconds - expected) <= rounding, `${year}: ${publishedErrorSeconds} vs ${expected}`);
		assert.ok(uncertaintySeconds >= publishedErrorSeconds);
	}
});

// How far the model is outside the limits of an eclipse record, in seconds. 0 means inside.
const outside = (x, low, high) => Math.max(0, low - x.deltaTSeconds, x.deltaTSeconds - high);

// One test for each record, so that a record the model misses stays visible.
// The places and dates are from Chinese records. The limits are published.
const missed = { 1514: 93.3 };
for (const [year, low, high] of fixture.constraints) {
	const known = missed[year];
	test(`eclipse limits of ${year}: the model is ${known ? `${known} s outside` : 'inside'}`, (t) => {
		const x = historicalDeltaT(atYear(year + 0.5));
		const gap = outside(x, low, high);
		t.diagnostic(
			`${x.deltaTSeconds.toFixed(1)} s, limits ${low} to ${high}, outside by ${gap.toFixed(1)} s, ` +
				`or ${(gap / x.publishedErrorSeconds).toFixed(1)} published errors`
		);
		if (known) {
			// The published error does not explain this miss. The wider uncertainty covers it.
			assert.ok(Math.abs(gap - known) < 0.1, String(gap));
			assert.ok(gap > 4 * x.publishedErrorSeconds);
			assert.equal(x.uncertaintyKind, 'model-spread');
		} else assert.equal(gap, 0);
		assert.ok(gap <= x.uncertaintySeconds);
	});
}

// Our own limits for a fixed list of records, for a round Moon. In 1567 the model is only 6 s inside,
// less than the 14 s between our lower limit and a published one, so that row is weak. The model
// itself must lie inside, without using its uncertainty. The Moshier Moon follows DE404 with
// -25.58, and Swiss Ephemeris reports -25.8.
for (const [year, month, day, place, low, high] of fixture.eclipses) {
	test(`eclipse of ${year} at ${place}: the model is inside the limits`, (t) => {
		const jdTT = calendarToJD('julian', year, month, day, 43200);
		for (const lunarAcceleration of [-25.58, -25.8]) {
			const x = historicalDeltaTFromTT(jdTT, { lunarAcceleration });
			t.diagnostic(`${x.deltaTSeconds.toFixed(1)} s with ${lunarAcceleration}, limits ${low} to ${high}`);
			assert.equal(outside(x, low, high), 0);
		}
	});
}

// Published limits for the two reports of Clavius. They allow for the mountains of the Moon, which
// our own limits above do not. In 1567 they contradict the model, although our wider ones do not.
// The size of the miss depends on the lunar acceleration, which the paper does not state.
const claviusMiss = { 1560: [0, 0], 1567: [1, 6.7] };
for (const [year, month, day, low, high] of fixture.clavius) {
	const known = claviusMiss[year];
	test(`published limits of ${year}: the model is ${known[0] ? `${known.join(' to ')} s outside` : 'inside'}`, (t) => {
		[-26, -25.58].forEach((lunarAcceleration, i) => {
			const x = historicalDeltaTFromTT(calendarToJD('julian', year, month, day, 43200), { lunarAcceleration });
			const gap = outside(x, low, high);
			t.diagnostic(`${x.deltaTSeconds.toFixed(1)} s with ${lunarAcceleration}, limits ${low} to ${high}`);
			assert.ok(Math.abs(gap - known[i]) < 0.1, String(gap));
		});
	});
}

test('the date of the 1239 eclipse fits the report of Ristoro', (t) => {
	// He gives a Friday and the Sun at 20 degrees in Gemini, but neither the day nor the year.
	const jd = calendarToJD('julian', 1239, 6, 3, 43200);
	assert.equal((Math.floor(jd + 0.5) + 1) % 7, 5); // 0 is Sunday
	// Low-precision solar longitude.
	const d = jd - 2451545;
	const g = ((357.528 + 0.9856003 * d) * Math.PI) / 180;
	const sun = ((280.46 + 0.9856474 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) % 360) + 360;
	t.diagnostic(`Sun at ${(sun - 60).toFixed(1)} degrees in Gemini`);
	// The Friday before or after would be 7 degrees away, so less than half of that is enough.
	assert.ok(Math.abs(sun - 80) < 3.5, String(sun));
});

test('no eclipse row is used twice or contradicts another row of the same year', () => {
	// Two rows for one eclipse that exclude each other are a conflict and not evidence for any model.
	// A source we do not use has such rows for year 65. They must not enter the fixture.
	const own = fixture.eclipses.map(([year, , , , low, high]) => [year, low, high]);
	const published = [...fixture.constraints, ...fixture.clavius.map(([year, , , low, high]) => [year, low, high])];
	for (const rows of [own, published]) {
		assert.equal(new Set(rows.map(([year]) => year)).size, rows.length);
		for (const [year, low, high] of rows) {
			assert.ok(low < high, String(year));
			assert.notEqual(year, 65);
		}
	}
	for (const [year, low, high] of own) {
		for (const [other, from, to] of published) {
			if (other === year) assert.ok(Math.max(low, from) < Math.min(high, to), String(year));
		}
	}
});

// The spread table was fitted to these differences, so this only guards against later changes.
test('the uncertainty covers the differences from Swiss Ephemeris that it was fitted to', () => {
	for (const [year, seconds] of fixture.swiss) {
		const x = historicalDeltaT(atYear(year), { lunarAcceleration: -25.8 });
		const gap = Math.abs(x.deltaTSeconds - seconds);
		assert.ok(gap <= x.uncertaintySeconds, `${year}: ${gap} vs ${x.uncertaintySeconds}`);
	}
});

test('the uncertainty says whether it is published or our own envelope', () => {
	let published = 0;
	for (let y = -1998; y < 2019; y++) {
		const x = historicalDeltaT(atYear(y));
		const equal = x.uncertaintySeconds === x.publishedErrorSeconds;
		assert.equal(x.uncertaintyKind, equal ? 'published-error' : 'model-spread', String(y));
		if (equal) published = y;
	}
	assert.equal(published, 238);
});

test('the uncertainty is positive, continuous and never grows toward the present', () => {
	let before = Infinity;
	for (let y = -1998; y < 2019; y++) {
		const { uncertaintySeconds } = historicalDeltaT(atYear(y));
		assert.ok(uncertaintySeconds > 0);
		assert.ok(uncertaintySeconds <= before + 1e-9, String(y));
		if (before < Infinity) assert.ok(before - uncertaintySeconds < 9, String(y));
		before = uncertaintySeconds;
	}
});

test('the model has no large jump between segments', () => {
	const jump = (jd) => Math.abs(historicalDeltaT(jd - 0.04).deltaTSeconds - historicalDeltaT(jd + 0.04).deltaTSeconds);
	for (const year of [-500, 500, 1600, 1700, 1800, 1860, 1900, 1920, 1941, 1961, 1986]) {
		assert.ok(jump(atYear(year)) < 1, String(year));
	}
	// The observed values join the polynomial at the start of 2005 and each other every 180 days.
	assert.ok(jump(2453371.5) < 0.05);
	for (let jd = 2453384.5; jd < 2458484; jd += 180) assert.ok(jump(jd) < 0.001, String(jd));
});

test('Delta T from TT is the inverse of Delta T from UT1', () => {
	for (const options of [{}, { lunarAcceleration: -25.8 }]) {
		for (let jdUT1 = 990923.5; jdUT1 < 2458484; jdUT1 += 4999.37) {
			const direct = historicalDeltaT(jdUT1, options);
			const inverse = historicalDeltaTFromTT(ut1ToTT(jdUT1, direct.deltaTSeconds), options);
			assert.ok(Math.abs(inverse.deltaTSeconds - direct.deltaTSeconds) < 1e-6, String(jdUT1));
		}
	}
});

test('the lunar acceleration changes Delta T only before 1955', () => {
	const at = (y, options) => historicalDeltaT(atYear(y), options).deltaTSeconds;
	assert.equal(at(-500, {}), at(-500, { lunarAcceleration: -26 }));
	// NASA: c = -0.000012932 (y - 1955)^2 for a change of 0.142.
	const expected = 0.000012932 * 2455 ** 2;
	assert.ok(Math.abs(at(-500, {}) - at(-500, { lunarAcceleration: -25.858 }) - expected) < 0.01);
	assert.ok(Math.abs(at(-500, { lunarAcceleration: -26.142 }) - at(-500, {}) - expected) < 0.01);
	assert.equal(at(1980, { lunarAcceleration: -20 }), at(1980, {}));
	assert.equal(at(2010, { lunarAcceleration: -20 }), at(2010, {}));
	for (const value of [NaN, Infinity, '-26', null]) {
		assert.throws(() => historicalDeltaT(2400000, { lunarAcceleration: value }), /Invalid lunarAcceleration/);
	}
});

test('the model covers -1999 to 2018 and gives no prediction', () => {
	const start = calendarToJD('julian', -1999, 1, 1);
	const end = calendarToJD('gregorian', 2019, 1, 1);
	assert.ok(historicalDeltaT(start).deltaTSeconds > 46000);
	const join = calendarToJD('gregorian', 2005, 1, 1);
	assert.ok(Math.abs(historicalDeltaT(join - 1e-6).deltaTSeconds - 64.7) < 0.2);
	assert.ok(Math.abs(historicalDeltaT(end - 1e-6).deltaTSeconds - 69.24) < 0.2);
	for (const jd of [start - 1e-6, end, NaN, Infinity, '2400000']) {
		assert.throws(() => historicalDeltaT(jd), /Unsupported UT1 date/, String(jd));
	}
	// The limits apply to UT1, so TT can pass the end.
	assert.ok(historicalDeltaTFromTT(end).deltaTSeconds > 64);
	assert.throws(() => historicalDeltaTFromTT(end + 71 / 86400), /Unsupported UT1 date/);
	assert.throws(() => historicalDeltaTFromTT(start), /Unsupported UT1 date/);
	assert.throws(() => historicalDeltaTFromTT(NaN), /Unsupported UT1 date/);
});

test('an instant combines the calendar, Delta T, its bounds and TDB', () => {
	const x = historicalInstant('julian', -584, 5, 28, 43200);
	assert.equal(x.jdUT1, 1507900);
	const model = historicalDeltaT(1507900);
	assert.equal(x.deltaTSeconds, model.deltaTSeconds);
	assert.equal(x.uncertaintySeconds, model.uncertaintySeconds);
	assert.equal(x.uncertaintyKind, 'published-error');
	assert.equal(historicalInstant('julian', 1500, 1, 1, 0).uncertaintyKind, 'model-spread');
	assert.ok(Math.abs((x.jdTT - x.jdUT1) * 86400 - x.deltaTSeconds) < 1e-4);
	assert.ok(Math.abs((x.latestTT - x.jdTT) * 86400 - x.uncertaintySeconds) < 1e-4);
	assert.ok(Math.abs((x.jdTT - x.earliestTT) * 86400 - x.uncertaintySeconds) < 1e-4);
	assert.equal(x.jdTDB, ttToTDB(x.jdTT));
});

test('an instant with a supplied Delta T matches historicalTT', () => {
	const estimate = { deltaTSeconds: 7, uncertaintySeconds: 2 };
	const { jdTT, earliestTT, latestTT, uncertaintyKind } = historicalInstant('gregorian', 1850, 1, 1, 43210.5, estimate);
	assert.equal(uncertaintyKind, 'supplied');
	assert.deepEqual({ jdTT, earliestTT, latestTT }, historicalTT(1850, 1, 1, 43210.5, 7, 2));
	// A supplied estimate removes the limits of the built-in model.
	assert.equal(historicalInstant('gregorian', 2150, 1, 1, 0, { deltaTSeconds: 0, uncertaintySeconds: 0 }).jdTT, 2506331.5);
	assert.throws(() => historicalInstant('gregorian', 2150, 1, 1, 0), /Unsupported UT1 date/);
	for (const bad of [
		{ deltaTSeconds: NaN, uncertaintySeconds: 0 },
		{ deltaTSeconds: 0, uncertaintySeconds: -1 },
		{ deltaTSeconds: 0 }
	]) {
		assert.throws(() => historicalInstant('gregorian', 1850, 1, 1, 0, bad), RangeError);
	}
});
