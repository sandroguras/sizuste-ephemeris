// Check the Venus–Jupiter overlap with 10-second geocentric samples.
import assert from 'node:assert/strict';
const positions = [];
for (const target of [299, 599]) {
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
		START_TIME: "'JD2475611.98'",
		STOP_TIME: "'JD2475612.08'",
		STEP_SIZE: "'864'"
	});
	const { result, error } = await (await fetch('https://ssd.jpl.nasa.gov/api/horizons.api?' + params)).json();
	const block = result?.split('$$SOE')[1]?.split('$$EOE')[0];
	if (!block) throw Error(error || result?.slice(0, 200));
	positions.push(
		block
			.trim()
			.split('\n')
			.map((l) =>
				l
					.split(',')
					.map((x) => x.trim())
					.filter(Boolean)
					.map(Number)
			)
	);
}
const rad = Math.PI / 180;
const separation = positions[0].map(([t, a, b, r], i) => {
	const [jd, x, y, s] = positions[1][i];
	assert.equal(t, jd);
	const sep =
		2 *
		Math.asin(
			Math.hypot(
				Math.sin(((b - y) * rad) / 2),
				Math.sqrt(Math.cos(b * rad) * Math.cos(y * rad)) * Math.sin(((a - x) * rad) / 2)
			)
		);
	const edge = sep - Math.asin(6051.8 / r / 149597870.7) - Math.asin(69911 / s / 149597870.7);
	return { t, separationArcsec: (sep / rad) * 3600, overlap: edge < 0 };
});
const overlap = separation.filter((x) => x.overlap);
console.log(overlap[0], overlap.at(-1), separation.sort((a, b) => a.separationArcsec - b.separationArcsec)[0]);
