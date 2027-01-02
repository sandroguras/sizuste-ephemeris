// Independent apparent center directions and ranges for 2020–2029 and a separate 2010–2019 interval.
import { existsSync, writeFileSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
const early = process.argv.includes('--2010');
const directory = early ? '.cache/events2010' : '.cache/events';
mkdirSync(directory, { recursive: true });
for (const [id, target] of [10, 301, 199, 299, 499, 599, 699, 799, 899, 999].entries()) {
	if (early && !id) continue;
	const path = directory + '/' + id + '.json';
	if (existsSync(path)) continue;
	const params = new URLSearchParams({
		format: 'json',
		COMMAND: "'" + target + "'",
		CENTER: "'500@399'",
		TIME_TYPE: 'TT',
		QUANTITIES: "'2,20,31'",
		OBJ_DATA: 'NO',
		CSV_FORMAT: 'YES',
		CAL_FORMAT: 'JD',
		ANG_FORMAT: 'DEG',
		EXTRA_PREC: 'YES',
		START_TIME: early ? "'2009-12-20'" : "'2019-12-20'",
		STOP_TIME: early ? "'2020-01-12'" : "'2030-01-12'",
		STEP_SIZE: id === 1 ? "'6 h'" : "'12 h'"
	});
	for (let i = 0; i < 3; i++) {
		try {
			const res = await fetch('https://ssd.jpl.nasa.gov/api/horizons.api?' + params);
			const { result, error } = await res.json();
			const block = result?.split('$$SOE')[1]?.split('$$EOE')[0];
			if (!block) throw Error(error || result?.slice(0, 200));
			const rows = block
				.trim()
				.split('\n')
				.map((l) =>
					l
						.split(',')
						.map((x) => x.trim())
						.filter(Boolean)
						.map(Number)
				);
			assert(rows.length > 7300 && rows.every((r) => r.length === 7 && r.every(Number.isFinite)));
			console.log(id, rows.length, rows[0]);
			writeFileSync(path, JSON.stringify(rows));
			break;
		} catch (e) {
			if (i === 2) throw e;
			await new Promise((resolve) => setTimeout(resolve, 2000));
		}
	}
}
