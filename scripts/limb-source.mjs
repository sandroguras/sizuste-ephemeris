// Uniform independent TT samples. Keep only nodes near solar alignments at pack time.
import { existsSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
for (const target of [10, 301]) {
	for (let start = 2415010.625; start < 2488445; start += 16000) {
		const name = '.cache/limb-' + target + '-' + start + '.json';
		if (existsSync(name)) continue;
		const end = Math.min(start + 15999.5, 2488445.625);
		const params = new URLSearchParams({
			format: 'json',
			COMMAND: "'" + target + "'",
			CENTER: "'500@399'",
			TIME_TYPE: 'TT',
			QUANTITIES: "'2,20'",
			OBJ_DATA: 'NO',
			CSV_FORMAT: 'YES',
			CAL_FORMAT: 'JD',
			ANG_FORMAT: 'DEG',
			EXTRA_PREC: 'YES',
			START_TIME: "'JD" + start + "'",
			STOP_TIME: "'JD" + end + "'",
			STEP_SIZE: "'12 h'"
		});
		for (let retry = 0; retry < 4; retry++)
			try {
				const r = await fetch('https://ssd.jpl.nasa.gov/api/horizons.api?' + params);
				const { result, error } = await r.json();
				const lines = result?.split('$$SOE')[1]?.split('$$EOE')[0].trim().split('\n');
				assert(lines?.length === 1 + 2 * (end - start), error || result?.slice(0, 250));
				const samples = lines.map((line) =>
					line
						.split(',')
						.map((x) => x.trim())
						.filter(Boolean)
						.map(Number)
				);
				assert(samples.every((r, j) => r.length === 5 && r.every(Number.isFinite) && r[0] === start + j / 2));
				writeFileSync(name, JSON.stringify(samples));
				console.log(name);
				break;
			} catch (e) {
				console.log(e.message);
				if (retry === 3) throw e;
				await new Promise((resolve) => setTimeout(resolve, 2000));
			}
	}
}
