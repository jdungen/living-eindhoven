"""Named areas for cities/eindhoven/areas.geojson: the CBS districts (wijken) of every municipality the bounds touch,
from the CBS Wijken- en Buurtenkaart 2024 on PDOK (CC BY 4.0), clipped to the bounds. Also prints the "dense" list
for bake.json: districts with at least 1000 addresses per km2 around them (CBS omgevingsadressendichtheid), plus the
district that holds Oirschot's village centre.

  .geo/venv-world/bin/python cities/eindhoven/bake/areas.py  > writes cities/eindhoven/areas.geojson"""
import json, os, re, sys, urllib.request, shapely
from shapely.geometry import shape, box, mapping
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B = json.load(open(os.path.join(HERE, 'city.json')))['bounds']
U = ('https://service.pdok.nl/cbs/wijkenbuurten/2024/wfs/v1_0?service=WFS&version=2.0.0&request=GetFeature'
     '&typeNames=wijkenbuurten:wijken&outputFormat=application/json&srsName=EPSG:4326&count=5000'
     f"&bbox={B['south']},{B['west']},{B['north']},{B['east']},urn:ogc:def:crs:EPSG::4326")
d = json.load(urllib.request.urlopen(U, timeout=180))
frame = box(B['west'], B['south'], B['east'], B['north'])
rows = []
for f in d['features']:
    p = f['properties']
    if p.get('water') == 'JA': continue
    g = shape(f['geometry']); g = g if g.is_valid else g.buffer(0); g = g.intersection(frame)
    if g.is_empty or g.area < 1e-6: continue
    nm = re.sub(r'^Wijk \d+\s+', '', p['wijknaam']).strip()
    rows.append([nm, p, g])
cnt = {}
for r in rows: cnt[r[0]] = cnt.get(r[0], 0) + 1
for r in rows:
    if cnt[r[0]] > 1: r[0] = f"{r[0]} ({r[1]['gemeentenaam']})"
feats, dense = [], []
for nm, p, g in rows:
    g = shapely.set_precision(g, 1e-6)
    feats.append({'type': 'Feature', 'properties': {'name': nm, 'wijkcode': p['wijkcode'], 'gemeente': p['gemeentenaam']}, 'geometry': mapping(g)})
    if (p.get('omgevingsadressendichtheid') or 0) >= 1000 or p['wijkcode'] == 'WK082300': dense.append(nm)
json.dump({'type': 'FeatureCollection', 'features': feats}, open(os.path.join(HERE, 'areas.geojson'), 'w'), ensure_ascii=False, separators=(',', ':'))
print(len(feats), 'areas;', len(dense), 'dense', file=sys.stderr)
print(json.dumps(dense, ensure_ascii=False))
