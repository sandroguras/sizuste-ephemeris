// Independent TT grid and centered differences around regular dates and Swiss stations.
import Swiss from 'swisseph-wasm';
import { writeFileSync, existsSync, readFileSync } from 'node:fs';
const sw = new Swiss();
await sw.initSwissEph();
const start = 2415020.5,
	end = 2488434.5;
const finalGrid = [],
	grid = [],
	motion = [];
for (const [id, target] of [10, 301, 199, 299, 499, 599, 699, 799, 899, 999].entries()) {
	const query = async (mode, params) => {
		const file = '.cache/lab/' + mode + target + '.json';
		if (existsSync(file)) return JSON.parse(readFileSync(file));
		const q = new URLSearchParams({
			format: 'json',
			COMMAND: "'" + target + "'",
			OBJ_DATA: 'NO',
			MAKE_EPHEM: 'YES',
			EPHEM_TYPE: 'OBSERVER',
			CENTER: "'500@399'",
			TIME_TYPE: 'TT',
			QUANTITIES: "'31'",
			ANG_FORMAT: 'DEG',
			EXTRA_PREC: 'YES',
			CSV_FORMAT: 'YES',
			CAL_FORMAT: 'JD',
			...params
		});
		const response = await fetch('https://ssd.jpl.nasa.gov/api/horizons.api?' + q);
		const { result, error } = await response.json();
		const block = result?.split('$$SOE')[1]?.split('$$EOE')[0];
		if (!block) throw Error(error ?? result?.slice(0, 300));
		const rows = block
			.trim()
			.split('\n')
			.map((line) => {
				const fields = line
					.split(',')
					.map((s) => s.trim())
					.filter(Boolean);
				const jd = Number(fields[0]),
					lon = Number(fields.at(-2));
				if (!(jd >= start && jd < end && lon >= 0 && lon < 360)) throw Error(line);
				return { id, jd, lon };
			});
		writeFileSync(file, JSON.stringify(rows));
		return rows;
	};
	const positions = await query('tt', {
		START_TIME: "'1900-01-21 09:25'",
		STOP_TIME: "'2100-12-31'",
		STEP_SIZE: "'137 d'"
	});
	grid.push(...positions);
	finalGrid.push(
		...(await query('finalTT', {
			START_TIME: "'1900-03-19 15:07'",
			STOP_TIME: "'2100-12-31'",
			STEP_SIZE: "'163147 m'"
		}))
	);
	const centers = Array.from({ length: 48 }, (_, i) => ({ jd: start + 100 + i * 1541, station: false }));
	if (id >= 2) {
		const speed = (jd) => sw.calc(jd, id, 258).longitudeSpeed;
		for (let d = 2451545; centers.length < 56 && d < end - 5; d += 5) {
			let a = d,
				b = d + 5;
			if (speed(a) * speed(b) > 0) continue;
			for (let i = 0; i < 30; i++) {
				const mid = (a + b) / 2;
				if (speed(a) * speed(mid) <= 0) b = mid;
				else a = mid;
			}
			centers.push({ jd: (a + b) / 2, station: true });
		}
	}
	centers.sort((a, b) => a.jd - b.jd);
	const h = 0.05;
	const list = centers.flatMap(({ jd }) => [-2, -1, 0, 1, 2].map((i) => "'" + (jd + i * h).toFixed(8) + "'"));
	const rows = [];
	for (let i = 0; i < list.length; i += 60)
		rows.push(...(await query('rates' + i + '-', { TLIST: list.slice(i, i + 60).join(',') })));
	if (rows.length !== list.length) throw Error(String(rows.length));
	for (const { jd, station } of centers) {
		const batch = [-2, -1, 0, 1, 2].map((k) => rows.find((r) => Math.abs(r.jd - jd - k * h) < 1e-7));
		if (batch.some((r) => !r)) throw Error('Time mismatch');
		const [a, b, , d, e] = batch.map((r) => ((r.lon - batch[2].lon + 540) % 360) - 180);
		const speed = (8 * (d - b) - (e - a)) / (12 * h);
		motion.push({
			...batch[2],
			station,
			speed, // Derivative coefficients of the quartic through five unwrapped longitudes.
			acceleration: (16 * (b + d) - a - e) / (12 * h * h),
			quadratic: (e - a - 2 * (d - b)) / (4 * h ** 3),
			cubic: (a + e - 4 * (d + b)) / (6 * h ** 4)
		});
	}
	console.log(target, positions.length, centers.length);
}
writeFileSync('.cache/lab/motion.json', JSON.stringify({ grid, finalGrid, motion }));
