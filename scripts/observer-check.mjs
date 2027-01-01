// Optional comparison only. Neither the runtime nor offline tests depend on Swiss.
import Swiss from 'swisseph-wasm';
import { horizonEvents } from '../index.mjs';
const swiss = new Swiss();
await swiss.initSwissEph();
const errors = { rise: [], set: [], transit: [], lowerTransit: [] };
for (const jd of [2451544.5, 2460408.5, 2460482.5]) {
	for (const [lon, lat, height] of [
		[0, 51.5, 0],
		[-155.47, 19.82, 4205],
		[151.21, -33.87, 58]
	]) {
		for (let id = 0; id < 10; id++) {
			const events = horizonEvents(
				jd,
				jd + 1.5,
				id,
				{ lon, lat, height },
				{ refraction: 0, limb: 'center', twilight: false }
			);
			for (const [i, type] of Object.keys(errors).entries()) {
				const ref = swiss.rise_trans(jd, id, '', 2, (1 << i) | 256 | 512, [lon, lat, height], 1013, 15)?.[0];
				const event = events.find((e) => e.type === type);
				if (!event || !(ref >= jd && ref < jd + 1.5)) throw Error(JSON.stringify({ jd, id, type, ref, event }));
				errors[type].push(Math.abs(event.jd - ref) * 86400);
			}
		}
	}
}
for (const [type, values] of Object.entries(errors)) {
	values.sort((a, b) => a - b);
	const n = values.length;
	console.log(type, { n, medianSeconds: (values[n / 2 - 1] + values[n / 2]) / 2, maxSeconds: values.at(-1) });
}
