# Sizuste Ephemeris

[![Verify](https://github.com/sandroguras/sizuste-ephemeris/actions/workflows/verify.yml/badge.svg)](https://github.com/sandroguras/sizuste-ephemeris/actions/workflows/verify.yml)
[![Code license](https://img.shields.io/badge/code-GPL--3.0--only-blue)](LICENSE)

Sizuste means **precision** in Georgian. This is an offline TypeScript ephemeris for **1900–2100**, with [optional data](#phase-53-charts-from-1600) for tropical charts from 1600 through 2198. It computes planetary and stellar positions, minor planets, retrograde stations, eclipses, occultations, conjunctions, Western natal charts and Vedic charts. The runtime needs no Swiss Ephemeris, WebAssembly, API key or external service.

The [paged browser build](#phase-54-chart-results) transferred **1.40 MB** with Brotli. Median cold startup took **26.30 ms** in desktop Chrome and 2,000 full charts took **82.10 ms** after warmup. Across 7,395 held-out positions, median longitude error against JPL Horizons was **0.00242 arcseconds**. [Methods and caveats](#benchmarks) matter, especially for first use on slower devices.

[Sizuste.com](https://sizuste.com) · [Website source](https://github.com/sandroguras/sizuste-website) · [Quick start](#quick-start) · [Browser](#browser) · [API](#api) · [Benchmarks](#benchmarks) · [NatalView](#natalview-integration) · [Reproduction](#reproduce-the-results) · [License](#license)

[How Sizuste differs from Swiss](docs/SWISS.md) · [npm packaging guide](docs/NPM.md) · [Data notices](NOTICE.md)

## Quick start

The npm name is **sizuste**. The GitHub repository stays **sandroguras/sizuste-ephemeris**. Use ESM with Node 24 or Bun 1.4.2. Choose one engine and keep optional packs on the same version.

| Package | Packed size | Use |
| --- | ---: | --- |
| `sizuste` | 18.38 MB | Standard data for charts, planets, stars, events and orbits |
| `sizuste-core` | 1.80 MB | Western and Vedic charts with optional calculations loaded separately |

Registry publication is paused. To use a local build with Bun, run `bun pm pack --ignore-scripts --destination /path/to/output` in the checkout using an existing directory. In your project run `bun add /path/to/output/sizuste-0.54.0.tgz`. Use the import below in an ESM file. For a staged core archive use `sizuste-core` as the import name.

```js
import { buildChart } from 'sizuste';

const chart = buildChart({
  jdUT: 2451545, lat: 37, lon: -33, timeKnown: true,
  settings: { houseSystem: 'placidus', zodiac: 'tropical', node: 'true' }
});
console.log(chart.cusps.length); // 12
```

For a local npm build use `npm run release:dry-run` after installing development dependencies. In a clean consumer project, install the full archive by path with `npm install --offline /path/to/sizuste-0.54.0.tgz`. Import from `sizuste` in that project. The full archive includes the [HYG catalog under CC BY-SA 4.0](data/STARS.md).

### Bun development

Run `bun test ./tests` from the checkout without installing dependencies. After installing the development tools, `bun run verify:bun` also checks generated modules and both TypeScript suites. The repository keeps the npm lockfile for reproducible release builds. See [Bun consumer checks](docs/NPM.md#registry-states-and-bun).

### From source

Use Node.js 24 or newer. The repository includes the generated tables and the chart bundle. You can run the offline tests before installing any development tools.

```sh
git clone https://github.com/sandroguras/sizuste-ephemeris.git
cd sizuste-ephemeris
npm test
```

Save this as `example.mjs` in the repository root and run `node example.mjs`. All examples use synthetic inputs.

```js
import { buildChart, buildVedicChart, positionTT, julianTT, findStations, bodies } from './index.mjs';

const input = { jdUT: 2451545, lat: 37, lon: -33 };
const chart = buildChart({
  ...input,
  timeKnown: true,
  settings: {
    houseSystem: 'placidus',
    zodiac: 'tropical',
    node: 'true',
    advanced: { asteroids: ['ceres', 'pallas', 'juno', 'vesta'], disabled: [], orbs: {} }
  }
});
const vedic = buildVedicChart({ ...input, node: 'true', day: null });
console.log(chart.points.length, chart.cusps.length, vedic.grahas.length); // 21 12 9

const mercury = bodies.indexOf('mercury');
const start = julianTT(input.jdUT);
const state = positionTT(start, mercury, true);
const events = findStations(positionTT, mercury, start, start + 365);
console.log(events.length); // 6
```

## Browser

Keep the module banner, [notices](NOTICE.md), [license](LICENSE) and corresponding source available when distributing a browser build.

For faster cold startup run `npm ci --ignore-scripts` and `npm run build:browser`. Copy **standalone.mjs, natal.json and natal.bin** from `.cache/lab/` together to your served data directory. Plain `npm run build` and `npm run verify` reset that directory to the compact tables. Keep each pair of metadata and binary together.

For the compact option serve [standalone.mjs](data/standalone.mjs), [natal.json](data/natal.json) and [natal.bin](data/natal.bin) from the same directory. Serve the module with a JavaScript MIME type. Enable Brotli or gzip for all three files. Initialize once, then reuse the engine synchronously. Cache the files locally for disconnected use.

```js
const [{ initEphemeris, bodyPosition }, meta, binary] = await Promise.all([
  import('./data/standalone.mjs'), fetch('./data/natal.json'), fetch('./data/natal.bin')
]);
if (!meta.ok || !binary.ok) throw new Error('Could not load ephemeris tables');
initEphemeris(await meta.json(), new Uint8Array(await binary.arrayBuffer()));
const moon = bodyPosition(2451545, 'moon', 'tropical');
```

The module also exports `buildChart`, `buildVedicChart` and `houseData`. Only the table files are fetched. Inputs and calculations stay on the device. The Node entry point loads these tables automatically and loads the larger state and orbit tables on first use.

For dates from 1600-01-01 through 2198-12-31 use `sizuste/unified`. It fetches the extra tables only for charts outside 1900–2100 and leaves this module as it is. See [unified charts](docs/API.md#unified-charts).

## API

Pass **Julian days**. Convert local dates with the correct historical time zone before calling Sizuste. For a UTC JavaScript Date, use `date.getTime() / 86400000 + 2440587.5`. Longitudes are east-positive. Angles are degrees, distances are astronomical units and rates are per day.

| Function | Result |
| --- | --- |
| `bodyPosition(jdUT, name, zodiac)` | Apparent longitude and signed speed |
| `houseData(jdUT, lat, lon, system, zodiac)` | Twelve cusps, Ascendant, MC, Vertex and system used |
| `buildChart(input)` | Points, signs, houses, aspects, applying flags and retrograde status |
| `buildUnifiedChart(input)` | The same chart for 1600-01-01 through 2198-12-31, with caller-supplied ΔT and optional packs outside 1900–2100 |
| `historicalInstant(calendar, year, month, day, secondsUT1)` | UT1, TT and TDB for a Julian or Gregorian date from −1999 to 2018, with estimated ΔT and its uncertainty |
| `houseUncertainty(houses, input)` | How far each cusp can move when the time or ΔT is uncertain |
| `buildVedicChart(input)` | Lagna, grahas, nakshatras, padas, Navamsa, drishti and dasha calculations |
| `julianTT(jdUT)` | Approximate Terrestrial Time for the state and station functions |
| `positionTT(jdTT, id, equatorial = false)` | Geocentric longitude, latitude, range, their rates, retrograde flag and optional right ascension and declination |
| `findStations(positionTT, id, startTT, endTT)` | Direction changes for Mercury through Pluto, each with a TT Julian day and new retrograde flag |
| `heliocentricTT(jdTT, id)` | Sun-centered XYZ position and velocity in the moving ecliptic frame |
| `illumination(sun, body)` | Illuminated fraction from two geocentric states at the same time |

- **IDs** follow the exported `bodies` array from 0 to 9 in the order Sun, Moon, Mercury, Venus, Mars, Jupiter, Saturn, Uranus, Neptune, Pluto. Heliocentric IDs are 2–9 and 14 for Earth.
- **Charts** accept `tropical` or `sidereal-lahiri` and `true` or `mean` nodes. The standard chart has 17 points including Chiron, mean Lilith and Fortune. The four optional asteroids bring it to 21. Use `timeKnown: false` for unknown times. See [chart types](src/lib/astro/types.ts) and [Vedic day handling](src/lib/vedic/chart.ts).
- **Original house systems** include `placidus`, `whole-sign`, `koch`, `equal`, `porphyry`, `regiomontanus` and `campanus`. Placidus and Koch switch to Porphyry at absolute latitudes of 66.5° and above. Exact poles are excluded.
- **Scope** is a bounded ephemeris. The UTC conversion assumes no new leap seconds beyond its table. Historical time conversion and future civil time are approximate. The compact chart uses a Lahiri precession approximation.

## Phase 54 outer planets

[Methods, reproduction and limitations](docs/PROVENANCE.md#phase-54) · [Blind results](benchmarks/blind54.json) · [Dates and seals](benchmarks/protocol54.json) · [Timings](benchmarks/speed54.json)

Phase 54 refits Jupiter and the motion of Uranus around its system center, and evaluates all five outer planets faster. The functions you call do not change. The optional orbital binary shrank from 3,367,011 to 3,298,140 bytes and its metadata from 46,048 to 42,523 bytes.

**Blind test.** The model was frozen before it was scored, once, on 251 new dates across 1900–2100. The dates and JPL values had been sealed earlier. Each cell shows the **median / worst** absolute difference from JPL Horizons. Distances are Earth-relative bounds on frozen ellipses, as in [Phase 49](#phase-49-outer-planet-audit), and not actual encounters.

| Quantity | v0.53.0 | v0.54.0 | Swiss with satellite files |
| --- | ---: | ---: | ---: |
| Jupiter position (m) | 38.3 / 89 | 3.12 / 7.51 | 40,000 / 66,800 |
| Jupiter velocity (mm/s) | 0.103 / 0.257 | 0.039 / 0.209 | 1.22 / 13.2 |
| Jupiter minimum distance (km) | 5.33 / 47.5 | 2.06 / 28 | 58.6 / 912 |
| Jupiter maximum distance (km) | 4.39 / 47.1 | 2.45 / 37.4 | 65.8 / 980 |
| Uranus position (m) | 0.895 / 3.86 | 0.304 / 1.35 | 2,760,000 / 3,740,000 |
| Uranus velocity (mm/s) | 0.0163 / 0.125 | 0.00684 / 0.0367 | 5.92 / 20.7 |
| Uranus minimum distance (km) | 5.93 / 55.1 | 2.18 / 26.8 | 695 / 3,510 |
| Uranus maximum distance (km) | 4.32 / 119 | 1.96 / 21.7 | 434 / 13,900 |

- **Against v0.53.0:** no median, 95th percentile or maximum got worse, for any planet. All 24 for Jupiter and Uranus improved. Mercury, Venus, Earth, Mars, Saturn, Neptune and Pluto keep the same models.
- **Against Swiss Ephemeris:** smaller errors in all 102 statistics, with and without its satellite files.

**Where it is worse.** Better statistics do not mean a better result on every date.

- On **382 of 8,534** single comparisons the error is larger than in v0.53.0. Of these, 294 come from the two refits, such as 23.4 against 0.99 km for one minimum distance of Jupiter. The other 88 are rounding.
- Swiss with satellite files is closer on **31 of 8,534**, all of them distances, for Mars, Jupiter, Saturn and Uranus. Without satellite files it is closer on 5, all for Mars.
- Ten statistics of Mercury to Mars are worse than in v0.49.0, by rounding only.
- Saturn has the largest errors among the planets, 12.9 m and 49.5 km.

**What this shows.** The models were fitted to JPL Horizons, which also supplies the reference. This is agreement with JPL, not observational accuracy. Horizons takes Uranus and Neptune from newer JPL solutions than Swiss does, and that explains much of the Swiss position error. Against the older DE441 solution, the largest Swiss error falls from 3,737 to 1,196 km for Uranus and from 9,253 to 7,043 km for Neptune.

**Speed.** Medians in µs for one warm heliocentric state at changing dates. Swiss is the stock WASM build without satellite files.

| Planet | v0.49.0 | v0.50.0 | v0.53.0 | v0.54.0 | Swiss |
| --- | ---: | ---: | ---: | ---: | ---: |
| Jupiter | 2.95 | 2.82 | 2.80 | 1.36 | 5.72 |
| Saturn | 2.68 | 3.83 | 3.81 | 1.51 | 5.67 |
| Uranus | 4.18 | 5.44 | 5.55 | 2.74 | 5.65 |
| Neptune | 3.08 | 2.82 | 2.83 | 1.83 | 5.42 |
| Pluto | 1.58 | 1.73 | 1.73 | 0.99 | 5.30 |
| Sum from Mercury to Pluto | 16.23 | 17.95 | 18.06 | 9.81 | 45.45 |

- Saturn is now faster than in v0.49.0. It had become slower in Phase 50.
- The **first state** of Jupiter, Saturn or Uranus in a new process is slower than in v0.53.0, by 0.54, 0.37 and 0.22 ms.
- The larger Uranus model takes about 21% longer than the previous one would in the same engine.
- For all planets at one date, Sizuste and Swiss without satellite files are about equally fast. Distance bounds are not measurably faster than in v0.53.0.
- These are measurements from one computer that was also running other programs.

### Phase 54 chart results

[Chrome medians](benchmarks/browser54.json) in ms for Sizuste / Swiss WASM across 30 fresh contexts per profile and engine. Cold includes the first chart. Warm columns cover 2,000 charts. Brotli transfer was 1,401,445 / 2,089,987 bytes.

| Profile | Cold | Full | Standard |
| --- | ---: | ---: | ---: |
| Desktop | 26.30 / 43.50 | 82.10 / 190.45 | 52.35 / 130.90 |
| 4× CPU slowdown | 46.35 / 77.35 | 337.65 / 782.30 | 212.25 / 542.65 |

Charts do not load the orbital tables, so their accuracy is unchanged. The bundle differs from v0.53.0 only in variable names, and its tables are byte-identical. Small timing differences from Phase 53 reflect the test session. These are desktop Chrome runs with simulated throttling, not measurements on phones.

## Phase 53 charts from 1600

[API and example](docs/API.md#phase-53-dates-from-1600) · [Sources and limits](docs/PROVENANCE.md#phase-53) · [Full evidence](benchmarks/history53.md)

[Unified charts](docs/API.md#unified-charts) now start on 1 January 1600 (Gregorian) and have no gap up to the end of 2198. Dates before February 1800 need the optional early53 pack. It holds the Sun, Moon, planets, both lunar nodes and house orientation. **Chiron, Ceres, Pallas, Juno, Vesta and mean Lilith are missing there**, and charts say so. The standard chart and its download are unchanged.

| Compared with JPL Horizons | Values | Median | 95% | Maximum |
| --- | ---: | ---: | ---: | ---: |
| Sun to Pluto on 240 random dates | 2,400 | 0.0018″ | 0.0045″ | 0.069″ |
| Planets near the Sun, outside its disk | 701 | 0.0019″ | 0.0086″ | 0.254″ |

The tables are computed from JPL DE440, the DE441 Moon and JPL satellite files. They were built before the validation dates were requested and not changed afterwards. Rebuilding them with the published scripts gives identical files.

**Joins.** Charts cross every boundary between periods. With the same ΔT on both sides, the largest steps in arcseconds at one chart location were:

| Boundary | Planets, Sun and Moon | True node | Ascendant, MC and Vertex |
| --- | ---: | ---: | ---: |
| 1 February 1800 | 0.0004 | under 0.0001 | 0.002 |
| Start of 1900 | 0.023 | 0.034 | 0.41 |
| Start of 2101 | 0.020 | 0.117 | 0.30 |

UT and TT may now fall up to 60 seconds apart across a boundary. The outer limits, the start of 1600 and the end of 2198, have no neighbor, so UT and TT must both lie inside them.

| Optional download for 1600 to January 1800 | Files | Raw bytes | Brotli bytes |
| --- | ---: | ---: | ---: |
| Chart without a birth time | 3 | 4,191,064 | 4,059,699 |
| Chart with houses | 4 | 4,775,860 | 4,578,615 |

These files load only for dates in that period. `sizuste/unified` with its imports is now 80,354 bytes, or 26,987 with Brotli.

**Limits**

- **Agreement, not observational accuracy.** Horizons and these tables share JPL data. There is no Swiss comparison, because the WASM build has no files for these dates.
- **Planet centers.** JPL has no centers for Neptune and Pluto before 1800, or for Jupiter and Uranus in the first days of 1600, so we extrapolated them. For 642 of the 2,400 values Horizons has only the system barycenter, and we added our own shift to it. These values do not test that shift.
- **Behind the Sun's disk** the tables differ from Horizons by up to 1.08″, because Horizons leaves out light bending there.
- **Time.** You must supply ΔT, and it limits these charts more than the tables do. It is uncertain by about 40 s in 1600, which moves the Moon by about 22″. At the start of 1900 the Phase 52 estimate differs from the built-in clock by 0.81 s, which moves the Moon by about 0.5″.
- **Tropical only**, without Vedic charts. Solar contact functions still start in 1800.

### Phase 53 chart results

[Chrome medians](benchmarks/browser53.json) in ms for Sizuste / Swiss WASM across 30 fresh contexts per profile and engine. Cold includes the first chart. Warm columns cover 2,000 charts from 1900–2100 through the standard engine. Brotli transfer was 1,401,472 / 2,089,987 bytes.

| Profile | Cold | Full | Standard |
| --- | ---: | ---: | ---: |
| Desktop | 29.40 / 46.05 | 82.05 / 187.15 | 51.50 / 128.45 |
| 4× CPU slowdown | 47.00 / 78.15 | 336.75 / 787.10 | 214.45 / 544.10 |

The Sizuste bundle and its tables are byte-identical to v0.52.0. Desktop cold startup was 2.65 ms slower than in the Phase 52 run and the other medians slightly faster, which reflects the test session. Charts before 1900 and the first load of their tables were not timed. These are desktop Chrome runs with simulated throttling, not measurements on phones.

## Phase 52 calendars and historical time

[API and examples](docs/API.md#phase-52-calendars-and-historical-time) · [Sources, checks and limits](docs/PROVENANCE.md#phase-52)

Phase 52 converts Julian and Gregorian dates, including BCE, and estimates ΔT (TT minus UT1) from −1999 to 2018. It also measures how far houses move when the time is uncertain. Browsers use `sizuste/chronology`. The standard chart and its download are unchanged.

```js
import { astronomicalYear, historicalInstant } from 'sizuste';
const noon = historicalInstant('julian', astronomicalYear(585, 'BCE'), 5, 28, 43200);
console.log(noon.jdUT1, Math.round(noon.deltaTSeconds), Math.round(noon.uncertaintySeconds)); // 1507900 18467 462
```

Houses follow the rotation of the Earth. For a time read from the Sun or a local clock, ΔT hardly affects them and the clock error dominates. For a computed time, such as an eclipse peak, the ΔT uncertainty turns them as follows.

| Year | ΔT (s) | Uncertainty (s) | Rotation | Ascendant at 40° |
| ---: | ---: | ---: | ---: | ---: |
| −500 | 17203 | 431 | 1.80° | 3.10° |
| 0 | 10583 | 265 | 1.11° | 1.91° |
| 1000 | 1574 | 200 | 0.84° | 1.44° |
| 1500 | 198 | 111 | 0.46° | 0.80° |
| 1800 | 14 | 6 | 0.025° | 0.043° |
| 1900 | −3 | 2.5 | 0.010° | 0.018° |

The Ascendant column is the largest movement to one side over 96 times in one day. After about 240 CE the uncertainty is mostly our own envelope around the differences between analyses, marked `uncertaintyKind: 'model-spread'`. It is not a published error or a strict limit.

Calendar dates agree with ERFA, the JPL calendar service and Swiss Ephemeris on every date tested. ΔT uses NASA's 2006 polynomials to 2004 and observed values from 2005 to 2018. The observed values agree with the IERS file. For two of nine old eclipse records the model is below the published limits. It misses 1514 by 93 s, which is 4.7 times NASA's error, and 1567 by 1 to 7 s, which is well within that error. Most of the others set only wide limits, so they are weak evidence for the model, and the Babylonian record is not verified. House ranges agree with two separate calculations. [Phase 53](#phase-53-charts-from-1600) extends Sizuste's own houses back to 1600.

### Phase 52 chart results

[Chrome medians](benchmarks/browser52.json) in ms for Sizuste / Swiss WASM across 30 fresh contexts per profile and engine. Cold includes the first chart. Warm columns cover 2,000 charts from 1900–2100 through the standard engine. Brotli transfer was 1,401,472 / 2,089,987 bytes.

| Profile | Cold | Full | Standard |
| --- | ---: | ---: | ---: |
| Desktop | 26.75 / 45.10 | 82.75 / 190.90 | 52.45 / 132.00 |
| 4× CPU slowdown | 49.70 / 82.70 | 341.50 / 797.50 | 217.15 / 549.60 |

The Sizuste bundle did not change, so the small differences from Phase 51 are not a speedup. Phase 52 adds no new comparison of chart positions. The calendar, ΔT and house uncertainty functions were not timed. These are desktop Chrome runs with simulated throttling, not measurements on phones.

## Phase 51 unified charts

[API, limits and browser example](docs/API.md#unified-charts) · [Node and portable tests](tests/unified51.test.mjs) · [Chrome loading test](scripts/browser51.mts)

One call now builds charts from 1800-02-01 through 2198-12-31. Use `buildUnifiedChart` in Node, or `createUnifiedChart` from `sizuste/unified` in browsers. Dates from 1900 to 2100 give the same chart as `buildChart`. Other dates use the optional tables of their own period, loaded when a chart first needs them.

| Browser download | Files | Raw bytes | Brotli bytes |
| --- | ---: | ---: | ---: |
| Standard chart in the paged build, as in Phase 50 | 3 | 2,608,586 | 1,401,472 |
| `sizuste/unified` with its imports, only if used | 17 | 72,605 | 24,486 |
| Tables for 1800–1899, on first use | 6 | 3,309,292 | 3,236,897 |
| Tables for 2101–2198, on first use | 6 | 3,242,172 | 3,084,368 |

The standard bundle and its tables are byte-identical to v0.50.0. Both extended periods share `windows30.bin`, so it loads once. Charts without a birth time skip the house table. The Chrome test checks each request: standard charts fetch no optional table, and extended charts do not load the standard engine.

**Accuracy.** This phase adds no data and fits nothing. Outside 1900–2100, longitudes and houses equal those of the existing functions, so the earlier results still apply for [1800–1899](#phase-28-historical-longitudes), [2101–2198](#phase-29-stations-and-extended-dates), and [minor planets and velocities](#phase-30-extended-charts). There was no new comparison with JPL or Swiss.

**Period boundaries.** The two models meet with small steps. For one chart location with ΔT matched on both sides, the largest longitude steps in arcseconds were:

| Boundary | Planets, Sun and Moon | Minor planets | True node | Angles and Fortune |
| --- | ---: | ---: | ---: | ---: |
| Start of 1900 | 0.023 | 0.006 | 0.034 | 0.262 |
| Start of 2101 | 0.020 | 0.028 | 0.117 | 0.213 |

These are differences between our own models, not errors against a reference. With a different ΔT the step is larger.

**Limits outside 1900–2100.** You must supply ΔT, and its uncertainty can exceed every numerical error above. For 1800–1899, [Phase 52](#phase-52-calendars-and-historical-time) gives an estimate. Charts are tropical only, without mean Lilith or Vedic charts. UT1 and TT had to fall in the same period, which [Phase 53](#phase-53-charts-from-1600) relaxed. Optional first-load time was not benchmarked.

### Phase 51 chart results

[Chrome medians](benchmarks/browser51.json) in ms for Sizuste / Swiss WASM across 30 fresh contexts per profile and engine. Cold includes the first chart. Warm columns cover 2,000 charts from 1900–2100 through the standard engine. Brotli transfer was 1,401,472 / 2,089,987 bytes.

| Profile | Cold | Full | Standard |
| --- | ---: | ---: | ---: |
| Desktop | 26.95 / 45.35 | 83.60 / 193.05 | 53.25 / 133.40 |
| 4× CPU slowdown | 50.25 / 86.75 | 349.85 / 815.25 | 222.80 / 572.40 |

Both engines ran 3–13% slower than in the Phase 50 run. The Sizuste bundle did not change, so this reflects the test session. These are desktop Chrome runs with simulated throttling, not measurements on phones.

## Phase 50 outer planets

[Interactive accuracy report](https://sizuste.com/accuracy.html) · [Full results](benchmarks/audit50.json) · [v0.49.0 baseline](benchmarks/baseline50.json) · [Reference data](tests/fixtures/orbits50.json)

Phase 50 refits the orbital tracks of Saturn, Uranus, Neptune and Pluto, along with the motion of Saturn, Uranus and Pluto around their system centers. Saturn and Pluto now join Neptune in storing their difference from the Uranus track. The Saturn center grew from 72 to 109 terms and the Uranus center from 103 to 143. Even so, the optional orbital binary shrank from 3,531,438 to 3,367,011 bytes and its metadata from 46,672 to 46,048 bytes.

We compared v0.49.0 with this version on 96 new dates across 1900–2100, one per equal time interval. Each cell shows the **median / worst** absolute difference from JPL Horizons, measured as in [Phase 49](#phase-49-outer-planet-audit). The distance rows compare Earth-relative bounds on frozen ellipses and do not describe actual encounters.

| Quantity | v0.49.0 | Phase 50 |
| --- | ---: | ---: |
| Saturn position (m) | 205.77 / 305.08 | 5.49 / 12.63 |
| Saturn velocity (mm/s) | 0.120 / 0.411 | 0.0427 / 0.122 |
| Saturn minimum distance (km) | 9.54 / 123.98 | 4.23 / 42.29 |
| Saturn maximum distance (km) | 13.64 / 90.32 | 4.26 / 42.48 |
| Uranus position (m) | 1.50 / 3.51 | 0.85 / 2.35 |
| Uranus velocity (mm/s) | 0.0284 / 0.230 | 0.0177 / 0.117 |
| Uranus minimum distance (km) | 10.14 / 161.08 | 4.58 / 86.35 |
| Uranus maximum distance (km) | 13.79 / 92.85 | 5.85 / 64.32 |
| Neptune position (m) | 0.126 / 0.921 | 0.081 / 0.275 |
| Neptune velocity (mm/s) | 0.00196 / 0.0107 | 0.00131 / 0.00686 |
| Neptune minimum distance (km) | 1.06 / 18.03 | 0.62 / 4.50 |
| Neptune maximum distance (km) | 1.26 / 12.63 | 0.76 / 8.37 |
| Pluto position (m) | 9.07 / 41.60 | 0.157 / 0.341 |
| Pluto velocity (mm/s) | 0.0485 / 0.171 | 0.00152 / 0.00458 |
| Pluto minimum distance (km) | 37.44 / 294.93 | 1.20 / 8.22 |
| Pluto maximum distance (km) | 105.41 / 966.20 | 2.40 / 12.95 |

**Regressions.** Three of the 60 audited statistics got worse. All three are rounding-level changes for Jupiter, whose data did not change. The largest is under 1 mm. The 0.50.0 release candidate also made the worst Uranus position error 12% larger, at 3.92 m. Its new track was more accurate, which exposed errors in the older Uranus center that the previous track had partly hidden. This release refits that center as well. Jupiter now has the largest position errors of the outer planets, at 39.84 m median and 77.27 m worst. Uranus has the largest distance errors, up to 86.35 km.

**Phase 49 dates.** Neptune missed the 30 km target there. Its worst maximum-distance error fell from **33.61 to 11.44 km**, with the median down from 1.00 to 0.88 km. The worst minimum-distance error fell from 10.14 to 4.31 km. Every Uranus statistic improved on these dates too. Its worst position error fell from 4.09 to 2.32 m, its worst minimum-distance error from 101.92 to 29.00 km and its worst maximum-distance error from 133.37 to 30.68 km.

**This was not a blind test.** The new dates were never used as fitting data. However, prototypes were compared on them during development. The final Saturn model was preferred over a 72-term version whose worst position error was 37.30 m on these dates. Two sizes of the Uranus model were also scored on them. The Phase 49 outliers were also known in advance. The model and reference both come from JPL Horizons, and the sampled maxima are not guarantees. [Methods, reproduction and limitations](docs/PROVENANCE.md#phase-50).

[Comparison with Swiss satellite files](benchmarks/centers50.json) across all 6,912 directed vectors on these dates, including inner planets. Median differences from Horizons were 0.00103 vs 429.57 km and 0.0334 vs 1.673 mm/s. With the same solver, the median Earth-relative maximum-distance difference was 0.79 vs 89.41 km. Sizuste was fitted to Horizons, which also supplies the reference, and the center corrections available to each engine differ. This measures agreement with Horizons, not general accuracy.

**Speed.** The larger centers make single Saturn and Uranus calls slower. In the release candidate, one warm `planetCenteredTT` call took 3.56 µs for Saturn, up 44% from 2.47 µs in v0.49.0, and 1.60 µs for Pluto, up 10% from 1.46 µs. Neptune calls were 12% faster, and Jupiter and Uranus 4% faster. The Uranus refit then made its heliocentric calls 40% slower than in the candidate, from 3.63 to 5.07 µs, and left the other planets unchanged. We estimate that Uranus calls are about a third slower than in v0.49.0, and that one call for each of the eight planets takes about 8% longer in total. A 103-term refit avoided most of that cost but left a worst Uranus position error of 3.97 m, so we chose accuracy. These are measurements from one computer.

[Warm Node batches](benchmarks/orbits50.json) in ms for Sizuste / stock Swiss WASM. Grouped vectors took **3.31 / 3.97**, changing epochs **24.47 / 40.97**, Earth-relative bounds **33.24 / 728.48** and solar bounds **1.74 / 1.78**. Compared with the Phase 49 run, Sizuste was slightly slower for changing epochs and solar bounds and faster for the other two, while Swiss was faster in all four. These separate runs do not show a speedup from this phase. They exclude loading and decoding the optional tables.

### Phase 50 chart results

[Chrome medians](benchmarks/browser50.json) in ms for Sizuste / Swiss WASM across 30 fresh contexts per profile and engine. Cold includes the first chart. Warm columns cover 2,000 charts. Brotli transfer was 1,401,472 / 2,089,987 bytes.

| Profile | Cold | Full | Standard |
| --- | ---: | ---: | ---: |
| Desktop | 25.10 / 40.25 | 79.50 / 181.80 | 49.45 / 124.75 |
| 4× CPU slowdown | 47.25 / 77.00 | 338.75 / 780.00 | 213.70 / 539.95 |

These timings come from the release candidate, whose chart bundle is byte-identical. Charts do not load the orbital tables, so Phase 50 does not change their accuracy. Swiss timings moved by a similar amount since Phase 49, so the small differences are not evidence of a faster chart engine. These are desktop Chrome runs with simulated throttling, not measurements on phones.

## Phase 49 outer planet audit

[Interactive report](https://sizuste.com/accuracy.html) · [Full results and worst dates](benchmarks/audit49.json) · [Reference data](tests/fixtures/orbits49.json)

We tested the unchanged v0.48.0 engine on 96 new dates across 1900–2100, one per equal time interval. Each cell shows **median / worst** absolute difference from JPL Horizons. Position and velocity are geometric heliocentric vector differences. The two distance columns compare Earth-relative bounds on frozen ellipses, with the bodies free to move independently. They do not describe actual encounters.

| Body | Position (m) | Velocity (mm/s) | Minimum distance (km) | Maximum distance (km) |
| --- | ---: | ---: | ---: | ---: |
| Jupiter | 41.81 / 83.44 | 0.0873 / 0.262 | 4.06 / 56.23 | 4.56 / 37.25 |
| Saturn | 203.18 / 298.04 | 0.109 / 0.376 | 9.20 / 75.30 | 13.61 / 129.23 |
| Uranus | 1.60 / 4.09 | 0.0310 / 0.185 | 8.50 / 101.92 | 10.81 / 133.37 |
| Neptune | 0.114 / 0.861 | 0.00199 / 0.0111 | 0.84 / 10.14 | 1.00 / 33.61 |
| Pluto | 9.62 / 40.70 | 0.0491 / 0.153 | 35.14 / 345.34 | 76.29 / 808.70 |

Saturn had the largest position discrepancy. Pluto had the largest distance discrepancies. Neptune's maximum-distance discrepancy reached 33.61 km here, exceeding the previous 30 km test target. No coefficients were adjusted. The model and reference share JPL inputs, and the sampled maxima are not guarantees. [Methods and limitations](docs/PROVENANCE.md#phase-49).

[Comparison with Swiss satellite files](benchmarks/centers49.json) across all 6,912 directed vectors on these dates, including inner planets. Median errors were 0.00952 vs 429.15 km and 0.0501 vs 1.697 mm/s. With the same solver, median Earth-relative maximum-distance error was 1.30 vs 82.05 km. The center corrections available to each engine affect these results.

[Warm Node batches](benchmarks/orbits49.json) in ms for Sizuste / stock Swiss WASM. Grouped vectors took **3.34 / 4.24**, changing epochs **23.86 / 41.58**, Earth-relative bounds **34.25 / 743.87** and solar bounds **1.69 / 1.79**. These batches cover 96 dates compared with 40 in Phase 48.

### Phase 49 chart results

[Chrome medians](benchmarks/browser49.json) in ms for Sizuste / Swiss WASM across 30 fresh contexts per profile and engine. Cold includes the first chart. Warm columns cover 2,000 charts. Brotli transfer was 1,401,442 / 2,089,987 bytes.

| Profile | Cold | Full | Standard |
| --- | ---: | ---: | ---: |
| Desktop | 25.85 / 40.40 | 81.10 / 187.45 | 51.35 / 128.65 |
| 4× CPU slowdown | 47.10 / 80.60 | 345.85 / 818.40 | 220.10 / 567.55 |

## Phase 48 Neptune

Neptune now uses six sets of two-day position and velocity corrections. The orbital binary stayed the same and the optional metadata shrank from 47,083 to 46,672 bytes.

[Errors against JPL Horizons](benchmarks/neptune48.json) across 382 dates, including 64 new ones. The last two rows measure the minimum and maximum possible Earth–Neptune distances on frozen ellipses. Each body moves independently around its ellipse. The results do not give dates of closest approach.

| Neptune quantity | v0.47 median | Phase 48 median | v0.47 worst | Phase 48 worst |
| --- | ---: | ---: | ---: | ---: |
| Heliocentric position | 1.080 m | 0.109 m | 7.44 m | 1.09 m |
| Heliocentric velocity | 0.0337 mm/s | 0.00160 mm/s | 0.340 mm/s | 0.00874 mm/s |
| Minimum distance from Earth | 20.04 km | 0.82 km | 668.66 km | 21.19 km |
| Maximum distance from Earth | 28.66 km | 0.99 km | 814.83 km | 20.71 km |

Three stress and follow-up sets are reported separately. On the 24 dates where Phase 47 regressed, median maximum-distance error fell from 95.44 to 2.45 km. On 24 new dates near two-day boundaries the worst maximum-distance error fell from 614.65 to 18.00 km. Another 32 dates exposed a 32.05 km minimum-distance error in an early candidate. The revised fit reduced it to 27.23 km. These samples informed development. They do not establish an error ceiling between tested dates.

[Swiss comparison with satellite files](benchmarks/centers48.json) on the 40 new regular dates across all supported planets. Median errors over 2,880 directed vectors were 0.00844 vs 415.38 km in position and 0.0509 vs 1.609 mm/s in velocity. With the same distance solver the median Earth-relative maximum error was 1.53 vs 78.73 km. Results depend on center corrections. JPL supplied both fit and comparison data. [Methods and reproduction](docs/PROVENANCE.md#phase-48).

[Warm Node batches](benchmarks/orbits48.json) in ms for Sizuste / stock Swiss WASM. Grouped vectors took **1.11 / 1.80**, changing epochs **9.02 / 17.73**, Earth-relative bounds **14.25 / 300.42** and solar bounds **0.65 / 0.86**.

### Phase 48 chart results

[Chrome medians](benchmarks/browser48.json) in ms for Sizuste / Swiss WASM. Each profile used 30 fresh contexts per engine. Cold includes the first chart. Warm columns cover 2,000 charts. Brotli transfer was unchanged at 1,401,442 / 2,089,987 bytes.

| Profile | Cold | Full | Standard |
| --- | ---: | ---: | ---: |
| Desktop | 26.00 / 42.05 | 80.00 / 185.70 | 50.10 / 126.40 |
| 4× CPU slowdown | 48.35 / 81.40 | 344.05 / 806.50 | 221.30 / 557.95 |

## Phase 47 Neptune and Uranus

Neptune now uses two-hour JPL samples. For Uranus, we found that the largest velocity errors clustered near four-day boundaries. A polynomial correction now resolves that motion. The optional orbital metadata shrank from 50,413 to 47,083 bytes. The binary tracks are unchanged.

[Median errors against JPL Horizons](benchmarks/outer47.json) across 318 dates, including 64 new dates. Positions and velocities are heliocentric. Distances describe two frozen ellipses with independent phases, so these bounds do not predict encounter dates.

| Quantity | v0.46 | Phase 47 |
| --- | ---: | ---: |
| Neptune position | 2.97 m | 1.07 m |
| Neptune velocity | 0.187 mm/s | 0.0336 mm/s |
| Neptune minimum distance from Earth | 115.24 km | 22.17 km |
| Neptune maximum distance from Earth | 153.39 km | 28.16 km |
| Uranus position | 1.60 m | 1.58 m |
| Uranus velocity | 0.0362 mm/s | 0.0322 mm/s |
| Uranus minimum distance from Earth | 11.48 km | 8.08 km |
| Uranus maximum distance from Earth | 10.72 km | 7.97 km |

The worst Uranus minimum and maximum errors fell from **527 to 106 km** and **530 to 98 km**. Neptune's worst maximum error fell from 2,437 to 815 km. Peak position errors increased slightly, from 4.97 to 5.04 m for Uranus and 6.64 to 7.44 m for Neptune.

A separate stress test sampled 24 dates near six four-day boundaries. The worst Uranus maximum-distance error fell from 771 to 90 km. Neptune's median maximum-distance error on this subset rose from 68 to 95 km, although its worst error fell from 1,080 to 319 km. [Method and limitations](docs/PROVENANCE.md#phase-47).

[Matched comparison using Swiss satellite files](benchmarks/centers47.json) across 2,880 directed vectors on 40 new dates. Median position error was 0.00961 vs 425.55 km and median velocity error was 0.0553 vs 1.719 mm/s. With a common solver the median Earth-relative maximum error was 3.80 vs 70.18 km. The fit and reference share JPL inputs. These comparisons depend on the available center corrections.

[Warm Node batches](benchmarks/orbits47.json) in ms for Sizuste / stock Swiss WASM. Grouped vectors took **1.32 / 2.07**, changing epochs **11.74 / 20.02**, Earth-relative bounds **15.36 / 318.68** and solar bounds **0.84 / 0.96**. These batches took longer than in Phase 46 on different epochs.

### Phase 47 chart results

[Chrome medians](benchmarks/browser47.json) in ms for Sizuste / Swiss WASM. Each profile used 30 fresh contexts per engine. Cold includes the first chart. Warm columns cover 2,000 charts. Brotli transfer stayed at 1,401,442 / 2,089,987 bytes.

| Profile | Cold | Full | Standard |
| --- | ---: | ---: | ---: |
| Desktop | 26.00 / 41.50 | 80.65 / 186.40 | 50.75 / 126.70 |
| 4× CPU slowdown | 49.80 / 83.90 | 351.00 / 837.75 | 225.00 / 575.05 |

## Phase 46 Uranus

The old sample grids missed short-period motion of Uranus around its system barycenter. The new model samples that motion every two hours during the build. At runtime it evaluates 146 terms. The orbital binary is unchanged and its JSON metadata shrank by 71 bytes.

[Median absolute errors](benchmarks/uranus46.json) across 254 JPL Horizons epochs in seven sets, including 64 new dates. Both versions use the same system track and mass convention.

| Quantity | v0.45 | Phase 46 |
| --- | ---: | ---: |
| Heliocentric position | 11.75 m | 1.60 m |
| Heliocentric velocity | 0.371 mm/s | 0.0347 mm/s |
| Minimum distance from Earth | 108.16 km | 11.05 km |
| Maximum distance from Earth | 91.99 km | 10.16 km |

On the 24 dates where Phase 45 regressed, median maximum-distance error fell from 107.57 to 8.93 km. On the new 24-date validation set it fell from 61.78 to 8.68 km. The worst pooled error still reached 530 km. These bounds vary the phases on two frozen ellipses independently. They do not predict an encounter date.

[Swiss comparison with satellite files](benchmarks/centers46.json) on the other 40 new dates, covering all supported planets. Across 2,880 directed vectors, median errors were 0.00816 vs 416.50 km for position and 0.0851 vs 1.731 mm/s for velocity. With a common solver, median Earth-relative maximum-distance error was 3.74 vs 64.49 km. Both the fit and reference use JPL data. [Reproduction and limitations](docs/PROVENANCE.md#phase-46).

[Warm Node batches](benchmarks/orbits46.json) in ms for Sizuste / stock Swiss WASM. Grouped vectors took **1.15 / 1.97**, changing epochs **9.98 / 18.48**, Earth-relative bounds **14.13 / 303.65** and solar bounds **0.75 / 0.86**. Extra terms increase work on Uranus calls. The regular chart bundle does not load them.

### Phase 46 chart results

[Chrome medians](benchmarks/browser46.json) in ms for Sizuste / Swiss WASM. Each profile used 30 fresh contexts per engine. Cold includes the first chart. Warm columns cover 2,000 charts. Brotli transfer was 1,401,442 / 2,089,987 bytes.

| Profile | Cold | Full | Standard |
| --- | ---: | ---: | ---: |
| Desktop | 25.90 / 41.35 | 82.65 / 191.00 | 52.70 / 131.65 |
| 4× CPU slowdown | 49.95 / 84.85 | 355.55 / 840.60 | 227.90 / 572.90 |

## Phase 45 Uranus and Neptune

Uranus and Neptune now share part of their orbital data. Two sample grids help resolve fast motion of each planet around its system center. Together the orbital binary and metadata are 792 bytes smaller. The [standalone almanac](website/) uses the Comet logo and an interactive longitude dial.

[Median errors on 24 additional epochs](benchmarks/outer45.json) against JPL Horizons. Distance bounds use independently varying phases on two frozen ellipses. They are sensitive to small velocity errors.

| Quantity | v0.44 | Phase 45 |
| --- | ---: | ---: |
| Uranus position relative to Sun | 265 m | 11 m |
| Neptune position relative to Sun | 232 m | 3.1 m |
| Uranus velocity | 0.287 mm/s | 0.346 mm/s |
| Neptune velocity | 0.378 mm/s | 0.134 mm/s |
| Uranus maximum distance from Earth | 51.2 km | 107.6 km |
| Neptune maximum distance from Earth | 336.5 km | 142.2 km |

Across all eight planets the median maximum-distance error rose from 3.52 to 3.83 km on these dates. The worst error fell from 1,474 to 871 km. On the original 54 dates the median improved from 7.39 to 5.80 km. Uranus velocity remains a priority.

[Compared with Swiss using optional satellite files](benchmarks/centers45.json) on the 40 development dates, median relative position error over 2,880 directed vectors was 0.0154 vs 428.25 km. Median velocity error was 0.113 vs 1.668 mm/s. With the same masses and distance solver, the median Earth-relative maximum error was 4.84 vs 52.79 km. Both engines use JPL inputs. These comparisons measure agreement with Horizons and depend on the center model. [Methods and limitations](docs/PROVENANCE.md#phase-45).

[Warm Node batches](benchmarks/orbits45.json) in ms for Sizuste / stock Swiss WASM. The vectors took **1.15 / 1.94** grouped by epoch and **8.51 / 17.92** changing epochs. The 320 Earth-relative bounds took **14.09 / 305.38** and 360 solar bounds took **0.59 / 0.84**.

### Phase 45 chart results

[Chrome medians](benchmarks/browser45.json) in ms for Sizuste / Swiss WASM across 30 fresh contexts per engine per profile. Cold includes the first chart. Warm columns cover 2,000 charts.

| Profile | Cold | Full | Standard |
| --- | ---: | ---: | ---: |
| Desktop | 26.10 / 42.05 | 83.05 / 193.40 | 52.85 / 132.95 |
| 4× CPU slowdown | 49.85 / 85.10 | 353.85 / 836.50 | 227.20 / 583.10 |

Standard chart transfer was 1,401,442 / 2,089,987 Brotli bytes. Neither the full orbital tables nor website assets are in that chart download.

## Phase 44 Jupiter, Pluto and orbital distances

The new fit uses the original training data and the same number of terms. Jupiter now reserves four slow harmonics for long-term displacement. Pluto keeps its frequencies and fits the position and velocity coefficients together. The orbit metadata file shrank by 639 bytes. The public API and chart tables are unchanged.

[Median absolute differences from JPL Horizons](benchmarks/jupiter44.json), km. The first 48 new dates revealed a large Pluto error. We then tested 24 more dates after both fits were frozen.

| Measure | 48 dates, v0.43 | 48 dates, Phase 44 | 24 additional dates, v0.43 | 24 additional dates, Phase 44 |
| --- | ---: | ---: | ---: | ---: |
| Jupiter relative to Sun | 0.678 | 0.043 | 0.712 | 0.034 |
| Pluto relative to Sun | 0.019 | 0.010 | 0.019 | 0.009 |
| All directed planet pairs | 0.187 | 0.155 | 0.202 | 0.158 |
| Earth-relative maximum distance | 6.03 | 4.51 | 10.10 | 6.49 |

On the original 54 dates, the median Earth-relative maximum distance error fell from 7.81 to 7.39 km, below Phase 42's 7.48 km. The median combines eight planets. The error for Saturn itself is unchanged. A small velocity error can strongly affect the extrema of an osculating ellipse. The worst Earth-relative maximum error on the 48 dates was 3,391 km for Neptune.

[Matched comparison with Swiss satellite files](benchmarks/centers44.json) on the 48 dates. Using the same geometric frame and subtraction, median error over 3,456 vectors was 0.155 km for Sizuste and 416.40 km for Swiss. Median velocity error was 0.131 vs 1.625 mm/s. With the same mass convention and solver the median Earth-relative maximum error was 4.51 vs 80.80 km. Different underlying center models influence these comparisons. Both use JPL inputs. [Reproduction and scope](docs/PROVENANCE.md#phase-44).

[Warm batch times](benchmarks/orbits44.json) in ms for Sizuste / stock Swiss WASM. The 3,456 vectors took **1.36 / 2.08** grouped by epoch and **13.77 / 20.98** changing epochs. Earth-relative bounds took **16.94 / 361.30** for 384 calls. Swiss was slightly faster on 432 solar bounds at **1.002 / 0.982**.

### Phase 44 chart results

[Chrome medians](benchmarks/browser44.json) in ms for Sizuste / Swiss WASM, 30 fresh contexts per engine per profile. Cold includes the first chart. Warm columns cover 2,000 charts.

| Profile | Cold | Full | Standard |
| --- | ---: | ---: | ---: |
| Desktop | 26.25 / 41.55 | 83.20 / 192.25 | 52.95 / 132.45 |
| 4× CPU slowdown | 50.05 / 85.35 | 354.30 / 836.70 | 225.55 / 572.50 |

Standard chart transfer remains 1,401,467 / 2,089,987 Brotli bytes. The orbital tables are separate from this download.

## Phase 43 planetary centers

Saturn's center drifted most near the date limits. Four of the 72 existing frequency slots now model slow displacement, and all amplitudes are fitted together to the original daily positions and velocities. The orbital metadata shrank by 719 bytes. The public API and standard chart data are unchanged.

Median geometric position errors against JPL Horizons, in km. The Swiss column uses heliocentric states with five optional satellite files, the same J2000 frame and the same vector subtraction. The first two rows isolate Saturn relative to the Sun. The last two include all 72 directed planet pairs at each epoch.

| Sample | States | Phase 42 | Phase 43 | Swiss with satellites |
| --- | ---: | ---: | ---: | ---: |
| Saturn near the date limits | 24 | 10.496 | 0.275 | 5.968 |
| Saturn on fresh dates | 32 | 5.382 | 0.195 | 5.352 |
| Original dates | 3,888 | 0.330 | 0.192 | 424.815 |
| Fresh dates | 2,304 | 0.350 | 0.192 | 416.4 |

Across all 7,920 vectors the median, p95 and maximum were 0.210, 1.273 and 1.549 km. Median velocity error was 0.240 mm/s versus 1.988 mm/s. These are differences from a shared JPL reference. Results vary by planet and different center definitions affect comparisons. See [stock Swiss](benchmarks/centers43.json), [Swiss with satellites](benchmarks/satellites43.json) and [reproduction](docs/PROVENANCE.md#phase-43).

[Phase 42 workload repeated](benchmarks/orbits43.json), median warm batch times in ms for Sizuste / stock Swiss WASM. The 3,888 vectors took **1.71 / 2.30** grouped by epoch and **16.21 / 23.68** changing epochs. Earth-relative bounds took **18.99 / 412.54** and solar bounds remained close at **1.105 / 1.104**. On the same JPL sample the median Earth-relative maximum distance error rose from 7.48 to 7.81 km. Median all-pair maximum distance error improved from 56.59 to 53.04 km.

### Phase 43 chart results

[Chrome medians](benchmarks/browser43.json) in ms for Sizuste / Swiss WASM across 30 fresh contexts per engine per profile. Cold includes the first chart. Warm columns cover 2,000 charts.

| Profile | Cold | Full | Standard |
| --- | ---: | ---: | ---: |
| Desktop | 26.00 / 43.75 | 79.95 / 184.05 | 49.85 / 125.75 |
| 4× CPU slowdown | 46.80 / 78.50 | 333.75 / 777.45 | 211.95 / 534.85 |

Standard chart transfer remains 1,401,467 / 2,089,987 Brotli bytes. The orbital table is separate from this download.

## Phase 42 planet-centered states and orbital distances

The [two new APIs](docs/API.md#planet-centered-states-and-orbital-distances) cover the Sun, Mercury through Pluto and Earth over 1900–2100. Positions are simultaneous geometric vectors in the fixed J2000 ecliptic. Orbital bounds describe independent phases on two frozen osculating ellipses. Actual encounters depend on timing.

[Median absolute errors](benchmarks/orbits42.json) against JPL Horizons at 54 off-grid epochs from 1900 through 2097. Vector errors are Euclidean norms. The [last column](benchmarks/centers42.json) uses Swiss heliocentric states with five optional satellite files and applies the same subtraction, masses and distance solver as Sizuste.

| Quantity | Samples | Sizuste | Stock Swiss WASM | Swiss states with satellite files |
| --- | ---: | ---: | ---: | ---: |
| Planet-centered position, km | 3,888 | 0.330 | 514.25 | 424.81 |
| Relative velocity, m/s | 3,888 | 0.000207 | 1.096 | 0.001625 |
| Perihelion and aphelion, km | 972 | 2.70 | 42,607 | 30.56 |
| Earth-relative minimum, km | 432 | 5.89 | 150,474 | 61.68 |
| Earth-relative maximum, km | 432 | 7.48 | 134,691 | 81.79 |
| All orbit pairs, minimum, km | 1,944 | 40.15 | — | 358.73 |
| All orbit pairs, maximum, km | 1,944 | 56.59 | — | 380.90 |

The stock functions use different center and mass conventions. In particular, barycenter and planet velocities can yield very different osculating ellipses. The last column controls for these choices and is a derived comparison, not a Swiss API timing. Both engines share JPL inputs. Errors vary widely by body. Sizuste's worst position error was 10.55 km and its largest pairwise bound error was 3,791 km. With the JPL state vectors supplied directly, the independent reference and the solver agreed within 1.8 cm on this sample. See [reproduction and limits](docs/PROVENANCE.md#phase-42).

Warm Node batch medians in ms for Sizuste / stock Swiss WASM, alternating order over eight measured runs after two warmups. The 3,888 states took **1.94 / 2.39** grouped by epoch and **17.40 / 23.40** changing epochs on every call. The 432 Earth-relative bounds took **19.57 / 408.88**. Solar bounds were essentially tied at **1.098 / 1.097** for 486 calls.

### Phase 42 chart results

[Chrome medians](benchmarks/browser42.json) in ms for Sizuste / Swiss WASM, 30 fresh contexts per engine per profile. Cold includes the first chart. Warm columns cover 2,000 charts.

| Profile | Cold | Full | Standard |
| --- | ---: | ---: | ---: |
| Desktop | 26.65 / 43.00 | 81.35 / 188.95 | 51.65 / 129.05 |
| 4× CPU slowdown | 49.85 / 82.65 | 351.10 / 845.75 | 223.45 / 574.80 |

The standard transfer remains 1,401,467 / 2,089,987 Brotli bytes. The Node functions reuse the existing orbital data. The [interactive website mockup](website/) is separate from the library and includes a daily 2027 almanac.

## Phase 41 global lunar occultations

[`findGlobalOccultationsTT`](docs/API.md#global-lunar-occultations) finds events for a planet or star and returns the peak footprint. Use `occultationWhereTT` to follow the shadow at other times. The footprint includes a closest point even where the axis misses Earth. Null boundary samples mark rays that miss Earth. Times are TT. Sun eclipses use the separate solar API.

```ts
import { findGlobalOccultationsTT } from 'sizuste'
const events = findGlobalOccultationsTT(4, 2455197.5, 2462502.5)
for (const event of events) console.log(event.jdTT, event.footprint.closest)
```

Both engines found all **321** Mercury–Pluto events in a separate JPL Horizons scan for 2010–2029, including **61 noncentral** events. Both agreed on centrality. Nine alternating warm runs of the complete eight-target search and peak locations took a median **103.58 ms for Sizuste and 323.70 ms for Swiss WASM**. Sizuste also sampled 72 boundary rays per event.

| Absolute differences from the reference | Count | Sizuste median | Swiss median | Sizuste p95 | Swiss p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Maximum time | 321 | 1.93 ms | 659.06 ms | 4.59 ms | 4,644.83 ms |
| Global start and end | 642 | 3.60 ms | 6,947.24 ms | 23.38 ms | 23,478.97 ms |
| Central location at each engine’s peak | 260 | 43.31 m | 1,739.89 m | 181.62 m | 12,277.37 m |

The [benchmark](benchmarks/global41.json) calls the built-in Swiss global search and location routines. The timing and position differences include different limb, target-center and clock conventions. The reference shares JPL inputs and nominal radii with Sizuste. These are numerical comparisons, not observational error estimates. A separate [projection check](benchmarks/limits41.json) found a median apparent disk gap of 0.012″ at 17,797 predicted boundary points. Terrain, lunar relief and daylight visibility are outside this model. [Reproduce the checks](docs/PROVENANCE.md#phase-41-global-lunar-occultations)

### Phase 41 chart results

[Chrome medians](benchmarks/browser41.json) in milliseconds for Sizuste / Swiss WASM, 30 fresh contexts per engine per profile. Cold includes the first chart. Each warm batch contains 2,000 charts.

| Profile | Cold | Full | Standard |
| --- | ---: | ---: | ---: |
| Desktop | 26.35 / 41.75 | 82.10 / 188.50 | 52.35 / 129.10 |
| Simulated 4× CPU slowdown | 48.80 / 81.10 | 346.30 / 802.85 | 220.70 / 552.60 |

The standard chart transferred 1,401,467 / 2,089,987 Brotli bytes. Phase 41 uses existing tables. No new runtime data pack is required.

## Phase 40 houses and ayanamshas

The precision API now covers the Swiss house codes and all **47 numbered sidereal origins**. It retains three extra stellar origins and custom anchors. The compact natal chart keeps its 15 systems and existing payload.

| Code | New precision choice | Construction |
| --- | --- | --- |
| H | Azimuthal | Equal divisions of the horizon |
| U | Krusinski | Divisions of the ascendant–zenith circle |
| Y | APC | Diurnal and nocturnal arcs of the ascendant |
| I | Sunshine | Solar arcs with the Treindl polar convention |
| i | Sunshine Makransky | Solar arcs with Porphyry fallback for a circumpolar Sun |
| G | Gauquelin | 36 clockwise sectors |

```ts
import { houseCodes, housesUT, ayanamshaTT, siderealModes } from 'sizuste'
const houses = housesUT(2451545, 47.01, 28.86, houseCodes.I, 'lahiri')
const offset = ayanamshaTT(2451545, siderealModes[35]) // True Mula
```

[Comparison with Swiss](benchmarks/coverage40.json) covers **16,128 cusp and sector values** across the six new choices and **3,807 offsets** across all 47 presets. Maximum differences were 0.000389″ and 0.830″ respectively. These are agreement checks at sampled dates and geometries. The cusp sample stops at 60° absolute latitude. Check `systemUsed` near polar limits. [API and fallback rules](docs/API.md#house-codes-and-numbered-origins) · [Methods and limitations](docs/PROVENANCE.md#phase-40-conventions)

### Phase 40 chart results

[Chrome medians](benchmarks/browser40.json) in milliseconds for Sizuste / Swiss WASM across 30 fresh contexts per engine and profile. Cold includes the first chart. Each warm batch contains 2,000 charts.

| Profile | Cold | Full | Standard |
| --- | ---: | ---: | ---: |
| Desktop | 26.35 / 42.05 | 80.85 / 188.20 | 50.95 / 128.25 |
| Simulated 4× CPU slowdown | 49.35 / 82.95 | 353.65 / 838.75 | 224.00 / 577.20 |

The standard chart transferred 1,401,467 / 2,089,987 Brotli bytes. No additional data pack is required. These timings cover the existing chart workload. The new precision methods are measured separately for agreement.

## Phase 39 local solar contacts

[`localSolarContactsTT`](docs/API.md#local-planetary-transits) predicts Mercury and Venus transit contacts from a WGS84 site between February 1800 and the end of 2198. Results include contacts below the horizon. The optional windows30 pack adds 191,992 raw bytes. The paged chart download is unchanged.

| Absolute timing differences | Contacts | Median | P95 | Maximum |
| --- | ---: | ---: | ---: | ---: |
| [JPL Horizons, 1990–2019](benchmarks/horizons39.json) | 184 | 0.080 / 13.136 ms | 0.402 / 44.739 ms | 0.644 / 77.288 ms |
| [Direct DE440, full range](benchmarks/local39.json) | 1,416 | ≤0.041 / 32.086 ms | ≤0.041 / 159.645 ms | ≤0.041 / 799.955 ms |

Each pair gives Sizuste / Swiss WASM. Across six sites and 71 candidate windows, both engines matched 356 site events including four partial overlaps and rejected 70 near misses. The Horizons subset checks timing for 46 full site events. Both engines use the same contact solver and spherical radii. Swiss supplies topocentric coordinates via its file mode. The direct reference shares the fitted model’s ephemeris and Earth orientation. Differences of one Julian date step (0.040 ms) are at the numerical resolution limit. These figures measure agreement with computed references. Actual observations depend on Earth rotation, the solar limb and visibility. [Reproduction and assumptions](docs/PROVENANCE.md#phase-39-local-planetary-transits)

### Phase 39 chart results

[Chrome medians](benchmarks/browser39.json) in milliseconds for Sizuste / Swiss WASM across 30 fresh contexts each per profile. Cold includes the first chart. Warm batches contain 2,000 charts.

| Profile | Cold | Full | Standard |
| --- | ---: | ---: | ---: |
| Desktop | 26.15 / 41.00 | 81.00 / 187.45 | 50.45 / 128.95 |
| Simulated 4× CPU slowdown | 47.00 / 80.40 | 342.45 / 794.05 | 216.05 / 546.45 |

Standard transfer was 1,401,467 / 2,089,987 Brotli bytes, excluding optional packs.

## Phase 38 planetary solar contacts

[**`solarContactsTT`**](docs/API.md#geocentric-planetary-contacts-with-the-sun) returns the exterior and interior contacts of Mercury through Pluto with the Sun. It covers 1 February 1800 through 31 December 2198 from the center of Earth. A transit passes in front of the Sun. An occultation passes behind it. The windows30 pack adds **91,048 bytes** for this calculation. No contact data enters the standard browser chart.

Both solvers found **455 events and 1,812 contacts** in 569 candidate windows. Both rejected all 114 near misses. Four partial overlaps have exterior contacts only. We compared the same contact solver using Sizuste profiles and Swiss WASM file-mode positions against separately sampled JPL Horizons astrometric directions and distances.

| Absolute timing difference in seconds | Contacts | Median | 95th percentile | Maximum |
| --- | ---: | ---: | ---: | ---: |
| All, Sizuste | 1,812 | 0.000161 | 0.000885 | 0.006276 |
| All, Swiss | 1,812 | 0.136390 | 12.205365 | 16.958790 |
| Transits, Sizuste | 236 | 0.000362 | 0.001851 | 0.006276 |
| Transits, Swiss | 236 | 0.031845 | 0.122108 | 0.149788 |
| Near the limb, Sizuste | 108 | 0.000443 | 0.003380 | 0.006276 |
| Near the limb, Swiss | 108 | 0.145121 | 12.990756 | 16.005948 |

Near the limb means minimum center separation above 0.95 solar radii. The results measure **numerical agreement with a shared geometry**. Both the table and reference use JPL data. Swiss uses its bundled files and may use different planetary centers. The last reference refinement shifted one contact by 0.00608 seconds. A 100 km change in solar radius gives an estimated median shift of 4.52 seconds. Local observer position, limb shapes and time conversion can have larger effects. These measurements do not predict site-specific observing accuracy or lunar eclipse contacts.

[Contact errors by planet and contact](benchmarks/contacts38.json) · [Sensitivity estimates](benchmarks/sensitivity38.json) · [Methods and limitations](docs/PROVENANCE.md#phase-38-planetary-solar-contacts)

### Phase 38 chart results

[Chrome medians](benchmarks/browser38.json) in milliseconds, Sizuste / Swiss WASM. Each profile used 30 fresh contexts per engine. Cold includes the first chart. Warm batches contain 2,000 charts. CPU slowdown is simulated on a desktop.

| Profile | Cold | Full | Standard |
| --- | ---: | ---: | ---: |
| Desktop | 26.25 / 44.00 | 79.80 / 182.45 | 50.00 / 125.55 |
| 4× CPU slowdown | 49.35 / 79.90 | 344.00 / 802.10 | 222.15 / 558.20 |

Standard transfer remains **1,401,467 / 2,089,987 Brotli bytes**, excluding optional packs. Median longitude error across 7,395 held-out JPL positions remains **0.00242″ / 0.10835″** using the recorded Swiss baseline.

## Phase 37 solar disk boundary

The optional [`boundaryLongitudeTT` reader](docs/API.md#solar-disk-boundary) follows the JPL Horizons geocentric observer convention as planets cross the Sun’s projected edge. It adds **17,768 bytes** to the windows30 pack. The existing chart APIs and `limbLongitudeTT` keep their previous behavior.

We tested 450 modeled crossings, sampling both sides about 5, 30 and 120 seconds from each predicted edge. Each of the 1,350 pairs supplies two positions and one change in longitude. The separate transition sample covers both sides of all 1,110 fitting windows.

| Absolute difference from Horizons, arcseconds | Samples | Median | 95th percentile | Maximum |
| --- | ---: | ---: | ---: | ---: |
| Boundary longitude, Sizuste | 2,700 | 0.000105 | 0.000567 | 0.001235 |
| Boundary longitude, Swiss WASM | 2,700 | 0.451787 | 1.835470 | 2.772831 |
| Change across the edge, Sizuste | 1,350 | 0.000138 | 0.000933 | 0.001325 |
| Change across the edge, Swiss WASM | 1,350 | 0.739455 | 1.651264 | 1.711811 |
| Transition longitude, Sizuste | 2,220 | 0.000097 | 0.000250 | 0.024700 |
| Transition longitude, Swiss WASM | 2,220 | 0.372543 | 0.887093 | 1.232846 |

**Interpretation.** The fit and test use separate epochs from the same reference provider. The reader specifically models Horizons' switch in light bending. Horizons rounds to 0.00036″, so differences below that level should be interpreted with caution. These results measure agreement with that coordinate convention. They do not establish physical contact timing or visibility.

The seven Phase 36 intervals that reached the disk now have a matched comparison. Applying the same nine-point formula to each source gave median differences of **0.00540 / 0.08336″ per day** and maxima of **0.01312 / 16.89720″ per day** for Sizuste / Swiss. The quantity describes motion over a sampled interval. Instantaneous speed at a jump is undefined.

[Full distributions, per-span results and outliers](benchmarks/boundary37.json) · [Calibration, limitations and reproduction](docs/PROVENANCE.md#phase-37-solar-disk-boundary)

### Phase 37 chart results

[Chrome medians](benchmarks/browser37.json) in milliseconds, Sizuste / Swiss WASM. Each profile used 30 fresh contexts per engine. Cold includes the first chart. Warm batches contain 2,000 charts. The slower profile simulates CPU slowdown on the same desktop.

| Profile | Cold | Full | Standard |
| --- | ---: | ---: | ---: |
| Desktop | 25.10 / 42.95 | 79.25 / 181.70 | 49.45 / 124.60 |
| 4× CPU slowdown | 46.55 / 77.05 | 331.65 / 766.70 | 209.35 / 528.25 |

The standard browser transfer remains **1,401,467 / 2,089,987 Brotli bytes**, excluding optional data. Median longitude error across 7,395 held-out JPL positions remains **0.00242″ / 0.10835″** using the recorded Swiss baseline.

## Phase 36 solar limb accuracy

The optional [`limbLongitudeTT` reader](docs/API.md#solar-limb-refinement) models solar light bending separately from the planet's smooth motion. It supports Mercury through Pluto in the two extended intervals. It adds **306,368 bytes** to the optional windows30 data pack. The standard browser bundle, `preciseLongitudeTT` and the existing chart APIs are unchanged.

We sampled 1,717 additional conjunctions. For the 285 new cases between one and three solar radii, we compared with direct JPL Horizons observer longitudes and speeds derived from five nearby positions. All entries are absolute errors, **Sizuste / Swiss WASM** in file mode. Lower is better.

| Against Horizons | Median | 95th percentile | Maximum |
| --- | ---: | ---: | ---: |
| Longitude, arcseconds | 0.11430 / 0.40043 | 0.54715 / 0.93840 | 0.63767 / 1.17458 |
| Speed, arcseconds/day | 0.01686 / 0.01822 | 0.04589 / 0.05782 | 0.06011 / 0.08008 |

Sizuste led on all six measures. The prior precise reader retained a lower median position error of 0.00053″ against Horizons, with a larger maximum of 0.96136″ and a maximum speed error of 8.01099″/day. Use the new reader when near-limb speed and extreme errors matter.

**Sensitivity to rounding.** Horizons reports rounded longitudes. A wider nine-point speed estimate gave medians of 0.00538 / 0.00892″/day and maxima of 0.01880 / 0.05851″/day for 278 exterior cases. Seven wider samples reached the solar disk. Including those made the worst errors 16.897 / 16.868″/day, slightly favoring Swiss. We do not claim accuracy inside the disk.

The separate unrounded DE440 comparison uses new sample times but shares the fit's reference model. It measures interpolation error. Its maximum speed error on the same 285 cases fell from 8.03853″/day with the prior reader to 0.00000734″/day or less. These results cover points within 0.75 day of conjunction window centers. The outer blend needs separate validation.

[All distributions and outliers](benchmarks/limb36.json) · [Methods and reproduction](docs/PROVENANCE.md#phase-36-solar-limb-model)

### Phase 36 chart results

[Chrome medians](benchmarks/browser36.json) in milliseconds, Sizuste / Swiss WASM, 30 fresh contexts per engine per profile. Cold includes the first chart. Warm batches contain 2,000 charts. CPU slowdown is simulated on a desktop.

| Profile | Cold | Full | Standard |
| --- | ---: | ---: | ---: |
| Desktop | 26.40 / 41.75 | 81.10 / 188.05 | 51.50 / 130.60 |
| 4× CPU slowdown | 48.50 / 79.75 | 343.30 / 802.05 | 218.15 / 550.00 |

Standard paged transfer remained **1,401,467 / 2,089,987 Brotli bytes**, excluding optional packs. Median longitude error across 7,395 held-out JPL positions remained **0.00242″ / 0.10835″** using the recorded Swiss baseline.

## Phase 35 planet centers and speed near the Sun

Phase 35 adds validation only. The engine and chart data are unchanged. We checked 321 earlier epochs and 512 new off-grid epochs in the optional extended date ranges. The [reference](docs/PROVENANCE.md#phase-35-planet-centers) uses JPL satellite kernels to account for the difference between a planet's center and its system barycenter. On 484 new cases outside the Sun's disk, median absolute longitude errors were **0.11428″** for the precise reader and **0.41809″** for Swiss file mode.

[Absolute longitude speed errors](benchmarks/limb35.json) in arcseconds per day, precise reader / Swiss, grouped by minimum apparent separation over the reference samples.

| New cases | Count | Median | 95th percentile | Maximum |
| --- | ---: | ---: | ---: | ---: |
| Outside the disk | 484 | 0.000574 / 0.004554 | 0.143867 / 0.030481 | 6.322236 / 0.072788 |
| Over 1 through 3 solar radii | 137 | 0.003877 / 0.002067 | 2.276828 / 0.029469 | 6.322236 / 0.035356 |
| Beyond 3 solar radii | 347 | 0.000450 / 0.005490 | 0.001375 / 0.033383 | 0.014425 / 0.072788 |

The reference choice changes the ranking. Against barycenters the outside-disk speed medians were 0.002433 / 0.001070. Correcting to planet centers favors Sizuste on the median, but Swiss still handles the largest near-limb errors better. The worst precise case was Saturn at 1.34 solar radii. Its error changed by less than 0.007″/day after correction. We report the remaining 28 disk-crossing stencils separately in the JSON.

### Phase 35 chart results

[Chrome medians](benchmarks/browser35.json) in milliseconds, Sizuste / Swiss WASM, 30 fresh contexts per engine per profile. Cold includes the first chart. Warm batches contain 2,000 charts. The 4× setting simulates CPU slowdown on desktop hardware.

| Profile | Cold | Full | Standard |
| --- | ---: | ---: | ---: |
| Desktop | 25.55 / 40.35 | 80.20 / 186.40 | 50.50 / 127.80 |
| 4× CPU slowdown | 46.10 / 78.20 | 336.15 / 782.45 | 214.20 / 537.90 |

The standard paged transfer stayed at **1,401,467 / 2,089,987 Brotli bytes**, excluding optional packs. Median longitude error across 7,395 held-out JPL positions remained **0.00242″ / 0.10835″** using the recorded Swiss baseline.

### Phase 35 Node and Bun comparison

Node 24.18.0 and Bun 1.4.2 agreed within the test tolerances on each machine for 833 planetary and lunar node states and 459 lunar eclipse peaks. The checks compare runtimes on the same host. Node was faster in both samples.

| Platform | Import through first chart, Node / Bun | 2,000 warm charts, Node / Bun | Reports |
| --- | ---: | ---: | --- |
| macOS arm64, M3 Max | 35.66 / 44.59 ms | 48.16 / 65.86 ms | [Timing](benchmarks/runtime35-arm64.json) · [Parity](benchmarks/cross35-arm64.json) |
| Linux x64, EPYC 7763 | 82.32 / 89.55 ms | 86.33 / 110.82 ms | [Timing](benchmarks/runtime35-x64.json) · [Parity](benchmarks/cross35-x64.json) |

Medians over 20 fresh processes per runtime, alternating order, with warm OS caches. Import timing excludes process launch. The [Linux run](https://github.com/sandroguras/sizuste-ephemeris/actions/runs/53297159827) used commit `7d82f47`. Shared runners vary in speed. These timings are separate from the browser comparison.

## Phase 34 runtime and reference checks

[Bun and Node results](benchmarks/runtime34.json) use 20 alternating fresh processes per runtime on Apple silicon with warm file caches. Cold measures module import through the first chart, excluding process startup. Warm measures 2,000 charts after 500 warmups. The two runtimes passed the same offline accuracy checks.

| Runtime | Cold median | Warm median |
| --- | ---: | ---: |
| Node 24.18.0 | 34.17 ms | 47.77 ms |
| Bun 1.4.2 | 44.33 ms | 64.96 ms |

The [extended longitude readers](benchmarks/grid34.json) now reuse interpolation arrays per reader. Against v0.33.0, median Node time for 32,100 lookups fell from 11.86 to 7.74 ms for daily data, 23.27 to 14.75 ms for solar windows and 12.89 to 7.51 ms for nodes. The 321 input pairs per reader returned identical longitudes and rates. Lunar eclipse peak timing now uses a local quadratic fit to squared shadow distance after bracketing the minimum.

### Solar conjunctions

[Independent DE440 reference](benchmarks/limb34.json) · [Methods and limitations](docs/PROVENANCE.md#phase-34-speed-reference)

Across 317 samples outside the solar disk, absolute longitude rate discrepancies in arcseconds per day were:

| Reader | Median | p95 | Maximum |
| --- | ---: | ---: | ---: |
| Sizuste daily | 0.000687 | 0.261815 | 2.087484 |
| Sizuste precise | 0.000699 | 0.044433 | 0.888616 |
| Swiss | 0.002935 | 0.027869 | 0.030591 |

The two derivative step sizes agreed within 0.000007″/day across all 321 epochs. Four targets behind the solar disk account for the largest precise-reader discrepancies and remain in the full report. These comparisons are sensitive to reference conventions, especially system barycenters versus planetary centers. The precise reader had a smaller median discrepancy than Swiss, while Swiss had smaller p95 and maximum discrepancies on the outside-disk subset.

### Phase 34 chart results

[Chrome medians](benchmarks/browser34.json) in milliseconds, Sizuste / Swiss WASM. Each engine ran in 30 fresh contexts per profile. Cold includes the first chart, and warm batches include 2,000 charts. The 4× profile is CPU throttling on desktop hardware.

| Profile | Cold | Full | Standard |
| --- | ---: | ---: | ---: |
| Desktop | 25.50 / 40.90 | 81.00 / 184.80 | 51.25 / 128.15 |
| 4× CPU slowdown | 46.65 / 77.55 | 338.05 / 780.20 | 214.95 / 545.70 |

Brotli transfer stayed at **1,401,467 / 2,089,987 bytes** for the standard paged chart. Median longitude error across 7,395 held-out JPL positions remained **0.00242″ / 0.10835″** using the recorded Swiss baseline. Optional packs are excluded.

## Phase 33 chart results

The npm rename leaves the numerical engine and data unchanged. [Fresh Chrome results](benchmarks/browser33.json) show Sizuste / Swiss WASM medians in milliseconds for 30 fresh contexts per engine per profile. Cold includes the first chart. Each warm batch contains 2,000 charts.

| Profile | Cold | Full | Standard |
| --- | ---: | ---: | ---: |
| Desktop | 26.95 / 44.90 | 81.35 / 186.15 | 51.40 / 127.40 |
| 4× CPU slowdown | 49.25 / 85.40 | 351.55 / 827.10 | 224.95 / 570.70 |

The paged browser chart uses **1,401,467 / 2,089,987 Brotli bytes**. Median longitude error across 7,395 held-out JPL positions remains **0.00242″ / 0.10835″** using the recorded Swiss reference. These figures exclude optional packs and measure the browser build separately from npm archive sizes.

## Phase 32 npm preparation

The private checkout produces 17 staged archives including the full engine, core engine and 15 optional packs. Each includes license notices. CI checks both installation layouts and runs an offline npm publication rehearsal. Read the [release guide](docs/NPM.md) and [outstanding provenance checks](docs/PROVENANCE.md#phase-32-distribution-review).

### Phase 32 chart results

The browser build uses 306 blocks per page. This reduces repeated page headers and prefix sums while preserving the original coefficients. With the new license banner the Brotli payload is **1,401,467 bytes** against **2,089,987** for Swiss WASM, down 9,815 bytes from Phase 31. Across 7,395 held-out JPL longitudes median error remains **0.00242″** vs **0.10835″** for the recorded Swiss baseline.

[Chrome medians](benchmarks/browser32.json) in milliseconds, Sizuste / Swiss WASM. There are 30 fresh contexts per engine per profile. Cold includes the first chart. Each warm batch contains 2,000 charts. These tests exclude optional packs.

| Profile | Cold | Full | Standard |
| --- | ---: | ---: | ---: |
| Desktop | 26.90 / 41.80 | 82.95 / 190.10 | 52.45 / 130.35 |
| 4× CPU slowdown | 47.95 / 82.10 | 346.20 / 812.80 | 220.85 / 557.95 |

## Phase 31 extended lunar nodes and aspects

[API and example](docs/API.md#phase-31-lunar-nodes-and-aspects) · [Reference generation](docs/PROVENANCE.md#phase-31-reference-generation)

In February 1800–December 1899 and 2101–2198, use `extendedChartWithAspectsUT` for 15 bodies plus the ascending and descending lunar nodes. Choose true or mean nodes or set `node: false` to skip the 1.15 MB optional pack. `extendedAspects` also works on supplied points without data files. The existing 15-body API is unchanged.

- [Node checks](benchmarks/nodes31.json) at 1,018 off-grid epochs found maximum discrepancies below 0.00023″ in longitude and 0.00086″/day in speed for both node types. These measure agreement with the adopted DE440 geometry and mean-node polynomial. Swiss uses different conventions, so this cannot establish a physical accuracy ranking.
- [Solar-limb speeds](benchmarks/limb31.json) at 321 epochs depended on the Horizons differencing step. With 22.5-minute spacing the maximum discrepancy was 3.66″/day for the precise reader, 2.35 for the daily reader and 10.41 for Swiss. The reference itself shifted by up to 1.30″/day from 45-minute spacing. Rounding can contribute 0.01728″/day, exceeding the median errors. We retained the existing model.
- [Optional first use](benchmarks/loading31.json) in 18 fresh Node processes per case with warm filesystem caches measured 6.01 / 6.06 ms median for the past / future chart after import, down from 7.27 / 7.09 ms in v0.30.0. Adding nodes and aspects took the totals after import to 7.38 / 7.27 ms. These tests used local data and excluded network transfer.

### Phase 31 chart results

[Chrome medians](benchmarks/browser31.json) in milliseconds, Sizuste / Swiss WASM. Each profile used 30 fresh contexts per engine. Cold includes the first chart. Warm batches contain 2,000 charts.

| Profile | Cold | Full | Standard |
| --- | ---: | ---: | ---: |
| Desktop | 26.10 / 40.70 | 81.15 / 183.95 | 51.25 / 126.00 |
| 4× CPU slowdown | 46.85 / 79.80 | 346.75 / 816.15 | 220.50 / 559.25 |

The standard chart transferred 1,411,282 vs 2,089,987 Brotli bytes. Across 7,395 held-out JPL positions the median error was 0.00242″ vs the recorded Swiss baseline of 0.10835″. These browser results exclude optional extended packs.

## Phase 30 extended charts

[Chart API and required packs](docs/API.md#phase-30-extended-tropical-charts) · [Reproduction](docs/PROVENANCE.md#phase-30-reference-generation) · [Station results](benchmarks/census30.json) · [Velocity results](benchmarks/precision30.json)

`extendedChartUT` computes tropical houses, longitudes, daily motion and house membership for 15 bodies in two ranges, February 1800 through 1899 and 2101 through 2198. Supply UT1 and ΔT explicitly. These snapshots omit aspects, nodes and sidereal calculations. The standard chart API retains its 1900–2100 coverage.

The five additional bodies had a median longitude error of 0.00469″ across 970 held-out JPL samples. The largest angle difference in the 240 future house cases was 0.00000148″ against ERFA and independent geometry at the same UT1 and TT. Future Earth rotation is uncertain, so this measures the calculation given those times.

### Independent station search

A separate three-day JPL survey and follow-up samples located **3,605 direction changes** of Mercury through Pluto across the two intervals. Both engines found 3,605 matches with no missing or extra events. The [comparison](scripts/census30.mts) matches direction and body within two days. Reference epochs were never supplied to the engines.

| Station metric | Sizuste | Swiss WASM |
| --- | ---: | ---: |
| Median absolute timing error | 1.48 s | 7.08 s |
| 95th percentile | 73.33 s | 1,632.06 s |
| Maximum | 210.29 s | 4,906.51 s |
| Warm search of both periods, six alternating rounds, median | 237.84 ms | 1,609.00 ms |

### Velocity near the Sun

The two largest Phase 29 speed errors were within 1° of solar conjunction in longitude. `preciseLongitudeTT` adds six-hour samples around every solar conjunction in these periods. On the original 256 epochs the worst error fell from 0.16952 to **0.02730 arcseconds/day**. Swiss measured 0.07584. An additional 321 off-grid epochs concentrated near conjunctions gave the following absolute errors in arcseconds/day.

| Reader | Median | 95th percentile | Maximum |
| --- | ---: | ---: | ---: |
| Sizuste daily | 0.00102 | 0.42177 | 4.29930 |
| Sizuste precise | 0.00084 | 0.03294 | 5.23801 |
| Swiss WASM | 0.00802 | 0.03467 | 9.62412 |

The precise reader improves typical and 95th-percentile errors but has a larger maximum than the daily reader on the conjunction set. Rates are estimated from finite differences of rounded Horizons longitudes. Near solar alignment, treat individual estimates with caution.

### Phase 30 chart results

[Chrome measurements](benchmarks/browser30.json) used 30 fresh contexts per engine per profile. Medians in milliseconds show Sizuste / Swiss WASM. Cold includes the first chart and each warm batch contains 2,000 charts.

| Profile | Cold | Full | Standard |
| --- | ---: | ---: | ---: |
| Desktop | 27.30 / 43.45 | 85.65 / 198.25 | 54.35 / 136.85 |
| 4× CPU slowdown | 48.00 / 82.90 | 348.40 / 827.20 | 222.10 / 567.15 |

The standard chart transferred 1,411,282 vs 2,089,987 Brotli bytes. Median longitude error over 7,395 JPL samples stayed at 0.00242″ vs the recorded Swiss baseline of 0.10835″. The three new optional archives total about 1.22 MB. Standard chart measurements exclude their download and first-use costs.

## Phase 29 stations and extended dates

[API and time scales](docs/API.md#phase-29-extended-dates) · [Results by period](benchmarks/extended29.json) · [Reference inputs](docs/PROVENANCE.md#phase-29-extended-grids)

Select just the optional tables needed. The future pack adds ten longitudes for 2101–2198. The orientation pack supplies historical houses for February 1800 through December 1899. The daily pack supports velocities and station searches for Mercury through Pluto in both periods. Complete charts still cover 1900–2100.

| Absolute error against JPL samples | Sizuste median | Swiss median | Sizuste p95 | Swiss p95 |
| --- | ---: | ---: | ---: | ---: |
| Future longitude, 960 positions | 0.00444″ | 0.36416″ | 0.03652″ | 0.91784″ |
| Daily-grid velocity, 256 epochs | 0.00060″/day | 0.00330″/day | 0.01644″/day | 0.03392″/day |
| Direction change, 256 stations | 6.41 s | 30.97 s | 110.12 s | 1,936.24 s |

The [comparison](scripts/check29.mts) uses five off-grid Horizons positions to estimate each reference speed or station. It scores selected events, with the search windows centered on compact-model candidates. The worst velocity error was higher for Sizuste (0.170 vs 0.076 arcseconds/day). The worst station error was 222 vs 3,344 seconds. No timing result guarantees completeness outside the sample.

Across 240 historical ERFA and Placidus cases, the largest tested angle difference was 0.0000012″ at matched times. Shifting UT1 by one second at fixed TT changed the 2,880 cusps by a median 14.01″ and a maximum 105.40″. Uncertainty in historical time can dominate the numerical error.

### Phase 29 chart results

[Chrome trials](benchmarks/browser29.json) used 30 fresh contexts per engine per profile. The figures are median milliseconds for Sizuste / Swiss WASM. Cold includes the first chart and each warm batch contains 2,000 charts.

| Profile | Cold | Full | Standard |
| --- | ---: | ---: | ---: |
| Desktop | 25.55 / 39.90 | 79.90 / 181.90 | 49.90 / 125.00 |
| 4× CPU slowdown | 45.85 / 77.60 | 338.75 / 785.50 | 214.10 / 541.00 |

The standard chart transferred 1,411,282 vs 2,089,987 Brotli bytes. Median error on 7,395 JPL longitudes stayed at 0.00242″ vs the recorded Swiss baseline of 0.10835″. These chart results exclude the optional downloads and their first-use costs.

## Phase 28 historical longitudes

The optional **523,132-byte** table covers 1 February 1800 through 31 December 1899 TT. Call `historicalLongitudeTT(jdTT, id)` for longitude and daily motion of the Sun, Moon and eight planets including Pluto (IDs 0–9). Use [historicalTT](docs/API.md#phase-28-historical-longitudes) for Gregorian UT1 dates with your own ΔT estimate and uncertainty. The normal 1900–2100 chart model and the browser download remain unchanged. Install `sizuste-data-history28` alongside either local npm archive, or use the table included in the Git checkout.

[980 held-out JPL Horizons longitudes](benchmarks/history28.json) · [Benchmark](scripts/check28.mts) · [Generation and limits](docs/PROVENANCE.md#phase-28-historical-data)

| Historical comparison | Sizuste | Swiss WASM |
| --- | ---: | ---: |
| Median absolute error | 0.00441″ | 0.39111″ |
| 95th percentile | 0.04029″ | 0.92223″ |
| Maximum | 0.80155″ | 1.19164″ |
| Warm batch of 980 positions | 0.39 ms | 10.48 ms |

Both engines used the same TT epochs. The reference samples are separate from the interpolation grid and share its JPL source. This measures agreement with Horizons. The largest Sizuste error was on Uranus. Swiss had smaller worst cases on Venus and Neptune. Speeds are checked by numerical differentiation. Historical houses, complete charts and uncertainty in the underlying observations are outside this experiment. Warm timings are medians of 15 alternating Node runs. Swiss flag 258 computes additional coordinates and velocities. The historical reader returns only longitude and its derivative.

### Phase 28 chart results

[Chrome](benchmarks/browser28.json) used 30 fresh contexts per engine and profile. Median milliseconds below show Sizuste / Swiss. Cold includes the first chart and warm batches include 2,000 charts.

| Profile | Cold | Full | Standard |
| --- | ---: | ---: | ---: |
| Desktop | 25.20 / 40.00 | 79.60 / 182.05 | 49.65 / 124.90 |
| 4× CPU slowdown | 46.55 / 79.65 | 340.80 / 792.00 | 215.85 / 551.40 |

The standard chart transferred 1,411,282 vs 2,089,987 Brotli bytes. Across 7,395 held-out longitudes the median error remained 0.00242″ vs the recorded 0.10835″ Swiss baseline. The optional historical table is excluded from these chart measurements.

## Phase 27 conventions and storage

[GitHub releases](https://github.com/sandroguras/sizuste-ephemeris/releases) use `v0.<phase>.<patch>` starting with Phase 25. The suffix `-rc.N` identifies review builds. A GitHub tag does not imply an npm publication or a NatalView deployment.

- Supply right ascension of the midheaven and true obliquity to `housesARMC`, or use `housesWithSpeedUT` for cusp rates. All 24 choices have names. Choose from 50 named sidereal origins or define an epoch or star anchor.
- On [9,504 cusps across 11 systems](benchmarks/armc27.json), both engines matched the rounded independent grid to within 0.00000019 arcseconds. This is a tie at fixture precision. Both received identical [ERFA angles](scripts/armc27-reference.py). Run `node scripts/armc27.mts` to repeat the comparison and `node scripts/check27.mts` for storage timings.
- Use `coordinatesTT` for spherical or Cartesian positions in either frame of date, with optional daily rates. See the [API examples](docs/API.md#phase-27).
- Pass a star name or catalog row to `timedGauquelinUT` for methods 2–5. Fixed stars are point sources. A missing rise or set yields `null`.
- Eight optional asteroid files now take **1,824,111 bytes** together, down 69% from 5,875,840. Swiss’s shorter comparison files remain smaller at 1,019,172 bytes. Decoding happens once per requested asteroid in Node. [Decoding and computing the first position](benchmarks/storage27.json) took 2.43 ms median and 3.16 ms p95 across 160 trials with bytes already in memory. [Tests](tests/codec27.test.mjs) verify every decoded byte against the original SHA-256 digests. The [Phase 26 stellar and asteroid error distributions](benchmarks/catalog26.json) reproduced unchanged.

### Phase 27 chart results

[Chrome measurements](benchmarks/browser27.json) used 30 fresh contexts per engine per profile. Each cell shows median milliseconds for Sizuste / Swiss WASM. Cold includes initialization and the first chart. Warm batches contain 2,000 charts.

| Profile | Cold | Full | Standard |
| --- | ---: | ---: | ---: |
| Desktop | 25.25 / 39.25 | 79.45 / 181.65 | 49.80 / 125.20 |
| 4× CPU slowdown | 47.55 / 80.05 | 343.50 / 786.20 | 217.50 / 544.45 |

The paged browser chart transfers 1,411,282 vs 2,089,987 bytes. The held-out median longitude error against JPL is 0.00242 vs 0.10835 arcseconds across 7,395 positions. These comparisons cover the chart workload. They exclude optional packs and their first-use costs. CPU throttling simulates limited processing power on a desktop.

## Phase 26 catalogs

The [star catalog](data/STARS.md) grows from 566 to **1,784 stars**, preserving the original entries and adding stars through visual magnitude 5.0. The [identifier API](docs/API.md#catalog-identifiers) accepts 7,293 stored aliases. For example, `lookupStar('HIP 32349')`, `lookupStar('α CMa')` and `lookupStar('9 CMa')` all identify Sirius. When multiple stars share an identifier, use the HYG key. The new TypeScript generators, importer and comparison harness are checked by `npm run test:catalog-types`.

Eight additional numbered asteroids bring the extended list to **14**. Repository checkouts include every table. For either npm archive layout install `sizuste-data-minor26` separately for the eight new objects. Each table is read on first use. The [installation table](#installation-layouts-under-test) separates chart and optional downloads.

### Phase 26 comparisons

[Raw results](benchmarks/catalog26.json) · [Comparison code](scripts/check26.mts) · [Inputs and reproduction](data/STARS.md)

| Median absolute difference in milliarcseconds | Sizuste | Swiss WASM |
| --- | ---: | ---: |
| Apparent direction against ERFA | 0.00149 | 0.55040 |
| Motion displacement against ERFA | 0.000000166 | 0.00161 |
| Asteroid direction against JPL Horizons | 0.13567 | 95.13003 |

Both implementations received the same stellar inputs for 32 newly included stars at nine epochs, with a static twin for every moving star. This measures agreement with ERFA’s transformation of those inputs. It does not measure uncertainty in the HYG catalog. The signed-angle encoding doubles angular resolution within the original 20 bytes per sample. The asteroid comparison covers 2,114 shared epochs. Sizuste returned all 2,128 off-grid cases. The short Swiss tables stopped before 14 of them. Different orbital solutions can contribute to differences. Maximum paired asteroid discrepancies were 69.88 and 1,291.26 mas respectively.

Warm median batches across 15 alternating rounds took 0.62 / 3.22 ms for 576 stellar calls and 0.59 / 19.19 ms for 2,114 asteroid positions (Sizuste / Swiss). The eight new tables total 5,875,840 raw bytes versus 1,019,172 for the shorter Swiss files. **Swiss has the smaller asteroid data set.** Neither is needed for a standard natal chart.

### Phase 26 chart results

[Chrome results](benchmarks/browser26.json) use 30 fresh contexts per engine per profile. Cold includes the first chart. Each warm run computes 2,000 charts. Values are median milliseconds, Sizuste / Swiss.

| Profile | Cold | Full | Standard |
| --- | ---: | ---: | ---: |
| Desktop | 25.00 / 39.30 | 77.10 / 178.80 | 46.95 / 122.80 |
| 4× CPU slowdown | 42.65 / 72.05 | 313.35 / 723.00 | 192.00 / 497.05 |

The paged chart still transfers 1,411,282 Brotli bytes against 2,089,987. Across 7,395 held-out longitudes the median error remained 0.00242″ against the [recorded Swiss result](benchmarks/chart-check.json) of 0.10835″. These checks cover the unchanged chart engine separately from the optional star and asteroid workloads.

## Phase 25 solar eclipse paths

The [TypeScript path and map API](docs/API.md#solar-eclipse-paths-and-maps) computes a WGS84 centerline, two moving shadow limits, central phase duration and cross-track width. Batch maps include obscuration and horizon-clipped durations. The path follows the axis of the smooth solar and lunar discs. It cannot resolve mountains on the Moon, local terrain or weather.

[April 2024 obscuration map](examples/maps/obscuration.svg) · [Totality duration map](examples/maps/duration.svg) · [Reproduce the maps](scripts/path-map.mjs)

### Path accuracy and timing

[Eclipse Predictions by Fred Espenak, NASA's GSFC](https://eclipse.gsfc.nasa.gov/SEpath/SEpath2001/SE2024Apr08Tpath.html) supply the reference values. The [offline fixture](tests/fixtures/path25.json) links all six tables, covering 2017, Antarctica in 2021, the hybrid and annular events of 2023, 2024 and 2026. Distances are great-circle estimates between geodetic coordinates at the same UT. The tables are rounded predictions. Differences measure agreement with a particular model.

| Default centerline difference | Median | p95 | Maximum |
| --- | ---: | ---: | ---: |
| Sizuste | 2.11 km | 5.94 km | 32.38 km |
| Swiss WASM with Moshier | 3.92 km | 17.11 km | 153.06 km |

Both engines found a central intersection at 477 of 478 timestamps. Both missed the first April 2024 row. On the default settings Sizuste also lacked two published limits and returned one extra. Median absolute differences were 4.02 seconds for duration and 3.25 km for width. The north and south labels differ from the NASA convention on portions of the hybrid path. The [full report](benchmarks/path25.json) retains signed-side comparisons, including errors as large as 79.52 km near the polar limb.

With the **catalog ΔT and traditional limbs** selected separately, Sizuste covered all 478 rows and 950 published limits. Median differences were 0.71 km for the center, 0.70 km for the nearest edge, 0.063 s for duration and 0.29 km for width. The maximum center difference was 28.16 km close to a tangent. These settings use the [traditional solar semidiameter](https://www.besselianelements.com/solar-radius/) and [umbral lunar radius convention](https://eclipse.gsfc.nasa.gov/SEbeselm/SEbeselm2001/SE2024Apr08Tbeselm.html). This separate replay uses extra reference information and is excluded from the head-to-head comparison.

The 454-event test found 291 central tracks, 155 partial events and eight noncentral eclipses without an axis intersection. Three catalog annular eclipses have a brief total segment with mean radii. The traditional model reproduces all 291 central classifications. Smooth-disc predictions near the limits are sensitive to radius conventions.

Across 21 alternating warm rounds on Node 24 arm64, six complete Sizuste paths took **10.72 ms** at the median. Swiss took **11.93 ms** for 478 location calls. The APIs do different work. Swiss returns center data and attributes for supplied times, while Sizuste also builds limits, width and durations. Use `node scripts/path-check.mjs` after `npm ci --ignore-scripts`. The [reference importer](scripts/path-reference.mjs) downloads tables only when refreshing missing cache files. Run `node scripts/path-map.mjs` to write the two SVGs under `.cache/maps25`.

### Phase 25 chart checks

[Thirty fresh Chrome contexts per engine per profile](benchmarks/browser25.json) gave these medians in milliseconds. Cold includes the first full chart. Each warm run computes 2,000 charts.

| Profile | Cold, Sizuste / Swiss | Full, Sizuste / Swiss | Standard, Sizuste / Swiss |
| --- | ---: | ---: | ---: |
| Desktop | 24.90 / 39.10 | 77.05 / 179.25 | 47.00 / 122.90 |
| 4× CPU slowdown | 43.30 / 72.60 | 314.35 / 722.80 | 192.05 / 498.55 |

The chart payload remains **1,411,282 Brotli bytes** against 2,089,987. The new APIs reuse existing optional tables. Offline validation reproduced median longitude error **0.00242″** across 7,395 held-out JPL positions against the [recorded Swiss result](benchmarks/chart-check.json) of **0.10835″**. The browser chart uses the same generated code and tables as Phase 24.

## Phase 24 visibility

The [visibility API](docs/API.md#naked-eye-visibility) estimates moonless, naked-eye visibility of catalog stars, custom stars and planets. `visibilityLimit` models the threshold, `visibilityUT` evaluates one instant and `heliacalVisibilityUT` searches for the first visible dawn or last visible dusk. The earlier geometric `heliacalUT` is unchanged. The [matrix](docs/COMPATIBILITY.md) at Phase 24 had 12 analogs, 51 partial matches, 31 missing operations and 13 infrastructure entries.

### What the model measures

The [implementation](engine/visibility.mts) uses the V-band zenith fit in [Patat et al., Table 1](https://www.eso.org/~fpatat/science/skybright/twilight.pdf) at solar depressions of 5–15°. It adds a user-supplied night background in flux and tapers the twilight component to zero by 18°. This taper and use of zenith brightness away from the zenith are approximations. The [Kasten–Young air mass](https://github.com/pvlib/pvlib-python/blob/main/pvlib/atmosphere.py) uses geometric altitude here. We subtract extinction beyond one air mass from the [SQM naked-eye estimate, equation 1](https://nightsky.physics.hku.hk/sites/default/files/2021-11/Benny_report.pdf). Applying a night-sky relation during twilight is experimental. Weather, sky direction and human sensitivity matter.

[Sixteen paired searches](benchmarks/visibility24.json) cover Venus and Sirius, two events and four sites starting January 2025. Median warm time across 15 alternating rounds was **15.89 ms for Sizuste and 68.01 ms for Swiss WASM** per set. Both returned all 16 events. Local mean solar dates agreed in two cases and differed by one or two days in the others. The models use different visibility criteria. A separate [96-case test](tests/visibility.test.mjs) compares the accelerated search with exhaustive sampling of the same grid, including missing events.

[Joe Stieber reported seeing Sirius](https://skyandtelescope.org/stargazing-and-observing/a-real-scorcher-sirius-at-heliacal-rising/) on August 13, 2016 at 05:38 EDT. Using approximate New Jersey coordinates, Sizuste selected August 13 and Swiss August 11. Sizuste predicted a favorable sample around 05:26 but missed the actual observation at 05:38 by 0.54 magnitude. The observer had a gap in attempts, so the first possible date is unknown. **This does not establish superior visibility accuracy.**

### Phase 24 chart results

All times are paired medians in milliseconds, Sizuste / Swiss. Warm columns cover 2,000 charts. Cold includes the first chart.

| Profile | Cold | Full | Standard |
| --- | ---: | ---: | ---: |
| [Chrome, 30 pairs](benchmarks/browser24.json) | 25.55 / 41.55 | 79.70 / 183.25 | 49.90 / 125.15 |
| [Chrome 4× CPU slowdown, 30 pairs](benchmarks/browser24.json) | 44.05 / 73.60 | 328.25 / 750.25 | 201 / 521.45 |
| [Android WebView emulator, 40 pairs](benchmarks/android-24.json) | 191.65 / 277.85 | 491.65 / 958.10 | 256.70 / 642.30 |

Android cold p95 was **373.6 / 503 ms**. Both engines were slower than in the smaller Phase 23 sample. Compare within runs. Physical iOS and Android devices remain untested. The optional visibility code added **zero bytes** to the browser chart payload (1,411,282 Brotli bytes against 2,089,987). The offline JPL check reproduced median, p95 and maximum longitude errors of 0.00242″, 0.02078″ and 0.06372″ across 7,395 positions. The [recorded Swiss results](benchmarks/chart-check.json) were 0.10835″, 0.61455″ and 6.28856″.

Run `npm run verify`, `node scripts/visibility-check.mjs` and `npm run bench:gate` after installing locked development dependencies. See [device instructions](#reproduce-the-release-checks) and set `SIZUSTE_TRIALS=40` for Android. Check the recorded results with `node scripts/performance.mjs benchmarks/browser24.json benchmarks/android-24.json`.

## Phase 23 · Compatibility and release testing

The [Swiss compatibility matrix](docs/COMPATIBILITY.md) maps 107 declarations and 27 flags. At Phase 23 there were 12 direct analogs, 49 partial matches, 33 absent operations and 13 infrastructure functions. Coverage describes functionality. It does not establish numerical equivalence. See the [TypeScript guide](docs/API.md) for inputs and conventions.

### Browser results

Each cell shows **Sizuste / Swiss WASM** median milliseconds on one development Mac. Cold time covers loading, initialization and the first chart. Each warm column measures 2,000 charts after 500 warmups. Order alternates within pairs. The chart code and synthetic inputs are shared. Compare within rows because browser caching, compression and automation differ.

| Raw trials | Cold | Full | Standard |
| --- | ---: | ---: | ---: |
| [Chrome](benchmarks/browser23.json) | 26.05 / 42.25 | 81.70 / 189.40 | 51.15 / 129.05 |
| [Chrome 4× CPU slowdown](benchmarks/browser23.json) | 47.30 / 79.80 | 344 / 795.60 | 217.90 / 555 |
| [Firefox](benchmarks/firefox-23.json) | 23.50 / 37 | 105 / 214 | 67 / 144 |
| [WebKit](benchmarks/webkit-23.json) | 21 / 37 | 65 / 150 | 50 / 112.50 |
| [Safari](benchmarks/safari-23.json) | 12 / 20.50 | 81 / 175 | 52 / 122 |
| [iPhone Simulator Safari](benchmarks/simulator-23.json) | 15 / 26 | 84 / 180 | 52 / 125 |
| [Android emulator WebView](benchmarks/android-23.json) | 40.45 / 57.15 | 108.95 / 227.80 | 62.25 / 153.70 |

Playwright used 30 fresh contexts per engine per profile with Brotli. Safari, iOS Simulator and Android WebView used 12 no-store navigations per engine in a shared profile. Safari used gzip (1,654,110 / 2,217,595 bytes). The Android emulator used Brotli. **Android cold p95 was worse at 296.5 / 215.2 ms.** With 12 trials the nearest-rank p95 is the maximum. Physical phone results remain open. These measurements exclude optional feature data.

The paged chart stays at **2,617,012 / 2,860,923 raw bytes** and **1,411,282 / 2,089,987 Brotli bytes**. The offline test reruns 7,395 held-out longitudes against JPL and compares with the [recorded Swiss result](benchmarks/chart-check.json). Median, p95 and maximum absolute errors in arcseconds are 0.00242 / 0.10835, 0.02078 / 0.61455 and 0.06372 / 6.28856. These figures apply to the tested chart longitudes only.

### Reproduce the release checks

```sh
npm ci --ignore-scripts
npm run verify
npm run pack:release
node scripts/performance.mjs benchmarks/*23.json
npm run bench:gate
```

Verification checks the payload, reference errors, compatibility inventory and [public API snapshot](docs/api-snapshot.json). After reviewing intentional type changes, run `node scripts/gates.mjs --update` and inspect the snapshot diff. The weekly or manually triggered Chrome workflow checks fresh paired medians and reports p95. To repeat another browser after building, run `SIZUSTE_BROWSER=firefox node scripts/ephemeris-lab/natal/browser.mjs`. Choose firefox, webkit, safari or simulator. Install the appropriate Playwright browsers or use macOS with a booted iOS simulator. Set `SIZUSTE_TRIALS=12` for the native trials. For a disposable Android emulator, set ANDROID_HOME and ANDROID_SERIAL and run `sh scripts/android.sh` with JDK 17, Android SDK 36 and build tools 36.0.0.

### Installation layouts under test

Local packing creates separate archives in `.cache/release` plus a SHA-256 manifest. CI publishes the measurements. Registry publication awaits [provenance and notice review](docs/PROVENANCE.md). For an offline test, install the full archive or choose the core package with selected data from the same build.

```sh
npm install --offline ./sizuste-core-0.54.0.tgz ./sizuste-data-motion-0.54.0.tgz
```

| Archive | Approximate packed MB | Contents |
| --- | ---: | --- |
| sizuste | 18.41 | Standard tables, excluding minor26 and the extended date packs |
| sizuste-core | 1.79 | Standard and Vedic chart engine, declarations and compact chart data |
| sizuste-data-motion | 2.34 | Geocentric series and station corrections |
| sizuste-data-orbits | 2.66 | Heliocentric vectors |
| sizuste-data-sky | 1.97 | Orientation, limb and lunar tables |
| sizuste-data-stars | 4.69 | Stellar catalog and stellar corrections |
| sizuste-data-minor | 5.11 | Six original minor planets |
| sizuste-data-nodes31 | 1.17 | True and mean lunar nodes in both extended periods |
| sizuste-data-minor30 | 0.41 | Ceres, Pallas, Juno, Vesta and Chiron in both periods |
| sizuste-data-rotation30 | 0.31 | Future house orientation |
| sizuste-data-windows30 | 1.13 | Solar conjunction, limb and contact tables |
| sizuste-data-rates29 | 2.36 | Daily Mercury–Pluto grids for both extended periods |
| sizuste-data-orientation29 | 0.32 | Historical house orientation |
| sizuste-data-future29 | 0.55 | Compact 2101–2198 longitudes |
| sizuste-data-history28 | 0.56 | Optional nineteenth-century longitudes |
| sizuste-data-early53 | 4.74 | Longitudes, lunar nodes and house orientation for 1600 to January 1800 |
| sizuste-data-minor26 | 1.86 | Eight additional minor planets |

The core package resolves external tables on demand and verifies each against the bundled checksum manifest. It never fetches packages. Composite events may require several packs. The normal Git installation remains self-contained. The browser download is measured separately from npm archives.

## Phase 22 · TypeScript, local occultations and timed sectors

[Phase 21 is live on NatalView](https://github.com/sandroguras/natalview/pull/131). These Phase 22 results cover the library. See the [remaining work and priorities](BACKLOG.md).

The runtime is written in strict TypeScript under [engine](engine) and [src/lib](src/lib). The published ES modules retain their existing paths. Both JavaScript and TypeScript consumers can use the prebuilt package without installing a compiler. Declarations ship beside the modules, including the browser entry. Development benchmarks still use Node scripts and the offline data generators use Python.

```ts
import { localOccultationUT, timedGauquelinUT, type Site } from 'sizuste';

const site: Site = { lat: 30, lon: -120 };
const event = localOccultationUT(2460505.5, site, 'Spica');
const disappearance = event?.c1.jdUT;
const sector = timedGauquelinUT(2451545, 1, site, 2);
```

- **Local occultations.** Supply a near-conjunction UT seed, a site and a planet ID from 2 through 9, star name, catalog key or J2000 star row. A miss returns null. The outer contacts are `c1` and `c4`. For a point star these are disappearance and reappearance. The result includes `peak` and inner contacts where applicable. Check each contact's altitude and `aboveHorizon` flag before planning an observation. A geometric event can occur entirely below the horizon. The older solar, planetary and stellar entry points remain available.
- **Timed Gauquelin sectors.** For body IDs 0–9, interpolate by elapsed time between adjacent rises and sets. Rising starts sector 1 and setting starts 19. Following the [Swiss method numbering](https://www.astro.com/swisseph/swephprg.htm), methods 2 and 3 use the center, 4 and 5 the upper limb. Odd methods use a fixed offset in degrees, defaulting to 34 arcminutes. The fifth argument overrides that offset. Allow 1.25 days on both sides of the date range for crossing searches. An unbracketed polar arc returns null. Use `gauquelinUT` for geometric methods 0 and 1.

### Matched accuracy and speed

[Raw results](benchmarks/local22.json) and [harness](scripts/local-check.mjs). Values are median absolute errors and median wall time for a full warm batch, with five alternating measured rounds. The comparator uses swisseph-wasm 0.1.0 and the same solver, radii, site, clock and refraction choices. Swiss supplies its own directions and sidereal time, with satellite files for the outer planets. Both star calculations use the same HYG inputs.

| Batch | Sizuste error | Swiss error | Sizuste time | Swiss time |
| --- | ---: | ---: | ---: | ---: |
| 770 planet searches, 350 contacts | 3.72 ms | 7.62 ms | 95.62 ms | 606.97 ms |
| 540 star searches, 264 contacts | 4.75 ms | 74.03 ms | 91.53 ms | 522.85 ms |
| 120 center sectors, method 2 | 3.58e-8 | 1.39e-6 | 5.03 ms | 37.85 ms |
| 120 center sectors, method 3 | 3.57e-8 | 1.39e-6 | 4.92 ms | 37.01 ms |
| 120 limb sectors, method 4 | 3.46e-8 | 1.39e-6 | 4.96 ms | 37.62 ms |
| 120 limb sectors, method 5 | 3.88e-8 | 1.38e-6 | 4.93 ms | 35.55 ms |

The separate native Swiss sector calls took 12.90–13.27 ms per batch. Native refraction uses its own atmospheric model. The local occultation comparison measures matched geometry, without timing native Swiss global event searches.

The Python reference uses an independent Horizons grid, ERFA stellar coordinates and WGS84 observer geometry. Five sites were tested at each of 154 planetary and 108 stellar alignments in 2020–29. Both engines recovered all 307 local events and agreed on 1,003 misses. Stars were Antares, Regulus and Spica. Sector errors are in 36-sector units, with 480 cases across ten bodies. TT minus UT was fixed at 69.184 seconds for this comparison. These are numerical checks with shared astronomical inputs. Actual contacts depend on lunar terrain, star coordinates and Earth rotation.

### Phase 22 browser performance

[120 Chrome 159 trials](benchmarks/browser22.json), 30 fresh contexts per engine and profile on localhost. Cold measures transfer through the first validated full chart. The paged browser runtime is byte-identical to Phase 21. These measurements exclude optional features and the full repository download.

| Measurement | Sizuste | Swiss WASM |
| --- | ---: | ---: |
| Desktop cold median / p95 | 26.05 / 31.80 ms | 41.10 / 46.10 ms |
| 4× CPU cold median / p95 | 48.10 / 50.80 ms | 83.25 / 91.80 ms |
| Desktop 2,000 full charts | 80.65 ms | 188.65 ms |
| Desktop 2,000 standard charts | 50.80 ms | 128.85 ms |
| 4× CPU 2,000 full charts | 348.40 ms | 818.15 ms |
| Chart transfer (Brotli) | 1,411,282 B | 2,089,987 B |
| Raw chart runtime | 2,617,012 B | 2,860,923 B |

### Build and reproduce Phase 22

Run `npm ci --ignore-scripts` and `npm run verify`. Edit the TypeScript source, then run `npm run build` to update both generated modules and the browser bundle. Commit the generated outputs with their sources. Verification checks for stale compiler output, compiles an external-style NodeNext consumer and runs the offline tests. Run `node scripts/ephemeris-lab/swiss-centers.mjs` then `node scripts/local-check.mjs` for the matched benchmark and `npm run bench` for Chrome. To regenerate fixtures from the existing global event lists, run `node scripts/events-source.mjs` and `python3 scripts/local-reference.py` with NumPy and pyerfa.

To repeat the migration check against Phase 21, run these commands in a clone with full history. The check compares 6,633 results exactly, covering Western and Vedic charts, time conversion, houses, stars, planetary and horizontal positions and orbital elements at one epoch per year.

```sh
mkdir -p .cache/parity22
git archive b7f3fcabaca6ed6614cee60d9df5fe45d7cc1745 -- '*.mjs' data | tar -x -C .cache/parity22
node scripts/migration-check.mjs
```

## Phase 21 · Lunar contacts and orbital elements

[NatalView PR #130](https://github.com/sandroguras/natalview/pull/130) introduced Phase 20. Phase 21 adds global and local lunar circumstances, plus an optional mass convention for matching JPL Horizons.

```js
import { lunarContactsTT, localLunarEclipseUT, orbitalElementsTT, julianTT } from 'sizuste';

const ut = 2459891.96;
const eclipse = lunarContactsTT(julianTT(ut));
const local = localLunarEclipseUT(ut, { lat: 35, lon: -90 });
const neptune = orbitalElementsTT(2451545, 8, { mass: 'horizons' });
```

Use a seed within six hours of greatest eclipse, between JD 2415021 and 2488434 TT. A miss returns null. For a wider search, take the TT seeds from `findEclipses(startTT, endTT, 'lunar')`. Global `times` includes penumbral P1/P4 and greatest eclipse, plus partial U1/U4 and total U2/U3 when present. Keys are lowercase, with `peak` for greatest eclipse. Local `contacts` retains every phase in time order with TT, UT, geometric altitude and azimuth in degrees and a visibility flag. The event includes `visible` and `crossings` for moonrise and moonset in UT. Visibility uses the upper limb with fixed 34 arcminute refraction and a level horizon. The site changes visibility, while the shadow times remain global.

### Lunar comparison

[Reproducible report](benchmarks/phase21.json) on Node 24.18.0 arm64 against swisseph-wasm 0.1.0. We seeded 459 known lunar eclipses in 1900–2100 at the nearest six hours. Both engines recovered all 1,826 reference contacts without extra phases on these seeds. The comparison uses identical Danjon shadow geometry and TT for both engines. The report separately includes native Swiss times under its own conventions. The reference solves the limb equations in Python using Skyfield and DE440s. Sizuste interpolates separate 12-hour JPL Horizons samples, with general planetary states outside the table windows.

| Absolute error | Sizuste | Swiss matched |
| --- | ---: | ---: |
| Contact median | 2.17 ms | 2.49 ms |
| Contact p95 | 9.41 ms | 11.59 ms |
| Contact maximum | 11.75 ms | 42.33 ms |
| Greatest eclipse median | 2.21 ms | 5.19 ms |
| Local altitude median | 0.00763″ | 0.01200″ |
| Visibility mismatches | 0 / 600 | 0 / 600 |

The last two rows cover contacts and peaks for 24 eclipses in 2020–29 at five sites, using ERFA observer projections and a fixed TT minus UT of 69.184 seconds. The benchmark tests numerical agreement with shared JPL models. Atmospheric shadow edges, terrain, clock uncertainty and weather limit real observations. Rise and set crossings have regression tests only.

### Orbital comparison

Median absolute errors across 486 off-grid JPL Horizons ELEMENTS records. Both engines use the same two-body conversion with the Keplerian GM from the Horizons headers for each body. Swiss uses the Phase 20 satellite files. Sizuste uses its own fixed-frame states. All seven pooled p95 and maximum errors were also lower. The report includes per-body results and vector checks to handle poorly conditioned angles close to circular and coplanar orbits.

| Element | Sizuste | Swiss matched |
| --- | ---: | ---: |
| Ascending node | 0.00366″ | 0.916″ |
| Argument of perihelion | 0.00871″ | 1.135″ |
| True anomaly | 0.00642″ | 0.269″ |
| Mean anomaly | 0.00639″ | 0.272″ |
| Perihelion | 1.48e-8 AU | 2.04e-7 AU |
| Aphelion | 2.58e-8 AU | 2.04e-7 AU |
| Period | 0.0000411 days | 0.000446 days |

Use `{ mass: 'horizons' }` to reproduce this table. The default `system` retains the Phase 20 constants including satellite masses for the outer planets. With that default applied to both engines, Swiss had a smaller median period deviation against Horizons (0.000756 vs 0.000785 days). Different mass conventions change the reference orbit.

### Phase 21 browser performance

[Raw measurements](benchmarks/browser21.json) cover 120 fresh Chrome 159 contexts over localhost, 30 per engine and profile. Cold includes transfer through first validated chart. The optional lunar file adds 572,680 bytes on disk and loads on first lunar contact request. The chart runtime and transfer sizes are unchanged.

| Measurement | Sizuste | Swiss WASM |
| --- | ---: | ---: |
| Desktop cold median / p95 | 25.70 / 28.50 ms | 40.50 / 43.70 ms |
| 4× CPU cold median / p95 | 46.70 / 51.00 ms | 80.15 / 91.10 ms |
| Desktop 2,000 full charts | 79.60 ms | 182.25 ms |
| Desktop 2,000 standard charts | 49.65 ms | 125.15 ms |
| 4× CPU 2,000 full charts | 341.85 ms | 790.85 ms |
| Chart transfer (Brotli) | 1,411,282 B | 2,089,987 B |
| Raw chart runtime | 2,617,012 B | 2,860,923 B |

Warm Node batch medians over seven alternating rounds were 1.31 vs 3.33 ms for 486 orbits and 47.69 vs 327.15 ms for 459 matched lunar searches. The chart startup measurements exclude optional feature initialization. Heliacal visibility, local stellar and planetary contacts, and the wider Swiss catalog remain open comparison areas.

### Reproduce Phase 21

Run `npm ci --ignore-scripts`, `npm run verify`, `node scripts/ephemeris-lab/swiss-centers.mjs` and `node scripts/phase21-check.mjs`. Use `npm run bench` for browser measurements. The offline tests use committed fixtures. To rebuild with the Phase 20 Python dependencies and DE440s kernel, run the following commands. Keep the Phase 14 eclipse fixture as the source of reference peak times.

```sh
node scripts/limb-source.mjs
python3 scripts/pack-limbs.py
node scripts/orbit-source.mjs --angles
python3 scripts/phase21-reference.py .cache/lab/de440s.bsp
```

## Phase 20 · Orbital elements and local solar contacts

The Node APIs keep the [Phase 19 signatures](#phase-19--local-geometry-orbital-elements-and-visual-magnitudes). [NatalView PR #129](https://github.com/sandroguras/natalview/pull/129) introduced Phase 19 with its own compact Explorer data. The following results apply to the library.

### Matched comparisons

Median absolute errors against JPL Horizons. The time columns show median milliseconds per warm batch on Node 24.18.0 arm64. The harness alternates the two engines over nine measured rounds after warmup.

| Quantity | Samples | Sizuste error | Swiss error | Sizuste ms | Swiss ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Semimajor axis (AU) | 477 | 2.37e-8 | 2.64e-7 | 1.24 | 3.41 |
| Eccentricity | 477 | 2.25e-9 | 5.65e-8 | 1.12 | 3.25 |
| Inclination (arcsec) | 477 | 0.000096 | 0.01719 | 1.16 | 3.20 |
| Off-grid semimajor axis (AU) | 486 | 2.68e-8 | 3.40e-7 | 1.16 | 3.18 |
| Off-grid eccentricity | 486 | 2.52e-9 | 5.64e-8 | 1.21 | 3.20 |
| Off-grid inclination (arcsec) | 486 | 0.000156 | 0.01665 | 1.20 | 3.25 |
| Local solar contacts (ms), direct brackets | 48 in 18 searches | 0.040 | 4.426 | 4.45 | 30.91 |

[Full results](benchmarks/geometry20.json) include per-body statistics, native Swiss calls and signed solar residuals. Sizuste also had lower pooled p95 and maximum errors in each row. Individual bodies and epochs can differ. No accuracy ranking is implied for the other elements or for planetary, lunar or stellar contacts.

**Orbits.** Both engines use the same mass parameters and two-body conversion. Swiss uses swisseph-wasm 0.1.0 with satellite files for planetary centers. Sizuste differentiates DE440s Chebyshev fits in the fixed J2000 ecliptic, adding fitted satellite offsets and slow Uranus and Neptune corrections. Mars uses its system barycenter as an approximation to the center. The moving-frame API separately rotates position and velocity into the ecliptic of date. The second set varies the time of day to check interpolation between daily center samples. Both sets cover nine bodies over 1900–2100.

**Solar contacts.** Both sides use the same WGS84 observer, smooth radii, time conversion and contact solver. The runtime interpolates uniform 12-hour Horizons vectors near 694 candidate alignments. The reference independently samples Horizons ten seconds either side of each estimated contact and uses ERFA for the observer. The earlier grid reference gives the same median. Direct p95 and maximum were 0.080 and 0.080 ms for Sizuste versus 7.001 and 9.616 ms for Swiss. One Julian-date floating point step here is about 0.040 ms. These tests measure agreement with a shared JPL model at 18 sites across three eclipses in 2022–2024. Lunar terrain, adopted radii and Earth rotation limit physical prediction accuracy.

### Phase 20 browser performance

[Chrome 159 trials](benchmarks/browser20.json) use 30 fresh localhost contexts per engine and profile. Cold measures transfer through the first validated full chart. The throttled profile simulates 4× CPU slowdown.

| Paged chart | Sizuste | Swiss WASM |
| --- | ---: | ---: |
| Desktop cold median / p95 | 25.50 / 27.60 ms | 40.00 / 44.40 ms |
| Throttled cold median / p95 | 45.60 / 48.90 ms | 79.40 / 88.50 ms |
| Desktop 2,000 full charts | 79.10 ms | 181.05 ms |
| Desktop 2,000 standard charts | 49.15 ms | 124.35 ms |
| Throttled 2,000 full charts | 338.05 ms | 779.05 ms |
| Brotli transfer | 1,411,282 B | 2,089,987 B |
| Raw runtime | 2,617,012 B | 2,860,923 B |

The chart transfer grew by 3 bytes. The optional orbit and limb tables stay off this path. A complete installation includes the new orbit files (3,584,072 B) and solar table (571,856 B), together replacing 8,931,299 B of orbit files. Compressed separately with Node Brotli defaults, these files grew from 1.53 MB to 3.02 MB. The browser size and startup wins apply to chart use only.

### Reproduce Phase 20

Run `npm ci --ignore-scripts`, `npm run verify`, `node scripts/ephemeris-lab/swiss-centers.mjs` and `node scripts/geometry-check.mjs`. Run `npm run bench` separately for Chrome. All test fixtures and runtime tables ship with the repository.

To rebuild from sources, prepare the lab's DE440s kernel in `.cache/lab` and install NumPy, Skyfield and pyerfa. Run the following from the repository root. Remote Horizons solutions can change. Regenerate the older reference inputs as described under Phase 19 before running geometry-reference.py.

```sh
node scripts/ephemeris-lab/centers.mjs
node scripts/ephemeris-lab/outer.mjs
python3 scripts/fixed-orbits.py .cache/lab data
node scripts/limb-source.mjs
python3 scripts/pack-limbs.py
node scripts/orbit-source.mjs
python3 scripts/geometry-reference.py
node scripts/contact-source.mjs
python3 scripts/direct-contacts.py
```

## Phase 19 · Local geometry, orbital elements and visual magnitudes

```js
import {
  julianTT, housesUT, gauquelinUT, orbitalElementsTT, magnitudeTT,
  localEclipseUT, localStarOccultationUT, heliacalUT
} from 'sizuste';

const site = { lat: 32.78, lon: -96.8, height: 0 };
const ut = 2460409.25;
const houses = housesUT(ut, site.lat, site.lon, 'pullen-sr', 'true-pushya');
const sector = gauquelinUT(ut, 1, site);
const mars = orbitalElementsTT(julianTT(ut), 4);
const brightness = magnitudeTT(julianTT(ut), 4);
const eclipse = localEclipseUT(ut, site);
const spica = localStarOccultationUT(2460505.5, { lat: 30, lon: -120 }, 'Spica');
const dawn = heliacalUT(2460310.5, 'Sirius', { lat: 30, lon: 31.2 }, 'dawn');
```

- **Houses and sidereal origins.** The precision `housesUT` API supports **24 choices** including 36 clockwise Gauquelin sectors. The compact chart keeps its 15 systems. The 50 named ayanamshas include `true-revati`, `true-pushya` and `true-aldebaran`, which hold apparent Revati at 359°50′, Asellus Australis at 106° and Aldebaran at 45° respectively. These are live star anchors. A custom browser star callback must resolve the supplied name. See [Astrodienst’s discussion of the conventions](https://www.astro.com/swisseph/swisseph.htm).
- **Gauquelin sectors.** Pass a body ID or catalog name. Method 0 uses ecliptic latitude and method 1 sets it to zero. Results are continuous from 1 up to 37 exclusive, with rising, culmination, setting and lower culmination at 1, 10, 19 and 28. Circumpolar directions return null. No refraction, parallax or actual rise-time calculation enters this geometric definition.
- **Osculating elements.** IDs 2–9 and 14 use heliocentric geometric states, AU, days and the fixed J2000 ecliptic. Phase 20 evaluates these states directly in the fixed frame. `a` and `e` denote semimajor axis and eccentricity. The result includes inclination, ascending node, argument of perihelion, true and mean anomaly, perihelion and aphelion distances and period. The node of a nearly coplanar orbit is poorly conditioned. See [JPL mass parameters](https://ssd.jpl.nasa.gov/astro_par.html).
- **Visual magnitude.** Mercury through Neptune use approximations to [Mallama and Hilton’s visual phase laws](https://www.sciencedirect.com/science/article/pii/S221313371830009X), including an approximate Saturn ring tilt. Pluto uses a linear phase correction. The estimate omits Mars surface rotation and seasonal corrections. Atmospheric extinction is excluded.
- **Local contacts.** Supply a UT seed near a known conjunction, with at least half a day of ephemeris coverage on either side. The search spans ±0.4 day and requires both exterior contacts in the window. A miss returns null. The default target is the Sun. IDs 2–9 select a lunar occultation of a planet. `c1` and `c4` are exterior contacts, `c2` and `c3` are interior contacts where applicable, and `peak` minimizes center separation. Each sample includes `jdUT`, altitude and a geometric `aboveHorizon` flag. For a catalog star the output contains disappearance, closest approach and reappearance. The model uses smooth spherical limbs, a WGS84 site and no terrain or atmosphere. Below-horizon events are retained.
- **Experimental twilight criterion.** `heliacalUT(startUT, star, site, 'dawn' | 'dusk', options)` searches up to 370 days for the first morning or last evening meeting the chosen altitude threshold. Options default to `{ depression: 10, minAltitude: 3 }` in degrees. A missing crossing returns null. The start requires a margin for the preceding date and the full search. This geometric proxy omits contrast, moonlight, observer acuity and weather. The eight example dates in the report differ by about 1–10 days from Swiss atmospheric estimates. No visibility accuracy claim follows.

### Phase 19 browser performance

The optional calculations reuse existing tables. The standalone natal module and its data are unchanged. These measurements cover the paged chart build, excluding optional modules and test fixtures.

| Chrome 159 on localhost, 30 trials per engine and profile | Sizuste | Swiss WASM |
| --- | ---: | ---: |
| Desktop cold median / p95 | 26.60 / 32.70 ms | 43.35 / 46.30 ms |
| 4× CPU throttled cold median / p95 | 46.15 / 50.20 ms | 78.95 / 85.10 ms |
| Desktop 2,000 full charts | 80.40 ms | 184.15 ms |
| Desktop 2,000 standard charts | 49.95 ms | 126.00 ms |
| 4× CPU throttled 2,000 full charts | 339.85 ms | 784.10 ms |
| Brotli transfer | 1,411,279 B | 2,089,987 B |
| Raw runtime | 2,616,989 B | 2,860,923 B |

[Raw trials](benchmarks/browser19.json) use the [Phase 18 browser protocol](#phase-18-browser-performance). Cold includes transfer through the first validated full chart in a fresh context. The measurements apply to this machine and the browser packages. NatalView uses a separate chart loader.

### Phase 19 accuracy and timing

Historical results at [Phase 19](https://github.com/sandroguras/sizuste-ephemeris/tree/ff20ef19425220c5729422bd68fc70a0905ce293).

Median absolute deviations and warm batch times on Node 24.18.0 arm64. Each batch ran nine measured rounds in alternating order after warmup. The comparator is swisseph-wasm 0.1.0. [Full report including per-body errors, p95 and maxima](benchmarks/geometry.json) · [Benchmark code](scripts/geometry-check.mjs) · [Reference generator](scripts/geometry-reference.py).

| Quantity | Values | Sizuste deviation | Swiss deviation | Sizuste ms | Swiss ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Gauquelin sectors | 1,462 | 0.0000000334 | 0.00000128 | 1.73 | 25.88 |
| Carter cusps | 864 | 0.0000000884″ | 0.000368″ | 0.149 | 0.403 |
| Pullen SD cusps | 864 | 0.0000000798″ | 0.000338″ | 0.091 | 0.343 |
| Pullen SR cusps | 864 | 0.0000000808″ | 0.000338″ | 0.178 | 0.321 |
| Visual magnitude | 1,008 | 0.000438 mag | 0.000598 mag | 0.945 | 12.69 |
| Local solar contacts, package defaults | 48 | 4.51 ms | 2.20 s | 3.79 | 11.97 |
| Local solar contacts, shared solver | 48 | 4.51 ms | 4.43 ms | 3.70 | 29.54 |
| Semimajor axis, matched centers | 477 | 0.00000358 AU | 0.000000264 AU | 0.823 | 3.086 |
| Eccentricity, matched centers | 477 | 0.000000343 | 0.0000000565 | 0.782 | 3.037 |
| Inclination, matched centers | 477 | 0.00512″ | 0.0172″ | 0.786 | 2.971 |

**What the comparisons establish**

- Houses use 72 nonpolar cases, ERFA orientation and independent equator projection or polynomial roots. Sector tests use the Sun, Moon and planets in both geometric modes. Very small residuals measure agreement with shared conventions and orientation models. The V magnitudes are [Horizons](https://ssd.jpl.nasa.gov/horizons/) estimates at 29-day intervals during 2020–2029. Swiss had lower median deviations for Mercury and Jupiter and a slightly smaller worst magnitude deviation overall.
- Contact references interpolate Horizons directions and distances, subtract a WGS84 observer at ERFA sidereal time and solve for spherical radii of 695,700 and 1,737.4 km. The 18 sites cover October 2022, October 2023 and April 2024. The native Swiss search finds the next visible eclipse from a day earlier, while Sizuste refines a supplied seed. Different radii and search responsibilities affect both timing and residuals. With identical solver, radii and TT conversion, **Swiss wins median and worst contact error**. This test does not predict observed limb effects or validate stellar contacts.
- Orbit references use Horizons Sun-centered vectors sampled from 1900–2100. The default Swiss elements and planet-center elements differ substantially, especially for Pluto. The table gives the more comparable result using Swiss satellite files, physical centers and the same two-body conversion. Swiss wins semimajor axis and eccentricity. Sizuste has a smaller median inclination deviation and a larger maximum. The full report retains the default API results. Other orbital angles, star anchors and stellar occultations have consistency tests only.

**Reproduction.** Run `npm ci --ignore-scripts`, `npm run verify`, `node scripts/ephemeris-lab/swiss-centers.mjs` and `node scripts/geometry-check.mjs`. Run `npm run bench` separately for Chrome. To regenerate fixtures use `node scripts/events-source.mjs`, `node scripts/magnitude-source.mjs`, `python3 scripts/ephemeris-lab/orbit-reference.py` and `python3 scripts/geometry-reference.py` with NumPy, pyerfa, Skyfield and certifi. Keep the committed Phase 17 house fixtures in place.

**Remaining gaps.** Full [Swiss function coverage](https://www.astro.com/swisseph/swephprg.htm) remains open, including further house conventions, atmospheric heliacal visibility, extended catalogs, continuous geographic eclipse paths and dates outside 1900–2100. See the [current roadmap](BACKLOG.md).

## Phase 18 · Solar time, sky coordinates and crossings

```js
import {
  julianTT, siderealTimeUT, equationOfTime, meanToApparent, apparentToMean,
  rotateSky, toHorizon, fromHorizon, atmosphere, phenomenaTT,
  nextLongitudeTT, nextMoonNodeTT, nextLunarApsisTT, heliocentricCrossingTT
} from 'sizuste';

const ut = 2460310.5, lon = 44.8, lat = 41.7;
const tt = julianTT(ut);
const seconds = equationOfTime(ut);
const localMean = ut + lon / 360;
const apparent = meanToApparent(localMean, lon);
const recovered = apparentToMean(apparent, lon);
const meridian = siderealTimeUT(ut, lon);
const [az, alt] = toHorizon(101, -16, meridian, lat);
const [ra, dec] = fromHorizon(az, alt, meridian, lat);
const ecliptic = rotateSky([ra, dec, 1, 0.2, 0.3, 0], 23.44);
const air = atmosphere({ pressure: 970, celsius: 18, height: 400 });
const observedAltitude = air.apparent(alt);
const mars = phenomenaTT(tt, 4);
const equinox = nextLongitudeTT(tt, 0, 0);
const node = nextMoonNodeTT(tt);
const apsis = nextLunarApsisTT(tt);
const venus = heliocentricCrossingTT(tt, 3, 90);
```

- Sidereal time is an apparent angle in degrees, Greenwich by default. The equation of time is apparent minus mean solar time in **seconds**. Local time conversions take Julian dates and longitude in degrees east. Supply UT1 for Earth rotation. The existing TT approximation and civil-time uncertainties still apply.
- The browser export `sizuste/sky` provides the coordinate and atmosphere functions without tables. Positive rotation takes equatorial to ecliptic coordinates. A three-value position can include three more values for its rates at fixed obliquity. Longitude is undefined at a rotated pole. Horizon azimuth runs north through east. The horizon transformation alone adds neither parallax nor refraction.
- The dry spherical atmosphere takes station pressure in hPa, temperature in °C, height in metres and optional lapse in K/m. `bending` and `geometric` take apparent altitudes of 0–90°. `apparent` inverts the model and returns null below its visible range. Real near-horizon bending depends on local weather. This helper leaves existing rise/set defaults unchanged.
- `phenomenaTT` returns apparent elongation, phase angle, illuminated fraction and angular diameter for IDs 1–9. It uses apparent center directions, distances and mean spherical radii. Ring brightness, magnitudes and retarded illumination are outside this calculation.
- `nextLongitudeTT` searches for the next geocentric Sun (0) or Moon (1) crossing. Heliocentric crossings use geometric longitude for 2–9 and Earth (14), with an optional fourth argument of −1 for previous. Both return a TT Julian date. A lunar node has `jdTT`, `lon` and `ascending`. A lunar apsis has `jdTT`, `kind` and `distance` at an extremum of apparent range. Searches return null at the ephemeris boundary when no event is found.

### Phase 18 comparison

**Median absolute deviations** against [JPL Horizons](https://ssd.jpl.nasa.gov/horizons/) and [ERFA](https://github.com/liberfa/erfa). The [complete report](benchmarks/sky.json) includes maxima, p95 and batch times for all 15 measurements.

| Quantity | Samples | Sizuste | Swiss WASM |
| --- | ---: | ---: | ---: |
| Apparent Greenwich sidereal angle | 1,044 | 0.000000027″ | 0.000286″ |
| Equation of time | 1,044 | 0.0625 ms | 2.961 ms |
| Local mean ↔ apparent, each direction | 1,044 | 0.0805 ms | 2.937 ms |
| Geometric horizon direction | 720 | 0.000000014″ | 0.000147″ |
| Dry refraction | 225 | 0.0392″ | 0.399″ |
| Solar longitude crossings | 120 | 0.0116 s | 1.130 s |
| Lunar longitude crossings | 1,602 | 0.00302 s | 0.0788 s |
| Lunar node crossings | 268 | 0.0565 s | 0.603 s |
| Lunar perigee and apogee | 264 | 0.756 s | 30.78 s |
| Elongation | 900 | 0.000413″ | 0.00735″ |

The [reference generator](scripts/sky-reference.py) interpolates apparent longitudes, latitudes and lunar range rates from 2020–2029 with a separate ten-point polynomial. Crossing targets are 30° apart and searches start shortly before each event. Both engines use the same apsis search on their respective range rates. Heliocentric crossings have forward and reverse consistency tests only. Solar time uses Horizons apparent right ascension, ERFA GAST and a fixed 69.184 s TT offset. The ERFA orientation reference shares the model behind Sizuste’s orientation table.

Equatorial rotations and angular rates agree at floating-point precision. Swiss had a slightly smaller maximum angular-rate residual. Dry refraction compares three precomputed atmospheres against ERFA optical coefficients at 15–89° and 0.57 µm. The Swiss horizon call also computes apparent altitude, while only geometric altitude and azimuth are scored. Disk reference values use the same spherical radii and apparent triangle convention as Sizuste. Phase angle and diameter differences include model choices. These comparisons measure agreement with defined models and do not establish universal observational superiority.

[Benchmark code](scripts/sky-check.mjs) times 15 alternating warm rounds after warmup on Node 24.18.0 arm64 against swisseph-wasm 0.1.0. The Swiss disk comparison calls the WASM function with 20 result slots and a separate error buffer. Run `node scripts/sky-check.mjs` to refresh the report. To rebuild the fixtures first run `node scripts/events-source.mjs` and `python3 scripts/sky-reference.py` with NumPy and pyerfa.

### Phase 18 browser performance

| Chrome 159, 30 samples per engine and profile | Sizuste paged | Swiss WASM |
| --- | ---: | ---: |
| Desktop cold median / p95 | 25.00 / 28.90 ms | 39.75 / 42.60 ms |
| 4× CPU throttled cold median / p95 | 44.70 / 54.70 ms | 78.05 / 82.50 ms |
| Desktop 2,000 full charts | 79.05 ms | 181.40 ms |
| Desktop 2,000 standard charts | 49.10 ms | 124.35 ms |
| 4× CPU throttled 2,000 full charts | 334.00 ms | 771.85 ms |
| Raw chart runtime | 2,616,989 B | 2,860,923 B |
| gzip | 1,654,093 B | 2,217,595 B |
| Brotli | 1,411,279 B | 2,089,987 B |

[Raw trials](benchmarks/browser18.json) · [Harness](scripts/ephemeris-lab/natal/browser.mjs). Cold includes module and table loading over localhost through the first validated 21-point chart. Each run uses a fresh browser context in one Chrome process, with no-store responses and alternating order. Sizuste starts imports and table requests together. Swiss uses its package initializer. Warm timings follow 500 warmups. CPU throttling simulates slower processing. Measurements exclude browser launch, WAN latency, optional features and the rest of NatalView. They compare browser packages, not native Swiss C or full installation sizes.

The paged build transfers about 91 KB more than the historical compact benchmark. It downloads one binary and decodes 255-block sections as needed. A regression checks exact compact/paged results across 4,590 sampled block indices and all 16 channels. No additional astronomical data is required.

## Phase 17 · Houses, sidereal positions and panchanga

```js
import { julianTT, housesUT, ayanamshaTT, siderealPositionTT,
  panchangaTT, panchangaDay, panchangaTransitions } from 'sizuste';

const ut = 2460310.5;
const tt = julianTT(ut);
const site = { lat: 28.61, lon: 77.21 };
const houses = housesUT(ut, site.lat, site.lon, 'sripati', 'lahiri');
const offset = ayanamshaTT(tt);
const moon = siderealPositionTT(tt, 1);
const instant = panchangaTT(tt);
const day = panchangaDay(2460310.5, 5.5, site);
const changes = panchangaTransitions(tt, tt + 1);
```

- Phase 17 added `vehlow`, `equal-mc`, `aries`, `meridian`, `morinus`, `topocentric` (Polich–Page), `alcabitius` and `sripati` for **15 compact systems**. The precision API defaults to tropical Placidus. Longitude is positive east. Supply UT1 for Earth rotation. We approximate TT using the existing UT conversion, ignoring subsecond UT1−UTC. Sidereal houses use longitude subtraction with whole signs taken from the shifted ascendant and Aries starting at 0°.
- The new APIs other than houses default to `lahiri`. Angles are degrees modulo 360. `siderealPositionTT` adjusts longitude and speed for the moving origin. `ayanamshas` lists the available modes. The position functions also accept `tropical`.
- Our P03 convention advances a mean origin by general precession in longitude and adds IAU 2006/2000A nutation. At JD 2435553.5 TT the true offsets are 23°15′00.658″ for `lahiri` and 23°15′ for `icrc`. Mean anchors are 24°02′31.36″ at B1950 for `fagan-bradley`, 22.363889° at JD 2415020.5 for `krishnamurti`, and zero at the named epoch for `j2000` and `b1950`. These are scalar longitude shifts. `true-chitra` instead keeps apparent Spica at 180°. See [conventions and variants](https://www.astro.com/swisseph/swisseph.htm).
- `panchangaTT` returns one-based tithi (1–30), karana (1–60) with name, nakshatra (1–27), pada (1–4), yoga (1–27) and paksha. `panchangaTransitions(startTT, endTT, mode)` returns tithi, karana, nakshatra and yoga boundaries, ordered by TT, with the incoming index. Searches include the start and exclude the end. Both endpoints must fall in 1900–2100.
- `panchangaDay(localMidnightJD, utcOffsetHours, site, mode)` takes the civil date expressed as a midnight JD ending in .5 before applying the fixed offset. It samples at geometric sunrise (topocentric Sun center, zero refraction), with Sunday = 0 for vara. No rise returns null. This implementation covers astronomical limbs. Regional sunrise rules, DST changes within the day, festivals and intercalary month rules are outside this API. See the [Indian national panchang](https://packolkata.imd.gov.in/panchang/en/explanation).
- Node reads the **881,172-byte** orientation table on the first precision call. Planetary states and Spica load their own tables on demand. For a browser bundler, use `createSidereal(bytes, { positionTT, julianTT, fixedStarTT, horizonEvents })` from `sizuste/sidereal` with orientation bytes and the callbacks needed by the selected methods. The standalone chart retains its compact orientation model. Its JS grew by 737 raw bytes and its natal data is unchanged.

### Phase 17 comparison

Median absolute deviations from the specified references and median warm batch times on Node 24.18.0 arm64. Each speed test alternated engines for nine measured rounds after a warmup. The comparator was swisseph-wasm 0.1.0. Startup, file reads and native Swiss C performance are outside this test.

| Batch | Sizuste deviation | Swiss deviation | Sizuste ms | Swiss ms |
| --- | ---: | ---: | ---: | ---: |
| 792 house calls, 9,504 cusps | 0.000000071″ | 0.000267″ | 0.968 | 3.174 |
| 500 Lahiri offsets | 0.000000050″ | 0.140″ | 0.113 | 1.926 |
| 500 Sun + 500 Moon positions with speed, longitude scored | 0.000488″ / 0.00160″ | 0.0927″ / 0.0953″ | 0.829 | 4.103 |
| 1,865 transitions in 2024 TT | 0.00282 s | 0.00809 s | 18.95 | 220.38 |

The house checks use ERFA sidereal time and independent vector geometry at 72 nonpolar sites and epochs. They cover the eight additions plus equal, whole-sign and Porphyry. Aries and whole-sign tied exactly. The remaining four systems were outside this comparison. The orientation table and reference both use ERFA. Very small residuals measure numerical agreement with that model. Real observations also depend on time and location accuracy.

Offset differences include **convention differences**. Six origins are checked against our stated anchors with ERFA precession, with True Chitra tested separately. The 2020–2029 longitude reference uses geocentric apparent JPL Horizons directions and our Lahiri convention. Applying the same reference offset to both engines gives median Sun/Moon deviations of 0.000488″ / 0.00160″ for Sizuste and 0.0469″ / 0.0442″ for Swiss. Shared underlying ephemerides and frame choices limit what these results imply about absolute accuracy.

The same crossing search runs on each engine. The separate reference solves ten-point interpolated Horizons longitudes with Newton iteration. Median timing deviations in milliseconds (Sizuste / Swiss) were tithi 2.33 / 4.75, karana 2.37 / 4.75, nakshatra 3.34 / 175 and yoga 4.18 / 321. Tithi and karana cancel the offset and overlap at every tithi boundary. Nakshatra and yoga depend on the offset. No claim about observed sunrise or agreement with every regional calendar follows from these tests.

[Full results with p95 and maxima](benchmarks/indic.json) · [Benchmark](scripts/indic-check.mjs) · [Reference generator](scripts/indic-reference.py)

After `npm ci`, run `node scripts/indic-check.mjs` against the committed fixtures. To regenerate the inputs use `node scripts/events-source.mjs` (Horizons access), then `python3 scripts/indic-reference.py` and `python3 scripts/orientation.py` with NumPy and pyerfa installed.

## Fixed stars, proper motion and minor planets

```js
import { starCatalog, propagateStar, fixedStarTT, findStarOccultations, asteroidTT } from 'sizuste';

const sirius = starCatalog().HYG32263;
const mean = propagateStar(sirius, 2460310.5);
const apparent = fixedStarTT(2460310.5, 'Sirius');
const spica = findStarOccultations('Spica', 2451544.5, 2462502.5);
const eros = asteroidTT(2460310.5, 433);
```

Use TT Julian days from 2415020.5 inclusive to 2488434.5 exclusive. The 1,784-entry [HYG catalog](data/STARS.md) accepts HYG keys, unique names and the [listed catalog aliases](docs/API.md#catalog-identifiers). Supply a custom J2000 ICRS row with `ra` and `dec` in degrees, optional `pmRa` (including cos δ) and `pmDec` in milliarcseconds per Julian year, `parallax` in milliarcseconds and `radialVelocity` in km/s. Omitted motion terms default to zero.

- `propagateStar(row, jdTT)` advances the barycentric direction in fixed ICRS axes, including perspective from radial velocity. It assumes rectilinear motion.
- `fixedStarTT(jdTT, keyOrRow)` returns apparent geocentric RA, declination, longitude and latitude in degrees of date. It includes parallax, solar deflection, aberration and IAU 2006/2000A orientation.
- `findStarOccultations(keyOrRow, startTT, endTT)` finds global lunar occultations of a point source, including the start and excluding the end. Results include maximum `jdTT`, signed `gamma`, `beginTT` and `endTT`. A frame correction aligns the star with the lunar model. Contacts use a spherical 1,737.4 km Moon and projected WGS84 Earth. Local visibility, lunar terrain, binaries and finite stellar diameters are outside this model.
- `asteroidTT(jdTT, number)` uses numbered minor planets in a separate namespace. It returns apparent RA, declination, ecliptic longitude, latitude and distance in AU. Supported numbers are **5 Astraea, 6 Hebe, 7 Iris, 10 Hygiea, 16 Psyche and 433 Eros** plus **8 Flora, 9 Metis, 11 Parthenope, 12 Victoria, 15 Eunomia, 19 Fortuna, 29 Amphitrite and 52 Europa** with the Phase 26 extension.

The optional data adds 9,936,759 bytes to a complete installation. Node loads the catalog (95,835 bytes), stellar frame (4,699,584 bytes) and individual asteroid files (734,480 bytes each, Eros 1,468,940) on demand. Browser callers can pass Uint8Array data to `stellarModel(bytes)` and `asteroidModel(id, bytes)` from `sizuste/stellar`. The standalone natal chart bundle remains unchanged.

### Phase 16 comparison

Absolute differences from the reference, in milliarcseconds (mas) or seconds. [Full measurements and raw timing runs](benchmarks/stellar.json) · [Inputs, attribution and reproduction](data/STARS.md)

| Measure | Samples | Sizuste median | Swiss median | Sizuste worst | Swiss worst |
| --- | ---: | ---: | ---: | ---: | ---: |
| Apparent star direction, mas | 368 | 0.00157 | 0.568 | 0.00404 | 1.585 |
| Motion displacement, mas | 368 | <0.000001 | 0.00262 | 0.000013 | 0.151 |
| Global stellar occultation maximum, s | 305 | 0.000845 | 0.369 | 0.00861 | 7.770 |
| Additional asteroid direction, mas | 1,584 | 0.251 | 76.04 | 72.41 | 1,121.53 |

Both engines received identical star rows. For 16 stars at 23 epochs, we compared apparent directions to ERFA and measured the error in the vector displacement between each moving star and a stationary twin with the same parallax. This isolates motion propagation from most frame differences. Both engines matched all 305 reference occultations of Aldebaran, Regulus, Spica and Antares in 2000–2029. Swiss native global maxima were converted from UT with Swiss ΔT. Peak definitions and adopted frames can differ.

The six asteroid models interpolate JPL Horizons at one-day spacing for Eros and two-day spacing for the others. Validation used 266 off-grid samples each. The common comparison includes 264 per asteroid, excluding two epochs per object beyond the shared short-file cutoff. Near the Sun, rapidly changing light deflection can increase interpolation error.

Warm median batches took **0.46 vs 3.48 ms** for 368 apparent star positions, **0.64 vs 14.99 ms** for 1,584 asteroid positions and **142.29 vs 576.71 ms** for the four occultation searches. Six alternating runs on one Mac with Node 24.18.0 followed a warmup. Timings exclude initialization and include the swisseph-wasm 0.1.0 bridge.

These comparisons measure numerical agreement. Sizuste shares ERFA rotation models and JPL inputs with the references. Catalog errors, different asteroid orbit solutions and physical limb effects can dominate the differences. The tests cannot establish observed timing or sky accuracy at these precisions.

## Conjunctions and occultations

```js
import { findConjunctions, findOccultations, findMutualOccultations } from 'sizuste';

const start = 2458849.5, end = 2462502.5; // 2020–2029 TT
const jupiterSaturn = findConjunctions(5, 6, start, end);
const moonOverMars = findOccultations(4, start, end);
const venusOverJupiter = findMutualOccultations(3, 5, 2475611, 2475613);
```

All three functions return time-ordered events with a `jdTT` in the half-open interval [start, end). Pass **Terrestrial Time** Julian days in 2415020.5–2488434.5. Contacts may extend beyond the requested interval. Browser callers can import the equivalent `searchConjunctions`, `searchOccultations` and `searchMutualOccultations` from `sizuste/events` with a compatible `positionTT` callback as the first argument. The functions reuse the existing motion data.

- **Conjunctions** use equal apparent geocentric ecliptic longitude of date, for two distinct IDs 0–9. The result includes longitude, center separation in degrees and signed relative longitude speed in degrees/day. Splitting a bracket at relative stations preserves paired crossings during retrograde motion. Closest approach and equal right ascension can occur at different times.
- **Lunar occultations** use the Moon in front of a planet (2–9). Maximum minimizes the distance of the planet–Moon axis from Earth's center. The result includes signed `gamma` in Earth radii, `type` (total or partial at maximum) and global first and last contact (`beginTT`, `endTT`). A smooth cone tangent to the WGS84 ellipsoid determines global contact. No observer-specific visibility, daylight, terrain, lunar mountains or rings are modeled.
- **Mutual planetary occultations** search for overlap of two planetary disks (2–9) as seen from Earth's center. The result includes the foreground ID, minimum center separation in degrees and external contacts, which can be null if unbracketed. Near-grazing events can depend on adopted radii and viewing location. The Venus–Jupiter example is checked against a separate 10-second Horizons scan.

### Phase 15 comparison, 2020–2029 TT

Both engines found all 154 lunar occultations and 1,494 conjunctions with zero unmatched events. The latter include 201 planet–planet, 1,041 Moon–planet and 252 Sun–body events. Mutual planetary occultations are outside this comparison.

| Absolute time difference from Horizons-derived reference | Sizuste median | Swiss median | Sizuste p95 | Swiss p95 | Sizuste max | Swiss max |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Global lunar occultation peak | 2.29 ms | 812 ms | 5.35 ms | 4,958 ms | 9.29 ms | 8,764 ms |
| All longitude conjunctions | 2.57 ms | 12.96 ms | 14.20 ms | 560 ms | 237 ms | 8,154 ms |
| Planet–planet conjunctions only | 7.44 ms | 181 ms | 34.40 ms | 2,251 ms | 237 ms | 8,154 ms |

A separate NumPy program interpolates ten points from [JPL Horizons](https://ssd.jpl.nasa.gov/horizons/) at six-hour spacing for the Moon and twelve-hour spacing for other targets. It independently solves longitude crossings and uses a shrinking quadratic fit for occultation maxima. For solar conjunctions and nearby pairs within 5° of solar longitude at the nearest sample, 335 roots were refined with direct Horizons samples one minute to each side. The first coarse run showed interpolation artifacts close to the Sun. All 308 global contacts were within 0.20 seconds of the separate projected-limb calculation.

Swiss native global occultations use `lun_occult_when_glob` with flag 2 and Swiss ΔT converted to TT. Peak definitions matter. Running Sizuste’s search on **Swiss center positions** brought the Swiss median to **11.65 ms** and maximum to **152 ms**. Conjunctions use the same solver for both engines with Swiss flag 258 and center corrections for Jupiter through Pluto. The reference shares JPL models with Sizuste. These are numerical agreement tests on a development interval, with no claim of millisecond observational accuracy or full-range completeness.

Median warm decade searches on one Mac with Node 24.18.0 took 39.73 vs 170.41 ms for lunar occultations and 127.30 vs 2,389.15 ms for all 45 conjunction pairs. Four alternating runs followed a warmup, excluding initialization. Swiss timings include the swisseph-wasm 0.1.0 JavaScript bridge. [Detailed results](benchmarks/events.json) include the control and differences by pair group.

Run `npm test` offline. To regenerate the reference and benchmark in a fresh checkout, install NumPy and run the following commands. Horizons and the optional Swiss comparison files require network access. The runtime uses neither service.

```sh
npm ci
node scripts/events-source.mjs
python3 scripts/events-reference.py
node scripts/events-refine.mjs
node scripts/mutual-reference.mjs
mkdir -p .cache/lab
node scripts/ephemeris-lab/swiss-centers.mjs
node scripts/events-check.mjs
```

## Global eclipses

```js
import { findEclipses } from 'sizuste';

const events = findEclipses(2460310.5, 2460676.5); // calendar year 2024 in TT
const solar = findEclipses(2460310.5, 2460676.5, 'solar');
```

`findEclipses(startTT, endTT, kind = 'both')` searches from 1900 through 2100. Both arguments are Julian days in **Terrestrial Time** (2415020.5 ≤ start < end ≤ 2488434.5). The start is inclusive and the end exclusive. Browser users can pass a compatible state function to `searchEclipses(positionTT, startTT, endTT, kind)` from `sizuste/eclipses`.

Each result has `kind` (solar or lunar), `type`, `jdTT` at greatest eclipse and `gamma`, the signed axis offset in equatorial Earth radii, positive north. Solar types are partial, total, annular and hybrid. Lunar types are penumbral, partial and total. These predictions describe global events. Local visibility, path maps and contact times are outside this API.

The solver refines each new or full Moon and minimizes the perpendicular distance from Earth's center to the solar shadow axis or from the Moon's center to Earth's shadow axis. Solar classification uses the projected WGS84 ellipsoid and tests changes of cone sign along borderline central paths. Lunar classification uses an approximate enlarged shadow. Limb topography and atmospheric variability can affect borderline classifications. The solver uses existing state tables and reads no event catalog at runtime.

### Eclipse results for 1900–2100

Both engines independently found all 454 solar and 459 lunar events in the [NASA solar](https://eclipse.gsfc.nasa.gov/SEcat5/SEcatalog.html) and [lunar](https://eclipse.gsfc.nasa.gov/LEcat5/LEcatalog.html) catalogs without extra events. Sizuste matched all 913 broad types. Swiss classified two NASA annular events as hybrid. These are regression results on the development set, including the grazing partial solar eclipse of January 5, 1935.

| Absolute timing difference | Sizuste median | Swiss median | Sizuste p95 | Swiss p95 | Sizuste max | Swiss max |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Solar vs NASA, s | 0.241 | 0.643 | 0.485 | 6.155 | 0.541 | 9.710 |
| Lunar vs NASA, s | 1.291 | 2.117 | 7.021 | 5.888 | 15.375 | 10.874 |
| Solar vs DE440s geometry, s | 0.0011 | 0.610 | 0.0032 | 6.193 | 0.0049 | 9.605 |
| Lunar vs DE440s geometry, s | 0.0012 | 0.483 | 0.0035 | 1.630 | 0.0059 | 4.665 |

Swiss led on lunar p95, maximum and RMS differences against NASA. NASA publishes whole seconds. The separate Skyfield calculation uses DE440s apparent vectors and a quadratic minimum seeded by the NASA date. It shares Sizuste’s underlying JPL model and geometric definition. Millisecond agreement measures implementation consistency. Neither comparison establishes observed timing accuracy. Definitions of maximum, adopted radii and lunar motion models can differ.

Median warm searches over the full interval took **27.24 vs 283.22 ms** for solar and **24.37 vs 152.69 ms** for lunar on one Mac running Node 24.18.0. Eight alternating runs followed one warmup per engine. Initialization and file loading are excluded. The comparator was swisseph-wasm 0.1.0 with Swiss DE431 planet and Moon files, flag 2, global searches and Swiss ΔT converted to TT. Events were paired within half a day.

- Run `npm test` for offline regression checks. After `npm ci`, run `node scripts/eclipse-check.mjs` to regenerate [the comparison](benchmarks/eclipses.json).
- To refresh the test fixture, install Skyfield 1.55 and NumPy, then run `LC_ALL=C python3 scripts/eclipse-reference.py /path/to/de440s.bsp` with [JPL DE440s](https://ssd.jpl.nasa.gov/ftp/eph/planets/bsp/de440s.bsp). The script caches NASA catalog pages in `.cache`. Each row stores NASA TT, type, gamma and the Skyfield TT minimum.

## Observer positions and events

```js
import { skyFrame, horizontalPosition, horizonEvents } from 'sizuste';

const site = { lat: 51.5, lon: 0, height: 0 };
const midnight = 2451544.5; // 2000-01-01 00:00 UT
const frame = skyFrame(midnight, site.lon);
const moon = horizontalPosition(midnight, 1, site);
const sunEvents = horizonEvents(midnight, midnight + 1, 0, site);
const mars = horizonEvents(midnight, midnight + 1, 4, site, {
  horizon: 2, limb: 'center', refraction: 0
});
```

- `skyFrame(jdUT, lon = 0)` returns the TT Julian day, true obliquity, nutation in longitude and local apparent sidereal angle in degrees.
- `horizontalPosition` uses geodetic latitude, east longitude and optional WGS84 height in meters (−500 to 10,000). It returns topocentric RA, declination, distance in AU, hour angle, angular semidiameter, geometric altitude and azimuth clockwise from north. Azimuth is null directly overhead or underfoot.
- `horizonEvents` searches up to 32 days. Both endpoints must be in range. Results include the start and exclude the end. Each record has `jd` in UT, `type`, `altitude` and `azimuth`. Types include `rise`, `set`, `transit` (upper meridian) and `lowerTransit`. A circumpolar object can transit without rising or setting.
- Solar searches also report civil, nautical and astronomical dawn and dusk at geometric center altitudes of −6°, −12° and −18° ([USNO definitions](https://aa.usno.navy.mil/faq/RST_defs)). Set `twilight: false` to omit them.
- Rise and set use a level horizon, fixed 34′ refraction and the upper limb for Sun and Moon or center for planets. Override `horizon` and `refraction` in degrees and select `upper`, `center` or `lower` for `limb`. Height affects parallax. Apply horizon dip or local obstructions separately. Weather, diurnal aberration and measured Earth rotation corrections are omitted. Grazing contacts without a crossing may be absent.

The Node API loads the existing motion tables on demand. Browser clients can pass an initialized `skyFrame` and an equatorial-capable `positionTT` to `createObserver` from `sizuste/observer`.

### Observer validation

The largest angular separation from [JPL Horizons](https://ssd.jpl.nasa.gov/horizons/) was **0.745 arcseconds** rounded, over 130 airless directions sampled every two hours on April 8–9, 2024 UT. Each of ten bodies used one of four sites. Run `npm test` offline or refresh the fixture online with `node scripts/observer-reference.mjs`.

After `npm ci`, run `node scripts/observer-check.mjs` to compare with Swiss using center crossings and zero refraction. This measures agreement across ten bodies, three dates and three sites. It does not establish which engine is more accurate.

| Event | Samples | Median absolute difference | Largest difference |
| --- | ---: | ---: | ---: |
| Rise | 90 | 0.002 s | 0.054 s |
| Set | 90 | 0.002 s | 0.070 s |
| Upper transit | 90 | 0.018 s | 0.101 s |
| Lower transit | 90 | 0.019 s | 0.699 s |

## Benchmarks

### Full chart performance (before observer support)

The comparator is the bundled `swisseph-wasm@0.1.0` (Swiss 2.10.03). Both builds run the same chart and aspect code. Only the ephemeris changes. These are medians of six alternating runs on an Apple M3 Max in headless Chrome 159. A warm batch uses 2,000 distinct inputs after 500 warmups. Cold includes loopback transfer, initialization and the first full chart.

| Measurement | Sizuste | Swiss | Result |
| --- | ---: | ---: | ---: |
| Desktop, 2,000 full charts | 78.30 ms | 182.25 ms | 2.33× throughput |
| Desktop, 2,000 standard charts | 49.25 ms | 125.35 ms | 2.55× throughput |
| 4× CPU throttling, 2,000 full charts | 328.60 ms | 773.35 ms | 2.35× throughput |
| Desktop, cold | 39.55 ms | 40.50 ms | 0.95 ms faster |
| 4× CPU throttling, cold | 98.05 ms | 77.50 ms | 20.55 ms slower |
| Raw runtime | 2,560,733 B | 2,860,819 B | 10.5% smaller |
| gzip | 1,495,543 B | 2,217,525 B | 32.6% smaller |
| Brotli | 1,320,433 B | 2,089,927 B | 36.8% smaller |

[Standalone rerun](benchmarks/standalone-rerun.json) · [Initial lab run](benchmarks/natal-browser.json) · [Browser harness](scripts/ephemeris-lab/natal/browser.mjs)

The throttled profile simulates CPU slowdown on the same Mac. Physical phones and wide-area network latency were not tested. Size covers both chart builders and the required runtime assets. It excludes decoded memory, development dependencies and the optional full state and orbit tables. The full repository is larger. Swiss covers a broader set of calculations.

### Longitude agreement with JPL Horizons

We compared apparent geocentric ecliptic longitude at **493 held-out TT epochs × 15 bodies** against [Horizons quantity 31](https://ssd.jpl.nasa.gov/horizons/manual.html). All errors below are absolute arcseconds. The enhanced Swiss comparison adds five satellite files for planet-center corrections from Jupiter to Pluto.

| Engine | Median | 95th percentile | Maximum |
| --- | ---: | ---: | ---: |
| Sizuste | 0.00242″ | 0.02078″ | 0.06372″ |
| Swiss bundled | 0.10835″ | 0.61455″ | 6.28856″ |
| Swiss with centers | 0.10849″ | 0.61455″ | 6.28856″ |

Sizuste shares JPL models with the reference. Chiron and the asteroids use separate Horizons fitting epochs. These results measure agreement with JPL conventions. They cannot establish independent observational accuracy or the accuracy of derived chart points. [Per-body results](benchmarks/chart-check.json) · [Held-out data](tests/fixtures/natal-test.json)

### Retrograde stations and compatibility

The Node API loads a 113,460-byte station table with the full planetary state on the first call to `positionTT`. The standalone browser chart bundle is unchanged. All 3,660 Mercury–Pluto reversals over 1900–2100 matched the Phase 12 NatalView station times in a direct cross-check. Run `npm test` to check the direction, derivatives and [original 64-event fixture](tests/fixtures/stations.json).

The table contains the last 113,460 bytes of the [Phase 12 common model](https://github.com/sandroguras/natalview/blob/744c514593a1a60f33fb25e4feebb3543e70bd8d/static/sky-1f2298541545e62a060c0e0c4e465e26f5b375b13481c93791efa3bb8f89518c.bin). To regenerate it, follow the [JPL sampling and packing instructions](https://github.com/sandroguras/natalview/tree/744c514593a1a60f33fb25e4feebb3543e70bd8d/scripts/phase12) and extract that suffix from `.cache/core12.bin`. Verify the digest against data/SHA256SUMS.

Before this refinement, on 128 held-out reversals from Mercury through Pluto, median absolute timing differences were **6.60 s** for Sizuste, **35.41 s** for bundled Swiss and **9.83 s** for Swiss with centers. Changing reference sampling moved individual station estimates by up to 278 seconds. Swiss with centers had lower median errors for Mars and Jupiter. [Station methodology](scripts/ephemeris-lab/README.md) · [Raw results](benchmarks/states-final.json)

Across 280 synthetic inputs, seven house systems and two zodiacs, all **82,320** point comparisons agreed on sign, house and retrograde status. Fourteen of 3,920 configurations disagreed on a Moon–Jupiter square at the 8° cutoff, all at the same instant. The largest cusp difference was 164.41″ in Koch. [Chart validation details](scripts/ephemeris-lab/natal/README.md)

## NatalView integration

[NatalView Phase 12](https://github.com/sandroguras/natalview/pull/121) runs charts, the API and Time Explorer without a Swiss Ephemeris runtime dependency. Its app-specific tables load in two parts. Ordinary charts use the same download across birth dates. Maps and extended searches can fetch additional data. The standalone library above retains its 1900–2100 range.

| NatalView benchmark | Sizuste | Swiss only |
| --- | ---: | ---: |
| Cold initialization | 17.05 ms | 38.75 ms |
| Time through first complete chart | 27.05 ms | 40.75 ms |
| 500 complete charts after warmup | 31.25 ms | 48.95 ms |
| Full chart page transfer, Brotli | 1,807,242 B | 2,654,263 B |
| Median longitude error against JPL, 9,030 samples | 0.00316″ | 0.42488″ |

Timings are medians from Chrome 159 on one Mac over localhost. The transfer figures cover the ordinary chart page. The longitude comparison uses the updated station records. Both the model and reference use JPL Horizons, which limits conclusions about absolute accuracy.

Station timing depends on the reference fit. Sizuste led on 192 densely sampled events (1.99 vs 18.16 seconds median error) and on the earlier 64-event fit (7.74 vs 8.73 seconds). The latter is sensitive to rounding. On 256 additional events the dense hourly-grid median was 2.59 vs 22.74 seconds. Phase 11 scored 2.26 seconds there but had a larger 95th percentile error. All 1,484 Explorer checks passed. Lunar distance, eclipse timing and Sirius visibility met the original limits. The catalogue and solar checks use HYG and JPL DE440s references, respectively. See the [measurements and reproduction steps](https://github.com/sandroguras/natalview/tree/744c514593a1a60f33fb25e4feebb3543e70bd8d/scripts/phase12).

## Reproduce the results

```sh
npm test                 # Offline, committed data, no dependencies
npm ci --ignore-scripts  # Pinned development tools
npm run verify           # Rebuild the module, run tests and check for drift
npm run bench            # Local Google Chrome required
npm run accuracy         # Fetch Horizons test epochs and Swiss comparison files
```

The last two commands write fresh reports under `.cache/lab/`. The committed [benchmark archive](benchmarks/) stays unchanged. Run in a fresh checkout for new Horizons responses. Live reference solutions can change. Asset hashes are in [SHA256SUMS](data/SHA256SUMS).

To regenerate the tables, follow the [planetary build instructions](scripts/ephemeris-lab/README.md) and the [natal build instructions](scripts/ephemeris-lab/natal/README.md). The Python pipeline samples [JPL DE440s](https://ssd.jpl.nasa.gov/ftp/eph/planets/bsp/), uses Skyfield and ERFA with [USNO Earth orientation data](https://maia.usno.navy.mil/ser7/finals.all), fits overlapping Chebyshev series and packs their coefficients. The JavaScript evaluator differentiates the series and overlap weights. Swiss is used only for development comparisons.

## Contributing

Include a minimal synthetic example, the time scale, reference source, expected value and tolerance with numerical changes. Run the offline tests and include raw timings for performance claims. Keep real birth information out of issues and fixtures.

## License

Sizuste Ephemeris is released under the [GNU General Public License version 3 only](LICENSE) (`GPL-3.0-only`), without warranty. The chart code originated in NatalView. The [adapted HYG star catalog and derived fixtures](data/STARS.md) retain CC BY-SA 4.0. Third-party tools and upstream data retain their own terms. Swiss Ephemeris binaries and data are excluded from this repository.
