# Phase 4 · Offline natal charts

Run `node example.mjs` in the extracted package with Node 24. The example uses synthetic data. Supply a Julian day in UT, latitude and east-positive longitude in degrees. Convert local civil time first. Coverage runs from 1900 through 2100 inclusive. Exact poles are excluded.

The three runtime files are standalone.mjs, natal.json and natal.bin. The bundle exports initEphemeris, buildChart, buildVedicChart, bodyPosition and houseData. In a browser pass parsed JSON and a Uint8Array to initEphemeris once. No Swiss library, WASM, Swiss data or network service is required. The build checks the dependency graph. The comparison build uses Swiss.

Both builds share NatalView's chart logic, including the fix for descending Campanus and Regiomontanus cusps. The full chart includes the ten principal bodies, Chiron, four optional asteroids, true or mean north node, mean Lilith, Fortune, Vertex, Ascendant and MC. It computes speeds, retrograde flags, houses and aspects with applying status. Unknown times omit time-dependent points and houses.

## Accuracy and compatibility

We compared geocentric apparent longitudes at 493 simultaneous epochs spaced 149 days apart against [JPL Horizons quantity 31](https://ssd.jpl.nasa.gov/horizons/manual.html). All three engines used identical Terrestrial Time. Each column gives absolute error in arcseconds over 7,395 positions.

| Engine | Median | 95th percentile | Maximum | Median worst body per epoch |
| --- | ---: | ---: | ---: | ---: |
| Standalone | 0.00242 | 0.02078 | 0.06372 | 0.01042 |
| Swiss bundled | 0.10835 | 0.61455 | 6.28856 | 0.59684 |
| Swiss with outer planet centers | 0.10849 | 0.61455 | 6.28856 | 0.59684 |

The model uses DE440s, ERFA, Earth orientation data, center corrections and separate two-day Horizons samples for Chiron, Ceres, Pallas, Juno and Vesta. Validation epochs are held out. Shared JPL models and conventions limit independence. These numbers measure longitude agreement only. Houses, nodes, aspects and Lahiri offsets have no independent truth test here.

For compatibility we ran 280 synthetic UT inputs across 14 latitudes, seven house systems and two zodiacs, producing 3,920 configurations. All 82,320 point comparisons agreed on sign, house and retrograde flag. The 14 aspect list differences came from one input on 2083-05-08. A Moon–Jupiter square had an orb of 8.00011° versus Swiss 7.99756° at the 8° cutoff. Applying flags agreed where aspect lists matched. The largest cusp discrepancy was 164.41″ in Koch. Minute differences can change boundary decisions. All 50 Vedic fixture points passed longitude tolerances, nakshatra and pada checks.

The UT conversion uses historical estimates and a fixed leap-second table with no assumed future additions. Future civil times and Swiss delta T extrapolation can differ appreciably. Lahiri uses an approximate precession polynomial. The true node uses lunar angular momentum. Placidus and Koch follow the app's polar fallback to Porphyry.

## Browser measurements

Headless Chrome 159 on one Mac, six alternating runs per engine and profile. Times are medians in milliseconds. Cold includes loopback download, initialization and first full chart. Each warm batch uses 2,000 varied charts after 500 warmups. Both workloads use tropical Placidus. Standard uses mean node and full uses true node plus all four optional asteroids. CPU throttling simulates a slower device. It does not measure a physical phone.

| Profile | Engine | Cold | Standard batch | Full batch |
| --- | --- | ---: | ---: | ---: |
| Desktop | Standalone | 39.40 | 49.45 | 79.10 |
| Desktop | Swiss | 41.65 | 126.05 | 183.70 |
| 4× throttled | Standalone | 99.20 | 210.00 | 330.80 |
| 4× throttled | Swiss | 78.75 | 539.15 | 788.15 |

| Runtime bytes | Raw | gzip | Brotli |
| --- | ---: | ---: | ---: |
| Standalone | 2,560,733 | 1,495,543 | 1,320,433 |
| Swiss bundled | 2,860,819 | 2,217,525 | 2,089,927 |

Sizes include both chart builders, engine and data. The Swiss baseline includes the shipped JS wrapper, glue, WASM and data without optional center files. The standalone engine specializes in this date range and chart output. Size excludes decoded working memory. Packing sign planes reduced raw size and increased initialization cost. The numerical report matched byte for byte before and after packing.

## Reproduce from the repository root

Follow the parent lab README through fit_centers.py with Node 24.18 and the locked npm dependencies. The first three commands produce the runtime. Swiss files are used only for comparison. A local Chrome install is required for timings.

```sh
node scripts/ephemeris-lab/natal/minor.mjs
.cache/lab/env/bin/python scripts/ephemeris-lab/natal/pack.py
node scripts/ephemeris-lab/natal/build.mjs --generated
node scripts/ephemeris-lab/swiss-centers.mjs
node scripts/ephemeris-lab/natal/reference.mjs
node scripts/ephemeris-lab/natal/check.mjs
node scripts/ephemeris-lab/natal/browser.mjs
zip -j .cache/lab/natal-standalone.zip .cache/lab/standalone.mjs .cache/lab/natal.json .cache/lab/natal.bin scripts/ephemeris-lab/natal/example.mjs scripts/ephemeris-lab/natal/README.md
```

Raw results in .cache/lab/chart-check.json use [count, median, 95th percentile, maximum]. The browser writes .cache/lab/natal-browser.json. Updated Horizons solutions and Earth orientation data may change reruns.
