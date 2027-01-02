# Sizuste and Swiss Ephemeris

Sizuste targets offline chart calculations in TypeScript. Swiss offers a larger catalog, a longer time span and more control over scientific conventions. A migration needs explicit choices for dates, time scales, bodies, reference frames and calculation flags.

| Area | Sizuste | Swiss Ephemeris |
| --- | --- | --- |
| Runtime | TypeScript source, compiled ECMAScript modules and a paged browser chart build. No Swiss dependency at runtime. | C library with a C API. We benchmark a WebAssembly build in Chrome. |
| Time coverage | Standard natal chart range 1900–2100. Unified charts cover 1600 through 2198, and some readers 1 February 1800 through 2198. Check the range of each function. | Planetary and lunar files cover roughly 13,000 BCE through 16,997 CE. Individual bodies and backends have their own limits. |
| Data selection | Tasks select specific tables. Optional packs are loaded on demand. | Swiss files, JPL and Moshier are selectable where supported. |
| Coordinates | Named calculations and result objects. Some conversions require separate calls. | Bit flags select centers, coordinates, effects and velocity options. |
| Fixed stars | 1,784 catalog entries, 7,293 stored aliases and caller-supplied stars. | Separate fixed-star catalog and naming conventions. Resolve names explicitly when migrating. |
| Small bodies | Fourteen numbered asteroids in the minor and minor26 packs, with other supported bodies in chart and extended data. | Hundreds of thousands of downloadable asteroid files. |
| Houses | 24 choices in the precision API, 15 in the compact chart. Rates are available for a subset of angles. | The same named methods, with differences in polar conventions and auxiliary angles. |
| Sidereal | 47 numbered presets, three additional stellar origins and custom anchors. | 47 predefined modes in the upstream header and user-defined settings. |
| Events | Planetary and lunar positions, stations, eclipses, occultations, conjunctions and visibility with function-specific restrictions. Global lunar occultation footprints, geocentric planet–Sun contacts and local Mercury and Venus transits. | Broader options for observing conditions and event searches, including native search flags and additional contact attributes. |
| Utilities | Julian and Gregorian calendar conversion with date validation, and a historical ΔT estimate from −1999 to 2018. Time zones and some angle and string operations are left to the caller. | Includes calendar conversion, date validation, UTC conversion, angle formatting and helpers. |
| Distribution | GPL-3.0-only code. The adapted HYG data has separate CC BY-SA 4.0 terms. | AGPL or Swiss Ephemeris Professional License. |

The [function matrix](COMPATIBILITY.md) maps 107 C declarations and 27 flag names. Of the declarations, 15 have corresponding operations, 56 are partial, 23 are absent and 13 concern Swiss infrastructure. Several declarations map to one task. The counts are not a percentage of astronomical capability. Planet-centered states and orbital distance extrema cover a subset of bodies and conventions. Conversions from TT or UT1 to UTC and time zone conversion remain absent.

For NatalView's supported charts the [browser measurements](../README.md#phase-52-chart-results) favor Sizuste. The [contact comparison](../README.md#phase-38-planetary-solar-contacts) tests a specific astrometric geometry. Neither is a general ranking of all Swiss functions. A smaller standard browser transfer does not imply a smaller complete installation.

See the [Sizuste API](API.md), [distribution notices](../NOTICE.md), Swiss [technical guide](https://github.com/aloistr/swisseph/blob/master/doc/swisseph.md), [programming manual](https://github.com/aloistr/swisseph/blob/master/doc/swephprg.md), [header](https://github.com/aloistr/swisseph/blob/master/swephexp.h) and [license](https://github.com/aloistr/swisseph/blob/master/LICENSE).
