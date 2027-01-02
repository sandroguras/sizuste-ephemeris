// SPDX-License-Identifier: GPL-3.0-only
// Print the "swiss" rows of tests/fixtures/calendar52.json: year and Delta T in seconds.
import Swiss from 'swisseph-wasm';

const swiss = new Swiss() as unknown as { initSwissEph(): Promise<void>; deltat(jd: number): number };
await swiss.initSwissEph();
const years = [
	-1998.9,-1500, -1000, -500, 0, 500, 700, 850, 1000, 1200, 1300, 1377, 1450, 1500, 1550, 1600, 1620, 1650, 1690, 1715,
	1750, 1785, 1810, 1828, 1850, 1870, 1890, 1906, 1925, 1940, 1957, 1975, 1990, 2004
];
const rows = years.map((y) => [y, +(swiss.deltat(2451545 + (y - 2000) * 365.25) * 86400).toFixed(3)]);
console.log(JSON.stringify(rows));
