# Phase 53 evidence: 1600-01-01 to 1800-02-01

The longitude, station and boundary numbers come from `node scripts/check53.mts`, which reads the committed fixtures. [history53.json](history53.json) is its saved output. The figures for nodes, house angles and aspect orbs were measured once in the prototype that built the tables, and `tests/early53.test.mjs` checks them against limits. `diagnose53.py` and `extend53.py` print the frame, Neptune, Uranus and Pluto figures. No script prints the Jupiter figure. A separate check from three other start dates also gave 0.14 km.

Before the 0.53.0 release the scripts here were run again on the cached JPL files and Horizons responses, without network access. All four tables, the three fixtures and kernels53.json came out identical byte for byte. This shows that the results can be repeated from the same inputs, not that the model is right. The downloads themselves were not repeated. The tables were built before the validation dates were requested and were not changed afterwards.

## Results

| Check | Cases | Median | p95 | Maximum |
| --- | ---: | ---: | ---: | ---: |
| Longitude, 240 random dates, all ten bodies | 2,400 | 0.0018″ | 0.0045″ | 0.069″ |
| Of these, from 1799 (same frame as Horizons) | 100 | 0.0001″ | 0.0003″ | 0.0004″ |
| Within 5 days of solar conjunction, outside the disk | 701 | 0.0019″ | 0.0086″ | 0.254″ |
| Behind the solar disk | 19 | 0.55″ | 1.08″ | 1.08″ |
| Lunar nodes, independent construction from DE440 | 1,800 | 0.0001″ | 0.0002″ | 0.0002″ |
| House angles against ERFA, same UT1 and TT | 1,440 | 0.00000005″ | 0.0000003″ | 0.0000025″ |

history28 has a median of 0.0044″, p95 of 0.040″ and maximum of 0.80″ on its own dates.

- **Frame.** One small rotation per date, common to all bodies, reduces the differences before 1799 from a median of 0.0019″ to 0.00006″.
- **Aspects.** 4,838 aspects on 240 dates have the same pairs and types as those of the Horizons longitudes. The largest orb difference is 0.072″.
- **Stations.** All 3,645 direction changes of a three-day Horizons survey were found, with none extra. On 128 sampled stations the largest timing error is 0.5 s for Mercury, 10 s for Jupiter and 83 s for Neptune.
- **Behind the disk** Horizons drops light bending and the tables do not, so they differ by up to about 1″ while the planet is hidden.

## Limits of the comparison

- Horizons shares JPL data with the tables, so agreement is not observational accuracy. In 642 of 2,400 comparisons (Saturn before 1750, Neptune and Pluto before 1800) Horizons has only the system barycenter, and our own shift to the center was added. They do not test that shift.
- **No Swiss comparison.** swisseph-wasm 0.1.0 has no files for these dates.

## Boundaries

Largest step of a body when a chart crosses into the next period at the same ΔT, after removing its own motion.

| Boundary | Sun to Pluto | True node | Ascendant | MC | Vertex |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1800-02-01 | 0.0004″ | under 0.0001″ | under 0.0001″ | 0.0005″ | 0.002″ |
| 1900-01-01 | 0.023″ | 0.034″ | 0.18″ | 0.23″ | 0.41″ |
| 2101-01-01 | 0.020″ | 0.117″ | 0.11″ | 0.14″ | 0.30″ |

The last two come from the tables of earlier phases, which did not change. Their causes were not studied here. ΔT itself is the caller's outside 1900–2100. At 1900-01-01 `historicalDeltaT` gives −2.79 ± 2.5 s and the built-in clock −1.98 s. The change of 0.81 s moves the Moon by about 0.45″ at the same UT1. Houses follow UT1 and hardly move.

Near a boundary UT and TT can fall in different periods. Charts then read the tables of the UT period at the boundary and carry each body on at its own speed for at most 60 seconds. Tests compare the result with the tables on the other side of 1800-02-01.

## Extrapolated centers

Uranus and Neptune follow the JPL satellite solutions, as in history28. JPL has no center for Neptune and Pluto before 1800, or for Jupiter and Uranus in the first days of 1600. These were extended with methods tested on dates where JPL has one.

| Body and dates | Method | Test error |
| --- | --- | --- |
| Neptune before 1800 | nep098 minus DE440 integrated backwards with the tidal equation | 74 km over 200 years forward, about 0.004″ |
| Pluto before 1800 | Orbit about the system barycenter fitted to plu060, 1800 to 1900 | 0.29 km over 50 years backward |
| Jupiter before 1600-01-10 | Harmonics of the four large moons | 0.14 km over 26 days |
| Uranus before 1600-01-04 | Straight line, padding only | Not tested separately |

The same tidal method carried Uranus from 1800 back to 1600 with an error of 218 km against ura184.

## Files

All numbers are little endian. Longitudes are int32 in units of 1e-7 degree.

| File | Bytes | Contents |
| --- | ---: | --- |
| early-longitude53.bin | 3,070,216 | Sun to Pluto. Steps of 2 days for the Sun, half a day for Jupiter, else 1 day |
| early-windows53.bin | 536,024 | Quarter-day samples around solar conjunctions, in the format of windows30 |
| early-nodes53.bin | 584,824 | Mean and true ascending node |
| early-rotation53.bin | 584,796 | Nutation and equation of the equinoxes, in the layout of orientation29 |

Jupiter needs half-day samples because Io moves it with a period of 1.77 days.

## Sources

- JPL DE440: Sun, Earth, planets and lunar nodes
- JPL DE441 part 1: Moon relative to Earth. It differs from DE440 by about 0.2″ in 1600 and 0.02″ in 1804.
- jup365, sat441xl, ura184, ura111xl, nep098, nep097xl and plu060: planet centers
- ERFA (pyerfa 2.0.1.5): time scales, aberration, light bending, precession and nutation
- JPL Horizons: validation only, never table input

## Reproduce

[kernels53.json](kernels53.json) lists the JPL excerpts, dates and hashes. `fetch53.py` does not fetch DE440. Download [JPL DE440](https://ssd.jpl.nasa.gov/ftp/eph/planets/bsp/de440.bsp), as for nodes31, to `.cache/de440.bsp` first. `model53.py` checks its hash. Downloads are never committed. The environment needs numpy 2.6.0, scipy 1.18.1, pyerfa 2.0.1.5 and jplephem 2.24.

```sh
python scripts/fetch53.py                  # kernel excerpts, several minutes
python scripts/build53.py .cache/history53/data
python scripts/validate53.py longitudes    # also: stations, angles
python scripts/diagnose53.py
python scripts/extend53.py
node scripts/check53.mts --write
```
