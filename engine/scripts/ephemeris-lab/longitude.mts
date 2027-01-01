import type {
	CenterModel,
	CenterModels,
	DateRange,
	Displacement,
	FixedOrbitFunction,
	FixedOrbitMetadata,
	OrbitFunction,
	SeriesValue
} from '../../orbit-frame.mjs';

/** Delta-coded byte planes, indexed by channel and then polynomial degree. */
export interface SeriesEncoding {
	blocks: number;
	/** Coefficients per segment. */
	n: number;
	/** Integer units per stored quantity. */
	scale: readonly (readonly number[])[];
	/** Number of differencing passes. */
	orders: readonly (readonly number[])[];
}

/** Uniform segments over a TT range, blended across `overlap` days. */
export interface SegmentGrid extends DateRange {
	/** Segment length in days. */
	width: number;
	overlap: number;
	blocks: number;
	n: number;
}

/** UT to TT table. */
export interface TimeScaleMetadata extends DateRange {
	/** UTC Julian days of leap seconds after January 1972. */
	leaps: readonly number[];
	/** TT − UT in seconds at 30-day intervals before 1972. */
	historical: readonly number[];
}

export interface MotionMetadata extends SegmentGrid, SeriesEncoding {
	names: readonly string[];
	/** Segment index, then 7 denominator, 7 longitude and 7 latitude coefficients. */
	special: readonly (readonly number[])[];
	centers: CenterModels;
	/** Coefficient rows stored at 16 times the normal scale above degree zero. */
	precise: readonly number[];
}

/** Contents of series.json. */
export interface SeriesMetadata extends MotionMetadata, TimeScaleMetadata {}

/** Grid and center data that the orbit module takes from series.json. */
export interface HeliocentricMetadata extends SegmentGrid {
	centers: CenterModels;
}

/** Older orbit table in the moving ecliptic, on the grid of series.json. */
export interface MovingOrbitMetadata extends Pick<SeriesEncoding, 'scale' | 'orders'> {
	frame?: undefined;
}

export type OrbitMetadata = FixedOrbitMetadata | MovingOrbitMetadata;

/** Geocentric ecliptic coordinates in degrees and AU, with rates per day. */
export interface SphericalState {
	lon: number;
	speed: number;
	lat: number;
	latSpeed: number;
	distance: number;
	distanceSpeed: number;
}

export interface MotionState extends SphericalState {
	retrograde: boolean;
}

/** Degrees. */
export interface EquatorialCoordinates {
	ra: number;
	dec: number;
}

export type EquatorialMotionState = MotionState & EquatorialCoordinates;

/** Adjusts `state` in place before longitude is normalized. */
export type MotionRefinement = (state: MotionState, jdTT: number, id: number) => void;

export interface MotionFunction {
	(jdTT: number, id: number, equatorial?: false): MotionState;
	(jdTT: number, id: number, equatorial: true): EquatorialMotionState;
	(jdTT: number, id: number, equatorial?: boolean): MotionState | EquatorialMotionState;
}

export type SphericalPosition = Pick<SphericalState, 'lon' | 'lat' | 'distance'>;

