// Development-only comparison. Search each catalog independently, then match by date.
import Swiss from 'swisseph-wasm';
import { findEclipses } from '../index.mjs';
import reference from '../tests/fixtures/eclipses.json' with { type: 'json' };
import { writeFileSync } from 'node:fs';
const swiss = new Swiss();
await swiss.initSwissEph();
const start = 2415020.5,
	end = 2488434.5;
function swissEvents(kind) {
	const events = [];
	let ut = start - 1;
	for (;;) {
		const event = kind === 'solar' ? swiss.sol_eclipse_when_glob(ut, 2, 0, 0) : swiss.lun_eclipse_when(ut, 2, 0, 0);
		if (!event || !(event.tret[0] > ut)) throw Error('Swiss search failed at ' + ut);
		const { retFlag: f, tret } = event;
		const jdTT = tret[0] + swiss.deltat_ex(tret[0], 2);
		if (jdTT >= end) return events;
		if (jdTT >= start)
			events.push({
				jdTT,
				type: f & 32 ? 'hybrid' : f & 4 ? 'total' : f & 8 ? 'annular' : f & 16 ? 'partial' : 'penumbral'
			});
		ut = tret[0] + 1;
	}
}
function metrics(values) {
	const a = values.map(Math.abs).sort((x, y) => x - y),
		n = a.length;
	const avg = (xs) => xs.reduce((s, x) => s + x, 0) / n;
	return {
		n,
		meanSigned: avg(values),
		median: (a[Math.floor((n - 1) / 2)] + a[Math.floor(n / 2)]) / 2,
		p95: a[Math.ceil(0.95 * n) - 1],
		max: a.at(-1),
		rms: Math.sqrt(avg(a.map((x) => x * x)))
	};
}
const report = {};
for (const kind of ['solar', 'lunar']) {
	const rows = reference[kind];
	const ours = findEclipses(start, end, kind),
		theirs = swissEvents(kind);
	const times = [[], []];
	const methods = [() => findEclipses(start, end, kind), () => swissEvents(kind)];
	for (let i = 0; i < 8; i++) {
		for (const index of i % 2 ? [1, 0] : [0, 1]) {
			const begin = performance.now();
			const events = methods[index]();
			times[index].push(performance.now() - begin);
			if (events.length !== (index ? theirs : ours).length) throw Error('Unstable event count');
		}
	}
	const [sizuste, comparison] = times.map((list) => metrics(list).median);
	const match = (events, row) => events.find((p) => Math.abs(p.jdTT - row[0]) < 0.5);
	const common = rows.filter((row) => match(ours, row) && match(theirs, row));
	function score(events) {
		const errors = (col) => metrics(common.map((row) => (match(events, row).jdTT - row[col]) * 86400));
		return {
			count: events.length,
			missing: rows.filter((row) => !match(events, row)).map((r) => r[0]),
			extra: events.filter((e) => !rows.some((r) => Math.abs(r[0] - e.jdTT) < 0.5)),
			wrongType: rows
				.filter((r) => match(events, r) && match(events, r).type !== r[1])
				.map((r) => [r[0], r[1], match(events, r).type]),
			de440sSeconds: errors(3),
			nasaSeconds: errors(0)
		};
	}
	console.log(kind, 'warm medians in ms', sizuste, comparison);
	report[kind] = {
		expected: rows.length,
		warmSearchMs: { sizuste, swiss: comparison },
		sizuste: score(ours),
		swiss: score(theirs)
	};
}
console.log(JSON.stringify(report));
for (const i of [0, 1]) console.log(swiss.get_current_file_data(i));
writeFileSync('benchmarks/eclipses.json', JSON.stringify(report, null, 2) + '\n');
