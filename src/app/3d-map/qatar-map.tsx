"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import maplibre, { type ExpressionSpecification, type GeoJSONSource, type Map as MapLibreMap, type StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { buildingsCollection, bundledBuildings, defaultBuildingHeight, tileKeys, westBay, withDemoHeight,
  type Bounds, type Building, type BuildingManifest, type Buildings, type Point } from "@/services/3d-map/buildings";
import { minimumSolarElevation, qatarDateTime, qatarInstant, qatarZone, solarPosition } from "@/services/3d-map/solar";
import type { calculateShadows } from "@/services/3d-map/shadows";
import styles from "./qatar-map.module.css";

const baseStyle = "https://tiles.openfreemap.org/styles/liberty";
const previewLayer = "qpath-preview-buildings";
const destinations: { name: string; center: Point }[] = [
  { name: "West Bay", center: westBay },
  { name: "Al Rayyan", center: [51.42, 25.29] },
  { name: "Lusail", center: [51.509, 25.405] },
  { name: "Al Wakrah", center: [51.606, 25.171] },
  { name: "Al Khor", center: [51.503, 25.683] },
  { name: "Dukhan", center: [50.787, 25.427] },
  { name: "Mesaieed", center: [51.553, 24.991] },
  { name: "Al Ruwais", center: [51.216, 26.133] },
];
// OpenMapTiles also encodes its generic fallback as 5 m.
const tileFallbackHeight = 5;
const tileHeight: ExpressionSpecification = ["number", ["get", "render_height"], defaultBuildingHeight];
const previewHeight: ExpressionSpecification = [
  "case", ["==", tileHeight, tileFallbackHeight], defaultBuildingHeight, tileHeight,
];
const dataRoot = "/qatar-buildings";
const empty = buildingsCollection([]);
const emptyShadow: ReturnType<typeof calculateShadows>["geometry"] = { type: "MultiPolygon" as const, coordinates: [] };
const detailZoom = 14;
const timeFormat = new Intl.DateTimeFormat("en-GB", { timeZone: qatarZone, timeStyle: "short" });
const tileCache = new Map<string, Buildings>();

async function getTile(key: string) {
  const cached = tileCache.get(key);
  if (cached) return cached;
  const response = await fetch(`${dataRoot}/tiles/${key}.json`);
  if (!response.ok) throw new Error("Building tile unavailable");
  const tile = await response.json() as Buildings;
  if (tileCache.size >= 128) tileCache.delete(tileCache.keys().next().value!);
  tileCache.set(key, tile);
  return tile;
}

function addPreviewLayer(style: StyleSpecification) {
  const buildingLayer = style.layers.find(layer =>
    "source-layer" in layer && layer["source-layer"] === "building");
  if (!buildingLayer || !("source" in buildingLayer)) return false;

  style.layers = style.layers.filter(layer =>
    layer.type !== "fill-extrusion" || layer["source-layer"] !== "building");
  if (buildingLayer.type === "fill") delete buildingLayer.maxzoom;
  let position = style.layers.length;
  while (position > 0 && style.layers[position - 1].type === "symbol") position--;
  style.layers.splice(position, 0, {
    id: previewLayer, type: "fill-extrusion", source: buildingLayer.source,
    "source-layer": "building", minzoom: 14,
    filter: ["!=", ["to-string", ["get", "hide_3d"]], "true"],
    paint: {
      "fill-extrusion-height": previewHeight,
      "fill-extrusion-base": ["min", previewHeight, ["max", 0, ["coalesce", ["get", "render_min_height"], 0]]],
      "fill-extrusion-color": ["interpolate", ["linear"], previewHeight, 0, "#e5d6c3", 150, "#fff7e8"],
      "fill-extrusion-opacity": 1,
    },
  });
  return true;
}