function decode({ blocks, n, scale, orders }: SeriesEncoding, bytes: Uint8Array): Float64Array {
	const stride = blocks * scale.length;
	const coeff = new Float64Array(stride * n);
	if (bytes.length !== 4 * coeff.length) throw RangeError('Invalid series length');
	const buffer = new Int32Array(blocks);
	let offset = 0;
	for (let degree = 0; degree < n; degree++) {
		for (let channel = 0; channel < scale.length; channel++) {
			for (let j = 0; j < blocks; j++) {
				const k = offset + j;
				buffer[j] =
					bytes[k] | (bytes[k + blocks] << 8) | (bytes[k + 2 * blocks] << 16) | (bytes[k + 3 * blocks] << 24);
			}
			offset += 4 * blocks;
			for (let pass = 0; pass < orders[channel][degree]; pass++)
				for (let j = 1; j < blocks; j++) buffer[j] += buffer[j - 1];
			for (let j = 0; j < blocks; j++)
				coeff[(channel * blocks + j) * n + degree] = buffer[j] / scale[channel][degree];
		}
	}
	return coeff;
}
// Byte planes ordered by polynomial degree, coordinate, byte and interval.
export function makeMotion(
	{ overlap, start, end, width, blocks, n, names, scale, special, centers, orders, precise }: MotionMetadata,
	bytes: Uint8Array,
	refine?: MotionRefinement
): MotionFunction {
	const coeff = decode({ blocks, n, scale, orders }, bytes);
	for (const row of precise) for (let k = 1; k < n; k++) coeff[row * n + k] /= 16;
	const corrections: (readonly number[] | null)[] = new Array<readonly number[] | null>(blocks * names.length).fill(
		null
	);
	for (const row of special) corrections[row[0]] = row;
	const radius = width / 2 + overlap;
	function segment(index: number, days: number): SphericalState {
		const x = days / radius;

		const base = series(coeff, index * n, n, x);
		const common = series(coeff, (31 * blocks + (index % blocks)) * n, n, x);
		let lon = base.value + common.value,
			slope = base.slope + common.slope;
		const pitch = series(coeff, (index + 10 * blocks) * n, n, x);
		const range = series(coeff, (index + 20 * blocks) * n, n, x);
		const patch = corrections[index];
		if (patch) {
			const den = series(patch, 1, 7, x);
			// Suppress gravitational bending inside one apparent solar radius.
			if (den.value >= 10000) {
				const num = series(patch, 8, 7, x);
				const ratio = num.value / den.value;
				lon += ratio / 3600;
				slope += (num.slope - ratio * den.slope) / den.value / 3600;
				const vertical = series(patch, 15, 7, x);
				pitch.value += vertical.value / den.value / 3600;
				pitch.slope += (vertical.slope - (vertical.value / den.value) * den.slope) / den.value / 3600;
			}
		}
		return {
			lon,
			speed: slope / radius,
			lat: pitch.value,
			latSpeed: pitch.slope / radius,
			distance: range.value,
			distanceSpeed: range.slope / radius
		};
	}
	return function motion(jd: number, id: number, equatorial = false): MotionState | EquatorialMotionState {
		if (!(jd >= start - 1 && jd <= end + 1 && Number.isInteger(id) && id >= 0 && id < names.length))
			throw RangeError('Unsupported date or body');
		const position = 1 + (jd - start) / width;
		const block = Math.min(blocks - 1, Math.floor(position));
		const index = id * blocks + block;

		const days = (position - block - 0.5) * width;
		const current = segment(index, days);
		let { lon, speed, lat, latSpeed, distance, distanceSpeed } = current;
		const side = days < 0 ? -1 : 1;
		let epsilon = equatorial ? series(coeff, (30 * blocks + block) * n, n, days / radius).value : 0;
		const edge = width / 2 - Math.abs(days);
		if (edge < overlap && block + side >= 0 && block + side < blocks) {
			// Smoothstep over the shared day, including the derivative of the weight.
			const adjacent = segment(index + side, days - side * width);
			const t = (overlap - edge) / (2 * overlap);
			const weight = t * t * (3 - 2 * t);
			const delta = ((adjacent.lon - lon + 540) % 360) - 180;
			lon += weight * delta;
			const dw = (side * 3 * t * (1 - t)) / overlap;
			speed += weight * (adjacent.speed - speed) + dw * delta;
			latSpeed += weight * (adjacent.latSpeed - latSpeed) + dw * (adjacent.lat - lat);
			distanceSpeed += weight * (adjacent.distanceSpeed - distanceSpeed) + dw * (adjacent.distance - distance);
			lat += weight * (adjacent.lat - lat);
			distance += weight * (adjacent.distance - distance);
			if (equatorial)
				epsilon +=
					weight *
					(series(coeff, (30 * blocks + block + side) * n, n, (days - side * width) / radius).value -
						epsilon);
		}
		const state: MotionState = { lon, speed, lat, latSpeed, distance, distanceSpeed, retrograde: false };
		if (centers[id]) applyCenter(state, centers[id], jd);
		refine?.(state, jd, id);
		state.lon = (state.lon + 360) % 360;
		state.retrograde = state.speed < 0;
		if (equatorial) return { ...state, ...toEquatorial(state, epsilon) };
		return state;
	} as MotionFunction;
}

