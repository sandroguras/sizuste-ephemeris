// SPDX-License-Identifier: GPL-3.0-only
// Compare solar disk contact times from Sizuste and Swiss with the reference contacts.
// --gate fails unless Sizuste finds exactly the reference contacts and beats Swiss on their timing.
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import assert from 'node:assert/strict';
import Swiss from 'swisseph-wasm';
import { solveContact38, type Contact38 } from '../engine/contacts38.mts';
import { solarContactsTT } from '../index.mjs';

const { gate } = parseArgs({ options: { gate: { type: 'boolean', default: false } } }).values;

const MODELS = ['sizuste', 'swiss'] as const;
const KINDS = ['transit', 'occultation'] as const;
const CONTACTS = ['c1', 'c2', 'c3', 'c4'] as const;
const METRICS = ['median', 'p95', 'max'] as const;
type Model = (typeof MODELS)[number];
type Kind = (typeof KINDS)[number];
type ContactName = (typeof CONTACTS)[number];
type Times = Record<ContactName, number | null>;
type Reference = { id: number; center: number; kind: Kind; minimum: number; times: Times };
/** Signed errors in seconds, model minus reference, for one contact that every source has. */
type Row = Omit<Reference, 'times'> & { contact: ContactName; jdTT: number; error: Record<Model, number> };
type EventIssue = { id: number; center: number; kind: Kind; minimum: number | null };
type ContactIssue = EventIssue & { contact: ContactName; jdTT: number };
type Issues = {
	missingEvents: EventIssue[];
	extraEvents: EventIssue[];
	missingContacts: ContactIssue[];
	extraContacts: ContactIssue[];
};

const START = 2378527.5;
const END = 2524228.5;
const DAY = 86400;
const GRAZING = 0.95;
// Events of one body are more than 6 days apart, so this cannot select a neighbour.
const MATCH_DAYS = 1;
const WORST = 10;
const AU = 149597870.7;
/** Radii in km, indexed by Swiss body number. */
const RADII = [695700, 1737.4, 2439.7, 6051.8, 3389.5, 69911, 58232, 25362, 24622, 1188.3] as const;
// Swiss files, J2000, no nutation, no deflection, no aberration, equatorial, ICRS.
const FLAGS = 2 + 32 + 64 + 512 + 1024 + 2048 + 131072;

const swiss = new Swiss() as unknown as {
	initSwissEph(): Promise<void>;
	SweModule: { ccall: (...args: unknown[]) => number };
	calc(t: number, id: number, flags: number): { longitude: number; latitude: number; distance: number };
};
await swiss.initSwissEph();
const module = swiss.SweModule,
	original = module.ccall;
let verifiedCalls = 0;
module.ccall = function (...args) {
	const flags = original.apply(this, args);
	if (args[0] === 'swe_calc') {
		assert(flags >= 0 && (flags & 7) === 2, 'Swiss file fallback');
		verifiedCalls++;
	}
	return flags;
};

const RADIANS = Math.PI / 180;
function position(t: number, id: number) {
	const before = verifiedCalls;
	const { longitude, latitude, distance } = swiss.calc(t, id, FLAGS);
	assert(verifiedCalls > before, 'Swiss flags were not checked');
	assert([longitude, latitude, distance].every(Number.isFinite) && distance > 0, `Invalid Swiss ${id} at ${t}`);
	return { ra: longitude * RADIANS, dec: latitude * RADIANS, radius: Math.asin(RADII[id] / (AU * distance)) };
}
/** Squared separation in solar radii and the planet to Sun ratio of angular radii. */
function swissGeometry(t: number, id: number): readonly [number, number] {
	const sun = position(t, 0),
		planet = position(t, id);
	const haversine =
		Math.sin((planet.dec - sun.dec) / 2) ** 2 +
		Math.cos(sun.dec) * Math.cos(planet.dec) * Math.sin((planet.ra - sun.ra) / 2) ** 2;
	const separation = 2 * Math.asin(Math.min(1, Math.sqrt(haversine)));
	return [(separation / sun.radius) ** 2, planet.radius / sun.radius];
}

const isKind = (x: unknown): x is Kind => KINDS.some((kind) => kind === x);
const isTime = (x: unknown): x is number | null => x === null || (typeof x === 'number' && Number.isFinite(x));
/** Contacts must be ordered, with both or neither of each pair, and no interior without an exterior pair. */
function checkTimes({ c1, c2, c3, c4 }: Times, label: string) {
	assert([c1, c2, c3, c4].every(isTime), `${label} has an invalid time`);
	assert((c1 === null) === (c4 === null) && (c2 === null) === (c3 === null), `${label} has an unpaired contact`);
	assert(c2 === null || c1 !== null, `${label} has interior contacts only`);
	const times = [c1, c2, c3, c4].filter((x) => x !== null);
	assert(
		times.every((x, i) => i === 0 || x >= times[i - 1]),
		`${label} contacts are out of order`
	);
}

