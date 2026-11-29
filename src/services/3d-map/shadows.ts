import polygonClipping, { type MultiPolygon, type Polygon } from "polygon-clipping";
import type { Bounds, Building, Point } from "./buildings";
import { shadowLength, type solarPosition } from "./solar";

export function calculateShadows(
  buildings: Building[],
  sun: ReturnType<typeof solarPosition>,
  origin: Point,
  viewport?: Bounds,
  merge = true,
) {
  if (!origin.every(Number.isFinite) || Math.abs(origin[0]) > 180 || Math.abs(origin[1]) >= 90) {
    throw new RangeError("Invalid shadow projection origin");
  }
  // Local equirectangular metric plane for neighbourhood-scale geometry.
  const northScale = Math.PI * 6371008.8 / 180;
  const eastScale = northScale * Math.cos(origin[1] * Math.PI / 180);
  const bearing = sun.shadowBearing * Math.PI / 180;
  const unknownIds: string[] = [];
  const pieces: Polygon[] = [];
  for (const building of buildings) {
    const { height, base, id } = building.properties;
    if (height === null || !Number.isFinite(height) || height <= base) {
      unknownIds.push(id);
      continue;
    }
    if (sun.status !== "daylight") continue;
    const polygons = building.geometry.type === "Polygon"
      ? [building.geometry.coordinates] : building.geometry.coordinates;
    const offset = (metres: number): Point => {
      const length = shadowLength(metres, sun.elevation);
      return [length * Math.sin(bearing), length * Math.cos(bearing)];
    };
    const [bottomEast, bottomNorth] = offset(base);
    const [topEast, topNorth] = offset(height);
    for (const polygon of polygons) {
      if (viewport) {
        const [west, south, east, north] = viewport;
        const outside = (axis: 0 | 1, limit: number, offset: number, direction: number) =>
          polygon[0].every(point => direction * (point[axis] + offset - limit) < 0);
        if (outside(0, west, Math.max(bottomEast, topEast) / eastScale, 1) ||
            outside(0, east, Math.min(bottomEast, topEast) / eastScale, -1) ||
            outside(1, south, Math.max(bottomNorth, topNorth) / northScale, 1) ||
            outside(1, north, Math.min(bottomNorth, topNorth) / northScale, -1)) continue;
      }
      const lower: Polygon = [];
      const upper: Polygon = [];
      for (const ring of polygon) {
        const projected = ring.map(([lon, lat]): Point =>
          [(lon - origin[0]) * eastScale, (lat - origin[1]) * northScale]);
        const bottom = projected.map(([x, y]): Point => [x + bottomEast, y + bottomNorth]);
        const top = projected.map(([x, y]): Point => [x + topEast, y + topNorth]);
        lower.push(bottom);
        upper.push(top);
        for (let i = 1; i < bottom.length; i++) {
          pieces.push([[bottom[i - 1], bottom[i], top[i], top[i - 1], bottom[i - 1]]]);
        }
      }
      pieces.push(lower, upper);
    }
  }
  // Bound argument counts during large neighbourhood sweeps.
  let batches: (MultiPolygon | Polygon)[] = pieces;
  while (merge && batches.length > 1) {
    const next: MultiPolygon[] = [];
    for (let i = 0; i < batches.length; i += 64) {
      next.push(polygonClipping.union(batches[i], ...batches.slice(i + 1, i + 64)));
    }
    batches = next;
  }
  const merged = merge ? (batches.length ? polygonClipping.union(batches[0]) : []) : pieces;
  const coordinates: MultiPolygon = merged.map(polygon => polygon.map(ring =>
    ring.map(([x, y]) => [x / eastScale + origin[0], y / northScale + origin[1]])));
  return {
    geometry: { type: "MultiPolygon" as const, coordinates },
    unknownIds,
    status: sun.status,
  };
}
