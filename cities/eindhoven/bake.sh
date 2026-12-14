#!/bin/sh
# Eindhoven and Oirschot: the worldwide recipe (tools/bake/world.sh) with Dutch registers put in where they are better.
#   buildings   3D BAG measured footprints and roof heights (CC BY 4.0) in place of Overture's, Overture kept where the 3D BAG has none
#   ground      AHN terrain model (CC0) in place of the worldwide elevation tiles
#   trees/lamps the BGT's street trees and lamps (CC BY 4.0) added to OpenStreetMap's
#   streets     the BGT's surveyed road surfaces: carriageway, cycle path, pavement and square, asphalt or clinker
#   transit     lines and the train timetable cut from OVapi's national GTFS (CC0, shapes ODbL)
#   records     a card for each building from the BAG (CC0): year built, use, homes, address
# Run through `npm run bake` (tools/bake.sh), which sets CITY, ROOT, G (downloads) and OUT (tiles) and puts tools/bake on PYTHONPATH.
# Needs what world.sh needs, plus about 1.5 GB more disk for the national timetable and the registers. Cached downloads in
# $G are reused; delete $G/nl/gtfs-nl.zip to take a new timetable, $G/bag or $G/bgt to read the registers again.
set -e
: "${ROOT:?run this with: npm run bake}"; cd "$ROOT"; C=cities/$CITY; B=$C/bake; T=tools/bake
mkdir -p "$G/osm" "$G/overture" "$G/ras" "$G/misc" "$G/nl" "$G/bag" "$G/bgt" "$OUT"
V=$ROOT/.geo/venv-world
[ -x "$V/bin/python" ] || { uv venv -q --python 3.12 "$V"; uv pip install -q --python "$V/bin/python" -r $T/requirements.txt; }
PY=$V/bin/python
get() { [ -s "$2" ] || { echo "downloading $1"; curl -fSL --retry 3 -o "$2.part" "$1" && mv "$2.part" "$2"; }; }

# buildings: Overture's clip first (the frame check lives there), then the 3D BAG over it
[ -s "$G/overture/water.parquet" ] || { rm -f "$G/overture/building.overture.parquet"; "$PY" $T/fetch_overture.py "$G/overture"; }
"$PY" $B/fetch_bag.py "$G/bag"
"$PY" $B/bag_buildings.py "$G"

# ground: the AHN, read onto the bake's 10 m grid; fill_dtm.py (in world.sh) fills any gap from the worldwide tiles
[ -s "$G/ras/dtm10.npy" ] || "$PY" $B/ahn.py "$G/ras"
[ "$G/ras/dtm10f.npy" -nt "$G/ras/dtm10.npy" ] || rm -f "$G/ras/dtm10f.npy"

# OpenStreetMap, then the BGT's trees and lamps beside its own
OSM=$("$PY" -c "import json; print(json.load(open('$C/bake.json'))['osm'])")
get "$OSM" "$G/osm/region.osm.pbf"
[ -s "$G/osm/layers.pkl" ] || { rm -f "$G/osm/layers.osm.pkl"; "$PY" $T/osm_extract.py "$G/osm/region.osm.pbf" "$G/osm/layers.pkl"; }
"$PY" $B/fetch_bgt.py "$G/bgt"
"$PY" $B/fetch_bgt_surfaces.py "$G/bgt"
"$PY" $B/bgt_layers.py "$G"

# transit: the national timetable, cut to the lines here (shapes.py draws gtfs_*.zip) and the trains' timetable
get https://gtfs.ovapi.nl/nl/gtfs-nl.zip "$G/nl/gtfs-nl.zip"
[ "$G/misc/gtfs_0.zip" -nt "$G/nl/gtfs-nl.zip" ] || python3 $B/gtfs_cut.py "$G/nl/gtfs-nl.zip" "$G/misc/gtfs_0.zip" "$G/nl/rail.json.gz"

# the worldwide recipe does the rest: terrain fill, tiles, shore, transit lines, encoding
sh $T/world.sh
mkdir -p "$OUT/nl"; cp "$G/nl/rail.json.gz" "$OUT/nl/rail.json.gz"
# the buildings as they are: the 3D BAG's LoD2.2 models in place of the extruded footprints, with the years layer (about 2 min, 424 MB download once)
"$PY" $B/fetch_lod22.py "$G"
PYTHONPATH=$T "$PY" $B/meshes.py "$G" "$OUT"
# the city to come: BAG panden with a permit or a start of construction (heights estimated, see future.py)
"$PY" $B/fetch_future.py "$G/bag"
PYTHONPATH=$T "$PY" $B/future.py "$G" "$OUT"
# the municipality's own trees (public domain) in place of the guesses near them, with their height class and kind
"$PY" $B/fetch_trees.py "$G/nl"
PYTHONPATH=$T "$PY" $B/trees.py "$G" "$OUT"
"$PY" $T/codec.py "$OUT"
# what the BAG says about each building: a layer of its own beside the tiles, which it does not change
"$PY" $B/records.py "$G/bag" "$OUT"
echo "$CITY baked into $OUT"
