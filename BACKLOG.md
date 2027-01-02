# Roadmap after Phase 54

Proposed order. Each phase should publish a coverage matrix, error distributions, missing and extra events, warm timings, cold browser trials and separate chart and optional download sizes. Keep the 1900–2100 chart path independent of optional features.

1. **Release follow-up.** Repeat the [Phase 24 measurements](README.md#phase-24-chart-results) on physical Android and iPhone hardware. Investigate Android cold p95 with more samples. Resolve [data and license review](docs/PROVENANCE.md) before publishing packages. Keep [the inventory](docs/COMPATIBILITY.md) and declaration snapshot current.
2. **Visibility validation.** Collect repeated positive and negative observations with measured sky brightness and conditions. Validate near-horizon gradients, refraction and lunar scattering separately from the geometric model.
3. **Path refinements.** Quantify limb topography and terrain effects on near-grazing events. Test additional polar and noncentral events and validate the convention for hybrid edge labels.
4. **Catalog follow-up.** Explore further lossless compression and measure optional first use on mobile. Validate more stars against independent astrometry and keep the data licensing review open.
5. **Conventions follow-up.** Validate cusp rates near polar boundaries against independent references. Compare chart longitudes with Swiss at one matched equinox. Part of the 0.108″ median Swiss difference may be a shared offset between equinox models, which has not been tested.
6. **Outer planet follow-up.** After [Phase 54](README.md#phase-54-outer-planets), Saturn has the largest errors, up to 13 m in position and 50 km in distance on the blind dates. Some single dates are worse than in v0.53.0. The first state of an outer planet takes up to about 0.5 ms longer, once. Any new fit needs fresh validation dates that are kept out of prototype comparisons.
7. **Unified chart follow-up.** [Unified charts](docs/API.md#unified-charts) cover 1600-01-01 through 2198-12-31 in one call. Outside 1900–2100 they lack mean Lilith, sidereal and Vedic charts, which need independent references first. Before 1800-02-01 they also lack Chiron and the four asteroids, which need a source with a known error that far back. Measure the optional first load on mobile.
8. **Historical time follow-up.** The [ΔT model](docs/PROVENANCE.md#phase-52) is from 2006 and misses the limits from the 1514 eclipse by 93 s. Consider a newer analysis with clear terms of use. Read the edition of the Babylonian tablets for the −135 eclipse, and add more records. Compare the older USNO rows in the tests with a fresh download. Houses before 1600 need an orientation table or model.

## Optional performance experiments

Low priority. Keep the JavaScript runtime as the baseline. If profiling identifies a costly workload, compare a small Rust/WebAssembly implementation on desktop and mobile. Measure cold initialization, transfer size, throughput and numerical agreement before considering adoption.

Keep “Rattle” as a separate candidate to identify before evaluation. No migration is planned.
