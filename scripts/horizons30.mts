// SPDX-License-Identifier: GPL-3.0-only
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
type Row = [jdTT: number, longitude: number];
const TARGETS = [10, 301, 199, 299, 499, 599, 699, 799, 899, 999];
function checkRows(rows: Row[], dates: number[]): void {
	assert.equal(rows.length, dates.length, 'Horizons row count');
	rows.forEach(([jd, lon], i) => {
		assert(Math.abs(jd - dates[i]) < 1e-7, `epoch ${jd}, expected ${dates[i]}`);
		assert(Number.isFinite(lon) && lon >= 0 && lon <= 360, `longitude ${lon} at ${jd}`);
	});
}

export async function request(id: number, dates: number[]): Promise<Row[]> {
	const input = [
		'!$$SOF',
		`COMMAND='${TARGETS[id]}'`,
		"OBJ_DATA='NO'",
		"EPHEM_TYPE='OBSERVER'",
		"CENTER='500@399'",
		"TIME_TYPE='TT'",
		"QUANTITIES='31'",
		"ANG_FORMAT='DEG'",
		"EXTRA_PREC='YES'",
		"CSV_FORMAT='YES'",
		"CAL_FORMAT='JD'",
		'TLIST=' + dates.map((jd) => `'${jd}'`).join('\n')
	].join('\n');
	const key = createHash('sha256').update(input).digest('hex').slice(0, 16);
	const file = `.cache/stations30-${id}-${key}.json`;
	if (existsSync(file)) {
		const cached = JSON.parse(readFileSync(file, 'utf8')) as Row[];
		checkRows(cached, dates);
		return cached;
	}
	for (let attempt = 1; ; attempt++) {
		try {
			const form = new FormData();
			form.append('format', 'json');
			form.append('input', new Blob([input + '\n']), 'input.txt');
			const response = await fetch('https://ssd.jpl.nasa.gov/api/horizons_file.api', {
				method: 'POST',
				body: form,
				signal: AbortSignal.timeout(180_000)
			});
			const text = await response.text();
			if (!response.ok) throw new Error(`HTTP ${response.status}: ${text.slice(0, 350)}`);
			const { result, error } = JSON.parse(text) as { result?: string; error?: string };
			const body = result?.split('$$SOE')[1]?.split('$$EOE')[0];
			if (!body) throw new Error(error ?? result?.slice(0, 350) ?? 'empty Horizons response');
			const rows = body
				.trim()
				.split('\n')
				.map((line): Row => {
					const values = line
						.split(',')
						.map((value) => value.trim())
						.filter(Boolean);
					return [Number(values[0]), Number(values.at(-2))];
				});
			checkRows(rows, dates);
			writeFileSync(file + '.tmp', JSON.stringify(rows));
			renameSync(file + '.tmp', file);
			return rows;
		} catch (error) {
			if (attempt === 4) throw error;
			console.warn(`body ${id}: attempt ${attempt} failed, retrying:`, error);
			await new Promise<void>((resolve) => setTimeout(resolve, 3000 * attempt));
		}
	}
}