function getPreviewCasters(map: MapLibreMap): Building[] {
  const layer = map.getLayer(previewLayer);
  if (!layer || !("source" in layer) || typeof layer.source !== "string") return [];
  const unique = new Map<string, Building>();
  for (const feature of map.querySourceFeatures(layer.source, { sourceLayer: "building" })) {
    const { geometry, properties } = feature;
    if (String(properties.hide_3d) === "true" ||
        (geometry.type !== "Polygon" && geometry.type !== "MultiPolygon")) continue;
    const id = JSON.stringify(geometry.coordinates);
    if (unique.has(id)) continue;
    const rawHeight = properties.render_height;
    const height = typeof rawHeight === "number" && rawHeight !== tileFallbackHeight
      ? rawHeight : defaultBuildingHeight;
    const base = Math.min(height, Math.max(0, properties.render_min_height ?? 0));
    if (!Number.isFinite(height) || !Number.isFinite(base) || base >= height) continue;
    unique.set(id, {
      type: "Feature", geometry,
      properties: {
        id: "", name: "", dataset: "OpenFreeMap", sourceId: "",
        sourceUrl: "https://openfreemap.org/", license: "ODbL-1.0", timestamp: null,
        method: "estimated", height, base, part: base > 0,
      },
    });
  }
  return [...unique.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, building]) => building);
}

function addLayers(map: MapLibreMap) {
  map.addSource("qpath-buildings", { type: "geojson", data: empty, attribution:
    'Building data © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>' });
  map.addSource("qpath-shadows", { type: "geojson", data: emptyShadow });
  map.addLayer({ id: "qpath-shadow", type: "fill", source: "qpath-shadows",
    paint: { "fill-color": "#292944", "fill-opacity": 0.58 } }, map.getLayer(previewLayer) ? previewLayer : undefined);
  map.addLayer({ id: "qpath-outline", type: "fill", source: "qpath-buildings",
    paint: { "fill-color": "#c4a27a", "fill-opacity": 0.72, "fill-outline-color": "#64472e" } });
  map.addLayer({ id: "qpath-volume", type: "fill-extrusion", source: "qpath-buildings",
    filter: ["in", ["get", "method"], ["literal", ["measured", "reported", "estimated"]]],
    paint: { "fill-extrusion-color": ["match", ["get", "method"], "estimated", "#e0cfbb", "#f5eee5"],
      "fill-extrusion-height": ["get", "height"], "fill-extrusion-base": ["get", "base"],
      "fill-extrusion-opacity": 0.94 } });
}

