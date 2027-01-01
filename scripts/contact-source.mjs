// Independently sample apparent geocentric directions close to each reference event.
// No API data from this check enters the runtime.
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const events = JSON.parse(readFileSync('tests/fixtures/local-solar.json'));
const epochs = events
	.flatMap((row) => row[3])
	.sort((a, b) => a - b)
	.map((t) => t + 69.184 / 86400);
for (const [id, target] of [10, 301].entries()) {
	const values = [];
	for (let i = 0; i < epochs.length; i += 16) {
		const tlist = epochs.slice(i, i + 16).flatMap((t) => [-10, 10].map((dt) => t + dt / 86400));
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
			TLIST: tlist.map((t) => "'" + t.toFixed(9) + "'").join(' ')
		});
		for (let retry = 0; retry < 3; retry++)
			try {
				const r = await fetch('https://ssd.jpl.nasa.gov/api/horizons.api?' + params);
				const { result, error } = await r.json();
				const lines = result?.split('$$SOE')[1]?.split('$$EOE')[0].trim().split('\n');
				assert(lines?.length === tlist.length, error || result?.slice(0, 250));
				const samples = lines.map((line) =>
					line
						.split(',')
						.map((x) => x.trim())
						.filter(Boolean)
						.map(Number)
				);
				assert(
					samples.every(
						(r, j) => r.length === 7 && r.every(Number.isFinite) && Math.abs(r[0] - tlist[j]) < 1e-7
					)
				);
				values.push(...samples);
				break;
			} catch (e) {
				if (retry === 2) throw e;
				await new Promise((resolve) => setTimeout(resolve, 2000));
			}
	}
	writeFileSync('.cache/contact-' + id + '.json', JSON.stringify(values));
}
