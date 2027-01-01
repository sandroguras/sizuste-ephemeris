// Offline SVG maps of the 2024 April 8 total solar eclipse (no dependencies, no network).
// Reproduce from the repository root:  node scripts/path-map.mjs
// Writes .cache/maps25/obscuration.svg and .cache/maps25/duration.svg
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { solarMapUT, solarPathUT } from '../index.mjs';

const SEED = 2460409.262; // 2024-04-08 ~18:17 UT
const BOX = { south: 15, north: 55, west: -120, east: -55 };
const COARSE = 0.5,
	FINE = 0.125,
	CORRIDOR = 2.0; // degrees; corridor = half-width around centerline
const OUT = new URL('../.cache/maps25/', import.meta.url);
const CITIES = [
	['Mazatlán', 23.25, -106.41, 'end'],
	['Torreón', 25.54, -103.41],
	['Mexico City', 19.43, -99.13],
	['Dallas', 32.78, -96.8],
	['Austin', 30.27, -97.74, 'end'],
	['Little Rock', 34.75, -92.29],
	['Indianapolis', 39.77, -86.16],
	['Cleveland', 41.5, -81.69],
	['Buffalo', 42.89, -78.88],
	['Toronto', 43.65, -79.38, 'end'],
	['Montréal', 45.5, -73.57, 'end'],
	['Halifax', 44.65, -63.57],
	['New York', 40.71, -74.01],
	['Miami', 25.76, -80.19],
	['Chicago', 41.88, -87.63, 'end'],
	['Denver', 39.74, -104.99],
	['Los Angeles', 34.05, -118.24],
	['Seattle', 47.61, -122.33],
	['Winnipeg', 49.9, -97.14]
].filter(([, lat, lon]) => lat > BOX.south && lat < BOX.north && lon > BOX.west && lon < BOX.east);

// Mercator projection
const RAD = Math.PI / 180,
	SCALE = 16,
	LEFT = 56,
	TOP = 92;
const merc = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2)) / RAD;
const X = (lon) => LEFT + (lon - BOX.west) * SCALE;
const Y = (lat) => TOP + (merc(BOX.north) - merc(lat)) * SCALE;
const f = (n) => n.toFixed(1);
const right = X(BOX.east),
	bottom = Y(BOX.south),
	width = right + 56,
	height = bottom + 104;

const PALETTES = {
	obscuration: ['#f7f3e8', '#f3d9b1', '#e9a67c', '#c9656b', '#853f72', '#432a5e', '#15132e'],
	duration: ['#d7ece4', '#8fcfc0', '#3f9fa3', '#2b6a91', '#353a78', '#2a1648']
};
const color = (stops, t) => {
	const p = Math.min(1, Math.max(0, t)) * (stops.length - 1),
		i = Math.min(stops.length - 2, Math.floor(p));
	const rgb = (hex) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
	const a = rgb(stops[i]),
		b = rgb(stops[i + 1]);
	return (
		'#' +
		a
			.map((v, k) =>
				Math.round(v + (b[k] - v) * (p - i))
					.toString(16)
					.padStart(2, '0')
			)
			.join('')
	);
};

// Cell-centered sites, row by row; `keep` restricts the grid
function grid(step, keep = () => true) {
	const sites = [],
		rows = Math.round((BOX.north - BOX.south) / step),
		cols = Math.round((BOX.east - BOX.west) / step);
	for (let i = 0; i < rows; i++)
		for (let j = 0; j < cols; j++) {
			const lat = BOX.south + (i + 0.5) * step,
				lon = BOX.west + (j + 0.5) * step;
			if (keep(lat, lon)) sites.push({ lat, lon, i, j });
		}
	return sites;
}

