# Planetary states and retrograde stations

The prototype had smaller median station timing errors on two sets of dates selected from [JPL Horizons](https://ssd.jpl.nasa.gov/horizons/manual.html). Both engines use Terrestrial Time (TT). The results measure agreement with JPL conventions and models. They do not establish observational accuracy.

## Station timing

Each entry gives median / 95th percentile / maximum absolute seconds from reference. The bundled Swiss WASM engine uses flag 258. The center comparison adds [SEFLG_CENTER_BODY](https://www.astro.com/swisseph/swephprg.htm) for Jupiter through Pluto with five [satellite files](https://github.com/aloistr/swisseph/tree/master/ephe/sat) loaded into the virtual filesystem.

| Sample | Prototype | Swiss bundled | Swiss with centers |
| --- | ---: | ---: | ---: |
| Development, 128 | 6.76 / 140 / 291 | 43.80 / 2,498 / 4,133 | 11.55 / 308 / 1,503 |
| Held out, 128 | 6.60 / 162 / 219 | 35.41 / 2,319 / 3,962 | 9.83 / 216 / 1,275 |
| Held out, wider spacing | 5.04 / 66 / 143 | 28.24 / 2,338 / 3,778 | 7.46 / 168 / 1,110 |

A two-day scan of Horizons apparent longitudes from 1900 through 2100 identified 3,659 reversals. The prototype and bundled Swiss each matched all events with the same direction within 1.5 days. This checks completeness at that cadence. For precise comparisons we selected 16 events per planet from Mercury through Pluto by rank at two different offsets. The second set was fetched after finishing the model. All 128 intervals contained a speed zero in all three engines. Mars and Jupiter had slightly smaller median errors with Swiss centers on this set.

For each reference window we differentiated a quartic through five unwrapped geocentric longitudes spaced 0.05 days apart and solved for zero speed by bisection. Repeating at 0.1 days moved reference times by 3.64 seconds at the median and up to 278 seconds. Treat individual differences, especially for the outer planets, as estimates. The earlier 64-event sample centered on Swiss stations still slightly favors Swiss at the median, 8.13 versus 8.26 seconds. Its 95th percentile improved from 31.20 minutes in phase two to 2.40 minutes for the prototype, compared with 30.70 minutes for Swiss.

## Other coordinates

Median absolute differences on 160 additional held-out TT positions, 16 per body, against Horizons observer quantities 2, 20 and 31. Angular speeds use centered differences. Reported range rate and the derivative of apparent distance can differ by convention.

| Output | Prototype | Swiss bundled | Swiss with centers |
| --- | ---: | ---: | ---: |
| Longitude, arcseconds | 0.00131 | 0.08614 | 0.08432 |
| Latitude, arcseconds | 0.00181 | 0.03007 | 0.03154 |
| Longitude rate, arcseconds/day | 0.00136 | 0.00319 | 0.00206 |
| Latitude rate, arcseconds/day | 0.00165 | 0.01529 | 0.01251 |
| Right ascension, arcseconds | 0.00318 | 0.08939 | 0.08783 |
| Declination, arcseconds | 0.00503 | 0.01608 | 0.01442 |
| Distance, km | 0.956 | 4.144 | 0.881 |
| Range rate, m/s | 0.045 | 4.868 | 4.868 |

The 6,480 earlier TT positions produced a maximum prototype longitude difference of 0.0251″. Lunar illuminated fraction differed from Swiss by at most 0.0000011 on 201 dates. Optional geometric heliocentric XYZ states covered Earth and Mercury through Pluto. Across 1,908 geometric Horizons vectors transformed to the same moving frame the largest differences were 17.06 km and 0.27 m/s. Direct comparisons with Swiss reached 19,680 km and 41.89 m/s on Pluto. The optional output uses a moving-frame derivative and updated planet centers. Verify conventions before using it in place of Swiss.

## Runtime and coverage

On an Apple M3 Max with headless Chrome 159 and swisseph-wasm 0.1.0 (Swiss 2.10.03), 100,000 warm calls took 37.3 ms versus 262.0 ms. A mobile viewport with 4× CPU throttling took 167.5 ms versus 1,121.7 ms. These are medians of seven alternating rounds after two warmups. Each call consumes the six ecliptic state components and retrograde flag. The benchmark excludes equatorial conversion, orbit tables and station search. Phone hardware was not tested.

The core downloaded 1,909,683 Brotli bytes versus 2,086,884 for bundled Swiss, including JS. The optional orbit tables add 1,528,297 bytes. The uncompressed core is about 11 MB and expands to about 21 MB of double coefficients. One desktop loopback cold start took 51 ms versus 33 ms. Deployment compression and startup deserve separate tests. The Swiss center files are only used for the additional accuracy comparison.

## Model

Skyfield samples DE440s. ERFA uses IAU 1976 precession, IAU 1980 nutation and USNO corrections for the observer frame. Daily geometric JPL center vectors provide harmonic displacements for Jupiter through Pluto. Separate 50-day geometric samples align Uranus and Neptune with updated Horizons orbits. The model shares data with its reference. No Swiss results or observer test longitudes enter the fit.

Every 16 days we fit 18 Chebyshev coefficients with a day of overlap. The evaluator differentiates the series, blending weights and planet-center projection. The generator preserves extra precision near candidate reversals. It stores shared nutation once and differences integer coefficients before compression. The simple solar deflection switch can be discontinuous at exact limb contact. Future UTC assumes no new leap seconds.

Use makeMotion(metadata, bytes) with a TT Julian date, body index from metadata.names and optional true for equatorial output. Angles are degrees, range is AU and rates are per day. Use findStations for Mercury through Pluto and makeHeliocentric for the optional XYZ table (Earth ID 14). The planetary state module excludes houses, asteroids, lunar nodes, sidereal zodiacs and eclipse prediction. See the [natal chart module](natal/README.md) for chart calculations.

## Reproduce from the repository root

Use Node from .tool-versions and the committed npm lockfile. All generated outputs and the isolated Python environment stay in the ignored cache. Horizons queries use only synthetic dates and run sequentially. Live reference data can change.

```sh
npm ci --ignore-scripts
mkdir -p .cache/lab
uv venv --python 3.12 .cache/lab/env
uv pip install --python .cache/lab/env/bin/python skyfield==1.55 numpy==2.6.0 jplephem==2.24 pyerfa==2.0.1.5
curl -fLsS https://maia.usno.navy.mil/ser7/finals.all -o .cache/lab/finals.all
curl -fLsS https://ssd.jpl.nasa.gov/ftp/eph/planets/bsp/de440s.bsp -o .cache/lab/de440s.bsp
echo 'c1c7feeab882263fc493a9d5a5b2ddd71b54826cdf65d8d17a76126b260a49f2  .cache/lab/de440s.bsp' | shasum -a 256 -c -
node scripts/ephemeris-lab/centers.mjs
node scripts/ephemeris-lab/outer.mjs
.cache/lab/env/bin/python scripts/ephemeris-lab/fit_centers.py
.cache/lab/env/bin/python scripts/ephemeris-lab/generate.py
node scripts/ephemeris-lab/state-reference.mjs
node scripts/ephemeris-lab/state-reference.mjs --final
node scripts/ephemeris-lab/swiss-centers.mjs
node scripts/ephemeris-lab/state-check.mjs
node scripts/ephemeris-lab/state-check.mjs --final
.cache/lab/env/bin/python scripts/ephemeris-lab/orbit-reference.py
node scripts/ephemeris-lab/check-orbits.mjs
node scripts/ephemeris-lab/horizons.mjs
node scripts/ephemeris-lab/horizons.mjs --validation
node scripts/ephemeris-lab/horizons.mjs --stress
node scripts/ephemeris-lab/motion-reference.mjs
node scripts/ephemeris-lab/bench.mjs
node scripts/ephemeris-lab/limb.mjs
# Optional, with Chrome installed locally
node scripts/ephemeris-lab/browser.mjs
```

See .cache/lab/results.json for per-body errors, signed medians and raw timings. The benchmark reports tolerance misses without suppressing further measurements.

The USNO file changes daily. This run used SHA-256 f0aafb1aaaeb96a8994206736b6a57251c4d5ae9c7cd3928051c2ac12646ab43. The motion script reuses cached responses. Use a fresh cache to refresh reference data. Browser and contact results are in browser.json and limb.json beside results.json.

The two state reports are states.json and states-final.json. Arrays give sample count, median, p95 and maximum. The orbit-report.json file includes the station counts, optional asset size and orbit checks. All generated files stay local.
