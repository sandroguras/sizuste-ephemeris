// Sample slow differences between DE440s and the current Horizons system
// solutions, separately from the fast center offsets and observer tables.
import { writeFileSync } from 'node:fs';
for (const id of [7, 8]) {
	const params = new URLSearchParams({
		format: 'json',
		COMMAND: "'" + (id * 100 + 99) + "'",
		CENTER: "'500@0'",
		OBJ_DATA: 'NO',
		EPHEM_TYPE: 'VECTORS',
		VEC_TABLE: '1',
		VEC_CORR: 'NONE',
		REF_PLANE: 'FRAME',
		OUT_UNITS: 'KM-S',
		CSV_FORMAT: 'YES',
		VEC_LABELS: 'NO',
		START_TIME: "'1899-12-15'",
		STOP_TIME: "'2101-01-20'",
		STEP_SIZE: "'50 d'"
	});
	const response = await fetch('https://ssd.jpl.nasa.gov/api/horizons.api?' + params);
	const { result, error } = await response.json();
	const block = result?.split('$$SOE')[1]?.split('$$EOE')[0];
	if (!block) throw Error(error ?? result?.slice(0, 500));
	const positions = block
		.trim()
		.split('\n')
		.map((line) => {
			const [jd, , x, y, z] = line.split(',');
			return [jd, x, y, z].map(Number);
		});
	console.log(id, result.match(/Target body name.*/)?.[0], positions.length);
	writeFileSync('.cache/lab/outer' + id + '.json', JSON.stringify(positions));
}
