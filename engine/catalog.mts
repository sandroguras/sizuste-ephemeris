// SPDX-License-Identifier: GPL-3.0-only
import type { CatalogRow } from './contracts.mjs';

// The repeated sig covers final sigma, which sits inside the alpha to omega code range.
const letters = 'αβγδεζηθικλμνξοπρςστυφχψω';
const short = 'alp bet gam del eps zet eta the iot kap lam mu nu xi omi pi rho sig sig tau ups phi chi psi ome'.split(
	' '
);
const long =
	'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma sigma tau upsilon phi chi psi omega'.split(
		' '
	);
const greek = new Map<string, string>(short.flatMap((s, i) => [[s, s] as const, [long[i], s] as const]));

// Abbreviation, nominative and genitive.
const constellations = new Map<string, string>(
	`And Andromeda Andromedae|Ant Antlia Antliae|Aps Apus Apodis|Aqr Aquarius Aquarii|Aql Aquila Aquilae
|Ara Ara Arae|Ari Aries Arietis|Aur Auriga Aurigae|Boo Bootes Bootis|Cae Caelum Caeli
|Cam Camelopardalis Camelopardalis|Cnc Cancer Cancri|CVn CanesVenatici CanumVenaticorum
|CMa CanisMajor CanisMajoris|CMi CanisMinor CanisMinoris|Cap Capricornus Capricorni|Car Carina Carinae
|Cas Cassiopeia Cassiopeiae|Cen Centaurus Centauri|Cep Cepheus Cephei|Cet Cetus Ceti
|Cha Chamaeleon Chamaeleontis|Cir Circinus Circini|Col Columba Columbae|Com ComaBerenices ComaeBerenices
|CrA CoronaAustralis CoronaeAustralis|CrB CoronaBorealis CoronaeBorealis|Crv Corvus Corvi|Crt Crater Crateris
|Cru Crux Crucis|Cyg Cygnus Cygni|Del Delphinus Delphini|Dor Dorado Doradus|Dra Draco Draconis
|Equ Equuleus Equulei|Eri Eridanus Eridani|For Fornax Fornacis|Gem Gemini Geminorum|Gru Grus Gruis
|Her Hercules Herculis|Hor Horologium Horologii|Hya Hydra Hydrae|Hyi Hydrus Hydri|Ind Indus Indi
|Lac Lacerta Lacertae|Leo Leo Leonis|LMi LeoMinor LeonisMinoris|Lep Lepus Leporis|Lib Libra Librae
|Lup Lupus Lupi|Lyn Lynx Lyncis|Lyr Lyra Lyrae|Men Mensa Mensae|Mic Microscopium Microscopii
|Mon Monoceros Monocerotis|Mus Musca Muscae|Nor Norma Normae|Oct Octans Octantis|Oph Ophiuchus Ophiuchi
|Ori Orion Orionis|Pav Pavo Pavonis|Peg Pegasus Pegasi|Per Perseus Persei|Phe Phoenix Phoenicis
|Pic Pictor Pictoris|Psc Pisces Piscium|PsA PiscisAustrinus PiscisAustrini|Pup Puppis Puppis
|Pyx Pyxis Pyxidis|Ret Reticulum Reticuli|Sge Sagitta Sagittae|Sgr Sagittarius Sagittarii
|Sco Scorpius Scorpii|Scl Sculptor Sculptoris|Sct Scutum Scuti|Ser Serpens Serpentis|Sex Sextans Sextantis
|Tau Taurus Tauri|Tel Telescopium Telescopii|Tri Triangulum Trianguli
|TrA TriangulumAustrale TrianguliAustralis|Tuc Tucana Tucanae|UMa UrsaMajor UrsaeMajoris
|UMi UrsaMinor UrsaeMinoris|Vel Vela Velorum|Vir Virgo Virginis|Vol Volans Volantis|Vul Vulpecula Vulpeculae`
		.toLowerCase()
		.split('|')
		.flatMap((line) => {
			const forms = line.trim().split(' ');
			return forms.map((form) => [form, forms[0]] as const);
		})
);

const isNumber = (s: string | undefined) => s !== undefined && /^\d+$/.test(s);
const trimZeros = (s: string) => s.replace(/^0+(?=\d)/, '');

function tokens(text: string): string[] {
	return (
		text
			.toLowerCase()
			.normalize('NFKD')
			.replace(/\p{M}/gu, '')
			.replace(/['’‘`]/g, '')
			.replace(/[α-ω]/g, (c) => ` ${short[letters.indexOf(c)]} `)
			.match(/\d+|\p{L}+/gu) ?? []
	);
}

/** Fold case, accents, punctuation and spacing in a proper name. */
export const normalizeName = (text: string) => tokens(text).join(' ');

/**
 * Canonical keys for a catalog number, Bayer or Flamsteed designation. A combined
 * form such as 31 Delta And gives two keys, which must identify the same star.
 * Numbered Bayer letters stay distinct from the bare letter.
 */
export function designationKeys(text: string): string[] {
	const t = tokens(text);
	if (t.length === 2 && /^(hyg|hip|hd|hr)$/.test(t[0]) && isNumber(t[1])) return [`${t[0]} ${trimZeros(t[1])}`];
	const flamsteed = isNumber(t[0]) ? trimZeros(t.shift()!) : '';
	// Tau and Del are also constellations, so a lone token is never a Greek letter.
	const letter = t.length > 1 ? greek.get(t[0]) : undefined;
	let index = '';
	if (letter) {
		t.shift();
		if (isNumber(t[0])) index = trimZeros(t.shift()!);
	}
	const constellation = constellations.get(t.join(''));
	if (!constellation) return [];
	const keys: string[] = [];
	if (letter) keys.push(`bayer ${letter}${index} ${constellation}`);
	if (flamsteed) keys.push(`flamsteed ${flamsteed} ${constellation}`);
	return keys;
}

/** Build a resolver from text to a catalog key. Unknown and ambiguous text gives null. */
export function createLookup(rows: Readonly<Record<string, Readonly<CatalogRow>>>) {
	const names = new Map<string, string | null>();
	const index = new Map<string, string | null>();
	const add = (map: Map<string, string | null>, key: string, id: string) => {
		map.set(key, map.has(key) && map.get(key) !== id ? null : id);
	};
	for (const [id, row] of Object.entries(rows)) {
		add(names, row.name.toLowerCase(), id);
		add(index, 'name ' + normalizeName(row.name), id);
		for (const text of [id, ...(row.aliases ?? [])]) for (const key of designationKeys(text)) add(index, key, id);
	}
	return (text: string): string | null => {
		if (Object.hasOwn(rows, text)) return text;
		const exact = names.get(text.toLowerCase());
		if (exact !== undefined) return exact;
		const named = index.get('name ' + normalizeName(text));
		const hits = designationKeys(text).map((key) => index.get(key));
		if (named !== undefined) return hits.every((hit) => hit === undefined || hit === named) ? named : null;
		const [first] = hits;
		return first && hits.every((hit) => hit === first) ? first : null;
	};
}
