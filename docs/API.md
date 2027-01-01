# TypeScript API guide

Use Node 24 and ESM. The [declarations](../index.d.mts) give the argument order, overloads and result fields. The [examples checked by TypeScript](../tests/api.mts) run through strict NodeNext resolution in both installation layouts. Browser users should follow the [initialization instructions](../README.md#browser) for the smaller chart API.

```ts
import { julianTT, positionTT, findStations } from 'sizuste-ephemeris'
const start = julianTT(2451545)
const mercury = positionTT(start, 2, true)
const stations = findStations(positionTT, 2, start, start + 365)
```

In a core installation, import from `sizuste-ephemeris-core` and install the motion pack for this example. Missing tables raise an error naming the pack. A mismatched external file fails its SHA-256 check. Tables load on demand. Multi-step searches may use several packs and need dates on both sides of the input.

## Choosing a function

Use Julian days within 1900–2100. UT denotes Universal Time and TT denotes Terrestrial Time. Convert UT once with `julianTT`. Keep TT event results in TT until converting for display. Give geographic longitude east-positive and latitude north-positive in degrees. Angles generally use degrees, distances AU and rates units per day. Check individual fields for exceptions, particularly time, magnitude and stellar motion.

| Goal | Entry points and conventions |
| --- | --- |
| Chart | Pass a UT chart input to `buildChart` or `buildVedicChart`. For a single point or house set use `bodyPosition` or `houseData`. See [chart options and polar behavior](../README.md#api). |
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