// Differentiate Clenshaw's recurrence in the same pass as the longitude.
export function series(coeff: ArrayLike<number>, index: number, n: number, x: number): SeriesValue {
	let a = 0,
		b = 0,
		da = 0,
		db = 0;
	for (let k = n - 1; k > 0; k--) {
		const next = 2 * x * a - b + coeff[index + k];
		const derivative = 2 * (a + x * da) - db;
		b = a;
		a = next;
		db = da;
		da = derivative;
	}
	return { value: x * a - b + coeff[index], slope: a + x * da - db };
}

// Approximate UT1 before 1962, then UTC. After 1972 use exact leap dates
// assume no further leap seconds beyond the generator's known table.
export function toTT({ start, end, leaps, historical }: TimeScaleMetadata, jd: number): number {
	if (!(jd >= start && jd < end)) throw RangeError('Unsupported UT date');
	if (jd >= 2441317.5) {
		let count = leaps.length;
		while (count && jd < leaps[count - 1]) count--;
		return jd + (42.184 + count) / 86400;
	}
	const index = (jd - start) / 30;
	const i = Math.floor(index);
	return jd + (historical[i] + (historical[i + 1] - historical[i]) * (index - i)) / 86400;
}

const rad = Math.PI / 180;
const auKm = 149597870.7;

// Project J2000 center displacements at emission time onto the local
// longitude, latitude and range axes. Differentiate the moving basis too.
export function applyCenter(state: SphericalState, model: CenterModel, jd: number): void {
	const time = jd - 2451545 - state.distance / 173.1446327;
	const rate = 1 - state.distanceSpeed / 173.1446327;
	const { x, y, z, vx, vy, vz } = displacement(model, time, rate);
	applyProjection(state, jd, x, y, z, vx, vy, vz);
}
function displacement(model: CenterModel, time: number, rate: number): Displacement {
	let [x, y, z] = model.mean;
	let vx = 0,
		vy = 0,
		vz = 0;
	for (const term of model.terms) {
		const w = term[0],
			a = w * time,
			c = Math.cos(a),
			s = Math.sin(a);
		x += term[1] * c + term[4] * s;
		y += term[2] * c + term[5] * s;
		z += term[3] * c + term[6] * s;
		vx += rate * w * (term[4] * c - term[1] * s);
		vy += rate * w * (term[5] * c - term[2] * s);
		vz += rate * w * (term[6] * c - term[3] * s);
	}
	return { x, y, z, vx, vy, vz };
}
function applyProjection(
	state: SphericalState,
	jd: number,
	x: number,
	y: number,
	z: number,
	vx: number,
	vy: number,
	vz: number
): void {
	// First-order precession suffices for the small offset vector.
	const precession = 1.397 / 36525;
	const l = (state.lon - precession * (jd - 2451545)) * rad,
		b = state.lat * rad;
	const dl = (state.speed - precession) * rad,
		db = state.latSpeed * rad;
	const cl = Math.cos(l),
		sl = Math.sin(l),
		cb = Math.cos(b),
		sb = Math.sin(b);
	const along = x * cl + y * sl,
		east = y * cl - x * sl;
	const north = z * cb - along * sb,
		out = along * cb + z * sb;
	const dAlong = vx * cl + vy * sl + dl * east;
	const dEast = vy * cl - vx * sl - dl * along;
	const dNorth = vz * cb - dAlong * sb - db * out;
	const dOut = dAlong * cb + vz * sb + db * north;
	const factor = 1 / (state.distance * auKm * rad);
	const fractional = state.distanceSpeed / state.distance;
	state.lon += (factor * east) / cb;
	state.lat += factor * north;
	state.speed += (factor * (dEast + east * ((db * sb) / cb - fractional))) / cb;
	state.latSpeed += factor * (dNorth - north * fractional);
	state.distance += out / auKm;
	state.distanceSpeed += dOut / auKm;
}

