# Swiss Ephemeris compatibility

Inventory of 107 C declarations and 27 SEFLG names in the [pinned public header](https://github.com/aloistr/swisseph/blob/7311318f62f59e7b91d2021415d80cbcd86579e0/swephexp.h), including conditional definitions and aliases. See the [upstream programmer manual](https://www.astro.com/swisseph/swephprg.htm) for conventions. The [Sizuste API](API.md) uses named functions and structured values. No Swiss bitmask or C ABI is accepted.

**Analog** means a corresponding operation within the supported range. **Partial** means narrower coverage, a different model or an extra conversion. **Absent** marks a missing capability. **System** marks Swiss-specific infrastructure with no direct counterpart. These are functional mappings, not assertions of numerical equivalence. UT and TT are Julian days. Where a TT API is listed for a UT function, convert inputs with `julianTT` and account for returned TT epochs. The core range is 1900–2100 with function-specific boundary margins.

| Swiss function | Coverage | Sizuste and differences |
| --- | --- | --- |
| `swe_heliacal_ut` | Partial | `heliacalUT` retains geometric star thresholds. `heliacalVisibilityUT` estimates first dawn and last dusk visibility for stars and planets. |
| `swe_heliacal_pheno_ut` | Partial | `visibilityUT` reports geometry, brightness and margin in twilight or darkness. |
| `swe_vis_limit_mag` | Partial | `visibilityLimit` estimates a moonless naked-eye threshold. No optics or lunar scattering. |
| `swe_heliacal_angle` | Absent | No public equivalent. |
| `swe_topo_arcus_visionis` | Absent | No public equivalent. |
| `swe_set_astro_models` | System | No mutable Swiss state, file selector or runtime model override. |
| `swe_get_astro_models` | System | No mutable Swiss state, file selector or runtime model override. |
| `swe_version` | System | No mutable Swiss state, file selector or runtime model override. |
| `swe_get_denum` | System | No mutable Swiss state, file selector or runtime model override. |
| `swe_get_library_path` | System | No mutable Swiss state, file selector or runtime model override. |
| `swe_calc` | Partial | `positionTT`, `asteroidTT` and `heliocentricTT` for specific bodies and frames. |
| `swe_calc_ut` | Partial | `positionTT`, `asteroidTT` and `heliocentricTT` for specific bodies and frames. |
| `swe_calc_pctr` | Partial | `planetCenteredTT` for simultaneous geometric states in the fixed J2000 ecliptic. |
| `swe_solcross` | Analog | `nextLongitudeTT` with 0 for Sun and 1 for Moon. |
| `swe_solcross_ut` | Analog | `nextLongitudeTT` with 0 for Sun and 1 for Moon. |
| `swe_mooncross` | Analog | `nextLongitudeTT` with 0 for Sun and 1 for Moon. |
| `swe_mooncross_ut` | Analog | `nextLongitudeTT` with 0 for Sun and 1 for Moon. |
| `swe_mooncross_node` | Analog | `nextMoonNodeTT` returns the next crossing and direction. |
| `swe_mooncross_node_ut` | Analog | `nextMoonNodeTT` returns the next crossing and direction. |
| `swe_helio_cross` | Partial | `heliocentricCrossingTT` with direction and supported planetary IDs. |
| `swe_helio_cross_ut` | Partial | `heliocentricCrossingTT` with direction and supported planetary IDs. |
| `swe_fixstar` | Partial | `fixedStarTT` with catalog name, key, unique alias or caller-provided star. |
| `swe_fixstar_ut` | Partial | `fixedStarTT` with catalog name, key, unique alias or caller-provided star. |
| `swe_fixstar_mag` | Partial | `lookupStar` and `starCatalog` provide stored magnitudes for included rows. |
| `swe_fixstar2` | Partial | `fixedStarTT` with catalog name, key, unique alias or caller-provided star. |
| `swe_fixstar2_ut` | Partial | `fixedStarTT` with catalog name, key, unique alias or caller-provided star. |
| `swe_fixstar2_mag` | Partial | `lookupStar` and `starCatalog` provide stored magnitudes for included rows. |
| `swe_close` | System | No mutable Swiss state, file selector or runtime model override. |
| `swe_set_ephe_path` | System | No mutable Swiss state, file selector or runtime model override. |
| `swe_set_jpl_file` | System | No mutable Swiss state, file selector or runtime model override. |
| `swe_get_planet_name` | Partial | `bodies` and `asteroids` cover included IDs. |
| `swe_set_topo` | Partial | Pass an observer site to individual functions such as `horizontalPosition`. |
| `swe_set_sid_mode` | Partial | Choose a mode per call with `siderealPositionTT` or `housesUT`. |
| `swe_get_ayanamsa_ex` | Partial | `ayanamshaTT` for 50 named origins and custom anchors. No general flag selection. |
| `swe_get_ayanamsa_ex_ut` | Partial | `ayanamshaTT` for 50 named origins and custom anchors. No general flag selection. |
| `swe_get_ayanamsa` | Partial | `ayanamshaTT` for 50 named origins and custom anchors. No general flag selection. |
| `swe_get_ayanamsa_ut` | Partial | `ayanamshaTT` for 50 named origins and custom anchors. No general flag selection. |
| `swe_get_ayanamsa_name` | Partial | `ayanamshas` lists supported identifiers. |
| `swe_get_current_file_data` | System | No mutable Swiss state, file selector or runtime model override. |
| `swe_date_conversion` | Analog | `calendarToJD` rejects invalid dates. Times are seconds since 0h. |
| `swe_julday` | Analog | `calendarToJD` with `'julian'` or `'gregorian'`. Invalid dates throw instead of rolling over. |
| `swe_revjul` | Analog | `calendarFromJD` with `'julian'` or `'gregorian'`. Returns seconds since 0h. |
| `swe_utc_to_jd` | Partial | `julianTT` accepts a Julian day, without a civil calendar parser or UT1 output pair. |
| `swe_jdet_to_utc` | Absent | No public equivalent. |
| `swe_jdut1_to_utc` | Absent | No public equivalent. |
| `swe_utc_time_zone` | Absent | No public equivalent. |
| `swe_houses` | Partial | `housesUT` supports 24 choices including 36-sector Gauquelin. `housesWithSpeedUT` adds rates for cusps and three angles. |
| `swe_houses_ex` | Partial | `housesUT` supports 24 choices including 36-sector Gauquelin. `housesWithSpeedUT` adds rates for cusps and three angles. |
| `swe_houses_ex2` | Partial | `housesUT` supports 24 choices including 36-sector Gauquelin. `housesWithSpeedUT` adds rates for cusps and three angles. |
| `swe_houses_armc` | Partial | `housesARMC` accepts degrees and an optional shift. No ARMC rates. |
| `swe_houses_armc_ex2` | Partial | `housesARMC` accepts degrees and an optional shift. No ARMC rates. |
| `swe_house_pos` | Partial | `buildChart` assigns chart houses. No arbitrary mundane fractional position API. |
| `swe_house_name` | Partial | `houseName` covers 24 choices including 36-sector Gauquelin by identifier. |
| `swe_gauquelin_sector` | Partial | `gauquelinUT` for 0–1, `timedGauquelinUT` for bodies and stars, methods 2–5 with fixed refraction. |
| `swe_sol_eclipse_where` | Partial | `solarPathUT` gives central tracks and envelope limits near an eclipse. No partial-only axis intersection. |
| `swe_lun_occult_where` | Partial | `occultationWhereTT` gives the center, closest point and sampled outer boundary. No Swiss attribute array. |
| `swe_sol_eclipse_how` | Partial | `localEclipseUT` and `solarMapUT` near a known UT seed. Smooth contacts and visible durations. |
| `swe_sol_eclipse_when_loc` | Partial | `localEclipseUT` and `solarMapUT` near a known UT seed. Smooth contacts and visible durations. |
| `swe_lun_occult_when_loc` | Partial | `localOccultationUT` around a known UT seed for planets and stars. |
| `swe_sol_eclipse_when_glob` | Partial | `findEclipses` over a TT interval. For lunar contacts use `lunarContactsTT`. |
| `swe_lun_occult_when_glob` | Partial | `findGlobalOccultationsTT` for planet and star searches over a TT interval. |
| `swe_lun_eclipse_how` | Partial | `localLunarEclipseUT` near a UT seed with visibility and horizon crossings. |
| `swe_lun_eclipse_when` | Partial | `findEclipses` over a TT interval. For lunar contacts use `lunarContactsTT`. |
| `swe_lun_eclipse_when_loc` | Partial | `localLunarEclipseUT` near a UT seed with visibility and horizon crossings. |
| `swe_pheno` | Partial | `phenomenaTT` and `magnitudeTT` for supported objects. |
| `swe_pheno_ut` | Partial | `phenomenaTT` and `magnitudeTT` for supported objects. |
| `swe_refrac` | Partial | `atmosphere` provides a configurable per-model refraction calculation. |
| `swe_refrac_extended` | Partial | `atmosphere` provides a configurable per-model refraction calculation. |
| `swe_set_lapse_rate` | Partial | `atmosphere` provides a configurable per-model refraction calculation. |
| `swe_azalt` | Partial | `toHorizon` and `fromHorizon` use equatorial angles, local sidereal angle and north-based azimuth. |
| `swe_azalt_rev` | Partial | `toHorizon` and `fromHorizon` use equatorial angles, local sidereal angle and north-based azimuth. |
| `swe_rise_trans_true_hor` | Partial | `horizonEvents` over a UT interval for bodies 0–9, adjustable horizon and refraction. |
| `swe_rise_trans` | Partial | `horizonEvents` over a UT interval for bodies 0–9, adjustable horizon and refraction. |
| `swe_nod_aps` | Partial | `orbitalElementsTT`, `nextMoonNodeTT` and `nextLunarApsisTT` cover selected quantities. |
| `swe_nod_aps_ut` | Partial | `orbitalElementsTT`, `nextMoonNodeTT` and `nextLunarApsisTT` cover selected quantities. |
| `swe_get_orbital_elements` | Partial | `orbitalElementsTT` uses fixed J2000 ecliptic states and selectable mass convention. |
| `swe_orbit_max_min_true_distance` | Partial | `orbitalDistancesTT` for the Sun and nine planet centers, including Earth. |
| `swe_deltat` | Partial | `historicalDeltaT` gives seconds and an uncertainty for −1999 to 2018, from another model. `julianTT` minus input yields the library clock offset in days for 1900–2100. Modern UTC offsets differ from UT1. |
| `swe_deltat_ex` | Partial | As above. `historicalDeltaT` takes the lunar acceleration per call and selects no ephemeris. |
| `swe_time_equ` | Analog | `equationOfTime` returns seconds. |
| `swe_lmt_to_lat` | Analog | `meanToApparent` and `apparentToMean` use local Julian dates and east longitude. |
| `swe_lat_to_lmt` | Analog | `meanToApparent` and `apparentToMean` use local Julian dates and east longitude. |
| `swe_sidtime0` | Absent | No public equivalent. |
| `swe_sidtime` | Analog | `siderealTimeUT` returns degrees, with optional east longitude. |
| `swe_set_interpolate_nut` | System | No mutable Swiss state, file selector or runtime model override. |
| `swe_cotrans` | Analog | `rotateSky` rotates three or six spherical components. |
| `swe_cotrans_sp` | Analog | `rotateSky` rotates three or six spherical components. |
| `swe_get_tid_acc` | System | No mutable Swiss state, file selector or runtime model override. |
| `swe_set_tid_acc` | System | No global setting. Pass `lunarAcceleration` to `historicalDeltaT` instead. |
| `swe_set_delta_t_userdef` | System | No mutable Swiss state, file selector or runtime model override. |
| `swe_degnorm` | Absent | No public equivalent. |
| `swe_radnorm` | Absent | No public equivalent. |
| `swe_rad_midp` | Absent | No public equivalent. |
| `swe_deg_midp` | Absent | No public equivalent. |
| `swe_split_deg` | Absent | No public equivalent. |
| `swe_csnorm` | Absent | No public equivalent. |
| `swe_difcsn` | Absent | No public equivalent. |
| `swe_difdegn` | Absent | No public equivalent. |
| `swe_difcs2n` | Absent | No public equivalent. |
| `swe_difdeg2n` | Absent | No public equivalent. |
| `swe_difrad2n` | Absent | No public equivalent. |
| `swe_csroundsec` | Absent | No public equivalent. |
| `swe_d2l` | Absent | No public equivalent. |
| `swe_day_of_week` | Absent | No public equivalent. |
| `swe_cs2timestr` | Absent | No public equivalent. |
| `swe_cs2lonlatstr` | Absent | No public equivalent. |
| `swe_cs2degstr` | Absent | No public equivalent. |

## Calculation flags

| Swiss name | Corresponding behavior |
| --- | --- |
| `SEFLG_JPLEPH` | No selectable equivalent. |
| `SEFLG_SWIEPH` | No selectable equivalent. |
| `SEFLG_MOSEPH` | No selectable equivalent. |
| `SEFLG_HELCTR` | heliocentricTT, geometric states only |
| `SEFLG_TRUEPOS` | Geometric heliocentric states only |
| `SEFLG_J2000` | Fixed orbital elements only |
| `SEFLG_NONUT` | No selectable equivalent. |
| `SEFLG_SPEED3` | No selectable equivalent. |
| `SEFLG_SPEED` | `coordinatesTT` with velocity in either frame per TT day |
| `SEFLG_NOGDEFL` | No selectable equivalent. |
| `SEFLG_NOABERR` | No selectable equivalent. |
| `SEFLG_ASTROMETRIC` | No selectable equivalent. |
| `SEFLG_EQUATORIAL` | `coordinatesTT` with equatorial frame |
| `SEFLG_XYZ` | `coordinatesTT` in Cartesian form or heliocentric vectors |
| `SEFLG_RADIANS` | `coordinatesTT` with radians for spherical angles and rates. |
| `SEFLG_BARYCTR` | No selectable equivalent. |
| `SEFLG_TOPOCTR` | Observer and local event functions |
| `SEFLG_ORBEL_AA` | No selectable equivalent. |
| `SEFLG_TROPICAL` | Default ecliptic convention |
| `SEFLG_SIDEREAL` | siderealPositionTT with a named origin |
| `SEFLG_ICRS` | No selectable equivalent. |
| `SEFLG_DPSIDEPS_1980` | No selectable equivalent. |
| `SEFLG_JPLHOR` | No selectable equivalent. |
| `SEFLG_JPLHOR_APPROX` | No selectable equivalent. |
| `SEFLG_CENTER_BODY` | Fitted center corrections for selected planets, no toggle |
| `SEFLG_TEST_PLMOON` | No selectable equivalent. |
| `SEFLG_DEFAULTEPH` | No selectable equivalent. |
