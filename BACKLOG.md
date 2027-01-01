# Roadmap after Phase 24

Proposed order. Each phase should publish a coverage matrix, error distributions, missing and extra events, warm timings, cold browser trials and separate chart and optional download sizes. Keep the 1900–2100 chart path independent of optional features.

1. **Release follow-up.** Repeat the [Phase 24 measurements](README.md#phase-24-chart-results) on physical Android and iPhone hardware. Investigate Android cold p95 with more samples. Resolve [data and license review](docs/PROVENANCE.md) before publishing packages. Keep [the inventory](docs/COMPATIBILITY.md) and declaration snapshot current.
2. **Visibility validation.** Collect repeated positive and negative observations with measured sky brightness and conditions. Validate near-horizon gradients, refraction and lunar scattering separately from the geometric model.
3. **Phase 25 · Eclipse paths.** Add continuous centerlines, path limits, duration and visibility maps. Test polar and grazing cases, local rise/set clipping and sensitivity to lunar limb topography against external predictions.
4. **Phase 26 · Catalogs.** Expand star identifiers, proper motion data and asteroid coverage in optional, versioned packs. Check data redistribution terms and test held-out bodies against independent epochs.
5. **Phase 27 · Conventions.** Fill prioritized house systems, sidereal origins, additional coordinate flags and timed stellar sectors. Publish the reference definition for each convention and document polar behavior.
6. **Phase 28 · Historical range.** Prototype optional date blocks beyond 1900–2100. Validate time conversion, calendar boundaries and uncertainty in Earth rotation before extending advertised accuracy.

## Optional performance experiments

Low priority. Keep the JavaScript runtime as the baseline. If profiling identifies a costly workload, compare a small Rust/WebAssembly implementation on desktop and mobile. Measure cold initialization, transfer size, throughput and numerical agreement before considering adoption.

Keep “Rattle” as a separate candidate to identify before evaluation. No migration is planned.