// Merge equal-color neighbors in a row into single rects
function cells(sites, values, step, palette, max) {
	const runs = [];
	sites.forEach(({ i, j }, k) => {
		if (!(values[k] > 0)) return;
		const fill = color(palette, Math.round((values[k] / max) * 100) / 100),
			last = runs.at(-1);
		if (last && last.i === i && last.end === j && last.fill === fill) last.end++;
		else runs.push({ i, start: j, end: j + 1, fill });
	});
	return runs
		.map(({ i, start, end, fill }) => {
			const x = X(BOX.west + start * step),
				y = Y(BOX.south + (i + 1) * step);
			return `<rect x="${f(x)}" y="${f(y)}" width="${f((end - start) * step * SCALE + 0.2)}" height="${f(Y(BOX.south + i * step) - y + 0.2)}" fill="${fill}"/>`;
		})
		.join('');
}

function trace(samples, key) {
	let d = '',
		prev = null;
	for (const s of samples) {
		const p = s[key];
		if (p) d += `${prev && Math.abs(p.lon - prev.lon) < 180 ? 'L' : 'M'}${f(X(p.lon))} ${f(Y(p.lat))}`;
		prev = p;
	}
	return d;
}

function render({ title, subtitle, body, palette, ticks, samples }) {
	let grat = '',
		labels = '';
	for (let lon = BOX.west; lon <= BOX.east; lon += 10) {
		grat += `M${f(X(lon))} ${TOP}V${f(bottom)}`;
		labels += `<text x="${f(X(lon))}" y="${f(bottom + 18)}" text-anchor="middle">${-lon}°W</text>`;
	}
	for (let lat = BOX.south; lat <= BOX.north; lat += 10) {
		grat += `M${LEFT} ${f(Y(lat))}H${right}`;
		labels += `<text x="${LEFT - 8}" y="${f(Y(lat) + 4)}" text-anchor="end">${lat}°N</text>`;
	}
	const cities = CITIES.map(
		([name, lat, lon, anchor = 'start']) =>
			`<circle cx="${f(X(lon))}" cy="${f(Y(lat))}" r="2.8" fill="#fff" stroke="#1c1b29"/>` +
			`<text x="${f(X(lon) + (anchor === 'end' ? -7 : 7))}" y="${f(Y(lat) + 4)}" text-anchor="${anchor}">${name}</text>`
	).join('');
	const limits = ['north', 'south'].map((k) => `<path d="${trace(samples, k)}" stroke-width="1.2"/>`).join('');
	const center = trace(samples, 'center'),
		lw = 360,
		lx = right - lw,
		ly = bottom + 42;
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(width)} ${f(height)}" font-family="Avenir Next,Segoe UI,Helvetica,Arial,sans-serif" font-size="12" fill="#3b3a4a">
<title>${title}</title><defs><clipPath id="map"><rect x="${LEFT}" y="${TOP}" width="${right - LEFT}" height="${f(bottom - TOP)}"/></clipPath>
<linearGradient id="scale">${palette.map((c, i) => `<stop offset="${i / (palette.length - 1)}" stop-color="${c}"/>`).join('')}</linearGradient></defs>
<rect width="100%" height="100%" fill="#fbfaf6"/><text x="${LEFT}" y="44" font-size="25" font-weight="600" fill="#1c1b29">${title}</text>
<text x="${LEFT}" y="68" font-size="14">${subtitle}</text>
<g clip-path="url(#map)"><rect x="${LEFT}" y="${TOP}" width="${right - LEFT}" height="${f(bottom - TOP)}" fill="#f0eee7"/>
<g shape-rendering="crispEdges">${body}</g><path d="${grat}" fill="none" stroke="#6d6a80" stroke-opacity=".3" stroke-width=".7"/>
<g fill="none" stroke="#e8b94a" stroke-linejoin="round">${limits}<path d="${center}" stroke="#1c1b29" stroke-width="3"/><path d="${center}" stroke="#ffd66b" stroke-width="1.5"/></g>
<g fill="#1c1b29" stroke-width="3" font-weight="500" style="paint-order:stroke" stroke="#fff" stroke-opacity=".85" stroke-linejoin="round">${cities}</g></g>
<rect x="${LEFT}" y="${TOP}" width="${right - LEFT}" height="${f(bottom - TOP)}" fill="none" stroke="#3b3a4a"/>${labels}
<path d="M${LEFT} ${f(ly + 7)}h34" stroke="#1c1b29" stroke-width="3"/><path d="M${LEFT} ${f(ly + 7)}h34" stroke="#ffd66b" stroke-width="1.5"/><text x="${LEFT + 42}" y="${f(ly + 11)}">Centerline</text>
<path d="M${LEFT + 130} ${f(ly + 7)}h34" stroke="#e8b94a" stroke-width="1.2"/><text x="${LEFT + 172}" y="${f(ly + 11)}">Limits of totality</text>
<rect x="${lx}" y="${f(ly)}" width="${lw}" height="14" fill="url(#scale)" stroke="#3b3a4a" stroke-width=".5"/>
${ticks.map(([t, label]) => `<text x="${f(lx + t * lw)}" y="${f(ly + 31)}" text-anchor="middle">${label}</text>`).join('')}</svg>\n`;
}

const path = solarPathUT(SEED, 2);
if (!path) throw new Error('No central path found near the seed date');
const { samples } = path,
	mid = samples.map((s) => s.center);
const segments = mid
	.slice(1)
	.map((b, i) => [mid[i], b])
	.filter(
		([a, b]) =>
			a &&
			b &&
			Math.abs(a.lon - b.lon) < 180 &&
			Math.max(a.lon, b.lon) > BOX.west - 3 &&
			Math.min(a.lon, b.lon) < BOX.east + 3
	);
const nearPath = (lat, lon) =>
	segments.some(([a, b]) => {
		const c = Math.cos(lat * RAD),
			ax = (a.lon - lon) * c,
			ay = a.lat - lat,
			dx = (b.lon - a.lon) * c,
			dy = b.lat - a.lat;
		const t = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
		return Math.hypot(ax + t * dx, ay + t * dy) < CORRIDOR;
	});
const evaluate = (sites, key) =>
	solarMapUT(
		SEED,
		sites.map(({ lat, lon }) => ({ lat, lon }))
	).map((r) => (key === 'obscuration' ? r?.maximumVisible?.obscuration : r?.visibleCentralSeconds) ?? 0);
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

const wide = grid(COARSE),
	obscuration = evaluate(wide, 'obscuration');
const narrow = grid(FINE, nearPath),
	duration = evaluate(narrow, 'durationSeconds');
const peak = duration.reduce((a, b) => Math.max(a, b), 0),
	top = Math.max(60, Math.ceil(peak / 60) * 60);
const maps = {
	obscuration: {
		title: 'Solar eclipse of 2024 April 8 · peak obscuration',
		subtitle: 'Greatest fraction of the solar disk covered by the Moon',
		body: cells(wide, obscuration, COARSE, PALETTES.obscuration, 1),
		ticks: [0, 0.25, 0.5, 0.75, 1].map((t) => [t, `${t * 100}%`])
	},
	duration: {
		title: 'Solar eclipse of 2024 April 8 · duration of totality',
		subtitle: `Central phase, minutes:seconds. Grid maximum ${mmss(Math.round(peak))}`,
		body: cells(narrow, duration, FINE, PALETTES.duration, top),
		ticks: Array.from({ length: top / 60 + 1 }, (_, i) => [(i * 60) / top, mmss(i * 60)])
	}
};
mkdirSync(OUT, { recursive: true });
for (const [name, map] of Object.entries(maps)) {
	const file = new URL(`${name}.svg`, OUT);
	writeFileSync(file, render({ ...map, palette: PALETTES[name], samples }));
	console.log(fileURLToPath(file));
}
console.log(`${wide.length} regional sites, ${narrow.length} corridor sites`);
