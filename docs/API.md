# TypeScript API guide

Use Node 24 and ESM. The [declarations](../index.d.mts) give the argument order, overloads and result fields. The [examples checked by TypeScript](../tests/api.mts) run through strict NodeNext resolution in both installation layouts. Browser users should follow the [initialization instructions](../README.md#browser) for the smaller chart API.

```ts
import { julianTT, positionTT, findStations } from 'sizuste'
const start = julianTT(2451545)
const mercury = positionTT(start, 2, true)
const stations = findStations(positionTT, 2, start, start + 365)
```

In a core installation, import from `sizuste-core` and install the motion pack for this example. Missing tables raise an error naming the pack. A mismatched external file fails its SHA-256 check. Tables load on demand. Multi-step searches may use several packs and need dates on both sides of the input.

## Choosing a function

Use Julian days within 1900–2100 unless a function names another range. UT denotes Universal Time and TT denotes Terrestrial Time. Convert UT once with `julianTT`. Keep TT event results in TT until converting for display. Give geographic longitude east-positive and latitude north-positive in degrees. Angles generally use degrees, distances AU and rates units per day. Check individual fields for exceptions, particularly time, magnitude and stellar motion.

| Goal | Entry points and conventions |
| --- | --- |
| Chart | Pass a UT chart input to `buildChart` or `buildVedicChart`. For a single point or house set use `bodyPosition` or `houseData`. See [chart options and polar behavior](../README.md#api). |
| Chart from 1600 to 2198 | Pass a chart input to `buildUnifiedChart`, with ΔT outside 1900–2100. Browsers use `sizuste/unified`. See [unified charts](#unified-charts). |
| Old dates and ΔT | Turn a Julian or Gregorian date into UT1, TT and TDB with `historicalInstant`. Estimate ΔT with `historicalDeltaT` and the spread of houses with `houseUncertainty`. Browsers use `sizuste/chronology`. See [calendars and historical time](#phase-52-calendars-and-historical-time). |
| Positions | Index `bodies` for `positionTT`. Pass true for equatorial fields. Use `heliocentricTT` for Sun-centered vectors and `orbitalElementsTT` for elements. |
| Brightness | Use simultaneous geocentric states for `illumination`, or request `magnitudeTT` and `phenomenaTT` by body ID. |
| Stars and asteroids | Inspect `starCatalog` and `asteroids`. Use `fixedStarTT` for a named or supplied star, `propagateStar` for proper motion and `asteroidTT` for numbered minor planets. |
| Motion | Use `findStations` for direction changes over a TT interval. For a single crossing use `nextLongitudeTT`, `heliocentricCrossingTT`, `nextMoonNodeTT` or `nextLunarApsisTT`. |
| Global events | Search TT intervals with `findConjunctions`, `findEclipses`, `findOccultations`, `findMutualOccultations` or `findStarOccultations`. Global events require a separate check at the observing site. |
| Local contacts | Supply an approximate UT date and site to `localEclipseUT`, `localOccultationUT`, `localStarOccultationUT` or `localLunarEclipseUT`. For geocentric lunar contacts use `lunarContactsTT`. Handle a missing event before reading contacts. |
| Observer | Use `horizontalPosition` or `horizonEvents` with UT and a site. `heliacalUT` uses a geometric visibility threshold. Coordinate helpers include `skyFrame`, `rotateSky`, `toHorizon`, `fromHorizon` and `atmosphere`. |
| Local time | Use `siderealTimeUT`, `equationOfTime`, `meanToApparent` and `apparentToMean` for sidereal and solar time. Civil timezone conversion belongs to the caller. |
| Sidereal and Hindu astronomy | Select from `ayanamshas` for `ayanamshaTT` or `siderealPositionTT`. Use `housesUT` for extended house systems. See [panchanga examples](../README.md#phase-17--houses-sidereal-positions-and-panchanga) for `panchangaTT`, `panchangaDay` and `panchangaTransitions`. |
| Sectors | Choose `semiArcSector` for geometry, `gauquelinUT` for instantaneous sectors or `timedGauquelinUT` for horizon timing (default method 2). |

See the [compatibility matrix](COMPATIBILITY.md) before translating a Swiss call. Model agreement, supported dates and contact conventions vary by operation.

## Unified charts

`buildUnifiedChart` takes the input of `buildChart` for any date from 1600-01-01 (Gregorian) through 2198-12-31. It returns points, cusps, aspects, elements and modes in the same form for every date, and reads optional tables only when a date needs them. The existing chart functions are unchanged.

```ts
import { buildUnifiedChart, chartPeriod } from 'sizuste'
const input = {
  lat: 40, lon: 20, timeKnown: true,
  settings: { zodiac: 'tropical', houseSystem: 'placidus', node: 'mean' }
} as const
const modern = buildUnifiedChart({ ...input, jdUT: 2451545 })
// Illustrative ΔT of 5 seconds. For the 19th century historicalDeltaT gives an estimate.
const old = buildUnifiedChart({ ...input, jdUT: 2400000, deltaTSeconds: 5 })
const period = chartPeriod(2400000) // 'historical'
```

| `chartPeriod(jdUT)` | `jdUT`, end excluded | Time scale | Packs |
| --- | --- | --- | --- |
| `'early'` | 2305447.5 to 2378527.5 | UT1 and your `deltaTSeconds` | early53 |
| `'historical'` | 2378527.5 to 2415020.5 | UT1 and your `deltaTSeconds` | history28, rates29, windows30, minor30, nodes31, orientation29 |
| `'standard'` | 2415020.5 to 2488434.5 | The built-in clock of `buildChart` | none |
| `'future'` | 2488434.5 to 2524228.5 | UT1 and your `deltaTSeconds` | future29, rates29, windows30, minor30, nodes31, rotation30 |

The orientation29 and rotation30 packs are needed only with `timeKnown: true`.

**Coverage.** `chartPeriod` names the period of a date. `chartCoverage` lists the periods in order with `start`, `end`, `needsDeltaT`, `zodiacs` and `unavailable`. Use it to set up a form without loading data. The early period has the Sun, Moon, planets and lunar nodes, but **no Chiron, Ceres, Pallas, Juno or Vesta**. Charts leave these out even if the input asks for them, and name them in `unavailable`.

**Time.** `deltaTSeconds` is TT minus UT1. It is required outside 1900–2100 and has no default. Before 1900 you can pass the estimate from [`historicalDeltaT`](#phase-52-calendars-and-historical-time). Sizuste does not predict Earth rotation after 2100. It is rejected within 1900–2100, where the built-in clock would otherwise ignore it.

**Boundaries.** The period follows UT. TT may lie up to 60 seconds inside a neighboring period, so no UT date between 1600 and 2198 is lost. An example is the last 14 seconds of January 1800. Such a chart moves each body from the boundary at its own speed, which is within 0.002″ of the neighboring table. A larger offset, or TT outside 1600–2198, gives `UNSUPPORTED_TT`.

**Result.** The fields of a standard chart, plus:

- `period`
- `jdTT` and `deltaTSeconds`. From 1900 to 2100 these come from the built-in clock.
- `unavailable`, the standard bodies this period lacks, as in `chartCoverage`. It is empty within 1900–2100.
- `input`, a copy of the input.

Outside 1900–2100 the `node` point is the ascending node. From 1800-02-01 on, longitudes, speeds and houses equal those of `extendedChartWithAspectsUT`. Aspects use the orbs of `buildChart`, which differ from those of `extendedAspects`. A `house` can be null near the poles even for a known time. Check `houseSystemUsed` there too.

**Limits outside 1900–2100.** Charts are tropical only, without mean Lilith and without a Vedic chart. The house systems `carter`, `pullen-sd`, `pullen-sr`, `azimuthal`, `krusinski`, `apc`, `sunshine` and `sunshine-makransky` are accepted in addition to the 15 standard ones. Both Sunshine systems need `solarDeclination` in degrees. Within 1900–2100 use `housesUT` for these systems. For minor aspects, 36 Gauquelin sectors or longitudes at the solar limb use the functions for that range.

**Errors.** Invalid input throws `UnifiedChartError` before any optional table is read. It extends RangeError and has a stable `code`: `INVALID_INPUT`, `UNSUPPORTED_DATE`, `DELTA_T_REQUIRED`, `DELTA_T_NOT_ALLOWED`, `INVALID_DELTA_T`, `UNSUPPORTED_TT`, `INVALID_SITE` or `UNSUPPORTED_SETTING`. A missing pack raises the usual error naming it.

### Unified charts in the browser

`sizuste/unified` has no Node imports. You supply two functions, and neither is called until a chart needs it.

```ts
import { createUnifiedChart } from 'sizuste/unified'
const fetchFile = async (file: string) => {
  const response = await fetch('./data/' + file)
  if (!response.ok) throw new Error('Could not load ' + file)
  return response
}
const charts = createUnifiedChart({
  load: async (file) => new Uint8Array(await (await fetchFile(file)).arrayBuffer()),
  standard: async () => {
    const engine = await import('sizuste/browser')
    const [meta, binary] = await Promise.all([fetchFile('natal.json'), fetchFile('natal.bin')])
    engine.initEphemeris(await meta.json(), new Uint8Array(await binary.arrayBuffer()))
    return engine
  }
})
const chart = await charts.build({
  jdUT: 2500000, deltaTSeconds: 100, lat: 40, lon: 20, timeKnown: true,
  settings: { zodiac: 'tropical', houseSystem: 'placidus', node: 'true' }
})
```

- `build(input)` resolves to the result of `buildUnifiedChart`, or rejects with the same errors.
- `files(input)` lists the tables for an input without loading them, for example to fill an offline cache. Standard dates give an empty list, since `standard` supplies their tables.
- `load` is called once per file, in parallel. Concurrent charts share a load. A failure passes through unchanged and the next chart tries that file again.
- `standard` is called once, for the first chart from 1900 to 2100. If the page already uses `sizuste/browser`, return that initialized module.

Serve the `.bin` files from the `data` directory of a Git checkout or from the packs. The early period takes 4.8 MB before compression and the two later ones about 3.3 MB each, sharing `windows30.bin`. The decoders check structure only. Compare the bytes with `data/SHA256SUMS` in your build or loader.

## Naked-eye visibility

```ts
import { heliacalVisibilityUT, visibilityUT, visibilityLimit } from 'sizuste'
const site = { lat: 40, lon: -75 }
const options = { extinction: 0.2, nightSky: 21.6, observerGain: 0, minAltitude: 0 }
const first = heliacalVisibilityUT(2460676.5, 'Sirius', site, 'dawn', options)
const now = visibilityUT(2460759.65, 3, site, options)
const limit = visibilityLimit(30, -10, options)
```

- `visibilityLimit` accepts geometric target altitude 0–90° and Sun altitude −90 to −5°. Its V-band sky brightness is in mag/arcsec². Loss is the additional extinction relative to zenith. Limiting magnitude includes this loss. The mask applies to visibility decisions only.
- `visibilityUT` accepts planet IDs 2–9, a catalog name or a star with visual magnitude `mag`. A fluxRatio above 1 or a positive magnitude margin means the source is brighter than the estimated threshold. Below the horizon or with Sun higher than −5°, limit and margin are null and visible is false. This indicates unsupported conditions as well as non-detections.
- `heliacalVisibilityUT` scans up to 370 days and returns the highest-margin sampled time on the first visible dawn or last visible dusk, or null. Each event requires an adjacent invisible day with comparable twilight. The grid spans 5–15° solar depression in 0.5° steps. Gaps break the sequence. Use start JD 2415022.5 inclusive to 2488060.5 exclusive. Keep the geometric `heliacalUT` for fixed altitude criteria.
- The examples show defaults. Set site extinction in mag/air mass (0–2), dark sky in mag/arcsec² (10–23), observer gain in magnitudes (−3 to 3) and a horizon mask in degrees [0,90). A positive gain allows fainter objects. Height, refraction, clouds, sky gradients, glare and moonlight are not modeled. Supply local conditions directly.
- Core users need motion and sky tables plus stars for stellar searches. The scalar threshold needs no optional tables. See [model and evidence](../README.md#phase-24-visibility).

## Solar eclipse paths and maps

```ts
import { solarPathUT, solarMapUT } from 'sizuste'
const seed = 2460409.26
const path = solarPathUT(seed, 2)
const cities = solarMapUT(seed, [{ lat: 32.78, lon: -96.8 }])
```

- `solarPathUT` accepts a Julian day UT within six hours of greatest eclipse and a step from 0.05 to 60 minutes (default 2). Supply an eclipse seed from the [global search](../README.md#global-eclipses) after converting TT to UT. The result is null if there is no central axis intersection, including noncentral total or annular events. Geodetic coordinates use WGS84, east-positive longitude in degrees. The path includes the first and last axis intersections and interior times on a UT grid anchored at midnight. Split linework at longitude wraps and null limits. Near sunrise or sunset one limit may be absent. North and south are sides of the moving shadow and may differ from a catalog’s labels. Width in km is a local cross-track approximation. Duration in seconds is geometric, without horizon clipping. Greatest means closest axis approach, which may differ from longest duration.
- The optional third argument accepts `{limbs: 'traditional', deltaTSeconds: 70.6}` for the April 2024 catalog comparison. The default uses the same mean radii as local contacts and the library clock. Traditional uses lunar radius 0.272281 equatorial Earth radii and solar semidiameter 959.63 arcseconds at 1 AU. The fixed TT−UT override applies to the path ephemeris for this event only.
- `solarMapUT` accepts a UT seed and a site array, returning each site’s local circumstances in input order. A null entry is a geometric miss. Durations cover the entire overlap and the central phase, with separate horizon-clipped values. A hidden peak can still have a visible portion. `maximumVisible` uses the closest visible instant to the geometric peak. Obscuration is a fraction of solar disc area. The grazing flag marks a contact margin below two arcseconds. Local results use mean radii and the normal clock. These smooth-disc estimates omit terrain, weather and lunar topography.
- Core installations need sky and motion data. See [the map generator](../scripts/path-map.mjs) for a regional grid and a finer corridor.

## Catalog identifiers

`lookupStar` returns a canonical HYG key and a read-only catalog row. The same resolver is used for fixed positions, occultations and visibility. Pass a string containing a name or a qualified identifier. Bare numbers are ambiguous across catalogs. Unknown or ambiguous keys raise RangeError.

```ts
import {lookupStar, fixedStarTT, asteroidTT} from 'sizuste'
const sirius = lookupStar('HIP 32349')
const spica = fixedStarTT(2451545, 'α Virginis')
const flora = asteroidTT(2451545, 8)
```

The offline catalog includes 1,784 entries and 7,293 stored aliases. HYG, HIP, HD and HR numbers, Bayer letters and Flamsteed numbers work where the source supplies a unique match. Catalog names take precedence. Numbered components remain distinct. Use the HYG key to choose between ambiguous entries.

The `stars` pack contains all catalog entries. Asteroid numbers 5, 6, 7, 10, 16 and 433 use the original `minor` pack. The eight additional asteroids (8, 9, 11, 12, 15, 19, 29 and 52) require the separate `sizuste-data-minor26` archive with either npm layout. A repository checkout includes both sets. Each calculation loads only the requested asteroid table.

## Phase 27

```ts
import { coordinatesTT, timedGauquelinUT } from 'sizuste'

const vector = coordinatesTT(2451545, 4, { form: 'cartesian', velocity: true })
const angles = coordinatesTT(2451545, 4, { frame: 'equatorial', angle: 'radians' })
const sector = timedGauquelinUT(2451545, 'Spica', { lat: 42, lon: 44 }, 3)
```

`coordinatesTT` defaults to apparent geocentric ecliptic longitude and latitude in degrees. Both frames use the equinox of date. Equatorial right ascension is an angle. Distances and Cartesian components use AU. Rates include frame motion and use the chosen units per TT day. Cartesian requests reject angular units.

`timedGauquelinUT` accepts star names, catalog rows and body IDs. Methods 2 and 4 use the geometric horizon for stars. Methods 3 and 5 include fixed refraction. Stars have zero limb radius. If the search cannot bracket the relevant rise and set, the result is `null`.

The Node entry point unpacks the eight new asteroid tables automatically. For direct use of `asteroidModel`, decode MN27 files first with `unpackMinor` from `sizuste/minor-codec`. Original raw tables require no decoding.

### Houses and sidereal origins

`houseName` takes a system identifier and gives an English label for each of the 24 supported identifiers. `housesARMC` takes `(armc, lat, obliquity, system = 'placidus', shift = 0, solarDeclination?)` in degrees, with local apparent sidereal angle as ARMC and true obliquity. No longitude or time conversion is performed. Placidus and Koch use Porphyry at absolute latitudes of 66.5° and higher. Check `systemUsed`.

`housesWithSpeedUT` takes the same arguments as `housesUT`. It adds `cuspSpeeds`, `ascSpeed`, `mcSpeed` and `vertexSpeed` in degrees per UT day. The central difference needs a margin of 1/65536 day on each side. Rates are individually null for nonfinite differences, one-sided changes exceeding 1° or differences between those changes exceeding 0.001°. Whole-sign cusps have zero speed between jumps.

For `ayanamshaTT`, `siderealPositionTT` and houses, a `SiderealOrigin` may specify `{ epochTT, offset }` in Julian TT days and apparent degrees. Propagation adds the change in P03 precession and nutation in longitude. Alternatively `{ star: 'Spica', longitude: 180 }` fixes a star at a chosen sidereal longitude using its apparent position. Sizuste defines `true-regulus` at 150° and `true-antares` at 225°. These are local conventions with no claim of a matching Swiss mode number.

## Phase 28 historical longitudes

```ts
import { historicalTT, historicalLongitudeTT } from 'sizuste'

// Illustrative UT1 noon and a caller-supplied ΔT of 7 ± 2 seconds.
const time = historicalTT(1850, 1, 1, 43200, 7, 2)
const moon = historicalLongitudeTT(time.jdTT, 1)
```

`historicalTT` accepts a proleptic Gregorian year, month and day, seconds since UT1 midnight, TT minus UT1 in seconds and a nonnegative uncertainty in seconds. It returns `jdTT`, `earliestTT` and `latestTT`. Supply ΔT yourself or take it from [`historicalDeltaT`](#phase-52-calendars-and-historical-time). The example is synthetic. All three times must be in [2378527.5, 2415020.5) TT. Civil time zones are outside this helper. For Julian calendar dates use `historicalInstant`.

`historicalLongitudeTT` takes a TT Julian day and an integer from 0 through 9 (Sun, Moon, Mercury, Venus, Mars, Jupiter, Saturn, Uranus, Neptune, Pluto). It returns apparent geocentric ecliptic longitude of date in degrees as `lon` and its interpolated derivative in degrees per TT day as `speed`. It loads the optional `history28` table once. For an application managing its own data, import `createHistory` from `sizuste/history` and pass the bytes of `history28.bin` to get the same evaluator. The raw factory checks structure. Verify the checksum before calling it with external bytes.

The standard chart and `positionTT` ranges are unchanged. Treat rates as estimates near stationary points. Only longitude has independent reference scores.

## Phase 29 extended dates

The optional Node entry points use Julian days and the same body IDs as Phase 28.

- `historicalHousesUT` takes UT1, TT minus UT1 in seconds, latitude, east longitude and a house system (default Placidus). Both UT1 and TT must be in [2378527.5, 2415020.5). The orientation29 table supplies daily nutation and equinox corrections. The 24 precision choices use the same polar fallback rules as `housesARMC`. To study uncertainty in UT1 at fixed TT, shift UT1 by the time error and subtract the same seconds from ΔT.
- `futureLongitudeTT` uses future29 for IDs 0–9 in [2488434.5, 2524228.5), January 2101 through December 2198. Its result matches the shape of `historicalLongitudeTT`. For portable use pass the binary table to `createFuture` from `sizuste/history`.
- `dailyLongitudeTT` uses rates29 for IDs 2–9 in either extended range. It returns longitude in degrees and speed in degrees per TT day. The daily grid is denser than the compact longitude tables, so the two results can differ slightly. Pass each daily table separately to `createDaily(bytes, period)` using period `'past'` or `'future'`.
- `historicalStationsTT` and `futureStationsTT` take a planet ID 2–9, inclusive start TT and exclusive end TT within their respective period. Each returns an ordered array of `{ jdTT, lon, retrograde }` where the boolean gives the new direction. Both use only rates29.

```ts
import { historicalHousesUT, futureStationsTT } from 'sizuste'
const houses = historicalHousesUT(2400000, 5, 40, 20, 'equal')
const mercury = futureStationsTT(2, 2500000, 2500365)
```

The sample ΔT is illustrative. These functions apply no time zone, calendar reform or Earth rotation model. [Phase 52](#phase-52-calendars-and-historical-time) has calendars and a historical ΔT estimate.

## Phase 30 extended tropical charts

```ts
import { extendedChartUT } from 'sizuste'

const chart = extendedChartUT(2500000, 100, 40, 20, 'placidus')
const { jdTT, houses, bodies } = chart
```

`extendedChartUT` takes UT1 Julian day, ΔT (TT minus UT1, seconds), geodetic latitude, east longitude and an optional system. The example uses an illustrative time offset. Supply your own ΔT for future dates. For past dates `historicalDeltaT` gives an estimate. UT1 and TT must both fall within one interval, 1800-02-01 through 1899-12-31 or 2101-01-01 through 2198-12-31. Use the existing chart API for standard dates.

An `ExtendedChart` has 15 `ExtendedChartBody` entries. Each gives a lowercase name, tropical longitude in degrees, daily rate in degrees per TT day, retrograde flag and house number. A longitude exactly on a cusp belongs to the house starting there. Ambiguous partitions return null for house membership. Inspect `houses.systemUsed` for polar fallback. This snapshot excludes aspects, nodes, sidereal modes and birth-time conversion.

| Call | Data needed alongside either npm archive |
| --- | --- |
| `extendedMinorTT` with (jdTT, id) for Ceres (1), Pallas (2), Juno (3), Vesta (4), Chiron (2060) | minor30 |
| `futureHousesUT` with (jdUT1, deltaTSeconds, lat, lon, system) | rotation30 |
| `solarContactsTT` with (startTT, endTT, id?, scale?) for Mercury through Pluto (2–9) | windows30 from Phase 38 |
| `boundaryLongitudeTT` with (jdTT, id) for Mercury through Pluto (2–9) | rates29 and windows30 from Phase 37 |
| `limbLongitudeTT` with (jdTT, id) for Mercury through Pluto (2–9) | rates29 and windows30 from Phase 36 |
| `preciseLongitudeTT` with (jdTT, id) for Mercury through Pluto (2–9) | rates29 and windows30 |
| Historical chart | history28, orientation29, rates29, windows30, minor30 |
| Future chart | future29, rotation30, rates29, windows30, minor30 |

Use the `sizuste-data-` prefix for archive names. The Git checkout contains the tables. For applications supplying their own bytes, `createExtendedMinor` in `sizuste/history` takes a minor table and `'past'` or `'future'`. The root APIs read only the period requested. The standard browser build never requests these packs.

### Geocentric planetary contacts with the Sun

`solarContactsTT(startTT, endTT, id?, scale?)` returns events sorted by first exterior contact. Both dates are Julian days in terrestrial time, from 2378527.5 (1800-02-01) to 2524228.5 (2199-01-01). The interval includes its start and excludes its end. Omit the ID for all eight planets. Use 2 through 9 for Mercury through Pluto. The optional angular solar-radius multiplier defaults to 1 and accepts 0.999 through 1.001. The matching windows30 pack loads on first use.

```ts
import { solarContactsTT } from 'sizuste';
const [mercury] = solarContactsTT(2458798, 2458800, 2);
```

Each result includes `id`, `kind` (transit in front or occultation behind), `center` (a search seed), and TT times `c1` through `c4`. First and last external tangencies are C1 and C4. Interior tangencies C2 and C3 are null if the disks only partially overlap. The search is selected by C1, so later contacts can fall beyond the requested end. Contact calculations use disk radii and geocentric astrometric directions. Times at a particular observing site will differ. This function excludes the Moon and makes no local visibility determination.

### Solar disk boundary

Use `boundaryLongitudeTT(jdTT, id)` with the matching rates29 and windows30 packs for the two extended intervals. The result has `lon` in degrees and `speed` in degrees per day. This opt-in reader models the Horizons geocentric apparent ecliptic observer convention, including the solar light-bending switch. It loads an extra 17,768 bytes of corrections alongside the Phase 36 coefficients.

Longitude can jump at either switch. The returned speed differentiates the selected branch, using the interior branch at ingress and the exterior branch at egress. Do not interpret differences across a switch as an instantaneous speed, a retrograde station or a physical contact time. Positions inside the disk are numerical observer coordinates. The reader makes no visibility determination. It blends with `preciseLongitudeTT` from 1.5 to 2 days on either side of each fitted center and delegates to that reader elsewhere. Existing chart and event functions keep their original readers.

### Solar limb refinement

Call `limbLongitudeTT(jdTT, id)` in the two extended intervals above. It returns apparent geocentric ecliptic longitude `lon` in degrees and its derivative `speed` in degrees per day. For example, `limbLongitudeTT(2379364.3813476562, 2)` evaluates Mercury. This opt-in reader needs the matching rates29 and windows30 packs. It loads the additional 306,368 bytes once, on first use.

The reader uses fitted planet centers and solar light bending near selected conjunctions. It falls back to `preciseLongitudeTT` outside the windows and deep inside the projected solar disk. A smooth blend includes the rate of change of its weights. Frame differences can affect speeds in the transition intervals. Use the original reader to retain the Phase 35 convention. The limb reader does not change extended charts, contact searches or the standard natal path.

## Phase 31 lunar nodes and aspects

In either Phase 30 interval, `extendedNodeTT` takes TT and an optional kind (`'true'` by default or `'mean'`). It returns ascending longitude in degrees and speed in degrees/day. Install the matching sizuste-data-nodes31 pack.

`extendedChartWithAspectsUT` accepts UT1, TT minus UT1 in seconds, latitude, east longitude and an options object. It needs the same packs as `extendedChartUT`, plus nodes31 unless node is false. The descending node is opposite the ascending node and shares its speed. Both follow the chart's cusp direction and house rules.

```ts
import { extendedChartWithAspectsUT } from 'sizuste'
const chart = extendedChartWithAspectsUT(2400000, 5, 40, 20, {
  system: 'placidus', node: 'mean', aspects: { minor: true, orbs: { square: 5 } }
})
```

`extendedAspects` takes points with unique names, longitude (lon) and speed plus optional settings as above. It skips the inherent north-node/south-node opposition. Default orbs in degrees are 8 for conjunction and opposition, 7 for square and trine, 5 for sextile. Optional minor aspects use 2 except quincunx at 3. Motion uses instantaneous relative speed and signed angular residual. An applying aspect can reverse before exact contact.

### Local planetary transits

`localSolarContactsTT` takes (startTT, endTT, site, id?) with the same dates and first-contact interval convention as `solarContactsTT`. Omit the ID for both Mercury (2) and Venus (3). Supply a WGS84 site with latitude and east longitude in degrees (±90 and ±180), plus optional height in meters from −500 to 10,000. The default is sea level. Requires matching windows30 data. Times are geometric, including night-side contacts. Check the solar altitude separately for visibility.

```ts
import { localSolarContactsTT } from 'sizuste'
const events = localSolarContactsTT(2458798, 2458800, {lat: 47.01, lon: 28.86, height: 80}, 2)
```

### House codes and numbered origins

Use `houseCodes` to translate case-sensitive Swiss letters to precision system names. A and E are aliases for equal houses. Kinds H, U, Y, I, i and G select azimuthal, Krusinski, APC, Sunshine, Sunshine Makransky and Gauquelin. The last gives **36 clockwise sectors**, also for cusp rates. The compact chart retains 15 choices. A 12-house extended chart rejects G.

`housesUT` computes solar declination for both Sunshine choices. Supply the Sun’s declination of date in degrees as the final argument to `housesARMC` (after shift), `historicalHousesUT`, `futureHousesUT` or `extendedChartUT` (after system). Treindl’s Sunshine clamps the arc of a circumpolar Sun. Makransky’s falls back to Porphyry there. Non-unique geometry and polar Gauquelin sectors also fall back to 12 Porphyry cusps. Check `systemUsed` before indexing.

`siderealModes` maps integers 0 through 46 to names in Swiss order. Either works as an origin. The three extra names in `ayanamshas` are true-regulus, true-antares and true-aldebaran. Stellar and Galactic Center modes require the stellar table. All results are normalized apparent degrees. Epoch modes use P03 precession. No Swiss projection flags are implied.

```ts
import { houseCodes, housesUT, siderealModes, ayanamshaTT } from 'sizuste'
const sectors = housesUT(2451545, 47, 28, houseCodes.G)
const sunshine = housesUT(2451545, 47, 28, houseCodes.I, 1)
const origin = ayanamshaTT(2451545, siderealModes[35])
```

### Global lunar occultations

`findGlobalOccultationsTT` takes (target, startTT, endTT, options?) for Mercury through Pluto (2–9), a star name or catalog key, or a J2000 star row. Supply a half-open range in TT from 2415020.5 through 2488434.5 (1900–2100). Peak determines inclusion. Begin and end can fall outside the range. Each result adds a peak footprint to the existing global event fields. A total event can be noncentral.

`occultationWhereTT` takes (jdTT, target, options?) and returns the instantaneous footprint or null on a miss. The center is the first shadow-axis intersection on WGS84, or null for a noncentral event. The closest point is the center when available, otherwise the limb point deepest inside the outer shadow. All coordinates are geodetic degrees with east-positive longitude from −180 to 180. Boundary rays start at celestial north and step toward east. A null entry means a ray misses Earth. Preserve gaps and split antimeridian crossings when plotting. A grazing footprint can have no sampled edge hits.

```ts
import { findGlobalOccultationsTT, occultationWhereTT } from 'sizuste'
const [event] = findGlobalOccultationsTT(2, 2455862, 2455863)
const later = occultationWhereTT(event.jdTT + 5/1440, 2, { samples: 180 })
```

Options include `samples` (integer 12–720, default 72) and `deltaTSeconds` (TT minus UT1). The latter overrides rotation for a fixed TT, leaving the search times unchanged. Otherwise the built-in clock approximates UT1, using UTC in modern years. In a core install add motion and sky, and stars for stellar targets. For visibility at one site, convert the peak to UT and use `localOccultationUT` with that site. The global results use smooth limbs and exclude terrain, refraction, rings and daylight constraints.

## Planet-centered states and orbital distances

Use `planetCenteredTT` for state vectors and `orbitalDistancesTT` for the distance bounds.

Use TT Julian dates from 2415020.5 inclusive to 2488434.5 exclusive. Choose two distinct bodies from Sun (0), Mercury through Pluto (2–9) and Earth (14). Unsupported dates and IDs throw RangeError. These Node functions load the existing orbital table on demand.

- `planetCenteredTT(t, id, center)` returns the simultaneous geometric target minus center in the fixed J2000 ecliptic. Arrays `position` and `velocity` use AU and AU/day. The corresponding spherical fields are lon, lat (degrees), speed, latSpeed (degrees/day), distance and distanceSpeed (AU and AU/day). No apparent, observer or light-time corrections apply.
- `orbitalDistancesTT(t, id, center = 0, options = {})` returns minimum, maximum and current in AU. The solar case gives perihelion and aphelion. For two planets the two frozen heliocentric osculating ellipses vary independently in phase. These extrema do not predict a future encounter or its date. The default mass convention is system. Pass `{ mass: 'horizons' }` for the JPL ELEMENTS comparison.

```js
import { planetCenteredTT, orbitalDistancesTT } from 'sizuste';
const marsFromVenus = planetCenteredTT(2451545, 4, 3);
const limits = orbitalDistancesTT(2451545, 4, 3, { mass: 'horizons' });
```

## Phase 52 calendars and historical time

```ts
import {
  astronomicalYear, buildUnifiedChart, historicalHousesUT, historicalInstant, houseUncertainty
} from 'sizuste'

// 28 May 585 BCE in the Julian calendar, noon UT1.
const old = historicalInstant('julian', astronomicalYear(585, 'BCE'), 5, 28, 43200)

// A birth on 3 March 1850 (Julian) at 14:30 local mean time, 30.3° E, recorded to 10 minutes.
const t = historicalInstant('julian', 1850, 3, 3, 14.5 * 3600 - 240 * 30.3)
const chart = buildUnifiedChart({
  jdUT: t.jdUT1, deltaTSeconds: t.deltaTSeconds, lat: 59.9, lon: 30.3, timeKnown: true,
  settings: { zodiac: 'tropical', houseSystem: 'placidus', node: 'mean' }
})
const range = houseUncertainty((ut, dt) => historicalHousesUT(ut, dt, 59.9, 30.3), {
  jdUT1: t.jdUT1, deltaTSeconds: t.deltaTSeconds, deltaTUncertaintySeconds: t.uncertaintySeconds,
  clockUncertaintySeconds: 600, known: 'UT1'
})
// range.asc.minus and range.asc.plus are in degrees.
```

| Topic | Functions |
| --- | --- |
| Calendars | `calendarToJD`, `calendarFromJD`, `convertCalendar`, `astronomicalYear`, `eraYear` |
| Time scales | `ut1ToTT`, `ttToUT1`, `tdbMinusTT`, `ttToTDB`, `tdbToTT` |
| Historical ΔT | `historicalDeltaT`, `historicalDeltaTFromTT`, `historicalInstant` |
| House uncertainty | `houseUncertainty` |

These functions need no data files. The houses in this example need orientation29, and the chart needs the historical packs.

### Calendars

- `calendarToJD(calendar, year, month, day, seconds = 0)` gives a Julian date in the time scale of the input. `calendarFromJD(calendar, jd)` is its inverse.
- `convertCalendar(date, from, to)` names the same day in another calendar.
- `astronomicalYear(585, 'BCE')` is −584 and `eraYear(-584)` does the reverse. All other functions take astronomical years, in which 1 BCE is 0.

`'julian'` and `'gregorian'` also apply before their historical introduction. `'1582'` switches after 4 October 1582 and rejects the ten skipped days. Countries changed at other dates, so use the calendar of the local record. Roman leap years before 8 CE were irregular, and years did not always start on 1 January. Neither is modeled. Years run from −99999 to 99999.

### Time scales

- `ut1ToTT(jdUT1, deltaTSeconds)` and `ttToUT1(jdTT, deltaTSeconds)` add and remove ΔT, which is TT minus UT1.
- `tdbMinusTT(jd)` gives the periodic difference in seconds, at most about 2 ms. `ttToTDB` and `tdbToTT` apply it.

One Julian date resolves about 40 µs. Use `tdbMinusTT` itself when the offset matters.

### Historical ΔT

`historicalDeltaT(jdUT1, options?)` estimates ΔT, and `historicalDeltaTFromTT(jdTT, options?)` does so from a TT date. Dates start at −1999-01-01 (Julian). There is no prediction, so dates from 2019-01-01 on throw a RangeError.

Values to 2004 are NASA polynomials by Espenak and Meeus (2006). Values from 2005 to 2018 are observations by the IERS and the U.S. Naval Observatory.

- `uncertaintySeconds` is **not a strict limit**.
- `uncertaintyKind` tells where it comes from. `'published-error'` is one standard error given by NASA, up to about 240 CE. `'model-spread'` is our own envelope around the differences between analyses, fitted by hand. It is not a published error.
- `publishedErrorSeconds` is the NASA value alone.
- `lunarAcceleration` adjusts ΔT before 1955 to another tidal acceleration of the Moon, in arcseconds per century squared. The default is −26. To match the NASA eclipse catalogs pass `{ lunarAcceleration: -25.858 }`.
- `model` can only be `'2006'`, the default. Other values throw a RangeError.

Before −720 there are no observations and ΔT is an extrapolated parabola. Eclipse records suggest that the model is at least 93 s too low in 1514 and slightly too low in 1567. Within 1900–2100 use `julianTT`, which matches the clock of the standard charts.

`historicalInstant(calendar, year, month, day, secondsUT1, estimate?)` returns `jdUT1`, `jdTT`, `jdTDB`, the ΔT estimate, and `earliestTT` and `latestTT` one uncertainty away. Pass your own `{ deltaTSeconds, uncertaintySeconds }` to replace the built-in model and its date limits, for example after 2100. Its `uncertaintyKind` is then `'supplied'`. For local mean time, subtract 240 seconds per degree of east longitude. If the result is outside [0, 86400), change the day yourself. A sundial shows apparent time, which differs from mean time by up to about 16 minutes.

### House uncertainty

`houseUncertainty(houses, input)` sweeps any houses function over the possible times. It returns the `nominal` houses, the Earth's `rotationDegrees`, and `minus` and `plus` in degrees for `asc`, `mc`, `vertex` and each cusp. A range is null if the angle is undefined somewhere in the interval. `systemChanged` reports that some times use another house system, such as a polar fallback.

Houses follow UT1, so the result depends on which scale is `known`.

- `'UT1'` is for a time read from the Sun, the stars or a clock set by them, as in most historical birth records. ΔT then hardly matters for houses. The clock error does, at 0.25° of rotation per minute. ΔT still moves the Moon by about 0.55″ per second.
- `'TT'` is for a computed time, such as an eclipse peak. An error in ΔT then turns the houses by 15.04″ per second. At −500 that is 1.8° of rotation, and up to 3.1° for the Ascendant at latitude 40°.

The sweep samples every 60 seconds or less and adds samples where an angle turns, jumps or moves unevenly. A change that begins and ends between two samples can still be missed. A jump to the opposite point counts as 180° to both sides. The vertex can do this in the tropics and the Ascendant on the polar circles. An interval of more than half a day either way throws a RangeError. So does a date the houses function does not support. **Sizuste has houses only from 1600-01-01 to 2198-12-31.** Use `earlyHousesUT` before 1800-02-01. For still earlier dates supply a houses function from another source.

### Historical time in the browser

`sizuste/chronology` has no Node imports and loads no data by itself. It exports the functions above plus `createHistoricalHouses` and `createFutureHouses`, which take the bytes of `orientation29.bin` or `rotation30.bin`. The standard browser bundle does not include any of this.

```ts
import { createHistoricalHouses, historicalInstant, houseUncertainty } from 'sizuste/chronology'
const response = await fetch('./data/orientation29.bin')
if (!response.ok) throw new Error('Could not load orientation29.bin')
const houses = createHistoricalHouses(new Uint8Array(await response.arrayBuffer()))
const t = historicalInstant('gregorian', 1850, 3, 15, 43200)
const range = houseUncertainty((ut, dt) => houses(ut, dt, 59.9, 30.3), {
  jdUT1: t.jdUT1, deltaTSeconds: t.deltaTSeconds,
  deltaTUncertaintySeconds: t.uncertaintySeconds, known: 'TT'
})
```

Sources, checks and limits are in the [provenance notes](PROVENANCE.md#phase-52).

## Phase 53 dates from 1600

```ts
import { buildUnifiedChart, earlyStationsTT, historicalInstant } from 'sizuste'
// 21 March 1685 in the Julian calendar, 20,000 seconds after 0h UT1.
const t = historicalInstant('julian', 1685, 3, 21, 20000)
const chart = buildUnifiedChart({
  jdUT: t.jdUT1, deltaTSeconds: t.deltaTSeconds, lat: 50.98, lon: 10.32, timeKnown: true,
  settings: { zodiac: 'tropical', houseSystem: 'placidus', node: 'true' }
})
const mercury = earlyStationsTT(2, 2336000, 2336365)
```

Many countries used the Julian calendar for part of this time, so check which one a record uses. ΔT was about 120 ± 40 s in 1600 and 14 ± 6 s in 1800.

The early53 pack also serves these functions from 2305447.5 to 2378527.5, end excluded:

- `earlyLongitudeTT` with (jdTT, id) for the Sun (0) to Pluto (9), already refined near the Sun
- `earlyNodeTT` with the arguments of `extendedNodeTT`
- `earlyHousesUT` with the arguments of `historicalHousesUT`. UT1 and TT must both be in range.
- `earlyStationsTT` with the arguments of `historicalStationsTT`

For your own bytes, `sizuste/history` has `createEarlyLongitudes`, `createEarlyNodes` and `createEarlyHouses`. The raw longitude reader lacks the refinement near the Sun, which `sizuste/unified` applies. Functions for solar contacts and the solar limb still start in 1800. See [sources and accuracy](PROVENANCE.md#phase-53).
