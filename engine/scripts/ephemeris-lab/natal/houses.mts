const rad = Math.PI / 180;
export const norm = (x: number) => ((x % 360) + 360) % 360;
const sin = (x: number) => Math.sin(x * rad);
const cos = (x: number) => Math.cos(x * rad);
const tan = (x: number) => Math.tan(x * rad);
const angle = (y: number, x: number) => norm(Math.atan2(y, x) / rad);
const asin = (x: number) => Math.asin(Math.max(-1, Math.min(1, x))) / rad;
export const systems = [
	'placidus',
	'whole-sign',
	'koch',
	'equal',
	'porphyry',
	'regiomontanus',
	'campanus',
	'aries',
	'vehlow',
	'equal-mc',
	'meridian',
	'morinus',
	'sripati',
	'alcabitius',
	'topocentric'
];

export function siderealDegrees(jd: number, lon: number, epsilon: number, nutation: number) {
	const t = (jd - 2451545) / 36525;
	return norm(
		280.46061837 +
			360.98564736629 * (jd - 2451545) +
			t * t * (0.000387933 - t / 38710000) +
			nutation * cos(epsilon) +
			lon
	);
}

export function houses(
	jd: number,
	lat: number,
	lon: number,
	system: string,
	epsilon: number,
	nutation: number,
	shift: number
) {
	if (!(Math.abs(lat) < 90 && Math.abs(lon) <= 180 && systems.includes(system)))
		throw RangeError('Invalid house input');
	const theta = siderealDegrees(jd, lon, epsilon, nutation);
	return housesAt(theta, lat, system, epsilon, shift);
}
export function housesAt(theta: number, lat: number, system: string, epsilon: number, shift = 0) {
	if (![theta, lat, epsilon, shift].every(Number.isFinite) || Math.abs(lat) >= 90 || !systems.includes(system))
		throw RangeError('Invalid house input');
	const ce = cos(epsilon),
		se = sin(epsilon),
		pole = tan(lat) * se;
	const rising = (h: number) => angle(cos(h), -sin(h) * ce - pole);
	const meridian = (h: number) => angle(sin(h), ce * cos(h));
	let mc = meridian(theta);
	const reversed = norm(rising(theta) - mc) > 180;
	const asc = norm(rising(theta) + (reversed ? 180 : 0));
	// Intersection of the prime vertical and ecliptic. In the tropics
	// select the western branch between the lower and upper meridians.
	let vertex = angle(-cos(theta) * sin(lat), sin(theta) * ce * sin(lat) - se * cos(lat));
	if (lat < 0) vertex = norm(vertex + 180);
	if (Math.abs(lat) < epsilon && norm(vertex - mc) < 180) vertex = norm(vertex + 180);
	const used = Math.abs(lat) >= 66.5 && ['placidus', 'koch'].includes(system) ? 'porphyry' : system;
	const cusps = Array<number>(12);
	if (used === 'meridian' || used === 'morinus') {
		for (let i = 0; i < 12; i++) {
			const h = theta + (i + 3) * 30;
			cusps[i] = norm((used === 'meridian' ? meridian(h) : angle(sin(h) * ce, cos(h))) - shift);
		}
	} else if (['equal', 'whole-sign', 'aries', 'equal-mc', 'vehlow'].includes(used)) {
		let first = norm(asc - shift);
		if (used === 'whole-sign') first = 30 * Math.floor(first / 30);
		if (used === 'aries') first = 0;
		if (used === 'equal-mc') first = mc + 90 - shift;
		if (used === 'vehlow') first -= 15;
		for (let i = 0; i < 12; i++) cusps[i] = norm(first + 30 * i);
	} else {
		const circles = used === 'campanus' || used === 'regiomontanus';
		const flip = circles && reversed ? 180 : 0;
		const span = norm(asc - mc);
		const ad = asin(tan(lat) * tan(epsilon) * sin(theta));
		function intermediate(k: number) {
			const d = 30 * k;
			if (used === 'topocentric')
				return angle(sin(theta + d), ce * cos(theta + d) - (pole * Math.min(k, 6 - k)) / 3);
			if (used === 'alcabitius') {
				const arc = norm(angle(sin(asc) * ce, cos(asc)) - theta);
				return meridian(theta + (k < 3 ? (arc * k) / 3 : arc + ((180 - arc) * (k - 3)) / 3));
			}
			if (used === 'porphyry' || used === 'sripati')
				return k < 3 ? mc + (span * k) / 3 : asc + ((180 - span) * (k - 3)) / 3;
			if (used === 'koch') return rising(theta + ((k - 3) * (90 + ad)) / 3);
			if (circles) {
				// The house plane contains the local north axis. Its second vector
				// divides either the prime vertical or the celestial equator.
				const a = used === 'campanus' ? angle(sin(d) * cos(lat), cos(d)) : d;
				return angle(sin(theta + a), ce * cos(theta + a) - pole * sin(a)) + flip;
			}
			// Placidus. Solve for the RA whose own semi-arc is trisected.
			// The derivative stays positive below the polar fallback latitude.
			const factor = Math.min(k, 6 - k) / 3;
			const p = tan(lat) * tan(epsilon);
			let h = theta + d;
			for (let j = 0; j < 12; j++) {
				const q = p * sin(h);
				const step = (h - theta - d - factor * asin(q)) / (1 - (factor * p * cos(h)) / Math.sqrt(1 - q * q));
				h -= step;
				if (Math.abs(step) < 1e-11) break;
			}
			return meridian(h);
		}
		mc = norm(mc + flip);
		for (let k = 0; k < 6; k++) {
			const i = (9 + k) % 12;
			cusps[i] = norm((k === 0 ? mc : k === 3 ? asc : intermediate(k)) - shift);
			cusps[(i + 6) % 12] = norm(cusps[i] + 180);
		}
	}
	if (used === 'sripati') {
		const centers = cusps.slice();
		for (let i = 0; i < 12; i++) cusps[i] = norm(centers[i] - norm(centers[i] - centers[(i + 11) % 12]) / 2);
	}
	return { asc: norm(asc - shift), mc: norm(mc - shift), vertex: norm(vertex - shift), cusps, systemUsed: used };
}