export default function QatarMap({ initialClock }: { initialClock: ReturnType<typeof qatarDateTime> }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const worker = useRef<Worker | null>(null);
  const requestId = useRef(0);
  const shadowBusy = useRef(false);
  const queuedShadow = useRef<{ id: number; args: Parameters<typeof calculateShadows> } | null>(null);
  const [styleVersion, setStyleVersion] = useState(0);
  const [mapAttempt, setMapAttempt] = useState(0);
  const [mapStatus, setMapStatus] = useState("");
  const [previewCasters, setPreviewCasters] = useState<Building[]>([]);
  const [previewAvailable, setPreviewAvailable] = useState(false);
  const [basemap, setBasemap] = useState("Loading basemap…");
  const [view, setView] = useState<{ bounds: Bounds; center: Point; zoom: number }>();
  const [manifest, setManifest] = useState<BuildingManifest>();
  const [dataStatus, setDataStatus] = useState("");
  const [tileBuildings, setTileBuildings] = useState<Building[]>(bundledBuildings);
  const [selected, setSelected] = useState<Building["properties"]>();
  const [clock, setClock] = useState({ ...initialClock, minute: 9 * 60 });
  const [playing, setPlaying] = useState(false);
  const playbackStart = useRef(0);
  const [is3d, setIs3d] = useState(true);
  const [showShadows, setShowShadows] = useState(true);
  const [shadowStatus, setShadowStatus] = useState("");
  const [shadow, setShadow] = useState<typeof emptyShadow>(emptyShadow);
  const [query, setQuery] = useState("");
  const [locations, setLocations] = useState<{ id: string; name: string; latitude: number; longitude: number; category?: string; address?: string }[]>([]);
  const [searchStatus, setSearchStatus] = useState("");
  const search = useRef<AbortController | null>(null);
  const sun = useMemo(() => solarPosition(qatarInstant(clock.day, clock.minute), view?.center ?? westBay),
    [clock, view]);

  useEffect(() => {
    if (!container.current) return;
    setMapStatus("");
    setBasemap("Loading basemap…");
    setPreviewAvailable(false);
    setPreviewCasters([]);
    setShadow(emptyShadow);
    const fallbackStyle: StyleSpecification = { version: 8, sources: {}, layers: [
      { id: "background", type: "background", paint: { "background-color": "#e8e3d9" } },
    ] };
    let instance: MapLibreMap;
    try {
      instance = new maplibre.Map({
        container: container.current,
        style: fallbackStyle,
        center: westBay, zoom: 15.5, pitch: 54, bearing: -22, maxPitch: 65,
        maxBounds: [[50.55, 24.4], [52.05, 26.52]],
        attributionControl: { compact: true },
      });
    } catch {
      setMapStatus("The map requires WebGL. Sunlight calculations are still available.");
      return;
    }
    map.current = instance;
    const controller = new AbortController();
    const updateView = () => {
      const bounds = instance.getBounds();
      const center = instance.getCenter();
      setView({ bounds: [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()],
        center: [center.lng, center.lat], zoom: instance.getZoom() });
    };
    instance.addControl(new maplibre.NavigationControl({ visualizePitch: true }), "top-right");
    instance.on("moveend", updateView);
    const resize = new ResizeObserver(() => instance.resize());
    resize.observe(container.current);
    instance.on("webglcontextlost", () => setMapStatus("The map graphics stopped. Reload the map to try again."));
    instance.on("webglcontextrestored", () => setMapStatus(""));
    let loadingStreetMap = true;
    let streetStyleApplied = false;
    const useFallback = () => {
      if (!loadingStreetMap) return;
      loadingStreetMap = false;
      controller.abort();
      setBasemap("Street map unavailable. Showing the City Center Doha outline.");
      setPreviewAvailable(false);
      if (streetStyleApplied) instance.setStyle(fallbackStyle, { diff: false });
    };
    const timeout = window.setTimeout(useFallback, 12000);
    instance.on("style.load", () => {
      addLayers(instance);
      setStyleVersion(version => version + 1);
    });
    instance.on("click", event => {
      const layers = ["qpath-volume", "qpath-outline"].filter(layer => instance.getLayer(layer));
      if (!layers.length) return;
      const feature = instance.queryRenderedFeatures(event.point, { layers })[0];
      setSelected(feature?.properties as Building["properties"] | undefined);
    });
    updateView();
    fetch(baseStyle, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("Basemap unavailable");
        const style = await response.json() as StyleSpecification;
        if (controller.signal.aborted) return;
        const hasPreview = addPreviewLayer(style);
        Object.values(style.sources).forEach(source => {
          if (source.type === "vector" && source.url) source.url = new URL(source.url, response.url || baseStyle).href;
        });
        const vectorSources = Object.keys(style.sources).filter(id => style.sources[id].type === "vector");
        instance.on("sourcedata", event => {
          if (!loadingStreetMap || !streetStyleApplied || !event.tile ||
              !vectorSources.includes(event.sourceId)) return;
          loadingStreetMap = false;
          window.clearTimeout(timeout);
          setBasemap("");
          setPreviewAvailable(hasPreview);
        });
        if (!vectorSources.length) {
          useFallback();
          return;
        }
        streetStyleApplied = true;
        instance.setStyle(style, { diff: false });
      })
      .catch(() => {
        if (!controller.signal.aborted) useFallback();
      });
    return () => {
      window.clearTimeout(timeout);
      resize.disconnect();
      controller.abort();
      search.current?.abort();
      instance.remove();
      map.current = null;
    };
  }, [mapAttempt]);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${dataRoot}/manifest.json`, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) return;
        const value = await response.json() as BuildingManifest;
        if (value.version !== 1 || value.gridDegrees <= 0) throw new Error("Invalid manifest");
        setManifest(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) setDataStatus("Imported building coverage could not be loaded.");
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!view || !manifest || view.zoom < detailZoom) return;
    let active = true;
    // Pad for offscreen casters at the lowest modelled elevation.
    const pad = manifest.maxHeight / Math.tan(minimumSolarElevation * Math.PI / 180) / 96000;
    const [w, s, e, n] = view.bounds;
    const keys = tileKeys([w - pad, s - pad, e + pad, n + pad], manifest.gridDegrees, manifest.tiles);
    Promise.all(keys.map(getTile)).then(tiles => {
      if (!active) return;
      const unique = new Map(bundledBuildings.map(feature => [feature.properties.id, feature]));
      for (const tile of tiles) {
        for (const feature of tile.features) unique.set(feature.properties.id, feature);
      }
      setTileBuildings([...unique.values()]);
      setDataStatus(keys.length ? "" : "No imported buildings intersect this view.");
    }).catch(() => {
      if (!active) return;
      setTileBuildings(bundledBuildings);
      setDataStatus("Some building tiles could not be loaded.");
    });
    return () => { active = false; };
  }, [manifest, view]);

  const detail = (view?.zoom ?? 15.5) >= detailZoom;
  const buildings = useMemo(() => buildingsCollection(
    detail && (manifest || !previewAvailable) ? tileBuildings.map(withDemoHeight) : [],
  ), [detail, manifest, previewAvailable, tileBuildings]);

  useEffect(() => {
    try {
      const instance = new Worker(new URL("../../services/3d-map/shadow.worker.ts", import.meta.url));
      worker.current = instance;
      instance.onmessage = ({ data }: MessageEvent<{
        id: number; result?: ReturnType<typeof calculateShadows>; error?: string;
      }>) => {
        if (data.id === requestId.current || (data.result && queuedShadow.current)) {
          if (data.result) setShadow(data.result.geometry);
          setShadowStatus(data.error ?? "");
        }
        const next = queuedShadow.current;
        queuedShadow.current = null;
        shadowBusy.current = next !== null;
        if (next) instance.postMessage(next);
      };
      instance.onerror = () => setShadowStatus("Shadow worker unavailable.");
      return () => {
        instance.terminate();
        worker.current = null;
        shadowBusy.current = false;
        queuedShadow.current = null;
      };
    } catch {
      setShadowStatus("Shadow worker unavailable.");
    }
  }, []);

  useEffect(() => {
    const instance = map.current;
    if (!instance || !previewAvailable || manifest || !detail) return;
    const refresh = () => {
      const next = getPreviewCasters(instance);
      setPreviewCasters(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
    };
    instance.on("idle", refresh);
    refresh();
    return () => { instance.off("idle", refresh); };
  }, [previewAvailable, manifest, detail, view, styleVersion]);

  const casters = manifest || !previewAvailable ? buildings.features : previewCasters;
  useEffect(() => {
    const id = ++requestId.current;
    queuedShadow.current = null;
    if (!worker.current || !showShadows || !detail || sun.status !== "daylight") return;
    const submit = () => {
      const instance = worker.current;
      if (!instance) return;
      const job = { id, args: [casters, sun, view?.center ?? westBay, view?.bounds, false] as Parameters<typeof calculateShadows> };
      if (shadowBusy.current) {
        queuedShadow.current = job;
      } else {
        shadowBusy.current = true;
        instance.postMessage(job);
      }
    };
    // Keep one representation during scrubbing, playback, and pause.
    submit();
  }, [casters, detail, showShadows, sun, view]);

  useEffect(() => {
    const source = map.current?.getSource("qpath-buildings") as GeoJSONSource | undefined;
    source?.setData(buildings);
  }, [buildings, styleVersion]);

  useEffect(() => {
    const source = map.current?.getSource("qpath-shadows") as GeoJSONSource | undefined;
    source?.setData(detail && showShadows && sun.status === "daylight" ? shadow : emptyShadow);
  }, [detail, shadow, showShadows, styleVersion, sun.status]);

  useEffect(() => {
    if (map.current?.getLayer(previewLayer)) {
      map.current.setLayoutProperty(previewLayer, "visibility", is3d && !manifest ? "visible" : "none");
    }
    if (map.current?.getLayer("qpath-volume")) {
      map.current.setLayoutProperty("qpath-volume", "visibility", is3d ? "visible" : "none");
    }
  }, [is3d, manifest, styleVersion]);

  const firstMinute = sun.sunrise ? qatarDateTime(sun.sunrise).minute : 360;
  const lastMinute = sun.sunset ? qatarDateTime(sun.sunset).minute : 1080;

  useEffect(() => {
    if (!playing) return;
    const start = performance.now();
    const startMinute = playbackStart.current;
    const minutesPerMs = (lastMinute - firstMinute) / 12000;
    let displayed = startMinute;
    let frame = 0;
    const advance = (now: number) => {
      const minute = Math.min(lastMinute, startMinute + Math.floor((now - start) * minutesPerMs));
      if (minute !== displayed) {
        displayed = minute;
        setClock(value => ({ ...value, minute }));
      }
      if (minute < lastMinute) frame = requestAnimationFrame(advance);
      else setPlaying(false);
    };
    frame = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(frame);
  }, [playing, firstMinute, lastMinute]);

  function togglePlayback() {
    if (playing) {
      setPlaying(false);
      return;
    }
    const minute = clock.minute < firstMinute || clock.minute >= lastMinute ? firstMinute : clock.minute;
    playbackStart.current = minute;
    setClock({ ...clock, minute });
    setPlaying(true);
  }

  async function findLocation(event: FormEvent) {
    event.preventDefault();
    if (query.trim().length < 2) return;
    search.current?.abort();
    const controller = new AbortController();
    search.current = controller;
    setSearchStatus("Searching…");
    setLocations([]);
    try {
      const response = await fetch(`/api/geocode?q=${encodeURIComponent(query.trim())}`, { signal: controller.signal });
      if (!response.ok) throw new Error("Geocoder unavailable");
      const results = await response.json() as typeof locations;
      setLocations(results.slice(0, 5));
      setSearchStatus(results.length ? "" : "No matching locations.");
    } catch {
      if (!controller.signal.aborted) setSearchStatus("Location search unavailable.");
    }
  }

  const known = buildings.features.filter(feature => feature.properties.height !== null).length;
  const counts = manifest?.counts;
  const total = counts ? Object.values(counts).reduce((sum, count) => sum + count, 0) : 1;
  return (
    <main className={styles.shell}>
      <header className={styles.header}>
        <Link href="/" className={styles.brand}>QPath <span>/</span> Journey planner</Link>
        <h1>Qatar 3D map</h1>
        <p>Explore building footprints and how sunlight changes across the day.</p>
      </header>
      <div className={styles.workspace}>
        <section className={styles.mapPanel} aria-label="Interactive Qatar map">
          <div className={styles.canvas} ref={container} />
          <div className={styles.mapControls}>
            <button onClick={() => {
              setIs3d(!is3d);
              map.current?.easeTo({ pitch: is3d ? 0 : 54 });
            }}>{is3d ? "View 2D" : "View 3D"}</button>
            <button onClick={() => map.current?.easeTo({ bearing: 0 })}>Face north</button>
            <button onClick={() => map.current?.flyTo({ center: westBay, zoom: 15.5, pitch: is3d ? 54 : 0, bearing: -22 })}>Reset to West Bay</button>
          </div>
          {(mapStatus || basemap || !detail) && <div className={styles.mapNote}>
            {mapStatus || basemap || "Zoom in to load building detail."}
            {(mapStatus || basemap.startsWith("Street map unavailable")) && <button onClick={() => {
              setIs3d(true);
              setMapAttempt(attempt => attempt + 1);
            }}>Reload map</button>}
          </div>}
        </section>
        <aside className={styles.sidebar}>
          <section>
            <h2>Find a place</h2>
            <label>
              Jump to a city
              <select value="" onChange={event => {
                const destination = destinations.find(place => place.name === event.target.value);
                if (destination) map.current?.flyTo({ center: destination.center, zoom: 15.5 });
              }}>
                <option value="">Choose a city</option>
                {destinations.map(place => <option key={place.name}>{place.name}</option>)}
              </select>
            </label>
            <form className={styles.search} onSubmit={findLocation}>
              <input aria-label="Location in Qatar" placeholder="Search Qatar" value={query} onChange={event => setQuery(event.target.value)} />
              <button type="submit">Search</button>
            </form>
            {searchStatus && <p role="status">{searchStatus}</p>}
            {locations.length > 0 && <ul className={styles.results}>{locations.map(location =>
              <li key={location.id}><button onClick={() => {
                map.current?.flyTo({ center: [location.longitude, location.latitude], zoom: 15.5 });
                setLocations([]);
                setQuery(location.name);
              }}>{location.name}{(location.category || location.address) &&
                <small>{[location.category, location.address].filter(Boolean).join(" · ")}</small>}</button></li>)}</ul>}
          </section>
          <section>
            <h2>Sunlight <small>Qatar time</small></h2>
            <label className={styles.date}>Date <input type="date" min="1900-01-01" max="2100-12-31"
              value={clock.day} onChange={event => {
                if (event.target.value && event.target.validity.valid) {
                  setPlaying(false);
                  setClock({ ...clock, day: event.target.value });
                }
              }} /></label>
            <label className={styles.slider}>Time <strong>{timeFormat.format(qatarInstant(clock.day, clock.minute))}</strong>
              <input type="range" min="0" max="1439" value={clock.minute}
                onChange={event => {
                  setPlaying(false);
                  setClock({ ...clock, minute: +event.target.value });
                }} />
            </label>
            <div className={styles.buttons}>
              <button onClick={togglePlayback}>{playing ? "Pause" : "Play day"}</button>
              <button onClick={() => { setPlaying(false); setClock(qatarDateTime(new Date())); }}>Now</button>
            </div>
            <dl className={styles.stats}>
              <div><dt>Sunrise</dt><dd>{sun.sunrise ? timeFormat.format(sun.sunrise) : "—"}</dd></div>
              <div><dt>Sunset</dt><dd>{sun.sunset ? timeFormat.format(sun.sunset) : "—"}</dd></div>
              <div><dt>Elevation</dt><dd>{sun.elevation.toFixed(1)}°</dd></div>
              <div><dt>Azimuth</dt><dd>{sun.azimuth.toFixed(1)}°</dd></div>
            </dl>
            <label className={styles.checkbox}><input type="checkbox" checked={showShadows}
              onChange={event => setShowShadows(event.target.checked)} /> Show estimated shadows</label>
            <p role="status">{shadowStatus || (sun.status === "night" ? "Sun below the horizon." :
              sun.status === "low-sun" ? "Shadows are omitted below 5° solar elevation." :
              !detail ? "Zoom in to calculate shadows." :
              !casters.some(building => building.properties.height !== null) ? "No building heights loaded for shadows in this view." :
              shadow.coordinates.length === 0 && showShadows ? "No ground shadows available for this view yet." :
              "Flat-ground estimates based on available heights.")}</p>
          </section>
          <section>
            <h2>Building data</h2>
            <p>Demo heights and shadows are illustrative. Coverage depends on which buildings are mapped.</p>
            {previewAvailable && !manifest && <p>Qatar-wide prototype using OpenFreeMap footprints. Tile heights can be approximate. Missing tile heights and 5 m tile defaults use a 9 m demo estimate.</p>}
            <p>{total.toLocaleString()} source footprint{total === 1 ? "" : "s"} · {(counts?.unknown ?? 1).toLocaleString()} without heights</p>
            <p>{manifest ? "Imported OSM extract" : "Bundled City Center Doha outline"} · {known} usable heights loaded</p>
            {counts && <p>{counts.measured} measured · {counts.reported} reported · {counts.estimated} estimated</p>}
            {dataStatus && <p role="status">{dataStatus}</p>}
            {selected ? <>
              <h3>{selected.name || "Building"}</h3>
              <p>{selected.method === "unknown" ? "Height unknown" : `${selected.height} m · ${selected.demoHeight ? "demo estimate" : selected.method}`}</p>
              <p><a href={selected.sourceUrl} target="_blank" rel="noreferrer">{selected.dataset} {selected.sourceId}</a>
                {" · "}{selected.license}</p>
            </> : <p>Select a building to see its source and height.</p>}
          </section>
        </aside>
      </div>
    </main>
  );
}
