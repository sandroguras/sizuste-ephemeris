// Regenerate geodetic, airless horizon coordinates from JPL Horizons quantity 4.
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const sites = [
	[0, 51.5, 0],
	[-155.47, 19.82, 4205],
	[151.21, -33.87, 58],
	[18.96, 69.65, 15]
];
const targets = [10, 301, 199, 299, 499, 599, 699, 799, 899, 999];
const rows = [];
for (const [id, target] of targets.entries()) {
	const [lon, lat, height] = sites[id % sites.length];
	const query = new URLSearchParams({
		format: 'json',
		COMMAND: "'" + target + "'",
		OBJ_DATA: 'NO',
		EPHEM_TYPE: 'OBSERVER',
		CENTER: "'coord@399'",
		COORD_TYPE: 'GEODETIC',
		SITE_COORD: "'" + [lon, lat, height / 1000].join(',') + "'",
		QUANTITIES: "'4'",
		APPARENT: 'AIRLESS',
		ANG_FORMAT: 'DEG',
		EXTRA_PREC: 'YES',
		CSV_FORMAT: 'YES',
		CAL_FORMAT: 'JD',
		START_TIME: "'2024-04-08 00:00'",
		STOP_TIME: "'2024-04-09 00:00'",
		STEP_SIZE: "'2 h'"
	});
	const res = await fetch('https://ssd.jpl.nasa.gov/api/horizons.api?' + query);
	const { result, error } = await res.json();
	const text = result?.split('$$SOE')[1]?.split('$$EOE')[0];
	if (!text) throw Error(error || result?.slice(0, 350));
	const samples = text
		.trim()
		.split('\n')
		.map((line) => {
			const v = line
				.split(',')
				.map((c) => c.trim())
				.filter(Boolean);
			return [+v[0], +v.at(-2), +v.at(-1)];
		});
	assert(
		samples.length === 13 &&
			samples.every(([jd, az, alt]) => jd > 2460000 && az >= 0 && az < 360 && Math.abs(alt) <= 90)
	);
	rows.push({ id, lat, lon, height, samples });
	console.log(id, samples[0]);
}
writeFileSync('tests/fixtures/observer.json', JSON.stringify(rows, null, 2) + '\n');
