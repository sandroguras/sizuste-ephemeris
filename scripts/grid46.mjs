// JPL Horizons center offsets from each system barycenter, sampled every two hours.
import { existsSync, writeFileSync } from 'node:fs';
const body = process.argv.includes('--neptune') ? 8 : 7;
const grid = body === 8 ? 'neptune47' : 'uranus46';
for (let part = 0; part < 12; part++) {
	const first = 2415003.5 + part * 6120;
	const last = Math.min(first + 6120, 2415003.5 + 73440);

	const path = '.cache/lab/' + grid + '-' + part + '.bin';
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
		START_TIME: "'JD" + first + "'",
		STOP_TIME: "'JD" + last + "'",
		STEP_SIZE: "'120 m'"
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
		if (row.length !== 7 || row.some((x) => !Number.isFinite(x)) || Math.abs(row[0] - (first + index / 12)) > 2e-8)
			throw Error(line);
		data.set(row, index * 7);
	}
	if (lines.length !== (last - first) * 12 + 1) throw Error('Incomplete grid');
	console.log(part, lines.length);
	writeFileSync(path, data);
}