function toEquatorial({ lon, lat }: Pick<SphericalState, 'lon' | 'lat'>, epsilon: number): EquatorialCoordinates {
	const l = lon * rad,
		b = lat * rad,
		e = epsilon * rad;
	const x = Math.cos(l) * Math.cos(b),
		y = Math.sin(l) * Math.cos(b),
		z = Math.sin(b);
	return {
		ra: (Math.atan2(y * Math.cos(e) - z * Math.sin(e), x) / rad + 360) % 360,
		dec: Math.asin(y * Math.sin(e) + z * Math.cos(e)) / rad
	};
}

// Geocentric phase from the Sun–body–observer triangle.
export function illumination(sun: SphericalPosition, body: SphericalPosition): number {
	const a = sun.lat * rad,
		b = body.lat * rad;
	const cos = Math.sin(a) * Math.sin(b) + Math.cos(a) * Math.cos(b) * Math.cos((body.lon - sun.lon) * rad);
	const separation = Math.sqrt(sun.distance ** 2 + body.distance ** 2 - 2 * sun.distance * body.distance * cos);
	return (1 + (body.distance - sun.distance * cos) / separation) / 2;
}

import { fixedOrbits } from '../../orbit-frame.mjs';
// Optional Sun-centered orbit module. IDs 2–9 follow the motion API, 14 is Earth.
// Velocities are derivatives in the moving ecliptic frame, in AU per TT day.
export function makeHeliocentric(
	meta: HeliocentricMetadata,
	orbit: FixedOrbitMetadata,
	bytes: Uint8Array
): FixedOrbitFunction;
export function makeHeliocentric(meta: HeliocentricMetadata, orbit: OrbitMetadata, bytes: Uint8Array): OrbitFunction;
export function makeHeliocentric(
	{ start, end, width, overlap, blocks, n, centers }: HeliocentricMetadata,
	orbit: OrbitMetadata,
	bytes: Uint8Array
): OrbitFunction {
	if (orbit.frame === 'J2000') return fixedOrbits({ start, end }, orbit, bytes, series, displacement);
	const coeff = decode({ ...orbit, blocks, n }, bytes);
	const radius = width / 2 + overlap;
	return (jd, id) => {
		if (!(jd >= start && jd <= end && Number.isInteger(id) && (id === 14 || (id >= 2 && id <= 9))))
			throw RangeError('Unsupported orbit');
		const pos = 1 + (jd - start) / width,
			block = Math.floor(pos);
		const t = (pos - block - 0.5) * width,
			side = t < 0 ? -1 : 1;
		const edge = width / 2 - Math.abs(t);
		const position: number[] = [],
			velocity: number[] = [];
		for (let axis = 0; axis < 3; axis++) {
			const index = ((id === 14 ? 0 : id - 1) * 3 + axis) * blocks + block;
			const current = series(coeff, index * n, n, t / radius);
			let value = current.value,
				rate = current.slope / radius;
			if (edge < overlap && block + side < blocks) {
				const other = series(coeff, (index + side) * n, n, (t - side * width) / radius);
				const u = (overlap - edge) / (2 * overlap),
					w = u * u * (3 - 2 * u);
				rate += w * (other.slope / radius - rate) + (side * 3 * u * (1 - u) * (other.value - value)) / overlap;
				value += w * (other.value - value);
			}
			position.push(value);
			velocity.push(rate);
		}
		if (centers[id]) {
			const { x, y, z, vx, vy, vz } = displacement(centers[id], jd - 2451545, 1);
			const w = (1.397 * rad) / 36525,
				a = w * (jd - 2451545),
				c = Math.cos(a),
				s = Math.sin(a);
			const dx = c * x - s * y,
				dy = s * x + c * y;
			position[0] += dx / auKm;
			position[1] += dy / auKm;
			position[2] += z / auKm;
			velocity[0] += (c * vx - s * vy - w * dy) / auKm;
			velocity[1] += (s * vx + c * vy + w * dx) / auKm;
			velocity[2] += vz / auKm;
		}
		return { position, velocity };
	};
}
