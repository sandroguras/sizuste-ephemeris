export type RetrogradeFunction = (jdTT: number, id: number) => { retrograde: boolean };

export interface StationEvent {
	/** TT Julian day. */
	jd: number;
	/** Direction after the station. */
	retrograde: boolean;
}

// Return TT dates of direction changes for Mercury through Pluto.
// A two-day cadence is specific to these planets over the fitted range.
export function findStations(state: RetrogradeFunction, id: number, start: number, end: number): StationEvent[] {
	if (!(Number.isInteger(id) && id >= 2 && id <= 9 && Number.isFinite(start) && Number.isFinite(end) && start < end))
		throw RangeError('Invalid station search');
	const events: StationEvent[] = [];
	let left = start;
	let retrograde = state(left, id).retrograde;
	while (left < end) {
		const right = Math.min(left + 2, end);
		const next = state(right, id).retrograde;
		if (next !== retrograde) {
			let lo = left,
				hi = right;
			for (let step = 0; step < 32; step++) {
				const mid = (lo + hi) / 2;
				if (state(mid, id).retrograde === retrograde) lo = mid;
				else hi = mid;
			}
			events.push({ jd: (lo + hi) / 2, retrograde: next });
		}
		left = right;
		retrograde = next;
	}
	return events;
}
