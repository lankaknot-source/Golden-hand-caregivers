"""Build assets/lk-places.js from a Geofabrik Sri Lanka .osm.pbf extract.
Run with Python 3, osmium and shapely. Only named public features are exported.
"""
import json
import sys
from pathlib import Path

import osmium
import shapely

tags = {
    "amenity": ["hospital", "clinic", "university", "college", "school", "police",
                "bus_station", "townhall", "courthouse", "library", "post_office", "fire_station"],
    "healthcare": ["hospital", "clinic"],
    "building": ["hospital"],
    "railway": ["station"],
    "leisure": ["stadium", "park"],
    "tourism": ["museum", "attraction"],
    "shop": ["mall"],
    "place": ["city", "town", "suburb", "neighbourhood", "village", "hamlet"],
}
filters = [(k, v) for k, values in tags.items() for v in values]
factory = osmium.geom.WKBFactory()
features = (osmium.FileProcessor(sys.argv[1])
            .with_areas(osmium.filter.TagFilter(*filters))
            .with_filter(osmium.filter.TagFilter(*filters)))
rows = set()


def encode(item):
    return json.dumps(item, ensure_ascii=False, separators=(",", ":"))


def point(lon, lat):
    return [round(lon * 100000), round(lat * 100000)]


for obj in features:
    if not (obj.is_node() or obj.is_area()):
        continue
    name = obj.tags.get("name:en") or obj.tags.get("name") or obj.tags.get("name:si") or obj.tags.get("name:ta")
    if not name or obj.tags.get("access") == "private" and obj.tags.get("leisure") == "park":
        continue
    name = " ".join(name.split())[:110]
    if not name or name.isdecimal() or "://" in name:
        continue
    health = {obj.tags.get("amenity"), obj.tags.get("healthcare"), obj.tags.get("building")}
    kind = "hospital" if "hospital" in health else "clinic" if "clinic" in health else "place" if obj.tags.get("place") in tags["place"] else "landmark"
    if obj.is_node():
        if obj.location.valid():
            rows.add(encode([*point(obj.location.lon, obj.location.lat), kind, name]))
        continue
    try:
        shape = shapely.from_wkb(factory.create_multipolygon(obj))
    except (RuntimeError, shapely.errors.GEOSException):
        continue
    for polygon in shape.geoms:
        center = polygon.representative_point()
        row = [*point(center.x, center.y), kind, name]
        if kind in ("hospital", "clinic"):
            simple = polygon.simplify(0.00002, preserve_topology=True)
            row.append([[point(x, y) for x, y in ring.coords] for ring in [simple.exterior, *simple.interiors]])
        rows.add(encode(row))

out = Path(__file__).resolve().parents[1] / "assets" / "lk-places.js"
with out.open("w", encoding="utf-8", newline="\n") as f:
    f.write("// © OpenStreetMap contributors, ODbL 1.0, via Geofabrik. See lk-places-LICENSE.txt\n")
    f.write("const lkPlaces = [\n")
    f.write(",\n".join(sorted(rows)))
    f.write("\n];\nif (typeof module !== 'undefined') module.exports = lkPlaces;\n")
print(len(rows), "places")
