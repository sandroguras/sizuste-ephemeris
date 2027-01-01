// Freeze dates independently of both engines. Select 16 reversals per planet
// by rank in a two-day Horizons scan and 16 regular dates per body.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const cache = '.cache/lab/';
const final = process.argv.includes('--final');
const result = [];
const wrap = (x) => ((x + 540) % 360) - 180;
for (const [id, target] of [10, 301, 199, 299, 499, 599, 699, 799, 899, 999].entries()) {
	async function get(label, params) {
		const file = cache + 'state-' + target + '-' + label + '.json';
		if (existsSync(file)) return JSON.parse(readFileSync(file));
		const query = new URLSearchParams({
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
			...params
		});
		const response = await fetch('https://ssd.jpl.nasa.gov/api/horizons.api?' + query);
		if (!response.ok) throw Error(String(response.status));
		const { result: text, error } = await response.json();
		const block = text?.split('$$SOE')[1]?.split('$$EOE')[0];
		if (!block) throw Error(error ?? text?.slice(0, 300));
		const rows = block
			.trim()
			.split('\n')
			.map((line) => {
				const fields = line
					.split(',')
					.map((s) => s.trim())
					.filter(Boolean)
					.map(Number);
				assert.ok(fields.every(Number.isFinite));
				return fields;
			});
		writeFileSync(file, JSON.stringify(rows));
		return rows;
	}
	const dates = Array.from({ length: 16 }, (_, i) => ({
		jd: (final ? 2416129.77 : 2415663.127) + i * 4777.272,
		station: false
	}));
	if (id >= 2) {
		const scan = await get('scan', {
			START_TIME: "'1900-01-01'",
			STOP_TIME: "'2100-12-31'",
			STEP_SIZE: "'2 d'",
			QUANTITIES: "'31'"
		});
		assert.equal(scan.length, 36707);
		const roots = [];
		for (let i = 2; i < scan.length - 2; i++) {
			const [jd, lon] = scan[i];
			const [a, b, , d, e] = scan.slice(i - 2, i + 3).map((r) => wrap(r[1] - lon));
			if (b * d <= 0) continue;
			// Quartic derivative in units of two days.
			const velocity = (x) =>
				(8 * (d - b) - e + a) / 12 +
				x * ((16 * (b + d) - a - e) / 12 + x * ((e - a - 2 * (d - b)) / 4 + (x * (a + e - 4 * (d + b))) / 6));
			let left = -1,
				right = 1;
			if (velocity(left) * velocity(right) > 0) continue;
			for (let j = 0; j < 32; j++) {
				const mid = (left + right) / 2;
				if (velocity(mid) * velocity(left) <= 0) right = mid;
				else left = mid;
			}
			roots.push(jd + left + right);
		}
		for (let i = 0; i < 16; i++)
			dates.push({ jd: roots[Math.floor(((i + (final ? 0.21 : 0.5)) * roots.length) / 16)], station: true });
		console.log(target, roots.length);
	}
	const steps = [-0.2, -0.1, -0.05, 0, 0.05, 0.1, 0.2];
	const times = dates.flatMap(({ jd }) => steps.map((dt) => jd + dt)).sort((a, b) => a - b);
	const samples = [];
	for (let i = 0; i < times.length; i += 60)
		samples.push(
			...(await get(final ? 'blind' + i : i, {
				TLIST: times
					.slice(i, i + 60)
					.map((t) => "'" + t.toFixed(8) + "'")
					.join(',')
			}))
		);
	for (const { jd, station } of dates) {
		const rows = steps.map((dt) => samples.find((r) => Math.abs(r[0] - jd - dt) < 1e-7));
		assert.ok(rows.every((row) => row?.length === 7));
		result.push({ id, station, rows });
	}
}
writeFileSync(cache + (final ? 'state-final.json' : 'state-reference.json'), JSON.stringify(result));
