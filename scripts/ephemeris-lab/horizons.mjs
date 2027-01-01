// One sequential request per body. Use actual centers to match NatalView's fixtures.
import { writeFileSync } from 'node:fs';
const validation = process.argv.includes('--validation');
const stress = process.argv.includes('--stress');
// TT dates with >1 arcsecond residual against Skyfield's point-mass deflection.
const conjunctions = [
	2430870.9513605726, 2431610.664599899, 2432917.2419196605, 2437310.924122651, 2460266.529708081, 2461182.9584466475,
	2463232.7468721177, 2477426.798288294, 2415728.5, 2422088.5, 2422172.5, 2430536.5, 2446040.5, 2464160.5, 2476352.5,
	2482808.5, 2485712.5
].sort((a, b) => a - b);
const rows = [];
for (const [id, target] of [10, 301, 199, 299, 499, 599, 699, 799, 899, 999].entries()) {
	const query = new URLSearchParams({
		format: 'json',
		COMMAND: "'" + target + "'",
		OBJ_DATA: 'NO',
		MAKE_EPHEM: 'YES',
		EPHEM_TYPE: 'OBSERVER',
		CENTER: "'500@399'",
		TIME_TYPE: 'UT',
		QUANTITIES: "'31'",
		START_TIME: validation ? "'1900-05-09 16:41'" : "'1900-02-14 07:13'",
		STOP_TIME: "'2100-12-31'",
		STEP_SIZE: "'173 d'",
		ANG_FORMAT: 'DEG',
		EXTRA_PREC: 'YES',
		CSV_FORMAT: 'YES',
		CAL_FORMAT: 'JD'
	});
	if (stress) {
		if (![4, 5, 6, 7, 8].includes(id)) continue;
		for (const key of ['START_TIME', 'STOP_TIME', 'STEP_SIZE']) query.delete(key);
		query.set('TIME_TYPE', 'TT');
		query.set('TLIST', conjunctions.map((d) => "'" + d + "'").join(','));
	}
	const response = await fetch('https://ssd.jpl.nasa.gov/api/horizons.api?' + query);
	const { result, error } = await response.json();
	const block = result?.split('$$SOE')[1]?.split('$$EOE')[0];
	if (!block) throw Error(error ?? result?.slice(0, 300));
	const lines = block.trim().split('\n');
	if (lines.length !== (stress ? conjunctions.length : validation ? 424 : 425)) throw Error(String(lines.length));
	for (const line of lines) {
		const parts = line
			.split(',')
			.map((x) => x.trim())
			.filter(Boolean);
		const jd = Number(parts[0]),
			lon = Number(parts.at(-2));
		if (!(jd > 2415020 && jd < 2488435 && lon >= 0 && lon < 360)) throw Error(line);
		rows.push({ jd, lon, id });
	}
	console.log(target, lines.length, lines[0]);
}
writeFileSync(
	stress ? '.cache/lab/stress.json' : validation ? '.cache/lab/validation.json' : '.cache/lab/horizons.json',
	JSON.stringify(rows)
);
