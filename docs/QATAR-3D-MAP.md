# Run the Qatar 3D map

From the Qatar-Transport checkout, use Node 22.12+ or Node 24.

```sh
npm ci
npm run dev
```

Open [the local 3D map](http://localhost:3000/3d-map). In a managed cloud shell, open a port-3000 preview if one is available. The route uses local location search, MapLibre WebGL and an optional OpenFreeMap street backdrop. Browser access to `tiles.openfreemap.org` is required for the backdrop. With the backdrop unavailable, the local outline and controls remain available over a plain background. Supabase credentials are unnecessary in demo mode.

The map opens over West Bay. The date and time slider use Qatar local time. Play advances five minutes per frame. Select a footprint to inspect its origin and height method. Reported and estimated heights receive different extrusion colours. Unknown heights remain flat. Search uses the existing bundled Qatar index by default.

## Load buildings

Download an OSM extract through its official provider, or use an existing local Qatar PBF. Use Python 3.11+ and pyosmium. Record the original extract URL, SHA-256 and provider publication date alongside each build.

```sh
python3 -m venv /tmp/qpath-osm
/tmp/qpath-osm/bin/pip install osmium==4.3.0
curl --fail --location https://download.openstreetmap.fr/extracts/asia/qatar.osm.pbf -o /tmp/qatar.osm.pbf
/tmp/qpath-osm/bin/python scripts/build-qatar-buildings.py /tmp/qatar.osm.pbf \
  --bounds 51.504 25.300 51.559 25.346 --output public/qatar-buildings
```

Omit `--bounds` to index the supplied file throughout the Qatar bounding box. Use `--source-url` for a different extract origin. The bounds are a tile selection rectangle and the country-specific extract supplies the national boundary. To refresh, stage a new output directory and replace the earlier generated directory outside a live request. Outputs are ignored by Git. Generate them before a production build if that build will serve the data.

The manifest lists tile keys, dataset bounds, SHA-256, maximum height and counts by height method. These are feature counts including building parts. The timestamp is the newest feature edit among selected records. The pipeline assembles multipolygons, keeps holes and parts, and retains full polygons in every grid cell they intersect by bounding box. It resolves duplicate outer rings within each building or part class by height quality and source type. Overlap reconciliation across datasets, near-duplicate conflation and parent/part vertical replacement need separate validation.

The browser retrieves intersecting 0.01° tiles at zoom 14 and above, with a buffer based on maximum source height and the 5° shadow cutoff. A bounded cache reuses recently fetched tiles. The same footprint IDs are deduplicated before rendering and shadow computation. Terrain and nationwide mobile performance remain validation targets.

See [the source report](BUILDING-DATA-SOURCES.md), [the analytical interface](SHADOW-ENGINE.md) and [validation](3D-MAP-VALIDATION.md).
