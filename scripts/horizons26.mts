// SPDX-License-Identifier: GPL-3.0-only
// Refresh only missing cached inputs. The checks use epochs independent of the fitting grid.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const dir = '.cache/minor/';
mkdirSync(dir, { recursive: true });
const solutions = { 8: 152, 9: 148, 11: 143, 12: 160, 15: 109, 19: 170, 29: 175, 52: 143 };
for (const [id, solution] of Object.entries(solutions)) {
	for (const check of [false, true]) {
		const file = dir + id + (check ? '-test' : '') + '.json';
		if (existsSync(file)) continue;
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
			START_TIME: check ? "'JD2415021.12345'" : "'JD2415004.5'",
			STOP_TIME: "'JD2488450.5'",
			STEP_SIZE: check ? "'277 d'" : "'2 d'"
		});
		const response = await fetch('https://ssd.jpl.nasa.gov/api/horizons.api?' + params);
		assert(response.ok, 'Horizons HTTP ' + response.status);
		const data: unknown = await response.json();
		assert(data && typeof data === 'object' && 'result' in data && typeof data.result === 'string');
		const target = data.result.split('\n').find((l) => l.includes('Target body name'));
		assert(
			target?.includes('name: ' + id + ' ') && target.includes('{source: JPL#' + solution + '}'),
			'Review changed orbit solution: ' + target
		);
		const block = data.result.split('$$SOE')[1]?.split('$$EOE')[0];
		assert(block);
		const rows = block
			.trim()
			.split('\n')
			.map((line) =>
				line
					.split(',')
					.map((s) => s.trim())
					.filter(Boolean)
					.map(Number)
			);
		assert(rows.length === (check ? 266 : 36724) && rows.every((r) => r.length === 7 && r.every(Number.isFinite)));
		writeFileSync(file, JSON.stringify(rows));
	}
}