const fixture: unknown = JSON.parse(readFileSync('tests/fixtures/contacts38.json', 'utf8'));
assert(Array.isArray(fixture) && fixture.length > 0, 'contacts38 is empty');
const references = (fixture as unknown[]).map((row, i): Reference => {
	const label = `contacts38 row ${i}`;
	assert(Array.isArray(row) && row.length === 8, label);
	const [id, center, kind, minimum, c1, c2, c3, c4] = row as unknown[];
	assert(typeof id === 'number' && Number.isInteger(id) && id >= 2 && id <= 9, `${label} body`);
	assert(typeof center === 'number' && Number.isFinite(center), `${label} center`);
	assert(isKind(kind), `${label} kind`);
	assert(typeof minimum === 'number' && Number.isFinite(minimum) && minimum >= 0, `${label} minimum`);
	assert(isTime(c1) && isTime(c2) && isTime(c3) && isTime(c4), `${label} times`);
	const times = { c1, c2, c3, c4 };
	checkTimes(times, label);
	return { id, center, kind, minimum, times };
});
const byBody = new Map<number, Reference[]>();
for (const reference of references) {
	const rows = byBody.get(reference.id);
	if (rows) rows.push(reference);
	else byBody.set(reference.id, [reference]);
}
for (const [id, rows] of byBody) {
	const centers = rows.map((x) => x.center).sort((a, b) => a - b);
	assert(
		centers.every((x, i) => i === 0 || x - centers[i - 1] > 2 * MATCH_DAYS),
		`contacts38 centers of ${id} are too close to match`
	);
}

// Sizuste is read through the public API in one pass, so events absent from the fixture are seen too.
const found: Contact38[] = solarContactsTT(START, END);
const sizusteEvents = new Map<Reference, Contact38>();
const unmatched: Contact38[] = [];
for (const event of found) {
	checkTimes(event, `Sizuste ${event.id} at ${event.center}`);
	const reference = byBody
		.get(event.id)
		?.find((x) => x.kind === event.kind && Math.abs(x.center - event.center) < MATCH_DAYS);
	if (!reference || sizusteEvents.has(reference)) unmatched.push(event);
	else sizusteEvents.set(reference, event);
}
const swissEvents = new Map<Reference, Contact38>();
for (const reference of references) {
	const { id, center, kind } = reference;
	const event = solveContact38(id, center, kind, (t) => swissGeometry(t, id));
	if (!event) continue;
	checkTimes(event, `Swiss ${id} at ${center}`);
	swissEvents.set(reference, event);
}
const events: Record<Model, Map<Reference, Contact38>> = { sizuste: sizusteEvents, swiss: swissEvents };

function perModel<T>(value: (model: Model) => T): Record<Model, T> {
	return { sizuste: value('sizuste'), swiss: value('swiss') };
}
/** A missing or extra event also counts each of its contacts. */
function compare(model: Model): Issues {
	const issues: Issues = { missingEvents: [], extraEvents: [], missingContacts: [], extraContacts: [] };
	for (const reference of references) {
		const { id, center, kind, minimum, times } = reference;
		const event = events[model].get(reference);
		const issue = { id, center, kind, minimum };
		if (times.c1 !== null && !event) issues.missingEvents.push(issue);
		if (times.c1 === null && event) issues.extraEvents.push(issue);
		for (const contact of CONTACTS) {
			const expected = times[contact],
				actual = event?.[contact] ?? null;
			if (expected !== null && actual === null)
				issues.missingContacts.push({ ...issue, contact, jdTT: expected });
			if (expected === null && actual !== null) issues.extraContacts.push({ ...issue, contact, jdTT: actual });
		}
	}
	// Swiss is solved only at fixture centers, so it cannot have unmatched events.
	if (model === 'sizuste')
		for (const event of unmatched) {
			const issue = { id: event.id, center: event.center, kind: event.kind, minimum: null };
			issues.extraEvents.push(issue);
			for (const contact of CONTACTS) {
				const jdTT = event[contact];
				if (jdTT !== null) issues.extraContacts.push({ ...issue, contact, jdTT });
			}
		}
	return issues;
}
const issues = perModel(compare);

// Timing uses only contacts present in the reference and in both engines, so both have the same rows.
const common = references.flatMap((reference) => {
	const { id, center, kind, minimum, times } = reference;
	return CONTACTS.flatMap((contact): Row[] => {
		const jdTT = times[contact],
			sizuste = sizusteEvents.get(reference)?.[contact] ?? null,
			other = swissEvents.get(reference)?.[contact] ?? null;
		if (jdTT === null || sizuste === null || other === null) return [];
		const error = { sizuste: (sizuste - jdTT) * DAY, swiss: (other - jdTT) * DAY };
		return [{ id, center, kind, minimum, contact, jdTT, error }];
	});
});

