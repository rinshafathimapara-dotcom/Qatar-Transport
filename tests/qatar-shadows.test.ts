import assert from "node:assert/strict";
import test from "node:test";
import { bundledBuildings, tileKeys, westBay, type Building } from "../src/services/3d-map/buildings";
import {
  qatarDateTime, qatarInstant, shadowLength, solarPosition,
} from "../src/services/3d-map/solar";
import { calculateShadows } from "../src/services/3d-map/shadows";

test("Qatar wall time resolves independently of host timezone and rolls over at midnight", () => {
  assert.equal(qatarInstant("2026-06-21", 0).toISOString(), "2026-06-20T21:00:00.000Z");
  assert.deepEqual(qatarDateTime(new Date("2026-06-20T21:00:00Z")), { day: "2026-06-21", minute: 0 });
  assert.throws(() => qatarInstant("2026-02-30", 0), RangeError);
  assert.throws(() => qatarInstant("2026-06-21", 1440), RangeError);
  assert.throws(() => solarPosition(new Date(), [NaN, 25]), RangeError);
  assert.throws(() => solarPosition(new Date(), [51, 95]), RangeError);
});

test("West Bay solar positions agree with independent pvlib NREL SPA reference points", () => {
  // pvlib 0.16.1 spa_python with default atmosphere, 25.3248°N 51.5302°E.
  const scenarios = [
    ["2026-06-21", 480, 41.216, 80.179],
    ["2026-06-21", 660, 81.668, 101.212],
    ["2026-06-21", 960, 30.456, 283.437],
    ["2026-12-21", 480, 19.287, 129.141],
    ["2026-12-21", 660, 40.650, 170.356],
    ["2026-12-21", 960, 8.945, 238.736],
  ] as const;
  for (const [date, minute, elevation, azimuth] of scenarios) {
    const sun = solarPosition(qatarInstant(date, minute), westBay);
    assert.ok(Math.abs(elevation - sun.elevation) < 0.1);
    assert.ok(Math.abs(azimuth - sun.azimuth) < 0.1);
    assert.ok(Math.abs((azimuth + 180) % 360 - sun.shadowBearing) < 0.1);
  }
  const sun = solarPosition(qatarInstant("2026-06-21", 660), westBay);
  assert.ok(Math.abs(+sun.sunrise! - Date.parse("2026-06-21T04:44:08+03:00")) < 60_000);
  assert.ok(Math.abs(+sun.sunset! - Date.parse("2026-06-21T18:27:12+03:00")) < 60_000);
});

const [lon, lat] = westBay;
const syntheticBuilding: Building = {
  ...bundledBuildings[0],
  geometry: { type: "Polygon", coordinates: [[
    [lon, lat], [lon + 0.0001, lat], [lon + 0.0001, lat + 0.0001],
    [lon, lat + 0.0001], [lon, lat],
  ]] },
  properties: { ...bundledBuildings[0].properties, id: "fixture", height: 30, method: "measured" },
};
const daylight = solarPosition(qatarInstant("2026-06-21", 480), westBay);
const north = { ...daylight, shadowBearing: 0, elevation: 45 };

test("a vertical building at 45 degrees extends its shadow by one building height", () => {
  assert.ok(Math.abs(shadowLength(30, 45) - 30) < 1e-9);
  const { geometry } = calculateShadows([syntheticBuilding], north, westBay);
  const vertices = geometry.coordinates.flat(2);
  const reach = (Math.max(...vertices.map(point => point[1])) - lat - 0.0001) * Math.PI * 6371008.8 / 180;
  assert.ok(Math.abs(reach - 30) < 0.001);
  assert.equal(Math.min(...vertices.map(point => point[1])), lat);
  assert.equal(Math.max(...vertices.map(point => point[0])), lon + 0.0001);
});

test("overlapping polygon sweeps merge into one geometry", () => {
  const overlap: Building = { ...syntheticBuilding, properties: { ...syntheticBuilding.properties, id: "overlap", height: 20 } };
  const single = calculateShadows([syntheticBuilding], north, westBay);
  const merged = calculateShadows([syntheticBuilding, overlap], north, westBay);
  assert.deepEqual(merged, single);
});

test("night, low sun and unknown heights produce no direct cast geometry", () => {
  const night = solarPosition(qatarInstant("2026-12-21", 0), westBay);
  const low = solarPosition(qatarInstant("2026-06-21", 290), westBay);
  assert.equal(night.status, "night");
  assert.equal(low.status, "low-sun");
  assert.deepEqual(calculateShadows([syntheticBuilding], night, westBay).geometry.coordinates, []);
  assert.deepEqual(calculateShadows([syntheticBuilding], low, westBay).geometry.coordinates, []);
  const unknown = calculateShadows(bundledBuildings, daylight, westBay);
  assert.deepEqual(unknown.geometry.coordinates, []);
  assert.deepEqual(unknown.unknownIds, ["way/1386125539"]);
});

test("the bundled footprint keeps original OSM identity without assigning a height", () => {
  const { properties, geometry } = bundledBuildings[0];
  assert.equal(properties.dataset, "OpenStreetMap");
  assert.equal(properties.sourceUrl, "https://www.openstreetmap.org/way/1386125539");
  assert.equal(properties.license, "ODbL-1.0");
  assert.equal(properties.height, null);
  assert.equal(properties.method, "unknown");
  assert.deepEqual(geometry.coordinates[0][0], geometry.coordinates[0].at(-1));
  assert.deepEqual(tileKeys([51.52, 25.32, 51.54, 25.33], 0.01, ["5153_2532", "5150_2532"]), ["5153_2532"]);
});
