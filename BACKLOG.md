# Roadmap after Phase 22

Proposed order. Each phase should publish a coverage matrix, error distributions, missing and extra events, warm timings, cold browser trials and separate chart and optional download sizes. Keep the 1900–2100 chart path independent of optional features.

1. **Phase 23 · Release and compatibility.** Inventory public Swiss functions, supported flags, time scales and known differences. Test the packed library on Node, Chrome, Firefox, Safari and physical phones. Add payload budgets and checks for public type changes. Separate development fixtures from release downloads.
2. **Phase 24 · Visibility.** Extend the fixed twilight threshold to extinction, sky brightness, observer conditions and contrast. Include heliacal rising and setting and compare with published observations. Separate dates defined by different models.
3. **Phase 25 · Eclipse paths.** Add continuous centerlines, path limits, duration and visibility maps. Test polar and grazing cases, local rise/set clipping and sensitivity to lunar limb topography against external predictions.
4. **Phase 26 · Catalogs.** Expand star identifiers, proper motion data and asteroid coverage in optional, versioned packs. Check data redistribution terms and test held-out bodies against independent epochs.
5. **Phase 27 · Conventions.** Fill prioritized house systems, sidereal origins, additional coordinate flags and timed stellar sectors. Publish the reference definition for each convention and document polar behavior.
6. **Phase 28 · Historical range.** Prototype optional date blocks beyond 1900–2100. Validate time conversion, calendar boundaries and uncertainty in Earth rotation before extending advertised accuracy.

## Optional performance experiments

Low priority. Keep the JavaScript runtime as the baseline. If profiling identifies a costly workload, compare a small Rust/WebAssembly implementation on desktop and mobile. Measure cold initialization, transfer size, throughput and numerical agreement before considering adoption.

Keep “Rattle” as a separate candidate to identify before evaluation. No migration is planned.
