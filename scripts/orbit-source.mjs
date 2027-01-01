// Sample at different times of day from the satellite-center fits.
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const angles = process.argv.includes('--angles');
for (const target of [199, 299, 399, 499, 599, 699, 799, 899, 999]) {
	const params = new URLSearchParams({
		format: 'json',
		COMMAND: "'" + target + "'",
		CENTER: "'500@10'",
		EPHEM_TYPE: angles ? 'ELEMENTS' : 'VECTORS',
		VEC_TABLE: '2',
		VEC_CORR: 'NONE',
		REF_PLANE: angles ? 'ECLIPTIC' : 'FRAME',
		OUT_UNITS: 'AU-D',
		VEC_LABELS: 'NO',
		OBJ_DATA: 'NO',
		CSV_FORMAT: 'YES',
		START_TIME: "'JD2415023.875'",
		STOP_TIME: "'JD2488433.5'",
		STEP_SIZE: "'1963331 m'"
	});
	for (let retry = 0; retry < 3; retry++)
		try {
			const r = await fetch('https://ssd.jpl.nasa.gov/api/horizons.api?' + params);
			const { result, error } = await r.json();
			const lines = result?.split('$$SOE')[1]?.split('$$EOE')[0].trim().split('\n');
			assert(lines?.length > 50, error || result?.slice(0, 250));
			assert(
				lines.every(
					(line, i) => Math.abs(Number(line.split(',')[0]) - (2415023.875 + (i * 1963331) / 1440)) < 1e-7
				)
			);
			writeFileSync(
				(angles ? '.cache/lab/angles-' : '.cache/lab/offgrid-') + target + '.txt',
				lines.join('\n') + '\n'
			);
			console.log(target);
			break;
		} catch (e) {
			console.log(e.message);
			if (retry === 2) throw e;
			await new Promise((resolve) => setTimeout(resolve, 2000));
		}
}
