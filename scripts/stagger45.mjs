// JPL Horizons center offsets from each system barycenter, sampled every 1507 minutes.
import { existsSync, writeFileSync } from 'node:fs';
for (const body of [7, 8]) {
	const path = '.cache/lab/stagger45-' + body + '.bin';
	if (existsSync(path)) continue;
	const params = new URLSearchParams({
		format: 'json',
		COMMAND: "'" + (body * 100 + 99) + "'",
		CENTER: "'500@" + body + "'",
		OBJ_DATA: 'NO',
		EPHEM_TYPE: 'VECTORS',
		VEC_TABLE: '2',
		VEC_CORR: 'NONE',
		REF_PLANE: 'FRAME',
		OUT_UNITS: 'KM-S',
		CSV_FORMAT: 'YES',
		VEC_LABELS: 'NO',
		START_TIME: "'1899-12-15'",
		STOP_TIME: "'2101-02-01'",
		STEP_SIZE: "'1507 m'"
	});
	const response = await fetch('https://ssd.jpl.nasa.gov/api/horizons.api?' + params);
	if (!response.ok) throw Error(String(response.status));
	const { result, error } = await response.json();
	const block = result?.split('$$SOE')[1]?.split('$$EOE')[0];
	if (!block) throw Error(error ?? result?.slice(0, 500));
	const lines = block.trim().split('\n');
	const data = new Float64Array(lines.length * 7);
	for (const [index, line] of lines.entries()) {
		const [jd, , ...fields] = line.split(',');
		const row = [Number(jd), ...fields.slice(0, 6).map(Number)];
		if (
			row.length !== 7 ||
			row.some((x) => !Number.isFinite(x)) ||
			Math.abs(row[0] - (2415003.5 + (index * 1507) / 1440)) > 2e-8
		)
			throw Error(line);
		data.set(row, index * 7);
	}
	console.log(body, lines.length, lines[0]);
	writeFileSync(path, data);
}
