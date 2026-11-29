#!/usr/bin/env python3
"""Extract OSM buildings into spatially indexed, full-footprint GeoJSON tiles."""

import argparse
from collections import Counter, defaultdict
import hashlib
import json
import math
from pathlib import Path
import re
import tempfile

import osmium


GRID = 0.01
QATAR = [50.55, 24.4, 52.05, 26.52]
SOURCE = "https://download.openstreetmap.fr/extracts/asia/qatar.osm.pbf"
LICENCE = "ODbL-1.0"


def numeric(tag, units=False):
    value = (tag or "").strip()
    match = re.fullmatch(r"(\d+(?:\.\d+)?)(?:\s*(m|ft|feet))?" if units else r"(\d+(?:\.\d+)?)", value)
    if not match:
        return None
    number = float(match[1])
    return number * 0.3048 if units and match[2] in ("ft", "feet") else number


def ring_key(ring):
    points = tuple(tuple(point) for point in ring[:-1])
    start = points.index(min(points))
    forward = points[start:] + points[:start]
    return min(forward, forward[:1] + forward[:0:-1])


class Buildings(osmium.SimpleHandler):
    def __init__(self, bounds):
        super().__init__()
        self.bounds = bounds
        self.factory = osmium.geom.GeoJSONFactory()
        self.features = {}
        self.rejected = 0
        self.duplicates = 0

    def area(self, area):
        tags = area.tags
        building, part = tags.get("building"), tags.get("building:part")
        is_part = part not in (None, "no")
        if not is_part and building in (None, "no"):
            return
        if tags.get("location") == "underground":
            return

        try:
            geometry = json.loads(self.factory.create_multipolygon(area))
        except (RuntimeError, ValueError):
            self.rejected += 1
            return
        rings = [polygon[0] for polygon in geometry["coordinates"]]
        if not rings or any(len(ring) < 4 for ring in rings):
            self.rejected += 1
            return
        points = [point for ring in rings for point in ring]
        west, east = min(p[0] for p in points), max(p[0] for p in points)
        south, north = min(p[1] for p in points), max(p[1] for p in points)
        if east < self.bounds[0] or north < self.bounds[1] or west > self.bounds[2] or south > self.bounds[3]:
            return

        height = numeric(tags.get("height"), units=True)
        method = "reported"
        if not height:
            levels = numeric(tags.get("building:levels"))
            roof = numeric(tags.get("roof:height"), units=True) or 0
            height = round(levels * 3 + roof, 2) if levels else None
            method = "estimated" if height is not None else "unknown"
        base = numeric(tags.get("min_height"), units=True)
        if base is None:
            base = (numeric(tags.get("building:min_level")) or 0) * 3
            if base and height is not None:
                method = "estimated"
        # Drop implausible heights instead of allowing malformed tags to inflate tiles.
        if height is None or not base < height <= 1000:
            height, base, method = None, 0, "unknown"

        source_id = f"{'way' if area.from_way() else 'relation'}/{area.orig_id()}"
        key = (is_part, tuple(sorted(ring_key(ring) for ring in rings)))
        feature = {
            "type": "Feature", "geometry": geometry,
            "properties": {
                "id": source_id, "name": tags.get("name:en") or tags.get("name") or "",
                "dataset": "OpenStreetMap", "sourceId": source_id,
                "sourceUrl": f"https://www.openstreetmap.org/{source_id}",
                "timestamp": area.timestamp.isoformat() if area.version else None,
                "license": LICENCE, "height": height, "base": base,
                "method": method, "part": is_part,
            },
        }
        priority = ({"unknown": 0, "estimated": 1, "reported": 2}[method], not area.from_way(), source_id)
        if key in self.features:
            self.duplicates += 1
            if priority <= self.features[key][0]:
                return
        self.features[key] = (priority, (west, south, east, north), feature)


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pbf", type=Path, help="Local OSM PBF or OSM XML extract")
    parser.add_argument("--output", type=Path, required=True, help="New output directory")
    parser.add_argument("--bounds", type=float, nargs=4, default=QATAR, metavar=("W", "S", "E", "N"))
    parser.add_argument("--source-url", default=SOURCE, help="URL or identifier of the exact input extract")
    args = parser.parse_args()
    west, south, east, north = args.bounds
    if not (-180 <= west < east <= 180 and -90 <= south < north <= 90):
        parser.error("invalid bounds")
    if args.output.exists():
        parser.error("output already exists; choose a new directory")

    handler = Buildings(args.bounds)
    handler.apply_file(str(args.pbf), locations=True, idx="flex_mem")
    tiles = defaultdict(list)
    counts = Counter(dict.fromkeys(("measured", "reported", "estimated", "unknown"), 0))
    maximum = 0
    timestamp = None
    for _, (w, s, e, n), feature in sorted(handler.features.values(), key=lambda item: item[0][2]):
        props = feature["properties"]
        counts[props["method"]] += 1
        maximum = max(maximum, props["height"] or 0)
        if props["timestamp"] and (timestamp is None or props["timestamp"] > timestamp):
            timestamp = props["timestamp"]
        for x in range(math.floor(w / GRID), math.floor(e / GRID) + 1):
            for y in range(math.floor(s / GRID), math.floor(n / GRID) + 1):
                tiles[f"{x}_{y}"].append(feature)

    with args.pbf.open("rb") as file:
        digest = hashlib.file_digest(file, "sha256").hexdigest()
    manifest = {
        "version": 1, "gridDegrees": GRID, "tiles": sorted(tiles), "bounds": args.bounds,
        "maxHeight": maximum, "counts": counts, "timestamp": timestamp,
        "source": args.source_url, "sha256": digest, "license": LICENCE,
        "invalidAreas": handler.rejected, "duplicateAreas": handler.duplicates,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.output.parent) as directory:
        staging = Path(directory) / "dataset"
        (staging / "tiles").mkdir(parents=True)
        for key, features in tiles.items():
            write_json(staging / "tiles" / f"{key}.json", {"type": "FeatureCollection", "features": features})
        write_json(staging / "manifest.json", manifest)
        staging.rename(args.output)
    print(json.dumps(manifest | {"tiles": len(tiles)}, indent=2))


if __name__ == "__main__":
    main()