const round = (x: number) => Number(x.toFixed(6));
const describe = ({ error, ...row }: Row) => ({ ...row, error: perModel((name) => round(error[name])) });
/** Unrounded statistics of absolute errors, null for an empty group. */
function measure(rows: Row[], model: Model) {
	if (!rows.length) return null;
	const x = rows.map((row) => Math.abs(row.error[model])).sort((a, b) => a - b);
	return {
		median: (x[(x.length - 1) >> 1] + x[x.length >> 1]) / 2,
		p95: x[Math.ceil(0.95 * x.length) - 1],
		max: x[x.length - 1],
		mean: x.reduce((sum, value) => sum + value, 0) / x.length
	};
}
function stats(rows: Row[], model: Model) {
	const m = measure(rows, model);
	if (!m) return { count: 0, median: null, p95: null, max: null, mean: null };
	return { count: rows.length, median: round(m.median), p95: round(m.p95), max: round(m.max), mean: round(m.mean) };
}
const summarize = (rows: Row[]) => perModel((name) => stats(rows, name));
const worst = (model: Model) =>
	[...common]
		.sort((a, b) => Math.abs(b.error[model]) - Math.abs(a.error[model]))
		.slice(0, WORST)
		.map(describe);

const bodies = [...byBody.keys()].sort((a, b) => a - b);
const groups = {
	all: common,
	transit: common.filter((x) => x.kind === 'transit'),
	occultation: common.filter((x) => x.kind === 'occultation'),
	grazing: common.filter((x) => x.minimum > GRAZING)
};
const bodyRows = bodies.map((id) => [String(id), common.filter((x) => x.id === id)] as const);
const contactRows = CONTACTS.map((contact) => [contact, common.filter((x) => x.contact === contact)] as const);
const summarizeAll = (entries: (readonly [string, Row[]])[]) =>
	Object.fromEntries(entries.map(([name, rows]) => [name, summarize(rows)]));
const issueCounts = perModel((name) => ({
	missingEvents: issues[name].missingEvents.length,
	extraEvents: issues[name].extraEvents.length,
	missingContacts: issues[name].missingContacts.length,
	extraContacts: issues[name].extraContacts.length
}));

const report = {
	note: 'Statistics use absolute timing errors on contacts present in the reference and in both engines. Listed errors are signed, model minus reference. Missing and extra contacts include those of missing and extra events. Swiss is solved at the fixture centers only, so it cannot report events away from them. Grazing means a minimum separation above 0.95 solar radii.',
	unit: 'seconds',
	counts: {
		rows: references.length,
		events: references.filter((x) => x.times.c1 !== null).length,
		nearMisses: references.filter((x) => x.times.c1 === null).length,
		contacts: references.reduce((sum, x) => sum + CONTACTS.filter((c) => x.times[c] !== null).length, 0),
		commonContacts: common.length,
		found: { sizuste: found.length, swiss: swissEvents.size }
	},
	swissCallsVerified: verifiedCalls,
	timing: {
		...summarizeAll(Object.entries(groups)),
		byBody: summarizeAll(bodyRows),
		byContact: summarizeAll(contactRows)
	},
	issueCounts,
	issues,
	// Each list is ranked by the error of its own engine and shows both errors.
	worst: perModel(worst)
};
writeFileSync('benchmarks/contacts38.json', JSON.stringify(report, null, 2) + '\n');

const { counts } = report;
console.log(`Reference events: ${counts.events}, near misses: ${counts.nearMisses}, contacts: ${counts.contacts}`);
console.log(`Common contacts: ${common.length}, Swiss file calls verified: ${verifiedCalls}`);
console.log('\nMissing and extra');
console.table(issueCounts);
console.log('\nTiming errors (seconds)');
console.table(
	[...Object.entries(groups), ...bodyRows.map(([id, rows]) => [`body ${id}`, rows] as const), ...contactRows].flatMap(
		([group, rows]) => MODELS.map((model) => ({ group, model, ...stats(rows, model) }))
	)
);
console.log('\nLargest Sizuste errors (seconds)');
console.table(
	report.worst.sizuste.map(({ id, kind, contact, jdTT, minimum, error }) => ({
		id,
		kind,
		contact,
		jdTT,
		minimum,
		...error
	}))
);

if (gate) {
	const failures: string[] = [];
	for (const [name, count] of Object.entries(issueCounts.sizuste))
		if (count) failures.push(`Sizuste ${name}: ${count}`);
	// Compare unrounded values so that rounding cannot decide the result.
	const sizuste = measure(common, 'sizuste'),
		reference = measure(common, 'swiss');
	if (!sizuste || !reference) failures.push('No common contacts');
	else
		for (const metric of METRICS)
			if (!(sizuste[metric] < reference[metric]))
				failures.push(`${metric}: Sizuste ${sizuste[metric]} is not below Swiss ${reference[metric]}`);
	if (failures.length) {
		console.error(`\nGate failed\n${failures.map((x) => `- ${x}`).join('\n')}`);
		process.exitCode = 1;
	} else console.log(`\nGate passed on ${common.length} common contacts`);
}
