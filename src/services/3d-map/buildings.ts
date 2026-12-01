import type { Feature, FeatureCollection, MultiPolygon, Polygon } from "geojson";
import mall from "../../data/mall-concept.json";

export type Point = [number, number];
export type Bounds = [number, number, number, number];
export type HeightMethod = "measured" | "reported" | "estimated" | "unknown";
export type Building = Feature<Polygon | MultiPolygon, {
  id: string;
  name: string;
  dataset: string;
  sourceId: string;
  sourceUrl: string;
  timestamp: string | null;
  license: string;
  height: number | null;
  base: number;
  method: HeightMethod;
  part: boolean;
  demoHeight?: boolean;
}>;
export type Buildings = FeatureCollection<Polygon | MultiPolygon, Building["properties"]>;
export type BuildingManifest = {
  version: 1;
  bounds: Bounds;
  gridDegrees: number;
  tiles: string[];
  maxHeight: number;
  counts: Record<HeightMethod, number>;
  timestamp: string | null;
};

export const westBay: Point = [51.5302, 25.3248];
// The existing OSM outline includes no verified vertical information.
export const bundledBuildings: Building[] = [{
  type: "Feature",
  geometry: { type: "Polygon", coordinates: [mall.footprint] },
  properties: {
    id: "way/1386125539",
    name: mall.name,
    dataset: "OpenStreetMap",
    sourceId: "way/1386125539",
    sourceUrl: mall.sourceUrl,
    timestamp: null,
    license: "ODbL-1.0",
    height: null,
    base: 0,
    method: "unknown",
    part: false,
  },
}];

// Prototype estimate for a low-rise building. Keep the underlying source record unchanged.
export const defaultBuildingHeight = 9;

export function withDemoHeight(building: Building): Building {
  if (building.properties.height !== null) return building;
  return {
    ...building,
    properties: {
      ...building.properties,
      height: defaultBuildingHeight,
      base: 0,
      method: "estimated",
      demoHeight: true,
    },
  };
}

export const buildingsCollection = (features: Building[]): Buildings => ({
  type: "FeatureCollection", features,
});

export function tileKeys(bounds: Bounds, grid: number, available: string[]) {
  const [west, south, east, north] = bounds.map(value => Math.floor(value / grid));
  return available.filter(key => {
    const [x, y] = key.split("_").map(Number);
    return x >= west && x <= east && y >= south && y <= north;
  });
}
