# Stellar data and reproduction

## Catalog attribution

[David Nash’s HYG Database v4.1](https://github.com/astronexus/HYG-Database/tree/main/hyg/CURRENT) is available under [Creative Commons Attribution–ShareAlike 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The adapted catalog `data/stars.json` and HYG-derived reference fixtures `tests/fixtures/stellar.json` and `tests/fixtures/stellar-occultations.json` are distributed under the same license. Retain this notice when redistributing those files.

The generator selects named stars or those of visual magnitude 3.5 or brighter, excludes the Sun, and converts the original coordinate columns from radians to degrees. It derives parallax from parsecs and treats the catalog’s 100,000 pc sentinel as zero parallax. Unknown velocities default to zero. It preserves HYG IDs. The fixture calculations project selected rows into apparent positions, stationary twins and global lunar occultations.

## Sources

- [HYG CSV](https://raw.githubusercontent.com/astronexus/HYG-Database/main/hyg/CURRENT/hygdata_v41.csv) SHA-256 `d9f69fd86bbf90a4e4d52b4c5c53eacfa6dfc0bfdef85bfd94f095e0bebe4ebd`.
- [JPL DE440s](https://ssd.jpl.nasa.gov/ftp/eph/planets/bsp/de440s.bsp) SHA-256 `c1c7feeab882263fc493a9d5a5b2ddd71b54826cdf65d8d17a76126b260a49f2`.
- [USNO Earth orientation](https://maia.usno.navy.mil/ser7/finals.all) SHA-256 `f0aafb1aaaeb96a8994206736b6a57251c4d5ae9c7cd3928051c2ac12646ab43`. Use the same snapshot as the lunar motion table. A later download can differ.
- [JPL Horizons](https://ssd.jpl.nasa.gov/horizons/) apparent geocentric asteroid observations in TT. Orbit solutions used were Astraea 147, Hebe 121, Iris 144, Hygiea 129, Psyche 92 and Eros 659. Updated orbits may change the generated data.
- Skyfield 1.55, PyERFA 2.0.1.5 and NumPy 2.6.0 generated the stellar tables. Earth position, velocity, heliocentric direction, rotation, obliquity and the lunar frame correction are interpolated from daily records. The test reference evaluates ERFA directly at independent dates. Its occultation search uses a separate Skyfield Moon and a quadratic fit.

## Reproduction

Run from the repository root. Supply the downloaded inputs above. The asteroid generator caches Horizons responses under `.cache/minor`. Use a fresh checkout to refresh them. The comparison script fetches [Swiss short asteroid files](https://www.astro.com/swisseph/swedownload_e.htm) into `.cache/swiss16` for development only.

```sh
npm ci
python3 scripts/stellar-source.py /path/to/hygdata_v41.csv /path/to/de440s.bsp /path/to/finals.all
node scripts/asteroid-source.mjs
npm run verify
node scripts/stellar-check.mjs
```

The committed offline fixtures suffice for `npm test`. Regeneration requires the listed dependencies and upstream inputs. Inspect data and benchmark differences before updating the checksums.
