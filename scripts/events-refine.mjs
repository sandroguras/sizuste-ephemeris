// Half-day interpolation is unreliable for rapid solar light bending.
// Re-evaluate both bodies one minute either side of every near-Sun root.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';
const cache = '.cache/events/';
const read = (f) => JSON.parse(readFileSync(f));
const data = read(cache + 'coarse.json');
const tables = Array.from({ length: 10 }, (_, i) => read(cache + i + '.json'));
const sun = tables[0];
const wrap = (x) => (((x % 360) + 540) % 360) - 180;
const selected = data.conjunctions.filter(([a, b, t]) => {
	const index = Math.round((t - sun[0][0]) * 2);
	const s = sun[index];
	return a === 0 || Math.abs(wrap(tables[b][index][5] - s[5])) < 5;
});
const values = new Map();
for (const [id, target] of [10, 301, 199, 299, 499, 599, 699, 799, 899, 999].entries()) {
	const times = selected
		.filter(([a, b]) => a === id || b === id)
		.flatMap(([, , t]) => [t - 1 / 1440, t + 1 / 1440])
		.sort((a, b) => a - b);
	for (let i = 0; i < times.length; i += 60) {
		const batch = times.slice(i, i + 60);
		const query = new URLSearchParams({
			format: 'json',
			COMMAND: "'" + target + "'",
			CENTER: "'500@399'",
			TIME_TYPE: 'TT',
			QUANTITIES: "'31'",
			OBJ_DATA: 'NO',
			CSV_FORMAT: 'YES',
			CAL_FORMAT: 'JD',
			ANG_FORMAT: 'DEG',
			EXTRA_PREC: 'YES',
			TLIST: batch.map((t) => "'" + t.toFixed(8) + "'").join(',')
		});
		const file = cache + 'dense-' + id + '-' + i + '.json';
		if (!existsSync(file)) {
			const res = await fetch('https://ssd.jpl.nasa.gov/api/horizons.api?' + query);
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
			assert.equal(rows.length, batch.length);
			writeFileSync(file, JSON.stringify(rows));
		}
		const rows = read(file);
		for (const [j, t] of batch.entries()) {
			assert(Math.abs(rows[j][0] - t) < 1e-7);
			values.set(id + '-' + t, rows[j][1]);
		}
	}
	console.log(id, times.length);
}
for (const row of selected) {
	const [a, b, t] = row;
	const diff = (x) => wrap(values.get(a + '-' + x) - values.get(b + '-' + x));
	const l = diff(t - 1 / 1440),
		r = diff(t + 1 / 1440);
	assert(l * r < 0);
	row[2] = t - (l + r) / (r - l) / 1440;
}
console.log('refined', selected.length);
writeFileSync('tests/fixtures/events.json', JSON.stringify(data) + '\n');
