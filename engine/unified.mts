// SPDX-License-Identifier: GPL-3.0-only
// One asynchronous chart call for 1600-01-01 to 2199-01-01. This entry point runs in browsers:
// it imports no Node module and reads tables only through the loader that the caller supplies.
import { createEarlyHouses, createEarlyLongitudes, createEarlyNodes } from './early53.mjs';
import { createFutureHouses } from './future-houses.mjs';
import { createHistoricalHouses } from './historical-houses.mjs';
import { createExtendedNodes } from './extended-nodes.mjs';
import { createDaily, createExtendedMinor, createFuture, createHistory } from './history.mjs';
import { createSolarWindow } from './solar-window.mjs';
import {
	extendedChart,
	prepareChart,
	standardChart,
	type ExtendedRequest,
	type StandardEngine,
	type StandardRequest,
	type UnifiedChart,
	type UnifiedChartInput
} from './unified-assembly.mjs';

export { chartCoverage, chartPeriod, UnifiedChartError } from './unified-assembly.mjs';
export type {
	ChartCoverage,
	ChartPeriod,
	ExtendedHouseSystem,
	StandardEngine,
	UnifiedChart,
	UnifiedChartErrorCode,
	UnifiedChartInput,
	UnifiedChartSettings,
	UnifiedHouseSystem
} from './unified-assembly.mjs';

type LongitudeReader = (jdTT: number, id: number) => { lon: number; speed: number };

/** One decoded copy can serve several periods, so each call names the table to refine. */
function decodeWindows(bytes: Uint8Array) {
	let base: LongitudeReader;
	const refined = createSolarWindow(bytes, (jdTT, id) => base(jdTT, id));
	return (daily: LongitudeReader, jdTT: number, id: number) => {
		base = daily;
		return refined(jdTT, id);
	};
}

/** Each table with its decoder. */
const decoders = {
	'early-longitude53.bin': createEarlyLongitudes,
	'early-windows53.bin': decodeWindows,
	'early-nodes53.bin': createEarlyNodes,
	'early-rotation53.bin': createEarlyHouses,
	'history28.bin': createHistory,
	'past-daily29.bin': (bytes: Uint8Array) => createDaily(bytes, 'past'),
	'past-minor30.bin': (bytes: Uint8Array) => createExtendedMinor(bytes, 'past'),
	'past-nodes31.bin': (bytes: Uint8Array) => createExtendedNodes(bytes, 'past'),
	'orientation29.bin': createHistoricalHouses,
	'future29.bin': createFuture,
	'future-daily29.bin': (bytes: Uint8Array) => createDaily(bytes, 'future'),
	'future-minor30.bin': (bytes: Uint8Array) => createExtendedMinor(bytes, 'future'),
	'future-nodes31.bin': (bytes: Uint8Array) => createExtendedNodes(bytes, 'future'),
	'rotation30.bin': createFutureHouses,
	'windows30.bin': decodeWindows
};
type Decoders = typeof decoders;

/** A file in the `data` directory of the package. */
export type ChartDataFile = keyof Decoders;

const tables = {
	early: {
		// One table holds all ten bodies at the density that the planets need.
		luminary: 'early-longitude53.bin',
		daily: 'early-longitude53.bin',
		windows: 'early-windows53.bin',
		minor: undefined,
		node: 'early-nodes53.bin',
		houses: 'early-rotation53.bin'
	},
	historical: {
		luminary: 'history28.bin',
		daily: 'past-daily29.bin',
		windows: 'windows30.bin',
		minor: 'past-minor30.bin',
		node: 'past-nodes31.bin',
		houses: 'orientation29.bin'
	},
	future: {
		luminary: 'future29.bin',
		daily: 'future-daily29.bin',
		windows: 'windows30.bin',
		minor: 'future-minor30.bin',
		node: 'future-nodes31.bin',
		houses: 'rotation30.bin'
	}
} as const;

function filesFor(request: StandardRequest | ExtendedRequest): ChartDataFile[] {
	if (request.period === 'standard') return [];
	const { luminary, daily, windows, minor, node, houses } = tables[request.period];
	const files = [luminary, daily, windows, minor, node, request.input.timeKnown ? houses : undefined];
	return [...new Set(files.filter((file) => file !== undefined))];
}

export interface UnifiedChartOptions {
	/**
	 * Return the contents of one table. It is called once for each file, when a chart first needs
	 * it, and again only after a failure. Only the structure of the bytes is checked here: compare
	 * them with data/SHA256SUMS if their source is not trusted.
	 */
	load(file: ChartDataFile): Uint8Array | Promise<Uint8Array>;
	/**
	 * Return the standard engine after `initEphemeris`, usually the module `sizuste/browser`.
	 * It is called once, for the first chart from 1900 to 2100, and again only after a failure.
	 */
	standard(): StandardEngine | Promise<StandardEngine>;
}

export interface UnifiedCharts {
	/** Build a chart. It rejects with UnifiedChartError for invalid input, before any load. */
	build(input: UnifiedChartInput): Promise<UnifiedChart>;
	/** The tables this input needs. It loads nothing and throws UnifiedChartError for invalid input. */
	files(input: UnifiedChartInput): ChartDataFile[];
}

/** Share one pending or successful result. A failure is forgotten, so the next call tries again. */
function once<T>(start: () => T | Promise<T>): () => Promise<T> {
	let pending: Promise<T> | undefined;
	return () => {
		if (!pending) {
			pending = (async () => start())();
			pending.catch(() => {
				pending = undefined;
			});
		}
		return pending;
	};
}

/**
 * Create a chart engine for every supported date. Nothing is loaded until the first chart.
 *
 * Dates from 1900 to 2100 use the standard engine and its built-in clock. Other dates need
 * `deltaTSeconds` and the tables of their own period.
 */
export function createUnifiedChart({ load, standard }: UnifiedChartOptions): UnifiedCharts {
	const engine = once(standard);
	const readers = new Map<ChartDataFile, () => Promise<unknown>>();
	function read<K extends ChartDataFile>(file: K) {
		let reader = readers.get(file);
		if (!reader) {
			reader = once<unknown>(async () => decoders[file](await load(file)));
			readers.set(file, reader);
		}
		return reader() as Promise<ReturnType<Decoders[K]>>;
	}

	async function extended(request: ExtendedRequest): Promise<UnifiedChart> {
		const names = tables[request.period];
		const [luminary, daily, windows, minor, node, houses] = await Promise.all([
			read(names.luminary),
			read(names.daily),
			read(names.windows),
			names.minor && read(names.minor),
			read(names.node),
			request.input.timeKnown ? read(names.houses) : undefined
		]);
		return extendedChart(request, {
			luminary,
			planet: (jdTT, id) => windows(daily, jdTT, id),
			minor,
			node,
			houses: (...args) => houses!(...args)
		});
	}

	return {
		async build(input) {
			const request = prepareChart(input);
			return request.period === 'standard' ? standardChart(request, await engine()) : extended(request);
		},
		files: (input) => filesFor(prepareChart(input))
	};
}
