// SPDX-License-Identifier: GPL-3.0-only
// Numerical reference values from Fred Espenak, NASA GSFC. No runtime fetch.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const ids = ['2017Aug21T', '2021Dec04T', '2023Apr20H', '2023Oct14A', '2024Apr08T', '2026Aug12T'];
function coordinates(pair) {
	if (pair.trim().startsWith('-')) return null;
	const angles = Array.from(pair.matchAll(/(\d+)\s+(\d+\.\d)([NSEW])/g), ([, d, m, h]) =>
		Number(((Number(d) + Number(m) / 60) * ('SW'.includes(h) ? -1 : 1)).toFixed(8))
	);
	assert.equal(angles.length, 2);
	return angles;
}
mkdirSync('.cache/nasa25', { recursive: true });
const tracks = ids.map((id) => {
	const url = 'https://eclipse.gsfc.nasa.gov/SEpath/SEpath2001/SE' + id + 'path.html';
	const file = '.cache/nasa25/' + id + '.html';
	if (!existsSync(file)) execFileSync('curl', ['-fsSL', '--retry', '2', url, '-o', file]);
	const html = readFileSync(file, 'utf8');
	const deltaT = Number(html.match(/&Delta;T =\s*([\d.]+)/)[1]);
	const midnight =
		Date.parse(id.slice(4, 7) + ' ' + id.slice(7, 9) + ' ' + id.slice(0, 4) + ' 00:00 UTC') / 86400000 + 2440587.5;
	const rows = html
		.split(/\r?\n/)
		.filter((l) => /^ \d\d:\d\d/.test(l))
		.map((l) => {
			const minutes = Number(l.slice(1, 3)) * 60 + Number(l.slice(4, 6));
			const [, width, m, s] = l.trim().match(/\s(\d+)\s+(\d+)m([\d.]+)s$/);
			const [north, south, center] = [7, 27, 47].map((i) => coordinates(l.slice(i, i + 20)));
			assert(center && Number.isFinite(midnight) && Number.isFinite(deltaT));
			return [minutes, center, north, south, Number(width), Number((Number(m) * 60 + Number(s)).toFixed(1))];
		});
	assert(rows.length > 0);
	return {
		credit: "Eclipse Predictions by Fred Espenak, NASA's GSFC",
		id,
		url,
		sha256: createHash('sha256').update(html).digest('hex'),
		midnight,
		deltaT,
		rows
	};
});
assert.equal(tracks.flatMap((t) => t.rows).length, 478);
writeFileSync('tests/fixtures/path25.json', JSON.stringify(tracks) + '\n');
