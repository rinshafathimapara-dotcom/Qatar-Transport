# Solar position and shadow geometry

`src/services/3d-map/solar.ts` converts Qatar civil time to a UTC instant and uses SunCalc 2 for apparent elevation, clockwise azimuth from true north, sunrise and sunset. The browser evaluates solar position at the map centre, so one compact neighbourhood shares a solar direction. The API also accepts coordinates for a different neighbourhood. `Asia/Qatar` is UTC+03:00 for the supported modern dates.

`calculateShadows(buildings, sun, origin)` in `src/services/3d-map/shadows.ts` accepts footprint features and a local WGS84 origin. It projects the footprints into a local metric plane, sweeps the lower and upper footprint along the shadow bearing, unions projected roof and wall geometry, and converts the result back to a WGS84 GeoJSON MultiPolygon. Offset distance at height h equals h / tan(elevation). Overlapping projected areas merge once. The result includes the solar status and IDs with unknown height. The renderer calls this same function inside a Web Worker.

The ground is assumed level. The model uses vertical walls and flat roofs, with optional raised bases for building parts. It includes ground occupied by building footprints where the projected cast covers that footprint. Terrain, roof slopes, vegetation, canopies, translucent structures and atmospheric variation can change actual shade. Below the geometric model cutoff of 5° apparent elevation, the engine returns a low-sun state rather than creating kilometre-scale uncertain footprints. The night state represents the absence of modelled direct sunlight.

## Future routing contract

Evaluate a corridor in small neighbourhoods and time slices. Each computation should supply:

| Input | Meaning |
| --- | --- |
| `instant`, `origin` | UTC arrival instant and WGS84 neighbourhood origin |
| `buildings` | Versioned footprint inputs including potential off-corridor casters |
| `validatedCoverage` | Independently validated spatial mask for completeness and heights |
| `route` | WGS84 pedestrian polyline with planned segment arrival times |

For each segment or subdivision, calculate cast geometry at its expected arrival time, intersect the line with both the coverage mask and the shadow union, then accumulate shaded, exposed and unknown metres in metric coordinates. Keep a separate night or low-sun state. A tile’s existence, an empty shadow union, and a missing height each carry insufficient evidence of exposure. Reserve a full-route percentage for sufficiently validated coverage and always return the unknown distance.

A time-dependent edge cost can later compare shade-priority travel time with the unmodified shortest and fastest routes. Cache on dataset version, time bucket, neighbourhood, and model settings. Treat any resulting estimates as environmental information. Current routing, observations and journey ranking use their existing logic.
