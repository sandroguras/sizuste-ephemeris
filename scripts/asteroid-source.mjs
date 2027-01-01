import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
const dir = '.cache/minor/';
mkdirSync(dir, { recursive: true });
const checks = [];
for (const id of [5, 6, 7, 10, 16, 433]) {
	const step = id === 433 ? 1 : 2;
	for (const test of [false, true]) {
		const file = dir + id + (test ? '-test' : '') + '.json';
		if (!existsSync(file)) {
			const params = new URLSearchParams({
				format: 'json',
				COMMAND: "'" + id + ";'",
				CENTER: "'500@399'",
				TIME_TYPE: 'TT',
				QUANTITIES: "'2,20,31'",
				OBJ_DATA: 'NO',
				CSV_FORMAT: 'YES',
				CAL_FORMAT: 'JD',
				ANG_FORMAT: 'DEG',
				EXTRA_PREC: 'YES',
				START_TIME: test ? "'JD2415021.12345'" : "'JD2415004.5'",
				STOP_TIME: "'JD2488450.5'",
				STEP_SIZE: "'" + (test ? 277 : step) + " d'"
			});
			for (let i = 0; i < 3; i++) {
				try {
					const { result, error } = await (
						await fetch('https://ssd.jpl.nasa.gov/api/horizons.api?' + params)
					).json();
					const block = result?.split('$$SOE')[1]?.split('$$EOE')[0];
					if (!block) throw Error(error || result?.slice(0, 320));
					console.log(result.split('\n').find((s) => s.includes('Target body name')));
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
					assert(rows.every((r) => r.length === 7 && r.every(Number.isFinite)));
					writeFileSync(file, JSON.stringify(rows));
					break;
				} catch (e) {
					if (i === 2) throw e;
					await new Promise((r) => setTimeout(r, 2500));
				}
			}
		}
		const rows = JSON.parse(readFileSync(file));
		console.log(id, test, rows.length);
		if (test) {
			checks.push([id, rows.filter((x) => x[0] < 2488434.5)]);
			continue;
		}
		assert.equal(rows.length, 73446 / step + 1);
		// Longitude, latitude, distance and apparent RA/Dec of date.
		const bytes = Buffer.alloc(rows.length * 20);
		rows.forEach((r, i) =>
			[r[5], r[6], r[3], r[1], r[2]].forEach((x, j) =>
				bytes.writeInt32LE(Math.round(x * (j === 2 ? 1e8 : 5e6)), 20 * i + 4 * j)
			)
		);
		writeFileSync('data/minor-' + id + '.bin', bytes);
	}
}
writeFileSync('tests/fixtures/minor.json', JSON.stringify(checks) + '\n');
