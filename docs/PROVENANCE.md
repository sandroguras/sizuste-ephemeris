# Provenance and release risks

Repository audit, 2027-01-02, package version 0.1.0. This is an engineering inventory. **It is not legal advice or a license certification.**

Evidence is limited to this checkout, its local build output and the installed dev dependencies. Upstream terms were not fetched, so a link identifies a source and does not confirm its license. Tests, checksums and packaging were not run for this audit. Packages omit some linked files, so follow the relative links in the full repository.

## Historical audit findings at 0.1.0

See [Phase 32](#phase-32-distribution-review) for the current status.

| # | Blocker | Evidence | Needed to close |
| --- | --- | --- | --- |
| B1 | **The full package's license metadata omits the star data.** It says `GPL-3.0-only`, but the package includes `data/stars.json`, which the README and star notice put under CC BY-SA 4.0. The separate stars pack points to the notice, which does not say what covers `stellar.bin` in the same pack. | [package.json](../package.json), [STARS.md](../data/STARS.md), [release.mjs](../scripts/release.mjs) | Reflect both licenses in the metadata, state the license of each file, and review how the two licenses combine |
| B2 | **License notices are incomplete.** No copyright holder is named outside the GPL text. The minified browser bundle has no license notice, and the README tells users to copy it with two data files but does not mention the license. | [standalone.mjs](../data/standalone.mjs), [README](../README.md#browser), [LICENSE](../LICENSE) | Name the holder, and add a bundle banner with the license and a source link |

## Other provenance risks

- **Station table.** See the Phase 24 trace below for the pinned input, generator and verified digest. Confirm permissions for imported sources separately.
- **Astro-Seek fixture.** [vedic.json](../tests/reference/vedic.json) holds five charts read from Astro-Seek screenshots. No terms are recorded, and nothing says whether the birth details are synthetic, which the contribution rules require. Packages exclude it, but the repository contains it. Only [check.mjs](../scripts/ephemeris-lab/natal/check.mjs) uses it, so computed synthetic cases could replace it.
- **Star notice.** [local-reference.py](../scripts/local-reference.py) computes [local-occultations.json](../tests/fixtures/local-occultations.json) partly from HYG rows. STARS.md lists only two other derived fixtures. Packages exclude all three.
- **Source headers.** Several shipped modules have no SPDX line, including `longitude.mjs`, `stations.mjs`, the natal engine and all of `src/lib`. [contracts.mjs](../contracts.mjs), [orbit-frame.mjs](../orbit-frame.mjs) and [station-fit.mjs](../scripts/ephemeris-lab/station-fit.mjs) lose theirs during compilation.

## Inputs

| Input | Used for | Version evidence | Gap |
| --- | --- | --- | --- |
| [JPL DE440s](https://ssd.jpl.nasa.gov/ftp/eph/planets/bsp/de440s.bsp) | Planetary fits, stellar frame, reference calculations | SHA-256 in [STARS.md](../data/STARS.md) | Terms not recorded |
| [JPL Horizons](https://ssd.jpl.nasa.gov/horizons/) | Planet centers, Uranus and Neptune adjustments, minor bodies, eclipse limbs, GM constants, many fixtures | Orbit solutions recorded for six asteroids only | Terms not recorded. Other solution versions and raw responses are not committed |
| [USNO finals.all](https://maia.usno.navy.mil/ser7/finals.all) | Nutation corrections | SHA-256 in [STARS.md](../data/STARS.md) | The file changes, no archived copy is identified, and terms are not recorded |
| [HYG v4.1](https://github.com/astronexus/HYG-Database/tree/main/hyg/CURRENT) | Star catalog and stellar fixtures | SHA-256 and CC BY-SA 4.0 statement in [STARS.md](../data/STARS.md) | The download URL follows `main`. The catalog's own sources are not listed |
| [NASA eclipse catalogs](https://eclipse.gsfc.nasa.gov/SEcat5/SEcatalog.html) | Eclipse fixture | [eclipse-reference.py](../scripts/eclipse-reference.py) | No checksum, terms or requested attribution recorded |
| Skyfield 1.55, PyERFA 2.0.1.5, NumPy 2.6.0, jplephem 2.24 | Offline generation, including time scale and orientation values | Pins in the [lab README](../scripts/ephemeris-lab/README.md) | No Python lockfile or license record. `certifi` is imported but not listed |
| Published constants | Magnitudes, sidereal origins, GM values | Mallama & Hilton named in [photometry.mts](../engine/photometry.mts), DE440 in [elements.mts](../engine/elements.mts) | Anchors in [sidereal.mts](../engine/sidereal.mts) have no source comments |

## Generated outputs that ship

| Files | Generator | Origin |
| --- | --- | --- |
| `data/series.*` | [generate.py](../scripts/ephemeris-lab/generate.py), [fit_centers.py](../scripts/ephemeris-lab/fit_centers.py) | Fitted from DE440s, Horizons and USNO data |
| `data/natal.*` | [pack.py](../scripts/ephemeris-lab/natal/pack.py) | Planetary fits plus Horizons samples for Chiron and four asteroids |
| `data/orbits.*` | [fixed-orbits.py](../scripts/fixed-orbits.py) | Fitted from DE440s and Horizons |
| `data/minor-*.bin` | [asteroid-source.mjs](../scripts/asteroid-source.mjs) and [minor26.mts](../scripts/minor26.mts) | Quantized Horizons samples |
| `data/limbs.bin`, `data/lunar.bin` | [pack-limbs.py](../scripts/pack-limbs.py) | Selected Horizons samples converted to vectors |
| `data/orientation.bin` | [orientation.py](../scripts/orientation.py) | ERFA only |
| `data/stellar.bin` | [stellar-source.py](../scripts/stellar-source.py) | DE440s, ERFA and USNO. No star rows |
| `data/stars.json` | [stellar-source.py](../scripts/stellar-source.py) and [catalog26.mts](../scripts/catalog26.mts) | Adapted HYG rows, CC BY-SA 4.0 per the notice |
| `data/stations.bin` | **None here** | NatalView, see above |
| `data/standalone.mjs` | [build.mjs](../scripts/ephemeris-lab/natal/build.mjs) | Bundled from `src/lib/` and the compiled engine |
| `data/chart-core.mjs` | [build.mjs](../scripts/ephemeris-lab/natal/build.mjs) | Aspect and sign rules bundled from `src/lib/` for unified charts |
| Runtime `.mjs` files and declarations | [compile.mjs](../scripts/compile.mjs) | Compiled from `engine/` and `src/lib/` |

- The `minor-*`, `limbs` and `lunar` tables stay close to Horizons output, so its redistribution terms matter most there.
- The `series` and `natal` generators write to `.cache/lab`. Copying their tables into `data/` is not scripted. The lab's `generate.py` also writes an older, different `orbits` format under the same names.
- [SHA256SUMS](../data/SHA256SUMS) covers the tables and both bundles in `data`, but not other modules, declarations or fixtures. It detects changes and does not prove origin. CI is configured to check it. The [API snapshot](api-snapshot.json) holds the hashes of the declarations, which `scripts/gates.mjs` checks.

## Test and development dependencies

There are no runtime npm dependencies. These license fields come from the lockfile and were not independently checked.

| Package | Declared license | Use |
| --- | --- | --- |
| TypeScript, playwright-core | Apache-2.0 | Compilation, browser benchmarks |
| esbuild, `@types/node`, undici-types | MIT | Bundling, types |
| swisseph-wasm 0.1.0 | GPL-3.0-or-later | Comparisons only |

- **Swiss Ephemeris.** The wrapper's license file adds commercial-use terms for the underlying library. Whether its GPL declaration matches upstream is **unknown**. Swiss binaries and data were found only in ignored directories. The [build](../scripts/ephemeris-lab/natal/build.mjs) rejects Swiss inputs in the browser bundle, and the release script rejects `.wasm` and `.se1` files. The package still includes [ephemeris.ts](../src/lib/astro/ephemeris.ts), source for an adapter that imports the wrapper.
- **Swiss data downloads.** [stellar-check.mjs](../scripts/stellar-check.mjs) uses `ephe.scryr.io`, while STARS.md cites astro.com. [swiss-centers.mjs](../scripts/ephemeris-lab/swiss-centers.mjs) follows GitHub `master`. Neither verifies checksums.
- **Station fixture.** No script here writes [stations.json](../tests/fixtures/stations.json). Its fields match the output of [motion-reference.mjs](../scripts/ephemeris-lab/motion-reference.mjs), which picks station dates with Swiss and takes longitudes from Horizons. That origin is an inference.
- **Other fixtures.** They hold Horizons samples, NASA rows, or values computed from Horizons, DE440s and ERFA by the reference scripts.

## Historical package compatibility at 0.1.0

The `files` list now excludes tests, benchmarks and data generators. The [release script](../scripts/release.mjs) builds a full package, a core package and six data packs. It tests the full and core packages in clean consumer projects. A local manifest records 18.3 MB packed for the full package and 1.6 MB for core. This audit did not rerun the script.

| Risk | Evidence | Status |
| --- | --- | --- |
| Release checks | CI runs the archive checks and offline publication dry run after verify | Added by Phase 32 |
| Publication controls | The source checkout is private to npm. Staged archives have public configuration | Publication is a separate operation |
| The root entry is Node-only | [packs.mjs](../packs.mjs) uses `node:fs` and `node:crypto`. There is no `browser` export condition | Browser users need `./browser` or another subpath |
| Narrow platform coverage | `engines` allows Node 24 and newer. CI uses 24.18.0 on Ubuntu | Newer versions, Windows and macOS are not covered by CI |
| Narrow type coverage | [api.mts](../tests/api.mts) imports 3 of 10 code entry points, using NodeNext | Other entries and resolution modes are untested |
| Types point to a missing runtime file | [standalone.d.mts](../data/standalone.d.mts) re-exports from `charts.mjs`, which exists only as a declaration | Normal imports are unaffected. A direct import of `./data/charts.mjs` would fail at runtime |
| Limited device coverage | Reports exist for Chrome, [Firefox](../benchmarks/firefox-23.json) and [WebKit](../benchmarks/webkit-23.json) | No physical phone report found. WebKit results do not establish Safari behavior |
| Broad public surface | `./data/*` exports every file in `data/` | Renaming or reformatting a table can break consumers |

Keep the listed `scripts/ephemeris-lab/` modules in the package, because several entry points load them. Packages also omit the Python data generators. Confirm whether they belong with the corresponding source, and link the exact source revision either way.

## Actual unknowns

1. Redistribution and attribution terms for Horizons, DE440s, USNO and the NASA catalogs.
2. Terms for HYG's source catalogs, and the effect of combining CC BY-SA 4.0 data with GPL-3.0-only code.
3. Confirm permission for each imported chart source and station asset against the contributor history below.
4. Whether the Astro-Seek cases describe real people, and which site terms apply.
5. Swiss Ephemeris upstream terms for the exact version in the wrapper.
6. Horizons solution versions behind the planetary, limb, Chiron and natal asteroid data.
7. Whether the tables can be rebuilt byte for byte from current upstream data.


## Phase 24 evidence follow-up

A second review with Claude identified missing source records. The following checks refer to the historical revision, without changing any licensing terms.

- The [NatalView repository at 744c514](https://github.com/sandroguras/natalview/blob/744c514593a1a60f33fb25e4feebb3543e70bd8d/LICENSE) contains the GNU Affero General Public License v3 text. The history for scripts/phase12, src/lib/astro and src/lib/vedic combined has two author identities at that commit. This count does not establish ownership or permission for each file.
- Extracting the final 113,460 bytes of the [original model](https://github.com/sandroguras/natalview/blob/744c514593a1a60f33fb25e4feebb3543e70bd8d/static/sky-1f2298541545e62a060c0e0c4e465e26f5b375b13481c93791efa3bb8f89518c.bin) reproduced SHA-256 `23bdd07cac9ac5b37bcf8d0e9daeedb3c24d57ffe393576792d59ad1ffc41011` in [the manifest](../data/SHA256SUMS). The [sampling and fitting code](https://github.com/sandroguras/natalview/tree/744c514593a1a60f33fb25e4feebb3543e70bd8d/scripts/phase12) describes a fit to six-hour Horizons longitudes. This confirms the extraction. A full independent rebuild from archived input responses remains open.
- Before registry publication, the release maintainer should trace the individual chart files and contributions, confirm redistribution permissions, archive the catalog revision and upstream terms, distinguish stellar corrections from catalog data, and record input hashes and solution versions for the tables. An independent rights review remains outstanding.

## Phase 28 historical data

The [generator](../scripts/history28.mts) uses JPL Horizons observer quantity 31, geocenter 500@399, TT, planet centers and apparent ecliptic longitude of date. The initial build reused cached NatalView Phase 7 midnight grids and Phase 6 comparison requests. The Moon uses daily samples, Mercury every two days and other bodies every four days. The evaluation fixture uses separate 10:37 TT requests spaced 373 days apart. This measures interpolation against the same source model and cannot establish physical accuracy beyond Horizons. Source solutions may change when regenerated.

Use Node 24 and run `node scripts/history28.mts --fetch` with an empty history cache to request the inputs. Without the flag, the generator uses only local files. Check `data/SHA256SUMS` and review any changes to the fixture before accepting new data. Run `npm run compile`, `node --test tests/history28.test.mjs tests/historical-time.test.mjs` and `node scripts/check28.mts`. The optional comparison uses Swiss WASM in development and rejects fallback to analytical data. No Swiss output is used to generate the table.

## Phase 29 extended grids

[Future tables](../scripts/future29.mts) reuse Phase 28's JPL Horizons observer settings, with the same 373-day comparison series and midnight input grids beginning in 2100. [Daily grids](../scripts/daily29.mts) cover planet centers 199 through 999. They are a separate download for precision rates and station searches. Use Node 24, run both scripts with `--fetch` for missing inputs, and check the hashes before replacing committed tables.

Run `uv run --python 3.12 --with pyerfa==2.0.1.5 --with numpy==2.6.0 python scripts/orientation29.py` for the two Earth orientation corrections and test angles. Run `npm run compile`, then `node scripts/reference29.mts` for the independent JPL samples (network required for a cold cache) and `node scripts/check29.mts` for the comparison. Station candidates are selected from the compact model at evenly spaced event indices, rounded to the nearest hour. JPL longitudes sampled three hours apart are unwrapped and fitted with a quartic for reference derivatives and zeroes. Ordinary velocity epochs are separate. The reference uses the same underlying Horizons source, with different sampling. Quantization matters for slow planets. This is a timing comparison conditional on the sampled events, not an independent census of all stations.

## Phase 30 reference generation

The independent station search starts with JPL Horizons geocentric apparent longitudes on a three-day noon grid, separate from the midnight model. The reference generator detects changes in signed motion, refines each bracket with fresh samples and solves for a zero of the fitted polynomial's derivative. Both engines search the full intervals without seeing the reference dates. The comparison pairs by body and new direction within two days. Agreement is with the sampled Horizons model. The finite reference cadence and rounded longitudes limit inference about very slow or short-lived reversals.

The minor tables reuse cached NatalView requests for numbered objects at four-day intervals, with separate 373-day comparison requests. Future houses use the same IAU 2006/2000A formulas as historical houses and a separately generated ERFA table. This tests the geometric model given UT1 and TT. It does not predict future Earth rotation.

The velocity windows are selected from Sun–planet longitude crossings on daily grids without reading error fixtures. Each includes 49 Horizons samples at six-hour intervals. A degree-nine local polynomial supplies longitudes and derivatives within four days of the center. A smooth transition with its own derivative blends back to the daily evaluator between days four and five. The separate conjunction test takes one off-grid epoch near every eighth window per body, including blend regions. Reference rates use a five-sample central difference at three-hour spacing.

From the repository root with Node 24, run the following to refresh inputs and reports. Missing samples are fetched from JPL and cached. Recheck the manifest and upstream solution identifiers when refreshing. The comparison scripts use Swiss WASM only in development where needed.

```sh
npm run compile
node scripts/grid30.mts --fetch
node scripts/stations30.mts
node scripts/minor30.mts --fetch
uv run --python 3.12 --with pyerfa==2.0.1.5 --with numpy==2.6.0 python scripts/rotation30.py
node scripts/windows30.mts
node scripts/velocity30.mts
node scripts/check30.mts
node scripts/census30.mts
npm run bench:gate
```

## Phase 31 reference generation

Download [JPL DE440](https://ssd.jpl.nasa.gov/ftp/eph/planets/bsp/de440.bsp) to `.cache/de440.bsp`. The generator checks SHA-256 before evaluating geocentric lunar positions and velocities in TDB. The true node uses the orbital normal in the natal IAU 1976/1980 frame. The mean node uses the natal polynomial. Both include ERFA nut06a longitude. Off-grid checks use an alternate line-of-nodes construction and finite differences with the same source and conventions. The fixture tests interpolation, not an independent ephemeris. The Swiss comparison requires file mode.

```sh
uv run --python 3.12 --with pyerfa==2.0.1.5 --with numpy==2.6.0 --with jplephem==2.24 python scripts/nodes31.py
npm run compile
node scripts/check31.mts
node scripts/limb31.mts
mkdir -p .cache/base30
git archive v0.30.0 | tar -x -C .cache/base30
node scripts/start31.mts
```

The limb study resamples Phase 30 epochs through the Horizons client and retains the fine longitude rows. Compare several finite-difference spacings before interpreting the tails. The Node timing harness rotates execution order, tests one date per interval and requires exact agreement for the original houses and 15 bodies.

## Phase 32 distribution review

The metadata and notice changes address the engineering portions of B1 and B2. The full and stars archives describe both licenses. The core and remaining packs exclude stars.json. All carry NOTICE.md, LICENSE, this inventory and data/STARS.md. The standalone browser file retains an SPDX banner and source URL. The HYG notice is pinned to the reviewed revision. The separate stellar.bin writer uses the ephemeris and Earth orientation inputs after the catalog export, independently of the HYG rows.

For the imported chart paths, running `git shortlog -sn 744c514 -- <path>` in NatalView gave the following historical author counts. The account names reflect Git metadata only.

| Paths under src/lib | Guras commits per file, in order | Claude commits per file |
| --- | --- | --- |
| astro/aspects.ts, astro/chart.ts, astro/ephemeris.ts | 3, 4, 8 | 1 each |
| astro/format.ts, astro/glyphs.ts, astro/types.ts | 1, 3, 3 | 0 |
| vedic/chart.ts, vedic/dasha.ts, vedic/drishti.ts, vedic/nakshatra.ts, vedic/types.ts | 2, 2, 1, 2, 2 | 0 |

Before registry publication, confirm the authority to distribute the imported NatalView code and station material under GPL-3.0-only, and review redistribution terms for upstream inputs of the selected packs. The original NatalView revision contains AGPL text. File history, reproducible hashes and the new package notices alone cannot establish permission. The Phase 24 evidence above remains applicable.

## Phase 34 speed reference

Use the same local DE440 file and SHA-256 as Phase 31. Run from the repository root.

```sh
uv run --python 3.12 --with skyfield==1.55 --with numpy==2.6.0 --with jplephem==2.24 --with pyerfa==2.0.1.5 python scripts/limb34.py
node scripts/check34.mts
mkdir -p .cache/base33
git archive v0.33.0 | tar -x -C .cache/base33
node scripts/grid34.mts
node scripts/runtime34.mts
```

The Python generator preserves all 321 Phase 30 TT epochs. It observes from Earth’s center with light time, aberration and deflection by the Sun, Jupiter and Saturn, omitting self-deflection. It transforms the apparent direction with ERFA IAU 1976/1980 precession, nutation and obliquity. The earlier Horizons samples target planetary centers. This DE440 reference uses Mercury and Venus centers and Mars through Pluto system barycenters. Reference frame and satellite motion differences remain. The two five-point derivatives use steps of 168.75 and 337.5 seconds. Agreement between steps measures numerical convergence within this model.

The geometry file stores central and minimum sampled apparent separation in solar radii and a flag for greater distance than the Sun. Four seven-sample sets overlap the nominal solar disk. All four bodies were behind the Sun. A point-mass light deflection model there is unsuitable as a reference for visible observations. The report retains all four in the totals and separates the 317 outside-disk cases. No fitted coefficients or thresholds were tuned to this reference.

## Phase 35 planet centers

Run `node scripts/holdouts35.mts` to select 32 additional off-grid epochs for each of eight planets in each extended interval. These sample existing conjunction windows, excluding windows within six days of an earlier same-body test epoch. This tests interpolation at new times within the model's data, not extrapolation to unseen parts of the sky.

Use the Phase 34 Python environment and DE440 file with `python scripts/limb35.py`. The 321 original barycentric results must reproduce before writing the new fixture. Mercury and Venus are unchanged. For Mars through Pluto, add the geometric ICRF offset from system barycenter to planet center at each of seven retarded TDB epochs, including a first-order light-time adjustment using the center velocity. Apply the same Skyfield apparent-place and ERFA rotations to both sets. The archive in `tests/fixtures/centers35.json` stores the JPL [Horizons](https://ssd.jpl.nasa.gov/horizons/) target and center sources and rows of JD TDB, xyz in km and velocity in km/s. Removing the local archive and cached center responses triggers new queries and can pick up revised kernels. These relative states supplement DE440, so the result is a mixed-kernel reference. It shares JPL inputs with the original model and is independent of Swiss.

Each `limb35.json` fixture row contains body ID, JD TT, base longitude and speed, corrected longitude and speed (degrees and degrees/day), minimum separation in solar radii over the stencil, a behind-Sun flag and an original-sample flag. Run `node scripts/check35.mts` after installing development dependencies. The report compares both readers and Swiss file mode, retaining barycentric speed errors for sensitivity checks. Distances at or below one solar radius stay separate because point-mass deflection there is unreliable. The results characterize reference and interpolation differences, not observed occultation timing or the distribution of typical birth charts.

## Phase 36 solar limb model

The optional table targets both extended intervals covered by windows30. The training code scans the 2,550 conjunction centers in that file, using astrometric DE440 directions at nine quarter-day offsets from −1 to +1 day. It selects all 1,110 windows that reach less than 4.5 solar radii on that grid. Selection and fitting use no Swiss results and no validation observations.

At 32 Chebyshev nodes in each four-day window, compute geocentric directions with the Phase 35 planet-center and light-time conventions. Mercury and Venus use DE440 directly. Mars through Pluto additionally use geometric ICRF satellite offsets from JPL Horizons at emission time (mar099, jup365_merged, sat441l, ura184_merged, nep098_merged, plu060_merged). Compute apparent directions twice, with and without solar deflection. The ecliptic of date uses ERFA pnm80, obl80 and nut80. Model A is smooth unwrapped longitude without solar bending. Fit B to the wrapped longitude difference multiplied by C, the squared astrometric separation in solar radii. D measures squared apparent separation before solar bending. The Sun uses a 695,700 km radius. A degree-20 series represents A, with degree 10 for B, C and D. Storing three float64 coefficients per series and the rest in float32 yields 276 bytes per record plus an eight-byte file header.

The runtime evaluates A + B/C and differentiates it analytically. Smoothstep weights fade into the prior reader over days 1.5–2 on either side, C from 0.8 down to 0.5 and D from 0.99 down to 0.8. The derivative includes the weight derivatives. Model differences can contribute to rates during those fades. The primary holdouts sample the window interiors only.

### Reference checks

1. Retain all 833 earlier rows and take one new off-grid time within 0.75 day of each of the 1,717 remaining centers. Exclude any same-body window within six days of an old epoch. Use the Phase 35 unrounded seven-sample geometry and five-point rate. The models share DE440, Skyfield, satellite sources and rotation conventions. This measures interpolation fidelity at disjoint sample times.
2. For all 285 fresh cases whose minimum separation exceeds one and is at most three solar radii, also request [JPL Horizons](https://ssd.jpl.nasa.gov/horizons/) geocentric observer quantity 31 at TT dates. These outputs use a separate apparent-place calculation, with shared JPL inputs. Rows store ID, JD TT and 13 longitudes at offsets −16, −12, −8, −4, −2, −1, 0, 1, 2, 4, 8, 12, 16 in units of 1/256 day. Derive the primary speed from the middle five positions with a centered fourth-order formula. Rounding to 0.0000001° limits resolution. The relative ranking of small errors can depend on the stencil.
3. Check sensitivity with the centered nine-point derivative at 1/64-day spacing. Report all 285 and the 278 whose wider sampling stays outside the solar disk. The cutoff uses geometry alone. Seven stencils reach the disk where the point-mass model is unsuitable. The wider all-case maximum is slightly lower for Swiss.
4. Compare absolute wrapped longitude and absolute speed differences to Swiss WASM using flags 258 and verify file mode on each call. Each gate compares unrounded medians, nearest-rank p95 and maxima on the 285 primary cases. The reports measure agreement with these references, with no claim of observational precision or full coverage of solar contacts.

### Reproduction

With locked development dependencies and Node 24, run `npm run compile` then `node scripts/check36.mts --gate` offline. Reference regeneration additionally uses the Phase 34 Python environment, the pinned DE440 kernel and network access. From the repository root run these commands in order.

```sh
python scripts/fit36.py
python scripts/holdouts36.py
node scripts/horizons36.mts
python scripts/geometry36.py
node scripts/check36.mts --gate
```

The Python scripts cache JPL responses by query digest. Kernel revisions and floating-point library versions can change regenerated coefficients. Review the data and checksums before accepting new files.

## Phase 37 solar disk boundary

The optional `boundaryLongitudeTT` reader targets [JPL Horizons](https://ssd.jpl.nasa.gov/horizons/) geocentric apparent ecliptic longitude, observer quantity 31 in TT. This convention changes the solar bending term near the disk. The apparent coordinate may jump even though a physical trajectory is continuous. The aim is to reproduce observer output at new epochs. The measurements do not establish physical contact times or observational accuracy.

### Calibration

Start with the 1,110 Phase 36 windows. For each, fit an intercept and a daily slope to the wrapped difference between the quarter-day Horizons grid and the Phase 36 unblended series. Use offsets from −1.75 to +1.75 days with C at least 1.05. The offset absorbs local differences between the two reference calculations.

Find both geometric roots of C = 1 around each minimum below unity. This gives 450 edges across 225 windows. For the 390 roots with modeled longitude bending larger than 0.005″, use 33 then 17 nearby observer samples to locate where the closer branch changes. For the remaining 60 use the geometric root. The training archive contains 19,500 query rows. No Swiss output enters calibration.

The optional edge37.bin contains the eight-byte SZEDGE37 header followed by one 16-byte record per limb36.bin window in the same order. Two signed little-endian int32 values encode microarcseconds and microarcseconds/day. Two little-endian float32 offsets in days mark the switches or both equal zero if there is no crossing. The reader suppresses B/C over the half-open interval and guards its denominator. It includes the time derivative of the blend with the older reader 1.5–2 days away.

### Holdouts and limits

Sample each predicted boundary on both sides at nominal distances of 5, 30 and 120 seconds. Move a pair outward together in 0.125-second steps if either epoch would fall within 0.05 seconds of calibration. The 2,700 positions represent 1,350 pairs at 450 edges. The inside and outside labels refer to the modeled interval. Each pair tests the wrapped outside-minus-inside change in longitude. Another 2,220 times test both fades for every record. The holdouts use new epochs from the same reference provider, so agreement is specific to that convention. They do not bound the switch timing error within the innermost pair.

For the seven Phase 36 cases where the wider samples reach the disk, apply the same nine-point difference to each model and to the rounded observer positions. This measures change across an interval. The Phase 36 table compared instantaneous rates to a finite difference spanning a discontinuity. The numbers are therefore not directly comparable. Swiss WASM uses flags 258 with file mode verified at every call. Compare absolute errors using medians, nearest-rank p95 and maxima. Horizons positions are rounded to 0.0000001° (0.00036″), which limits interpretation at smaller scales.

Run `node scripts/fit37.mts` to reproduce the correction table from the archived calibration and Phase 36 packs. The existing calibration file supplies the requested samples, with missing rows fetched from Horizons. Run `node scripts/holdouts37.mts` to refresh the direct observer holdouts from the request cache or Horizons. With development dependencies installed, `node scripts/check37.mts --gate` compares all three readers offline and writes the report.

## Phase 38 planetary solar contacts

The optional search models spherical planet and Sun disks as seen from Earth's center in TT. We use geocentric astrometric ICRF directions including light time, with no refraction, aberration or gravitational deflection. The radii in km for the Sun, Mercury, Venus, Mars, Jupiter, Saturn, Uranus, Neptune and Pluto are respectively 695700, 2439.7, 6051.8, 3389.5, 69911, 58232, 25362, 24622 and 1188.3. These are consistent with the existing observer code. The search omits Saturn's rings, nonspherical limbs, atmospheric effects and site-dependent parallax. It does not use the longitude switch introduced in Phase 37.

### Table generation

Use the pinned Phase 34 Python environment and DE440 kernel with `python scripts/fit38.py`. A one-day DE440 survey brackets local minima below nine solar radii. Three parabolic refinements select 569 windows with minima below 1.25 radii. Each spans six days. Sample the Sun and planet at 32 Chebyshev nodes. Mercury and Venus use DE440 centers. For Mars through Pluto request JPL Horizons geometric ICRF center positions and velocities relative to the solar-system barycenter at emission time, then adjust light time to first order. The original experiment added offsets from satellite kernels to DE440 system barycenters. That mixed origins for Uranus and Neptune, producing maximum timing differences of 19.05 and 3.13 seconds. Using full center vectors resolved the discrepancy on the same samples. The test set informed this model revision.

The 91,048-byte contacts38.bin stores the SZCONT38 header followed by 569 little-endian 160-byte records. Each contains a body ID, foreground flag, TT window center and two Chebyshev series. The first models squared separation divided by squared solar angular radius with 24 terms. The second models the ratio of planet to Sun angular radius with eight terms. Four leading separation coefficients are float64 and the others float32.

### Comparison

Run `python scripts/reference38.py` with network access to rebuild the reference. [JPL Horizons](https://ssd.jpl.nasa.gov/horizons/) observer quantities 1 and 20 supply ICRF right ascension, declination and range in AU at 13 equally spaced samples per window. Only the candidate IDs and centers are read from the binary. Foreground status is determined by distance. Solve for intersections with the sum and difference of angular radii using independent polynomial roots. Refine every tangency twice with newly queried observer geometry. The second correction has a median magnitude of 0.000043 s and a maximum of 0.006078 s. This is a convergence diagnostic, not a certified error bound. Underlying JPL inputs overlap with the fit. A common candidate list cannot detect a missed window outside the survey.

With locked dependencies installed, run `node scripts/check38.mts --gate` offline. Swiss file mode uses geocentric astrometric ICRS equatorial positions, J2000, no nutation, aberration or deflection. Check returned flags on every call. Both engines minimize the signed squared-distance residual separately for exterior and interior contacts, then bisect either side. This compares positions through the same solver, not native Swiss lunar occultation or eclipse search APIs. The Swiss bundle does not include supplemental planet-center satellite files. The report separates actual misses from timing statistics and includes all common contacts.

The sensitivity report estimates first-order time scales by dividing an angular perturbation by the normal angular rate of contact. We evaluate a 100 km solar-radius perturbation and a projected displacement of one Earth equatorial radius along the separation axis using differential parallax. These estimates can break down near grazing events where contact count changes. They are not local predictions. At solar angular-radius multipliers of 0.999, 1 and 1.001 the reader finds 455, 455 and 456 events, respectively.

## Phase 39 local planetary transits

Run `python3 scripts/local39.py` from the root with the DE440 kernel checked by reference36, Skyfield 1.55, jplephem 2.24, NumPy 2.6.0 and pyerfa 2.0.1.5. The script takes all 71 foreground Mercury and Venus windows from contacts38.bin, including near misses. It fits degree-15 Chebyshev series to 32 nodes over six days. Series store astrometric vectors, barycentric velocities at emission and the terrestrial rotation matrix with one turn per day removed. The optional local39.bin contains SZSITE39 followed by 71 records of 338 little-endian doubles, body and center followed by 21 series. WGS84 observer displacement changes the light travel time. A first-order velocity correction accounts for that change.

For the reference, Skyfield observes each body directly from six WGS84 locations at each trial epoch. Separate minima for each pair of contacts and bisection of angular gaps avoid using the fitted coefficients or TypeScript solver. Both calculations share DE440, Skyfield Earth orientation with built-in time tables and spherical radii of 695700, 2439.7 and 6051.8 km. No terrain, refraction, solar atmosphere, polar motion correction or visibility filter is applied. Historical and forecast Earth rotation are uncertain. This checks numerical agreement under shared assumptions, not observational accuracy or a blind comparison across ephemerides.

Run `node scripts/check39.mts --gate` for Swiss file calculations using native topocentric positions with the same sites, TT epochs, astrometric flags, radii and contact search. Swiss uses its own Earth rotation model. The comparison includes that difference. Both engines search the same candidate windows, so omissions outside the list cannot be detected.

For a second check run `python3 scripts/horizons39.py` with network access. It queries JPL Horizons for topocentric astrometric directions and distances (observer quantities 1 and 20, TT, ICRF) for all four-contact cases in 1990–2019. Each reference root starts at a direct Skyfield solution. Samples two seconds either side must bracket zero, and a central slope corrects the middle epoch. This checks timing only. It cannot independently establish event completeness. The two sources share underlying JPL ephemeris information. At these epochs one double-precision Julian date step is about 0.040 ms. Run `node scripts/check39.mts` to refresh both reports from the saved fixtures.

## Phase 40 conventions

The [Swiss programming guide](https://github.com/aloistr/swisseph/blob/master/doc/swephprg.md) defines the house letters and preset numbers. The [technical guide](https://github.com/aloistr/swisseph/blob/master/doc/swisseph.md) describes the geometric constructions and sidereal conventions. The new TypeScript uses plane intersections and semi-arc roots. Epoch and offset definitions follow the documented conventions and the [reference epochs](https://github.com/aloistr/swisseph/blob/master/sweph.h). Galactic directions use the ICRS pole and Sgr A* parameters listed in the [star catalog](https://github.com/aloistr/swisseph/blob/master/ephe/sefstars.txt). No Swiss runtime or sampled Swiss position table is shipped.

Fixed epochs use the existing P03 precession polynomial with nutation of date. The epoch JDs serve as conventional anchors. The engine does not reconstruct ancient UT or switch among historical precession models. Stellar origins include proper motion and apparent-place effects. The Galactic Center uses the stellar engine. The galactic plane normal uses IAU 2006 Fukushima–Williams angles without annual aberration. Numbered modes select the origin only. Specialized projection flags and changes to nakshatra numbering, including Sheoran’s convention, are outside this calculation.

Run `node scripts/check40.mts --write` to recreate the [comparison](../benchmarks/coverage40.json). Each of six new methods uses 24 ARMC values at seven latitudes between −59° and +60°, a common obliquity and the same solar declination for both implementations. For each of 47 presets the script checks apparent offsets at 81 TT epochs, with differences wrapped across 0°. The gates bound sampled disagreement with Swiss. They do not measure absolute accuracy, performance of individual house methods or polar parity. Independent tests check azimuth, hour angle, semi-arcs, oppositions where applicable and fallback behavior.

## Phase 41 global lunar occultations

From the repository root run the following commands with the normal build dependencies and Python with NumPy 2.6 and Skyfield 1.55. The first two commands use the [JPL Horizons API](https://ssd-api.jpl.nasa.gov/doc/horizons.html) and cache the tables locally. The checked-in fixture supports offline tests.

```sh
node scripts/events-source.mjs --2010
node scripts/events-source.mjs
npm run compile
python3 scripts/reference41.py --limits
node scripts/check41.mts --bench
```

The reference interpolates ten Cartesian samples from geocentric apparent directions and ranges at six-hour lunar and twelve-hour planetary intervals. It finds minima on a six-hour grid, then refines the squared axis distance by successive parabolas. This scan does not start from either engine’s event list. A separate tangent-plane optimization and bisection give external contact times. The near-side WGS84 intersections use Skyfield's built-in time tables and apparent sidereal time. The optional limits check evaluates the disk separation from each sampled geographic point using the reference directions at the reference peak. The difference from the sum of angular radii is an angular residual, not a distance along the ground.

Sizuste searches longitude crossings and minimizes shadow-axis distance, testing the minimum outer clearance for close misses. It intersects the cone with WGS84 using 1,737.4 km for the Moon and the same planetary radii as the reference. The footprint is instantaneous. The edge of the illuminated hemisphere is not interpolated across missing rays. The star path uses the same lunar-frame rotation as the existing stellar search. The planetary score does not cover stars.

The [Swiss calls](https://github.com/aloistr/swisseph/blob/master/doc/swephprg.md) are swe_lun_occult_when_glob and swe_lun_occult_where in the locked WASM distribution with file flag 2 and no added satellite kernels. Convert Swiss UT to TT using its own Delta T. For each target require a one-to-one match within half a day, equal totals and identical centrality. Compare each engine’s peak point to the reference peak by great-circle distance using a 6,371 km sphere. The noncentral events have no axis intersection, so their locations do not enter this statistic. The default Sizuste clock uses UTC as a UT1 approximation in this period. Weekly or daily predictions requiring higher geographic precision should supply measured or predicted TT minus UT1.

The batch timing uses nine alternating runs after both engines have initialized and completed one pass. It includes all eight searches, position calls and result assembly. Swiss searches forward until it passes the end of the requested interval. A shared model and common inputs favor agreement with Sizuste. Elapsed times vary by machine and are recorded separately from CI correctness gates.

## Phase 42

Run `node scripts/orbit-source.mjs` and repeat with `--angles` to populate the JPL Horizons off-grid vector and element caches, then run `python3 scripts/reference42.py` with NumPy, SciPy and Skyfield. The generator matches TDB epochs, converts to TT with Skyfield, rotates ICRF vectors using 84381.448 arcseconds and constructs ellipses from the published elements. A 48 × 48 grid seeds derivative-free Nelder–Mead refinement at every local discrete minimum and maximum. The runtime uses a different approach based on point-to-ellipse distances and Newton refinement. Neither finite search proves the global bound for every possible orbit. These data test nine supported planetary centers. The methods share underlying JPL ephemerides and the errors measure agreement with Horizons, not observational uncertainty.

Run `node scripts/check42.mts` offline after installing the locked dependencies. Add `--bench` to refresh warm times. Stock Swiss uses calc_pctr with SWIEPH, TRUEPOS, J2000, NONUT, SPEED, XYZ, EQUATORIAL and ICRS, then the same ecliptic rotation. The timing measures the native WASM wrapper calls without this benchmark-only rotation. For orbital distances use orbit_max_min_true_distance with SWIEPH and optionally HELCTR. Sizuste uses the Horizons mass option. Earth in the reference is the Earth center. The stock Earth-relative ellipse convention uses the Earth–Moon barycenter. See the [Swiss manual](https://www.astro.com/swisseph/swephprg.htm).

For the separate matched comparison, place Swiss satellite files sepm9599.se1 through sepm9999.se1 from the Phase 21 comparison in .cache/lab and run `node scripts/check42.mts --satellites`. This requests center corrections for Jupiter through Pluto, subtracts two heliocentric vectors and uses identical gravitational parameters and the same solver for both state sources. The satellite files are excluded from the packages. The control labeled solverKm feeds the original Horizons vectors into the solver and compares against independently optimized Horizons elements. The 72 directed pairs at each epoch include both signs of each vector. They are correlated samples.

## Phase 43

The Saturn revision uses only the original center6.bin daily states, with time in TDB, positions in km and velocities in km/s. The original peak search emphasizes velocity, so slow position errors can persist. [The refit](../scripts/saturn43.py) replaces the last four frequencies with harmonics of a period twice the training span, then solves for all coefficients by least squares. The number of terms remains 72. To replay the update with the original training file and NumPy, use a clean checkout.

```sh
git show v0.42.0:data/orbits.json > .cache/orbits42.json
python3 scripts/saturn43.py .cache/orbits42.json .cache/lab/center6.bin .cache/refit43.json
```

Small numerical differences between linear algebra implementations can affect serialized digits. The committed coefficients are checksummed. The full generator also applies the refit. Use `python3 scripts/edges43.py` with Skyfield for 12 epochs at each limit, from one second to about one year inside. These dates informed the decision to revise Saturn. Run again with `--holdout` for 32 different dates sampled after fixing the fit. Both queries use JPL Horizons heliocentric geometric ICRF vectors at TDB epochs converted from TT. The original 54 epochs are a separate comparison group.

Use `node scripts/check43.mts --write` for stock Swiss and add `--satellites` for the Phase 42 satellite files. The offline check tests both range limits, the Saturn error ceiling and median accuracy by sample group. The historical Saturn column uses the same states and dates with `planetCenteredTT(tt, 6, 0)` from v0.42.0. Use `node scripts/check42.mts --bench --phase43` for warm timings on the original workload. Both directions of a pair are counted, so the observations are correlated. No orbital fits use these new references as training data.

## Phase 44

The [shared refit](../scripts/saturn43.py) uses the Phase 43 least-squares procedure with 72 terms for Jupiter and all 42 original frequencies for Pluto. Use NumPy and the original daily states from the planetary lab. The optional last argument selects the body. The full generator applies the same update. The two baseline center objects under tests/fixtures are copied directly from the v0.43.0 orbital metadata.

```sh
git show v0.43.0:data/orbits.json > .cache/orbits43.json
python3 scripts/saturn43.py .cache/orbits43.json .cache/lab/center5.bin .cache/jupiter44.json 5
python3 scripts/saturn43.py .cache/jupiter44.json .cache/lab/center9.bin .cache/refit44.json 9
```

The [reference generator](../scripts/reference44.py) fetches Horizons geometric heliocentric vectors and orbital elements at identical TDB epochs, then applies the Phase 42 independent optimization. Run it with NumPy, SciPy and Skyfield, first without options for 48 dates and again with `--validation` for 24 disjoint dates. The first sample informed the decision to refit Pluto. None of the reference vectors were used as training observations.

Run `node scripts/check44.mts --write` to compare with the previous centers across all three samples. The maximum distance refers to two independently varying anomalies on frozen ellipses. Run `node scripts/check42.mts --phase44 --bench` for the 48-date stock WASM comparison and repeat with `--satellites` instead of `--bench` for the common solver and optional satellite files described under Phase 42. The old and new workloads use different batch sizes.

## Phase 45

The new Uranus and Neptune data use JPL Horizons geometric vectors. Run `node scripts/system45.mjs` for daily heliocentric planet centers and `node scripts/stagger45.mjs` for system-relative center offsets every 1,507 minutes. Keep the original daily center7.bin and center8.bin in the lab directory. Both offset series train the model. The second spacing helps distinguish periodic motions that coincide at daily sampling times.

Subtracting each center offset from its heliocentric position gives a system track. [The packer](../scripts/tracks45.py) interpolates the daily states with a cubic Hermite spline and encodes Uranus in 56-day blocks. Neptune stores its difference from Uranus in 168-day blocks. Reconstruction adds the shared system track before applying the individual planet center. [The center fit](../scripts/outer45.py) starts with resolved frequencies and four slow modes, then searches velocity residuals on both grids. The model uses 75 terms for Uranus and 67 for Neptune. To rebuild with NumPy and SciPy from the old tables, set LAB to the directory holding the original center files.

```sh
mkdir -p .cache/base44 .cache/rebuilt45
git show v0.44.0:data/orbits.bin > .cache/base44/orbits.bin
git show v0.44.0:data/orbits.json > .cache/base44/orbits.json
python3 scripts/tracks45.py .cache/base44 "$LAB" .cache/lab .cache/rebuilt45
python3 scripts/outer45.py .cache/rebuilt45/orbits.json "$LAB" .cache/lab .cache/rebuilt45/orbits.json
```

For the comparison, run `python3 scripts/reference44.py --phase45` and repeat with `--phase45-validation`. The first 40 epochs informed development. The other 24 epochs were sampled separately after fitting. Both use Horizons vectors and independent orbital elements as in Phase 42. The previous two byte ranges and associated metadata are recorded under tests/fixtures for offline comparisons. Run `node scripts/check45.mts` to compare against v0.44.0 and `node scripts/check42.mts --phase45 --bench` to benchmark stock Swiss WASM. Repeat the latter with `--satellites` instead of `--bench` to compare states with the five optional satellite files. The common solver isolates differences in the inputs. The data are correlated with the JPL ephemerides underlying both libraries.

The archived byte ranges fit only the v0.49.0 layout of orbits.bin. Since Phase 50 the check takes the surrounding data from that release, by default through `git show`. In a shallow clone, add `--base .cache/base49` with the [0.49.0 checkout](#the-0490-checkout). Both files must match their recorded SHA-256 sums, and the rebuilt v0.44.0 errors must match the [saved results](../benchmarks/outer45.json). The check no longer writes that file. It compares the current runtime with the v0.44.0 baseline.

## Phase 46

[Grid generator](../scripts/grid46.mjs) requests geometric Uranus (799) offsets from system barycenter 7 in the J2000 equatorial frame from JPL Horizons. Twelve consecutive chunks at 120-minute spacing start at JD 2415003.5 TDB. Dropping each right endpoint leaves 881,280 states. They stay in the build cache.

[Fit](../scripts/uranus46.py) rotates to the ecliptic and retains the first 42 frequencies of the archived v0.45 center. It searches the combined position and velocity residual spectrum for 104 more frequencies. Newton refinement and the joint least-squares fit use a fixed seeded subset of 180,000 samples. A day of velocity receives the same weight as a displacement. Amplitudes are rounded to 0.1 mm and angular frequencies to 13 decimal places in radians per day.

Starting with the Phase 45 tracks and the existing Python environment, run the following from the repository root. The grid generator and both reference commands contact Horizons.

```sh
mkdir -p .cache/lab
node scripts/grid46.mjs
python3 scripts/uranus46.py .cache/lab data/orbits.json
python3 scripts/reference44.py --phase46
python3 scripts/reference44.py --phase46-validation
```

Run `node scripts/check46.mts --write` to compare the archived and current Uranus centers against seven sets of off-grid heliocentric states and independently optimized bounds. The new dates use separate 40 and 24 epoch grids. These are numerical checks against the same ephemeris family used for fitting. Earlier grids informed model development. Pooled medians, p95 and maxima must improve, as must medians on each new grid.

Use `node scripts/check42.mts --phase46 --bench` for stock Swiss timings and repeat with `--satellites` instead of `--bench` for the matched state comparison using the Phase 45 satellite files. State comparisons depend on the available center corrections. The browser benchmark measures the ordinary chart path separately.

## Phase 47

Use the Phase 46 Python environment with NumPy and SciPy. The [grid downloader](../scripts/grid46.mjs) uses JPL Horizons geometric center offsets in J2000 equatorial coordinates. The Neptune run changes the target and center to 899 and 8. Each grid has 881,280 distinct two-hour samples after dropping repeated right endpoints.

```sh
mkdir -p .cache/lab
node scripts/grid46.mjs
node scripts/grid46.mjs --neptune
python3 scripts/outer47.py .cache/lab data/orbits.json
python3 scripts/reference44.py --phase47
python3 scripts/reference44.py --phase47-validation
python3 scripts/reference44.py --phase47-edges
node scripts/check47.mts --write
node scripts/check42.mts --phase47 --bench
node scripts/check42.mts --phase47 --satellites
```

Start with the v0.46.0 orbital tracks and the archived centers in tests/fixtures/outer46.json. The state comparison requires the Swiss satellite files described for Phase 45. The reference commands query Horizons and independently optimize ellipse distances. No network or Python dependency is needed to use the engine.

The [Neptune fit](../scripts/uranus46.py) keeps 19 seed frequencies and adds 105 through a joint position and velocity search. The [Uranus fit](../scripts/outer47.py) replaces 43 harmonics whose rates coincide modulo half a turn per two days, up to sign. Each four-day interval uses the phase at its left endpoint. Six degree-15 Chebyshev series encode cosine and sine quadratures for three axes. The velocity is the analytic derivative within each interval. This approximates the sampled JPL behavior and does not establish a physical four-day oscillation.

The 318-date comparison includes 254 earlier dates, 40 new dates and a 24-date validation set. The separate stress grid samples 1 and 43 minutes before and after six boundaries spanning 1900–2100. Its clustered dates are excluded from the pooled statistics. The propagation tests use 128 Simpson panels per day to resolve the steeper slopes near boundaries while retaining the two-metre tolerance. The benchmarks compare agreement with Horizons, which also supplied the training data.

## Phase 48

The [Neptune generator](../scripts/neptune48.py) reads the Phase 47 two-hour JPL grid and the archived v0.47 Neptune center. It takes the 36,719 complete two-day intervals aligned to JD 2415004.5 TDB. The first and last partial intervals are omitted. Six groups of frequencies spaced by π radians per day share a phase within each interval. For each group the generator estimates the phase rate, then fits degree-10 Chebyshev series for sine and cosine amplitudes on each axis. Analytic slopes and positions share coefficients. The remaining 54 harmonic terms include slow modulation around the strongest frequencies. Least squares uses 150,000 grid samples selected with seed 48.

Use the Phase 46 Python environment, v0.47 orbital data, and Phase 45 Swiss satellite files for the matched comparison.

```sh
mkdir -p .cache/lab
node scripts/grid46.mjs --neptune
python3 scripts/neptune48.py .cache/lab data/orbits.json
python3 scripts/reference44.py --phase48
python3 scripts/reference44.py --phase48-validation
python3 scripts/reference44.py --phase48-edges
python3 scripts/reference44.py --phase48-extra
node scripts/check48.mts --write
node scripts/check42.mts --phase48 --bench
node scripts/check42.mts --phase48 --satellites
```

The regular comparison adds 40 and 24 dates to 318 previous dates. The two boundary sets and 32 stratified follow-up dates remain separate. The latter helped select the final fit after an earlier model missed the 30 km test target. The checks require lower median, p95 and maximum errors than the archived Neptune center across the pooled set, both new regular groups and each separate set.

The Phase 44 regression check now fixes Neptune at v0.47 on both sides of its Jupiter and Pluto comparison. Otherwise a change to Neptune alone could determine both middle observations of the all-planet distribution. An additional check requires the current maximum-distance median to improve on v0.47 on all three historical grids.

## Phase 49

The [audit](../scripts/check49.mts) evaluates v0.48.0 without refitting. With Python's Random seeded at 490096, draw one TDB date in each of 96 equal intervals from JD 2415020.5 to 2488434.5. These dates were selected before measuring errors. The audit checks that no TT epoch repeats an earlier orbital fixture. The training data and references both draw on JPL. This tests agreement on fresh dates, not independent observational accuracy.

The [reference script](../scripts/reference44.py) requests geometric vectors and osculating elements from Horizons in batches of up to 40 dates. [The reference solver](../scripts/reference42.py) rotates the vectors to the J2000 ecliptic, converts TDB to TT and numerically optimizes the two independent orbital phases. The audit compares 480 heliocentric states and 480 Earth-relative bound pairs using the Horizons mass convention. It reports the midpoint median, nearest-rank 95th percentile, maximum and TT Julian date of each maximum. Each column can peak on a different date.

The [saved results](../benchmarks/audit49.json) describe v0.48.0, and v0.49.0 has the same runtime. They are historical, so the check has no `--write` option. Without options it checks the fixture and the saved file but recomputes nothing. To recompute the errors, pass the [0.49.0 checkout](#the-0490-checkout) with `--runtime`.

```sh
node scripts/check49.mts
node scripts/check49.mts --runtime .cache/base49
```

To rebuild the fixture, use the existing Python environment. Uncached responses need Horizons access, and remote solutions can change.

```sh
mkdir -p .cache/lab
python3 scripts/reference44.py --phase49
```

The saved Swiss comparison and timings came from `node scripts/check42.mts --phase49` with `--satellites` and with `--bench`, using the optional files described for Phase 45. These commands now measure the current runtime on the same dates and print the results without saving them.

The published report uses the same JSON artifact as the offline comparison. The historical Phase 48 regression thresholds remain on their original dates. The fresh audit records every result, including misses outside those earlier thresholds.

## Phase 50

Phase 50 rebuilds the Saturn, Uranus, Neptune and Pluto system tracks and the Saturn, Uranus and Pluto centers. Other tracks and centers are unchanged from v0.49.0.

### Training data

The [grid script](../scripts/grid50.mjs) requests geometric J2000 vectors from JPL Horizons over 73,440 days from JD 2415003.5 TDB. For each planet it fetches daily heliocentric states and two-hour offsets from the system barycenter. Dropping repeated endpoints leaves 881,280 offsets per planet. The system track is the planet minus its offset on matching days. Horizons can take a bare barycenter from a different solution, so the script does not request one. The grid, fitting and packing scripts read no comparison fixture.

### Tracks

The [packer](../scripts/outer50.mjs) fits Chebyshev segments to daily positions and velocities by weighted least squares. A day of velocity has the same weight as a displacement. Coefficients are rounded to 0.1 mm.

| Track | Stored as | Segment (days) | Coefficients per axis |
| --- | --- | ---: | ---: |
| Uranus | Heliocentric | 56 | 16 |
| Saturn | Difference from Uranus | 168 | 10 |
| Neptune | Difference from Uranus | 228 | 11 |
| Pluto | Difference from Uranus | 228 | 11 |

The Sun's short-period motion is common to all four, so it is resolved once in the Uranus track. Errors in that track therefore also reach the other three.

### Centers

**Pluto** has 42 terms. Four slow harmonics and a comb of 19 fixed frequencies describe the mean and the drifting main line. The other 19 come from a search of the residual spectrum that finds 12 extra lines, drops the least useful and refines the rest.

**Saturn** has 109 terms, fitted by [saturn50.mjs](../scripts/saturn50.mjs) instead of the 72-term default in `outer50.mjs`. [Its seed](../scripts/saturn50-seed.mjs) contains the 72 terms released in v0.49.0 plus 37 frequencies from an 84-line trial on the same training grids. The added lines are more than 0.0006 rad/day from Titan's rate and more than 0.00002 rad/day from every released rate. They start at zero amplitude. All frequencies stay fixed while two least-squares passes adjust the mean and every amplitude. Several lines near Titan's rate are almost degenerate, so a small ridge keeps them close to their starting values. Individual terms should not be read as physical motions.

The Saturn and Pluto fits use about 40,000 grid rows, chosen by a fixed rule that takes one from every 22.

**Uranus** has 143 terms and the four-day waveform introduced in Phase 47, fitted by [uranus50.mjs](../scripts/uranus50.mjs). The 0.50.0 release candidate kept the v0.49.0 center and lost some accuracy. On the daily training grid its new track was better, with a maximum error of 0.27 m instead of 1.02 m. The old track had absorbed part of the slow error of the center, which the better track exposed. The fit starts from [the v0.49.0 center](../scripts/uranus50-seed.mjs), and adds 40 lines from the residual spectrum. Smaller trial sizes then drop the least useful lines. The mean, all amplitudes and the waveform are adjusted together on about 63,000 rows, one from every 14. The frequencies of the starting lines and the waveform rate stay fixed. A strong constraint makes the value and rate of each waveform join the next.

The size was chosen on the training grid, with every third 200-day block held out from the fit. These trials ran before the join constraint was added. The starting center had been fitted to the whole grid, so the held-out blocks are not fully independent.

| Held-out center error | Median (m) | 95th percentile (m) | Maximum (m) |
| --- | ---: | ---: | ---: |
| v0.49.0, 103 terms | 1.62 | 3.39 | 7.80 |
| No lines added, 103 kept | 1.62 | 3.40 | 8.05 |
| 20 lines added, 103 kept | 1.59 | 3.40 | 8.52 |
| 40 lines added, 103 kept | 1.44 | 2.94 | 7.80 |
| 70 lines added, 103 kept | 1.40 | 2.92 | 8.47 |
| 100 lines added, 103 kept | 1.38 | 2.92 | 8.20 |
| 20 lines added, 123 kept | 1.37 | 2.89 | 7.77 |
| 40 lines added, 123 kept | 1.20 | 2.58 | 7.62 |
| 100 lines added, 123 kept | 1.22 | 2.54 | 7.34 |
| 40 lines added, 143 kept | 0.89 | 1.91 | 5.24 |
| 100 lines added, 143 kept | 1.19 | 2.51 | 7.16 |

| Center error on the full two-hour grid | Median | 95th percentile | Maximum |
| --- | ---: | ---: | ---: |
| Saturn position (m) | 5.00 | 9.29 | 17.34 |
| Saturn velocity (mm/s) | 0.0437 | 0.0787 | 0.186 |
| Uranus position (m) | 0.887 | 1.91 | 5.32 |
| Uranus velocity (mm/s) | 0.0169 | 0.0525 | 0.166 |
| Pluto position (m) | 0.116 | 0.221 | 0.585 |
| Pluto velocity (mm/s) | 0.0014 | 0.0027 | 0.0066 |

These are residuals of the center alone on the training grid. They exclude track error.

### Rebuilding

The fitting scripts need Node and no other dependency. The grid script needs Horizons access and skips files already in `.cache/lab`.

```sh
node scripts/grid50.mjs
node scripts/outer50.mjs center 9
node scripts/saturn50.mjs
node scripts/uranus50.mjs
node scripts/outer50.mjs pack
node scripts/uranus50.mjs --pack
npm run build
```

The first packing command updates orbits.json and orbits.bin in `data`. It replaces only the four tracks and the Saturn and Pluto centers, so it can start from the v0.49.0 files. The second replaces only the Uranus center in orbits.json. The build needs the development dependencies. Afterward, update `data/SHA256SUMS` for both files and standalone.mjs.

On January 2, 2027, repeating the Saturn and Pluto fits and their packing step from the cached grids on Node 24.18.0 reproduced those centers and both files of the release candidate byte for byte. A second Uranus fit also reproduced the shipped orbits.json. Downloading the grids again was not tested. Horizons can revise its solutions, and other math libraries could change the last digits.

Saturn can be rebuilt only from its seed. The output of the trial that supplied the 37 added frequencies is not archived, so the repository does not reproduce that selection.

### Reference dates

[The fixture](../tests/fixtures/orbits50.json) follows the Phase 49 protocol with a new seed, 500096. It holds one TDB date from each of 96 equal intervals between JD 2415020.5 and 2488434.5. The seed was fixed before any error was measured, and the audit rejects dates found in an earlier orbital fixture. No fit used these dates as data.

They did inform development. Prototypes were compared on them, and the 109-term Saturn center was preferred after the Phase 49 and Phase 50 errors were known. The 72-term version reached a worst position error of 37.30 m on the new dates. The 143-term Uranus center was chosen on the training grid and then audited. Because it slows Uranus calls, a 103-term version was audited as well. Its worst position error was 3.97 m, above the 3.51 m of v0.49.0, so the 143-term center was kept. The audit is therefore not a blind test of the final model.

The [generator](../scripts/reference50.py) needs only the Python standard library. It makes the same Horizons requests as the [Phase 44 script](../scripts/reference44.py) and ports the rotation, TDB to TT conversion and two-ellipse search from the [Phase 42 solver](../scripts/reference42.py). The simplex search may take 20,000 steps instead of 700, because one Neptune–Jupiter search follows a nearly flat valley. The audit does not use that pair.

```sh
python3 scripts/reference50.py
python3 scripts/reference50.py --phase49
```

The first command writes the fixture, reusing any responses in `.cache/lab`. The second fetches the Phase 49 dates again and compares them with the committed fixture without writing it. On January 2, 2027 the TT dates were identical, and the largest differences were 3.6e-15 in the states (AU and AU per day) and 1.4e-14 AU in the distance bounds.

### The 0.49.0 checkout

The historical checks need the v0.49.0 release, commit `9f16c0a`, in a separate directory. Its compiled modules are committed, so it needs no build or dependencies. From a full clone run

```sh
git worktree add --detach .cache/base49 9f16c0ae0b175b85eefedd435d0ada7d174b1182
```

Remove it later with `git worktree remove .cache/base49`. Any clean checkout of that commit works. CI makes its own.

### Comparison

The [audit](../scripts/check50.mts) uses the Phase 49 error calculation, units and summary statistics. [The baseline](../benchmarks/baseline50.json) holds the v0.49.0 errors on the new dates. A runtime is accepted as the baseline only if it first reproduces the saved Phase 49 audit.

```sh
node scripts/check49.mts --runtime .cache/base49
node scripts/check50.mts --runtime .cache/base49
```

The [v0.50.0 results](../benchmarks/audit50.json) are historical since Phase 54, and nothing writes them anymore. To recompute them, pass a v0.50.0 checkout, commit `e4370cf`.

```sh
git worktree add --detach .cache/base50 e4370cf71487e5c872f2ac4529ce67b36b6faa28
node scripts/check50.mts --runtime .cache/base50
```

Without options the audit applies the targets to the current runtime.

```sh
npm run compile
node scripts/check50.mts
node scripts/check42.mts --phase50
node --test tests/audit49.test.mjs tests/audit50.test.mjs tests/neptune50.test.mjs tests/uranus50.test.mjs tests/boundaries50.test.mjs
```

It also lists every statistic that is worse than the baseline, including those without a target. `check42.mts` covers all 72 directed pairs per date. The saved Swiss comparison and timings came from `--satellites` and `--bench`. These options now print results for the current runtime without saving them.

### Targets and tests

The audit targets were set before any result from the new model was available.

- Saturn's position error must fall below the baseline in median, 95th percentile and maximum.
- Pluto's Earth-relative minimum and maximum distance errors must each fall below the baseline in the same three statistics.
- Neptune's Earth-relative distance errors must stay below 30 km.

On the new dates v0.49.0 already meets the Neptune target, with maxima of 18.03 km for the minimum distance and 12.63 km for the maximum distance. Passing there does not show an improvement. The [Neptune test](../tests/neptune50.test.mjs) therefore applies the same limit to the current runtime on the Phase 49 dates, where v0.48.0 reached 33.61 km.

The [Uranus test](../tests/uranus50.test.mjs) requires every Uranus statistic to be no worse than in v0.49.0 on both the Phase 49 and Phase 50 dates. It was added with the Uranus refit. The [audit tests](../tests/audit50.test.mjs) check the dates, the saved files and each target by name. The [Phase 49 tests](../tests/audit49.test.mjs) pin the historical file by its SHA-256 sum. The [boundary tests](../tests/boundaries50.test.mjs) decode the Saturn, Uranus, Neptune and Pluto tracks independently. They compare neighboring segments where they overlap and check continuity and derivatives across every boundary and near both ends of the date range.

### Results

All eleven audit targets pass. Errors below are median / maximum. The [README](../README.md#phase-50-outer-planets) lists every refitted planet.

| Quantity | v0.49.0 | Phase 50 |
| --- | ---: | ---: |
| Saturn position (m) | 205.77 / 305.08 | 5.49 / 12.63 |
| Pluto minimum distance (km) | 37.44 / 294.93 | 1.20 / 8.22 |
| Pluto maximum distance (km) | 105.41 / 966.20 | 2.40 / 12.95 |
| Uranus position (m) | 1.50 / 3.51 | 0.85 / 2.35 |
| Uranus minimum distance (km) | 10.14 / 161.08 | 4.58 / 86.35 |
| Uranus maximum distance (km) | 13.79 / 92.85 | 5.85 / 64.32 |
| Neptune minimum distance (km) | 1.06 / 18.03 | 0.62 / 4.50 |
| Neptune maximum distance (km) | 1.26 / 12.63 | 0.76 / 8.37 |

On the Phase 49 dates, Neptune's maximum-distance error fell from 1.00 / 33.61 to 0.88 / 11.44 km and its minimum-distance error from 0.84 / 10.14 to 0.59 / 4.31 km. `check50.mts` prints the two new maxima.

Three of 60 statistics are worse than in v0.49.0, all at rounding level.

| Statistic | v0.49.0 | Phase 50 |
| --- | ---: | ---: |
| Jupiter velocity, median (mm/s) | 0.09895285 | 0.09895285 |
| Jupiter velocity, maximum (mm/s) | 0.26373279 | 0.26373279 |
| Jupiter maximum distance, maximum (km) | 38.853712 | 38.853713 |

Jupiter's data did not change. Its differences come from the new evaluation order in the runtime.

### Limitations

- The model and references both draw on JPL Horizons. The audit measures agreement on dates outside the fitting data, not independent observational accuracy.
- The new dates helped compare prototypes, so the final errors may be somewhat optimistic. A later fit needs new dates.
- The sampled maxima come from 96 dates and are not error bounds. Saturn's center alone differs by up to 17.34 m on the training grid, more than the 12.63 m total error in the audit.
- The Phase 49 dates and their worst cases were known before this model was built. Results on them are regression checks, not fresh validation.
- The distance bounds let both bodies move independently on frozen ellipses. They do not describe actual encounters.
- Uranus has the largest distance errors of the outer planets, up to 86.35 km. Its center alone differs by up to 5.32 m on the training grid, more than the 2.35 m total error in the audit. Jupiter was not refitted and has the largest position errors.
- One warm Saturn vector call takes about 44% longer than in v0.49.0, and a Pluto call about 10% longer. A heliocentric Uranus call takes about 40% longer than in the release candidate, which we estimate is a third longer than in v0.49.0. These figures come from one computer and are not saved as a benchmark file.
- The saved warm timings exclude loading and decoding the optional tables. Separate runs do not isolate the effect of this phase.

## Phase 52

Phase 52 adds code only. No data file, checksum or standard browser file changed. [sources52.json](sources52.json) lists the URL, size, MD5 and SHA-256 of each document. The documents are not stored here. Web pages were read through a fetch tool and have no hash.

```sh
npm run compile
node --test tests/calendar52.test.mjs tests/time52.test.mjs tests/uncertainty52.test.mjs tests/envelope52.test.mjs tests/chronology52.test.mjs
node scripts/check52.mts
node scripts/spread52.mts
node scripts/envelope52.mts
node scripts/eclipse52.mts
node scripts/browser52.mts
python -I scripts/reference52.py tests/fixtures/erfa52.json
```

The last command needs pyerfa 2.0.1.5, numpy 2.6.0 and skyfield 1.55. [erfa52.json](../tests/fixtures/erfa52.json) was regenerated with the committed script on 2027-01-02 under Python 3.15.2, and the result was identical byte for byte.

### Sources

- **ΔT to 2004.** [Espenak and Meeus, NASA/TP-2006-214141](https://eclipse.gsfc.nasa.gov/5MCSE/5MCSE-Text.pdf) and the [NASA web page](https://eclipse.gsfc.nasa.gov/SEcat5/deltatpoly.html), based on Morrison and Stephenson (2004). Equation 26 of the PDF prints the lunar correction without a minus sign. The web page has the sign, and only that reproduces the eclipse catalog, so the code uses it.
- **ΔT from 2005 to 2018.** Observed TT − UT1 every 180 days, published by the IERS and the [U.S. Naval Observatory](https://maia.usno.navy.mil/ser7/). NASA's polynomial for these years is a prediction and is not used. The values were read from the copy in Skyfield 1.55. All 30 rows agree to the last digit with UT1 − UTC (Bulletin A) in the IERS file [finals2000A.all](https://datacenter.iers.org/data/9/finals2000A.all) and the [IERS leap seconds](https://hpiers.obspm.fr/iers/bul/bulc/Leap_Second.dat), kept in [iers52.json](../tests/fixtures/iers52.json). None is marked as a prediction. The USNO file `deltat.data` could not be reached, so the older USNO rows in the tests were not compared with a fresh copy. The last value is for 2018-11-02, and its trend is continued for 60 days.
- **Published errors.** NASA's σ = 0.8 t², Huber's formula before −1000, and the [table of values](https://eclipse.gsfc.nasa.gov/SEcat5/deltat.html). Interpolation between them after 1200 is our choice.
- **TDB − TT.** [USNO Circular 179](https://arxiv.org/pdf/astro-ph/0602086), equation 2.6.
- **Eclipse limits** for 1361 to 1575: abstract of [Hayakawa, Sôma and Li (2026)](https://arxiv.org/abs/2604.06705). For 1560 and 1567: [Hayakawa et al. (2026)](https://arxiv.org/abs/2607.02347).

NASA and the U.S. Naval Observatory are U.S. government agencies. No table from a newer analysis is included, because the terms of the one considered were unclear. Its supplement also has two entries for year 65 that exclude each other. We found no other source that settles this conflict. It is not evidence for any model, so no record from year 65 is used. The model is therefore not the latest.

### Uncertainty

`uncertaintySeconds` is the larger of two values, and `uncertaintyKind` says which one.

- `'published-error'` is the standard error from NASA. It applies up to about 240 CE.
- `'model-spread'` is an envelope around the differences of the model from Swiss Ephemeris 2.10.03 and the USNO and IERS series. **We fitted it by hand. It is not a published error.** After about 600 the published errors are smaller than these differences.

The knots are in `spread` in [delta-t.mts](../engine/delta-t.mts), and `spread52.mts` prints the data behind them. From 1800 to 1830 the envelope is 6 s and the largest difference 5.3 s. All differences from Swiss Ephemeris are taken at the same lunar acceleration. Another acceleration adds to them, by 55 s per 0.1″/cy² at −500 and 8 s at 1000. Newer analyses that were not compared can differ more. Tests against the same series only guard against later changes. They are not independent evidence.

### Eclipse records

A total or annular eclipse seen from a known place limits ΔT. Each record has its own test, including those the model misses.

| Record | Limits | ΔT (s) | Model (s) | Result |
| --- | --- | ---: | ---: | --- |
| −135, Babylon | Our own | 11142 to 12072 | 11858 | Inside, but the record is not verified |
| 1239, Arezzo | Our own | −4370 to 3552 | 609 | Inside |
| 1361, China | Published | −408 to 601 | 381 | Inside |
| 1514, China | Published | 277 to 890 | 184 | **93 s too low**, 4.7 published errors |
| 1542, China | Published | −328 to 332 | 158 | Inside |
| 1560, Coimbra | Published | −492 to 200 | 144 | Inside |
| | Our own | −498 to 207 | 138 | Inside |
| 1567, Rome | Published | 140 to 151 | 139 | **1 to 7 s too low**, depending on the lunar acceleration |
| | Our own | 127 to 197 | 133 | Inside by 6 s, too close to count |
| 1575, China | Published | −1762 to 1091 | 134 | Inside |
| 1715, London | Our own | −369 to 1385 | 8 | Inside |

Our own limits come from `eclipse52.mts` with the Moshier ephemeris in Swiss Ephemeris, a round Moon and modern city coordinates. They use the model with a lunar acceleration of −25.58, and the published ones use the default of −26. The list of five was fixed before the calculation and nothing was removed.

**Rome 1567.** Clavius describes a thin circle around the Moon. The published limits assume that the eclipse was total there, with the real lunar profile and a solar radius of 696,000 km. The paper considers a true ring unlikely. For a round Moon it gives 113 to 181 s, which is 14 to 16 s lower than our limits. The model is below the published limits by less than NASA's error of 20 s.

**Checks against the reports.** We compared the place and type of each of the five eclipses with the sources we could read.

| Record | Source | Status |
| --- | --- | --- |
| 1715 | [Halley's paper](https://jimclifford.ca/philosophical-transactions-ocr-1665-1869/articles/jstor-103054/) in the Philosophical Transactions, as scanned text | Confirmed. Total at Crane Court in London on 22 April. |
| 1560 | Clavius 1581, pages 425 to 426, reproduced in [Hayakawa et al.](https://arxiv.org/abs/2607.02347) | Confirmed. The Moon covered the whole Sun at Coimbra. He printed 1559 and later corrected it to 1560. |
| 1567 | The same pages | Place and year confirmed. Whether he saw a ring or a total eclipse is disputed. |
| 1239 | [Ristoro, Book I, chapter 15](https://archive.org/stream/bub_gb_KD5lWOj5KkUC/bub_gb_KD5lWOj5KkUC_djvu.txt), scanned text of the 1859 edition | Confirmed that the whole Sun was covered in Arezzo. He gives a Friday and the Sun at 20° in Gemini but no year. 3 June 1239 fits both, with the Sun at 19°. |
| −135 | Tablets BM 45745 and BM 34034 | **Not verified.** We could not read the edition. The [CDLI catalog](https://cdli.earth/artifacts/364605) lists BM 45745 as an astronomical diary from Babylon, and a [newsletter hosted by NASA](https://eclipse.gsfc.nasa.gov/SENL/SENL200404.pdf) quotes a translation with the words "entirely total". |

Most limits are wide, so an inside result is weak evidence. NASA's model was itself fitted to old eclipses, so agreement is not fully independent.

The published error does not explain the miss in 1514. Our envelope is 101 s wide there, but it was fitted by hand, so covering the miss does not support the model.

### Checks

| Check | Result |
| --- | --- |
| ERFA 2.0.1 calendar functions, 400 dates from −4799 | Equal both ways |
| JPL calendar service, 20 dates from −4712 to 2100, with weekdays | Equal both ways |
| Swiss Ephemeris, 20,000 random dates in each calendar from −4700 to 2999 | Equal both ways |
| Every day from −5000 to 2500 in all three calendars | Round trips, no gap except 1582 |
| ERFA full TDB − TT series, 400 dates | At most 6.9 µs in 1600–2200, 79.3 µs in −2000–1600 |
| ERFA apparent sidereal time, rotation for a ΔT error, 10 dates | Within 0.000001° |
| ΔT against the NASA catalog, 30 eclipses | Within 1 s plus 0.1 year of ΔT change |
| ΔT against IERS, 1973 to 2004 | Within 0.12 s |
| ΔT against USNO, 82 dates from 1657 to 1981 | Within 12.1 s, and 1.5 s from 1800 on |
| ΔT from 2005 to 2018 against the IERS file, 29 dates | Within 0.0005 s, the rounding of the stored values |
| ΔT from 2005 to 2018 against Swiss Ephemeris | Within 0.06 s |
| The same rows, each left out in turn | Within 0.07 s |
| House ranges against a separate implementation, 5 dates, 8 latitudes, errors of 6 s to 1 hour | Within 0.000001° |
| House ranges against a scan of Swiss Ephemeris houses at 1 s steps, 4 systems, 7 latitudes | Understated by at most 0.000002° |
| Houses at the observed USNO and Swiss ΔT for 1800 to 1899 | Inside the ranges. The envelope was fitted to the same series, so this is not independent |
| Every month from February 1800 to 1899, rotation for the ΔT uncertainty | Below 0.03° |
| Real houses and [unified charts](API.md#unified-charts) on nine dates from 1800 to 2198 | House ranges contain the chart angles at every sampled time |
| `sizuste/chronology` in Chrome with real house tables | Equal to Node within 1e-8 |

The NASA catalog check confirms the formula, not the model. Dates after 2100 in the tests use a supplied ΔT, not a prediction.

The comparison with separate houses found an error in the first version. It sampled every 60 s and understated the range by up to 0.13° next to the polar circles. The sweep now adds samples where an angle turns, jumps or moves unevenly.

### Limitations

- Before −720 there are no observations. The model is an extrapolation and differs from Swiss Ephemeris by up to 589 s.
- From 2005 the values are 180 days apart, so the seasonal variation of a few hundredths of a second is left out. Use `julianTT` within 1900–2100.
- Years are Julian years from 2000. NASA counts from the middle of each month, so results can differ by up to about 2 s at −1999 and much less later.
- Ancient ΔT should match the lunar ephemeris it is used with. No tidal acceleration for DE440 was found in its paper, so none is built in. A change of 0.1″/cy² moves ΔT by 55 s at −500.
- Phase 52 had no orientation table before 1800-02-01. The widths quoted for earlier years use mean Earth rotation and a fixed obliquity of 23.6°, which is enough for widths but not for positions.

## Phase 53

The early53 pack covers JD 2305447.5 to 2378527.5, end excluded. It is computed with ERFA from JPL DE440, the DE441 Moon and JPL satellite kernels for planet centers. Horizons only checks it. The [full evidence](https://github.com/sandroguras/sizuste-ephemeris/blob/main/benchmarks/history53.md) has kernels, accuracy, extrapolation tests and commands.

- **The Moon is from DE441**, like Horizons and history28. JPL recommends DE440 for its own span, and the two differ by about 0.2″ in 1600. But DE440 here would make the Moon jump by 0.02″ to 0.03″ on 1800-02-01. With DE441 it moves by less than 0.0001″. Nodes use the DE440 Moon, as in nodes31, and also join without a step.
- **Precession.** Horizons uses another long-term precession before 1799. The tables keep one formula, which causes most of the differences.
- **Evidence.** Horizons shares JPL data with the tables, so agreement is not observational accuracy. Some planet centers are extrapolated, and 642 of 2,400 comparisons do not test them.
- **Two equinoxes.** Houses use IAU 2006 and longitudes IAU 1976/1980, as in the later historical charts. They differ by 1.05″ in 1600 and 0.52″ in 1800.
- **No minor planets** were computed for these dates, and nothing is substituted.

## Phase 54

Phase 54 refits Jupiter and the Uranus center and evaluates every outer planet center faster. The Uranus track and the other tracks and centers hold the same values as in v0.50.0. The frozen model was then scored once on [blind dates](#phase-54-blind-test).

### Jupiter

[The generator](../scripts/jupiter54.py) uses the Phase 50 kind of grid from [grid50.mjs](../scripts/grid50.mjs), for Jupiter and Uranus. It reads no comparison fixture. It needs NumPy.

- **Center.** 72 lines, as before, from a new search of the two-hour offsets. The search collects 132 lines from the residual spectrum and refines all rates and amplitudes together. It then removes the weakest lines and tries to replace weak ones with stronger residual lines. [The resulting rates](../scripts/jupiter54-rates.json) are frozen. Amplitudes are fitted at those rates and rounded to 0.1 mm.
- **Track.** The difference from Uranus in 168-day segments of 11 coefficients per axis, like Saturn, Neptune and Pluto. Both sides of the difference are raw JPL data, not a packed track.

Three velocity weights were compared, on training rows only. The model was then frozen and scored once on 1,200 seeded dates off the training grid. Each cell shows median / 95th percentile / maximum. The holdout data are not in the repository, and neither are the trials with other velocity weights. The prototype was scored with the v0.50.0 engine. The released binary and Jupiter center equal the scored ones exactly, and the faster engine moves Jupiter by less than rounding.

| Jupiter on the 1,200 dates | v0.50.0 | Phase 54 |
| --- | ---: | ---: |
| Position (m) | 40.5 / 64.1 / 89.2 | 3.02 / 6.30 / 11.5 |
| Velocity (mm/s) | 0.092 / 0.204 / 0.325 | 0.039 / 0.099 / 0.204 |
| Minimum distance from Earth (km) | 4.38 / 24.0 / 52.2 | 1.86 / 11.7 / 39.4 |
| Maximum distance from Earth (km) | 4.79 / 26.7 / 63.3 | 2.09 / 12.0 / 36.3 |

The training grid is dense and covers the whole range, so these dates test interpolation inside it. The saved Phase 50 errors were also visible before this work.

```sh
node scripts/grid50.mjs 5 7
python3 scripts/jupiter54.py pack
python3 scripts/jupiter54.py search
```

The second command replaces only Jupiter in `data/orbits.json` and `data/orbits.bin`. Afterward, update `data/SHA256SUMS`. The third is optional. It repeats the search in a few minutes and compares the rates. On January 2, 2027, freshly downloaded grids gave the same binary as the frozen model, and the search gave the same 72 rates. Another NumPy or math library could change the last digits.

The binary shrank from 3,367,011 to 3,298,140 bytes. With Jupiter alone, its metadata shrank from 46,048 to 39,960 bytes. The Uranus center then brought it to 42,523.

### Uranus

[The generator](../scripts/uranus54.py) reads only the two-hour JPL offsets of Uranus from its barycenter, from [grid50.mjs](../scripts/grid50.mjs). The track did not change.

- **Waveforms.** Three four-day waveforms at 0.3935, 0.2672 and 0.5354 rad/day instead of one. The offsets hold short repeating features that few lines cannot follow, and the two new rates were found in what the old model left over. Each waveform has 16 coefficients per axis and quadrature and joins in position and velocity at every block.
- **Lines.** 150 instead of 143. The search starts from the [v0.50.0 rates](../scripts/uranus54-start.json), adds the strongest residual lines and then drops the cheapest ones.

The size and the velocity weight were chosen on held-out blocks of 200 days, every third one. The model was then frozen, fitted to the whole grid and only afterward compared with the known dates. Each cell shows median / 95th percentile / maximum on the held-out blocks.

| Uranus center | v0.50.0 | 150 lines, three waveforms |
| --- | ---: | ---: |
| Position (m) | 0.888 / 1.90 / 5.20 | 0.339 / 0.753 / 2.45 |
| Velocity (mm/s) | 0.0169 / 0.0525 / 0.155 | 0.0103 / 0.0236 / 0.0599 |

The v0.50.0 model was fitted to these blocks as well, and its rates are the starting point of the new one. The blocks therefore show that the larger model does not overfit, and are not an independent test.

```sh
node scripts/grid50.mjs 7
python3 scripts/uranus54.py pack
python3 scripts/uranus54.py trial
```

The second command replaces only center 7 in `data/orbits.json`, in about half a minute. The third repeats the comparison of sizes and weights. On January 2, 2027 a separately downloaded grid gave the same file as the frozen model, byte for byte. Another NumPy or math library could change the last digits.

### Faster centers

The engine now computes the sine and cosine of each line from one shared phase reduction and Taylor polynomials. In Saturn, 28 of the 109 lines are so close in rate that they become one carrier times a polynomial in time. The setup happens on the first call for each planet and contains no dates.

The phase reduction is exact only below 2^20 half turns. A model with a faster line, such as the archived Phase 44 Neptune center, uses the plain sum instead. [One test](../tests/centers54.test.mjs) compares all five centers and that archived model with a plain sum of sines and cosines, and [another](../tests/saturn54.test.mjs) covers Saturn's cluster. With the v0.50.0 data on 26,689 dates, Saturn moved by at most 1.5e-7 km. The other planets kept identical positions, and their velocities moved by at most 1.4e-10 km/day.

[Timings](../benchmarks/speed54.json) of one warm heliocentric state in µs, from `node scripts/speed54.mjs`. Each planet has its own process in which the engines take turns. Swiss is the stock WASM build.

| Planet | v0.49.0 | v0.50.0 | v0.53.0 | v0.54.0 | Swiss |
| --- | ---: | ---: | ---: | ---: | ---: |
| Jupiter | 2.95 | 2.82 | 2.80 | 1.36 | 5.72 |
| Saturn | 2.68 | 3.83 | 3.81 | 1.51 | 5.67 |
| Uranus | 4.18 | 5.44 | 5.55 | 2.74 | 5.65 |
| Neptune | 3.08 | 2.82 | 2.83 | 1.83 | 5.42 |
| Pluto | 1.58 | 1.73 | 1.73 | 0.99 | 5.30 |
| Sum from Mercury to Pluto | 16.23 | 17.95 | 18.06 | 9.81 | 45.45 |

The first state of a planet in a new process also decodes the tables and prepares the center, once. Medians in ms, without reading files:

| Planet | v0.49.0 | v0.50.0 | v0.53.0 | v0.54.0 |
| --- | ---: | ---: | ---: | ---: |
| Jupiter | 2.89 | 2.90 | 2.98 | 3.52 |
| Saturn | 2.89 | 3.15 | 3.16 | 3.53 |
| Uranus | 3.12 | 3.23 | 3.23 | 3.45 |

The larger Uranus model costs about 21% per warm Uranus state against the same engine with the v0.50.0 model, in 21 pairs of separate processes. Uranus still takes half the time of v0.53.0.

The chart bundle does not use these orbits. The minifier picked other variable names for it, so its checksum changed. Its size stayed at 14,115 bytes and the code is otherwise the same.

Other programs were running, with a load of about 5, so the paired ratios in the file are more reliable than the absolute times.

### Checks on known dates

[The gate](../scripts/check54.mts) compares the current runtime with v0.50.0 on the Phase 49 and Phase 50 dates. Jupiter and Uranus must each improve in all 12 statistics on both sets. Every other planet must be no worse, within the rounding tolerances of the Phase 49 audit. The [saved errors](../benchmarks/known54.json) of v0.50.0 are recomputed with that release in CI.

```sh
node scripts/check54.mts --runtime .cache/base50
node scripts/check54.mts
```

Both date sets were known during development. Passing here shows no regression and is not fresh validation.

Over all 72 directed pairs of planets on the Phase 50 dates, the worst position error fell from 77.5 to 16.3 m and the 95th percentile from 47.9 to 7.7 m. Over all planets on those dates, the Earth-relative distance errors changed as follows, in km.

| Bound | v0.50.0, 95% / worst | Phase 54, 95% / worst |
| --- | ---: | ---: |
| Minimum | 17.7 / 86.3 | 9.73 / 42.3 |
| Maximum | 16.0 / 64.3 | 11.4 / 42.5 |

### Phase 54 blind test

| Step | Time on 2027-01-02, UTC |
| --- | --- |
| 251 dates drawn and committed by hash, before any request | 17:46:21 |
| JPL Horizons values fetched and sealed by hash | 17:50:37 |
| Model at commit 1ce00bb frozen by hash | 21:01:25 |
| Set opened and scored, once | 21:01:34 |

**Dates.** One date in each of 251 equal parts of the range, from seed 540251, which follows the rule of Phases 49 and 50. A date was redrawn if it fell within a day of an earlier orbit fixture or within 0.01 day of other dates found in working files. That happened 12 times. The working files are not published, so others can confirm that the dates follow the seed with 12 redraws, but not the reason for each redraw.

**Reference.** [orbits54.json](../tests/fixtures/orbits54.json) has the format and the code of Phase 50. [barycenters54.json](../tests/fixtures/barycenters54.json) holds DE441 system barycenters, to separate model error from the choice of JPL solution. Both are the sealed files, byte for byte.

**Results.** Each cell shows median / 95th percentile / maximum. v0.50.0 and v0.53.0 give identical results. [The full report](../benchmarks/blind54.json) covers all nine planets, every comparison, the worst dates and timings. It also includes v0.50.0-rc.1, which was still registered.

| Quantity | v0.53.0 | v0.54.0 | Swiss with satellite files |
| --- | ---: | ---: | ---: |
| Jupiter position (m) | 38.3 / 66.7 / 89 | 3.12 / 5.96 / 7.51 | 40,000 / 59,300 / 66,800 |
| Jupiter velocity (mm/s) | 0.103 / 0.202 / 0.257 | 0.039 / 0.0947 / 0.209 | 1.22 / 2.33 / 13.2 |
| Jupiter minimum distance (km) | 5.33 / 24.3 / 47.5 | 2.06 / 11 / 28 | 58.6 / 251 / 912 |
| Jupiter maximum distance (km) | 4.39 / 25.9 / 47.1 | 2.45 / 11.8 / 37.4 | 65.8 / 278 / 980 |
| Uranus position (m) | 0.895 / 1.95 / 3.86 | 0.304 / 0.644 / 1.35 | 2,760,000 / 3,710,000 / 3,740,000 |
| Uranus velocity (mm/s) | 0.0163 / 0.054 / 0.125 | 0.00684 / 0.0147 / 0.0367 | 5.92 / 9.2 / 20.7 |
| Uranus minimum distance (km) | 5.93 / 25.6 / 55.1 | 2.18 / 9.97 / 26.8 | 695 / 2,240 / 3,510 |
| Uranus maximum distance (km) | 4.32 / 28.9 / 119 | 1.96 / 8.7 / 21.7 | 434 / 1,990 / 13,900 |

**Single dates.** Larger errors than each other engine, out of 8,534 comparisons, or 4,016 for native Swiss distances:

| v0.54.0 against | Larger errors | Detail |
| --- | ---: | --- |
| v0.53.0 and v0.50.0 | 382 | 150 for Jupiter and 144 for Uranus. The other 88 are rounding, for Saturn and Pluto |
| v0.49.0 | 1,821 | Includes 230 for Jupiter and Uranus, 106 for Saturn, 314 for Neptune, 7 for Pluto and rounding for Mercury to Mars |
| Swiss with satellite files | 31 | Distances only: Mars 5, Jupiter 12, Saturn 11, Uranus 3 |
| Swiss without satellite files | 5 | Mars distances |
| Swiss native distances | 0 | These use system barycenters |

The largest losses against v0.53.0:

| Quantity | Jupiter | Uranus |
| --- | --- | --- |
| Position | none | 21 dates, 0.459 against 0.111 m |
| Velocity | 21 dates, 0.130 against 0.0508 mm/s | 17 dates, 0.0118 against 0.00613 mm/s |
| Minimum distance | 61 dates, 23.4 against 0.987 km | 49 dates, 11.8 against 2.29 km |
| Maximum distance | 68 dates, 12.5 against 4.61 km | 57 dates, 21.7 against 10.9 km |

Against v0.49.0, ten statistics of Mercury to Mars are worse, by at most 1.4e-7 km or 3e-9 mm/s.

**Reproduction.** The first two commands need only the repository. The third needs `npm ci --ignore-scripts` and checkouts of the older releases. `--satellites` adds the Swiss satellite files, which are not included here, from `.cache/lab`. The last one fetches every JPL table again.

```sh
node scripts/blind54.mjs
python3 scripts/reference54.py dates
node scripts/blind54.mjs --swiss --runtime .cache/base49 --runtime .cache/base50 --runtime .cache/base53
python3 scripts/reference54.py rebuild
```

Before the release, these commands reproduced every saved accuracy figure and every count above, also with the satellite files. The fixtures were rebuilt byte for byte from the JPL responses saved during the test.

**Disclosures**

- This is agreement with JPL, which also supplied the fitting data. The two-hour fitting grid covers the whole range, so every possible date lies within an hour of a fitting sample.
- Horizons takes Uranus from ura184 and Neptune from nep098, while Swiss follows an older DE solution. Against DE441 centers, the largest Swiss position error falls from 3,737 to 1,196 km for Uranus and from 9,253 to 7,043 km for Neptune.
- Swiss without satellite files returns system barycenters for Jupiter to Pluto, which is a different point. The column with satellite files is the fairer comparison.
- Before the dates were committed, tests of the scoring program ran older releases and Swiss on 7 other dates. Those results were not kept.
- Before the freeze, 3 of 8 tests of the scoring program failed, because they expected v0.50.0-rc.1 where v0.50.0 had replaced a saved file. Only that label was changed.
- [protocol54.json](../benchmarks/protocol54.json) and the report are copies without local paths. They list the hashes of the originals. The program that drew the dates is not published, and `reference54.py` repeats its work.
- Nothing was changed after the set was opened. The dates are no longer blind, and now [guard against regressions](../tests/blind54.test.mjs).

### Limitations

- On the blind dates Saturn has the largest errors among the planets, 12.9 m and 49.5 km. Jupiter's largest maximum-distance error was 37.4 km there, against 20.3 km on the 96 Phase 50 dates.
- Warm states for all planets at one date took 1.18 µs against 1.19 µs for Swiss without satellite files. That is a tie. Distance bounds took 40.4 µs against 41.6 µs for v0.53.0, a difference too small to claim on a busy computer.
- On the Phase 50 dates Saturn now has the largest position error, 12.6 m, and the largest distance error, 42.5 km. Its model did not change.
- The worst Uranus minimum-distance error on the Phase 49 dates hardly moved, from 29.0 to 27.3 km.
- Nearly all of Jupiter's remaining distance error comes from velocity. Jupiter's worst minimum-distance error on the Phase 50 dates hardly moved, from 29.7 to 29.0 km.
- Timings come from one computer and one Node version. Loading files was not timed.
