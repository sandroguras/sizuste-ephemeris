// SPDX-License-Identifier: GPL-3.0-only
// Public numbering, epoch conventions and astronomical coordinates in docs/PROVENANCE.md.
import type { Star } from './contracts.mjs';
import { norm } from './scripts/ephemeris-lab/natal/houses.mjs';

export const siderealModes = Object.freeze([
	'fagan-bradley',
	'lahiri',
	'de-luce',
	'raman',
	'usha-shashi',
	'krishnamurti',
	'djwhal-khul',
	'yukteshwar',
	'jn-bhasin',
	'kugler-1',
	'kugler-2',
	'kugler-3',
	'huber',
	'eta-piscium',
	'aldebaran-15-taurus',
	'hipparchos',
	'sassanian',
	'galactic-center',
	'j2000',
	'j1900',
	'b1950',
	'suryasiddhanta',
	'suryasiddhanta-mean-sun',
	'aryabhata',
	'aryabhata-mean-sun',
	'ss-revati',
	'ss-chitra',
	'true-chitra',
	'true-revati',
	'true-pushya',
	'gil-brand',
	'galactic-equator-1958',
	'galactic-equator',
	'galactic-equator-mula',
	'mardyks',
	'true-mula',
	'wilhelm',
	'aryabhata-522',
	'britton',
	'sheoran',
	'cochrane',
	'fiorenza',
	'valens',
	'lahiri-1940',
	'lahiri-vp285',
	'krishnamurti-vp291',
	'icrc'
] as const);

// The ancient dates are conventional Julian days, not runtime queries for ancient positions.
const j1900 = 2415020,
	babylon = 1684532.5,
	ujjain = 1903396.8128654,
	noon = 1903396.7895321;
export const epochs: Record<string, [number, number]> = {
	'de-luce': [1721057.5, 0],
	raman: [j1900, 21.01444],
	'usha-shashi': [j1900, 18.66096],
	'djwhal-khul': [j1900, 26.9630976],
	yukteshwar: [j1900, 21.082222],
	'jn-bhasin': [j1900, 21.365556],
	'kugler-1': [babylon, -5 - 40 / 60],
	'kugler-2': [babylon, -4 - 16 / 60],
	'kugler-3': [babylon, -3 - 25 / 60],
	huber: [babylon, -4 - 28 / 60],
	'eta-piscium': [1673941, -5.079167],
	'aldebaran-15-taurus': [babylon, -4.44138598],
	hipparchos: [1674484, -9 - 20 / 60],
	sassanian: [1927135.8747793, 0],
	j1900: [j1900, 0],
	suryasiddhanta: [ujjain, 0],
	'suryasiddhanta-mean-sun': [ujjain, -0.21463395],
	aryabhata: [noon, 0],
	'aryabhata-mean-sun': [noon, -0.23763238],
	'ss-revati': [ujjain, -0.79167046],
	'ss-chitra': [ujjain, 2.11070444],
	mardyks: [2451079.734892, 30],
	'aryabhata-522': [1911797.740782065, 0],
	britton: [1721057.5, -3.2],
	fiorenza: [2451544.5, 25],
	valens: [1775845.5, -2.9422],
	'lahiri-1940': [j1900, 22 + 26 / 60 + 45.5 / 3600],
	'lahiri-vp285': [1825235.2458513028, 0],
	'krishnamurti-vp291': [1827424.752255678, 0]
};

const center = { ra: 266.416816625, dec: -29.0078249722, pmRa: -2.755718425, pmDec: -5.547, parallax: 0.125 };
const pole = { ra: 192.9029799921, dec: 27.1031092144 };
const oldPole = { ra: 192.859477875, dec: 27.1282524167 };
const rad = Math.PI / 180;
// IAU 2006 Fukushima-Williams angles to the ecliptic of date. A plane
// normal has no annual aberration. Include the true equinox longitude.
function poleLongitude(t: number, p: Star, dpsi: number) {
	const u = (t - 2451545) / 36525;
	const gamma =
		(-0.052928 + u * (10.556378 + u * (0.4932044 + u * (-0.00031238 + u * (-0.000002788 + 0.000000026 * u))))) /
		3600;
	const phi =
		((84381.412819 +
			u * (-46.811016 + u * (0.0511268 + u * (0.00053289 + u * (-0.00000044 - 0.0000000176 * u))))) *
			rad) /
		3600;
	const psi =
		(-0.041775 + u * (5038.481484 + u * (1.5584175 + u * (-0.00018522 + u * (-0.000026452 - 0.0000000148 * u))))) /
		3600;
	const ra = (p.ra - gamma) * rad;
	return (
		Math.atan2(Math.sin(ra) * Math.cos(phi) + Math.tan(p.dec * rad) * Math.sin(phi), Math.cos(ra)) / rad +
		psi +
		dpsi
	);
}
export function galactic(
	t: number,
	mode: string,
	eps: number,
	dpsi: number,
	at: (t: number, row: Star) => { lon: number; lat: number }
) {
	switch (mode) {
		case 'galactic-equator-1958':
		case 'galactic-equator':
		case 'galactic-equator-mula':
			// Descending node is 90 degrees ahead of the north pole in longitude.
			return norm(
				poleLongitude(t, mode === 'galactic-equator-1958' ? oldPole : pole, dpsi) +
					90 -
					240 -
					(mode === 'galactic-equator-mula' ? 20 / 3 : 0)
			);
		case 'galactic-center':
			return norm(at(t, center).lon - 240);
		case 'cochrane':
			return norm(at(t, center).lon - 270);
		case 'gil-brand':
			return norm(at(t, center).lon - 210 - (90 * (3 - Math.sqrt(5))) / 2);
		case 'wilhelm': {
			// Hour circle through Sgr A* intersected with the ecliptic.
			const { lon, lat } = at(t, center);
			const y = Math.sin(lon * rad) - Math.tan(lat * rad) * Math.tan(eps * rad);
			return norm(Math.atan2(y, Math.cos(lon * rad)) / rad - 240 - 20 / 3);
		}
		default:
			throw RangeError('Unknown ayanamsha');
	}
}
