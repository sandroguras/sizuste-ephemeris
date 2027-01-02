# Roadmap after Phase 49

Proposed order. Each phase should publish a coverage matrix, error distributions, missing and extra events, warm timings, cold browser trials and separate chart and optional download sizes. Keep the 1900–2100 chart path independent of optional features.

1. **Release follow-up.** Repeat the [Phase 24 measurements](README.md#phase-24-chart-results) on physical Android and iPhone hardware. Investigate Android cold p95 with more samples. Resolve [data and license review](docs/PROVENANCE.md) before publishing packages. Keep [the inventory](docs/COMPATIBILITY.md) and declaration snapshot current.
2. **Visibility validation.** Collect repeated positive and negative observations with measured sky brightness and conditions. Validate near-horizon gradients, refraction and lunar scattering separately from the geometric model.
3. **Path refinements.** Quantify limb topography and terrain effects on near-grazing events. Test additional polar and noncentral events and validate the convention for hybrid edge labels.
4. **Catalog follow-up.** Explore further lossless compression and measure optional first use on mobile. Validate more stars against independent astrometry and keep the data licensing review open.
5. **Conventions follow-up.** Validate cusp rates near polar boundaries against independent references.
6. **Phase 50 · Pluto distance errors and Saturn position.** Diagnose the 809 km Pluto maximum-distance outlier and the 298 m Saturn position outlier. Recheck the 33.61 km Neptune discrepancy. Preserve the Phase 49 results as a historical comparison and reserve new dates for validation.

## Optional performance experiments

Low priority. Keep the JavaScript runtime as the baseline. If profiling identifies a costly workload, compare a small Rust/WebAssembly implementation on desktop and mobile. Measure cold initialization, transfer size, throughput and numerical agreement before considering adoption.

Keep “Rattle” as a separate candidate to identify before evaluation. No migration is planned.
