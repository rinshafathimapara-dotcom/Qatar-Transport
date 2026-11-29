# West Bay prototype validation

| Available coverage | Total footprints | Measured | Reported | Estimated | Unknown |
| --- | ---: | ---: | ---: | ---: | ---: |
| Bundled City Center Doha, OSM way 1386125539 | 1 | 0 | 0 | 0 | 1 |
| West Bay and national OSM imports | Unmeasured | — | — | — | — |

The source polygon covers one building footprint. It does not establish completeness for a surrounding area. The managed proxy returned HTTP 403 to the Qatar extract, alternate OSM extract and the OpenFreeMap style host. No genuine height-bearing West Bay import, landmark rooftop-height comparison or timestamped on-site shadow comparison was possible. A local extract is sufficient to run the importer without network access. The cloud draft requests the two default hostnames for user review.

## Independent solar reference

At 25.3248° N, 51.5302° E, pvlib 0.16.1 `spa_python` with its default atmospheric settings produced the following NREL SPA reference values. The automated test compares SunCalc angles to these values with a 0.1° tolerance.

| Qatar civil time | Apparent elevation | Azimuth from north |
| --- | ---: | ---: |
| 2026-06-21 08:00 | 41.216° | 80.179° |
| 2026-06-21 11:00 | 81.668° | 101.212° |
| 2026-06-21 16:00 | 30.456° | 283.437° |
| 2026-12-21 08:00 | 19.287° | 129.141° |
| 2026-12-21 11:00 | 40.650° | 170.356° |
| 2026-12-21 16:00 | 8.945° | 238.736° |

Summer rise and set were compared to `sun_rise_set_transit_spa` at 04:44:08 and 18:27:12 local time. This verifies selected astronomical inputs. It does not validate heights, obstacles or predicted shadows in the field.

## App and ingestion checks

- `npm run typecheck` passed.
- `npm test` passed with 72 tests, including 66 existing tests. New checks cover civil time, invalid coordinates, independent solar positions, shadow length and direction, overlap, nighttime, low sun, unknown heights, provenance and tile selection.
- A temporary synthetic OSM XML import verified geometry parsing, grid output, duplicate handling and conversion of 100 ft to 30.48 m. No fixture is bundled as map data.
- A clean `npm run build` passed. The production server returned HTTP 200 for the journey planner, `/3d-map` and the local geocoder.
- Headless Chromium with software WebGL verified fallback map rendering, City Center selection and its unknown height, camera controls, date and time, play and pause, current time, Katara search and a 390 px viewport without horizontal overflow.
- An intercepted synthetic tile verified that morning and afternoon rendered shadows differ, the toggle removes the cast and midnight produces an empty cast. This browser fixture was used only during testing.
