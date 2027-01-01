// Both APIs deliver longitude, latitude, range, rates and retrograde status in TT.
export function benchmark(state, sw) {
	const methods = {
		fast: state,
		swiss: (jd, id) => {
			const r = sw.calc(jd, id, 258);
			return {
				lat: r.latitude,
				latSpeed: r.latitudeSpeed,
				distance: r.distance,
				distanceSpeed: r.distanceSpeed,
				lon: r.longitude,
				speed: r.longitudeSpeed,
				retrograde: r.longitudeSpeed < 0
			};
		}
	};
	const runs = { fast: [], swiss: [] };
	let sink = 0;
	for (let round = -2; round < 7; round++) {
		const dates = Float64Array.from(
			{ length: 10000 },
			(_, j) => 2415020.5 + ((j * 137 + (round + 2) * 151) % 73414) + 0.125
		);
		for (const name of round % 2 ? ['fast', 'swiss'] : ['swiss', 'fast']) {
			const fn = methods[name];
			const before = performance.now();
			for (const date of dates)
				for (let id = 0; id < 10; id++) {
					const r = fn(date, id);
					sink += r.lon + r.lat + r.latSpeed + r.distance + r.distanceSpeed + r.speed + Number(r.retrograde);
				}
			if (round >= 0) runs[name].push(performance.now() - before);
		}
	}
	if (!Number.isFinite(sink)) throw Error('Invalid motion');
	return runs;
}
