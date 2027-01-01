// Geocentric apparent longitude. A semicolon explicitly selects a small body.
import { existsSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
for (const [id, name] of [
	[2060, 'chiron'],
	[1, 'ceres'],
	[2, 'pallas'],
	[3, 'juno'],
	[4, 'vesta']
]) {
	for (const test of [false, true]) {
		const path = '.cache/lab/' + name + (test ? '-test' : '') + '.json';
		if (existsSync(path)) continue;
		const params = new URLSearchParams({
			format: 'json',
			COMMAND: "'" + id + ";'",
			CENTER: "'500@399'",
			EPHEM_TYPE: 'OBSERVER',
			TIME_TYPE: 'TT',
			QUANTITIES: "'31'",
			OBJ_DATA: 'NO',
			CAL_FORMAT: 'JD',
			ANG_FORMAT: 'DEG',
			EXTRA_PREC: 'YES',
			CSV_FORMAT: 'YES',
			START_TIME: test ? "'1900-01-09 15:49'" : "'1899-10-01'",
			STOP_TIME: test ? "'2100-12-31'" : "'2101-04-01'",
			STEP_SIZE: test ? "'127 d'" : "'2 d'"
		});
		const response = await fetch('https://ssd.jpl.nasa.gov/api/horizons.api?' + params);
		if (!response.ok) throw Error(String(response.status));
		const { result, error } = await response.json();
		const block = result?.split('$$SOE')[1]?.split('$$EOE')[0];
		if (!block) throw Error(error ?? result?.slice(0, 600));
		const rows = block
			.trim()
			.split('\n')
			.map((line, i) => {
				const fields = line
					.split(',')
					.map((s) => s.trim())
					.filter(Boolean);
				const jd = Number(fields[0]),
					lon = Number(fields.at(-2));
				assert.ok(
					lon >= 0 &&
						lon < 360 &&
						Math.abs(jd - ((test ? 2415029.159027778 : 2414928.5) + i * (test ? 127 : 2))) < 1e-6,
					line
				);
				return [jd, lon];
			});
		console.log(name, rows.length, result.match(/Target body name.*/)?.[0]);
		writeFileSync(path, JSON.stringify(rows));
	}
}
