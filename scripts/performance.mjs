import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const paths = process.argv.slice(2);
assert(paths.length);
for (const path of paths) {
	const { family, desktop, throttled, sizes } = JSON.parse(readFileSync(path));
	if (family === 'chrome') assert(throttled);
	for (const profile of [desktop, ...(throttled ? [throttled] : [])]) {
		assert.equal(profile.standalone.length, profile.baseline.length);
		assert(profile.standalone.length >= (family === 'chrome' ? 30 : 12));
		for (const metric of ['cold', 'full', 'standard']) {
			const [a, b] = ['standalone', 'baseline'].map((key) => {
				const times = profile[key]
					.map((row) => {
						assert([sizes[key].br, sizes[key].gzip].includes(row.serverBytes));
						assert(Number.isFinite(row[metric]) && row[metric] > 0);
						return row[metric];
					})
					.sort((a, b) => a - b);
				const n = times.length;
				return [
					(times[Math.floor((n - 1) / 2)] + times[Math.floor(n / 2)]) / 2,
					times[Math.ceil(0.95 * n) - 1]
				];
			});
			console.log(family, profile === desktop ? 'default' : '4x', metric, 'median/p95', a, b);
			assert(a[0] < b[0], family + ' ' + metric + ' median regression');
		}
	}
}
