// Rebuild V magnitude fixtures from JPL Horizons observer quantity 9.
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const rows = [];
for (const [i, target] of [199, 299, 499, 599, 699, 799, 899, 999].entries()) {
	const params = new URLSearchParams({
		format: 'json',
		COMMAND: "'" + target + "'",
		CENTER: "'500@399'",
		TIME_TYPE: 'TT',
		QUANTITIES: "'9'",
		OBJ_DATA: 'NO',
		CSV_FORMAT: 'YES',
		CAL_FORMAT: 'JD',
		START_TIME: "'2020-01-01'",
		STOP_TIME: "'2029-12-31'",
		STEP_SIZE: "'29 d'"
	});
	for (let retry = 0; retry < 3; retry++)
		try {
			const r = await fetch('https://ssd.jpl.nasa.gov/api/horizons.api?' + params);
			const { result, error } = await r.json();
			const lines = result?.split('$$SOE')[1]?.split('$$EOE')[0].trim().split('\n');
			assert(lines?.length > 120, error || result?.slice(0, 120));
			const samples = lines
				.map((line) =>
					line
						.split(',')
						.map((x) => x.trim())
						.filter(Boolean)
				)
				.map(([t, m]) => [Number(t), i + 2, Number(m)])
				.filter((v) => v.every(Number.isFinite));
			console.log(target, samples.length, samples[0]);
			assert(samples.length > 80);
			rows.push(...samples);
			break;
		} catch (e) {
			if (retry === 2) throw e;
			await new Promise((resolve) => setTimeout(resolve, 2000));
		}
}
writeFileSync('tests/fixtures/magnitudes.json', JSON.stringify(rows) + '\n');
