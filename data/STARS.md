# Stellar data and reproduction

## Catalog attribution

[David Nash’s HYG Database v4.1](https://github.com/astronexus/HYG-Database/tree/main/hyg/CURRENT) is available under [Creative Commons Attribution–ShareAlike 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The adapted catalog `data/stars.json` and HYG-derived reference fixtures `tests/fixtures/stellar.json` and `tests/fixtures/stellar-occultations.json` are distributed under the same license. Retain this notice when redistributing those files.

The original generator selects named stars or those of visual magnitude 3.5 or brighter, excludes the Sun, and converts the original coordinate columns from radians to degrees. It derives parallax from parsecs and treats the catalog’s 100,000 pc sentinel as zero parallax. Unknown velocities default to zero. It preserves HYG IDs. The fixture calculations project selected rows into apparent positions, stationary twins and global lunar occultations.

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

## Phase 26 inputs and reproduction

The TypeScript extension uses the same David Nash HYG v4.1 source and preserves the original 566 rows. It includes 1,218 more stars through visual magnitude 5.0. It derives 7,293 HIP, HD, HR, Bayer and Flamsteed aliases, dropping 54 colliding candidates. The HYG-derived reference `tests/fixtures/stars26.json` uses PyERFA 2.0.1.5 and NumPy 2.6.0 to generate moving and static directions for the 16 fastest-moving additions and 16 further stars distributed across right ascension.

[Horizons](https://ssd.jpl.nasa.gov/horizons/) solution numbers were Flora 152, Metis 148, Parthenope 143, Victoria 160, Eunomia 109, Fortuna 170, Amphitrite 175 and Europa 143. Each table has 36,724 samples every two days and 266 separate off-grid TT reference epochs. The new tables store signed angles at 10⁻⁷ degree resolution and distances at 10⁻⁸ AU. The original six retain their earlier encoding.

After the original source build or in a checkout, save the checksum-matched CSV linked above at `.cache/hyg26.csv`. Install the Python versions above for reference generation. The importer checks the orbit solution of each new download. Preserve cached responses in `.cache/minor` to reproduce a given solution.

```sh
npm ci --ignore-scripts
npm run compile
node scripts/catalog26.mts
python3 scripts/stars26-reference.py
node scripts/horizons26.mts
node scripts/minor26.mts
shasum -a 256 -c data/SHA256SUMS
npm run verify
```

For the optional paired benchmark put the corresponding Swiss short files in `.cache/swiss16/`, named se00008s.se1, se00009s.se1, se00011s.se1, se00012s.se1, se00015s.se1, se00019s.se1, se00029s.se1 and se00052s.se1. Run `node scripts/check26.mts`. No Swiss files are bundled. The benchmark reports unavailable dates separately.

### Phase 27 storage

Run `npm run compile` before regenerating the tables. The eight minor26 files use the MN27 header followed by a little-endian CRC-32 of the Brotli payload and the payload itself. Each of five int32 channels uses fourth differences modulo 2³², zigzag encoding and four byte planes. Decoding restores 36,724 rows of 20 bytes each. Run `node --test tests/codec27.test.mjs tests/minor26.test.mjs` to check the decoded Phase 26 hashes, packed manifest and Horizons samples. Brotli output may vary by encoder version.

## Distribution by file

The [catalog license at the reviewed revision](https://github.com/astronexus/HYG-Database/blob/c7f7f883fe678cc7680169a50ccd7dcc49b060ce/hyg/CURRENT/LICENSE) applies to the HYG adaptation in stars.json. The separate stellar.bin file is generated by scripts/stellar-source.py using DE440s, Earth orientation records and astronomical transformations. It contains frame and motion information independent of the HYG rows. See NOTICE.md for the Sizuste distribution terms and docs/PROVENANCE.md for the review scope.
