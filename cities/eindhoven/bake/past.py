"""Eindhoven in earlier years: the national air photographs, and what was built up when.
  CITY=eindhoven python3 cities/eindhoven/bake/past.py <SRC>
Writes cities/eindhoven/static/past/{maps,growth}.json, which ship with the app. <SRC> holds
  luchtfoto.xml    https://service.pdok.nl/hwh/luchtfotorgb/wmts/v1_0?request=GetCapabilities&service=WMTS
  stadsontwikkeling-in-erfgoedkaart-historisch-landschap.geojson
                   https://data.eindhoven.nl/api/explore/v2.1/catalog/datasets/<name>/exports/geojson (public domain)
The photographs stay with PDOK (Beeldmateriaal Nederland, CC BY 4.0); the server relays a tile when somebody looks at it."""
import json, os, re, sys
import numpy as np, shapely
from shapely.geometry import shape
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../tools/bake'))
from geo import fwd, CITY_DIR, S, W, N, E
SRC, OUT = sys.argv[1], f'{CITY_DIR}/static/past'; os.makedirs(OUT, exist_ok=True)

# ---- one set per year: the 8 cm photographs where there are any, else the 25 cm ones
have = {}
for y, kind in re.findall(r'<ows:Identifier>(20\d\d)_(orthoHR|ortho25)</ows:Identifier>', open(f'{SRC}/luchtfoto.xml', encoding='utf8').read()):
    if have.get(y) != 'orthoHR': have[y] = kind
maps = [dict(id=f'lucht-{y}', year=int(y), name=f'Air photographs of {y}', credit='Beeldmateriaal Nederland, PDOK (CC BY 4.0)', url=f'https://service.pdok.nl/hwh/luchtfotorgb/wmts/v1_0/{y}_{k}/EPSG:3857/{{z}}/{{x}}/{{y}}.jpeg', b=[W, S, E, N], z=[10, 20 if k == 'orthoHR' else 19], photo=True) for y, k in sorted(have.items())]
json.dump({'maps': maps}, open(f'{OUT}/maps.json', 'w'), separators=(',', ':'))

# ---- built-up ground by the map it is first on and the last it is on, rings as whole metres, each point from the one before
out = []
for q in json.load(open(f'{SRC}/stadsontwikkeling-in-erfgoedkaart-historisch-landschap.geojson', encoding='utf8'))['features']:
    p = q['properties']; g = shapely.simplify(shapely.make_valid(shapely.transform(shape(q['geometry']), lambda c: np.column_stack(fwd(c[:, 0], c[:, 1])))), 2)
    for part in shapely.get_parts(g):
        if part.geom_type != 'Polygon' or part.area < 40: continue
        rings = []
        for r in (part.exterior, *part.interiors):
            c = np.round(np.array(r.coords)[:-1] * [1, -1]).astype(int); c[1:] = c[1:] - c[:-1]; rings.append(c.ravel().tolist())
        out.append([{1940: 1941}.get(int(p['jaaraanleg']), int(p['jaaraanleg'])), int(p['jaarsloop'] or 0), *rings])
b = np.array([shapely.bounds(shapely.transform(shape(q['geometry']), lambda c: np.column_stack(fwd(c[:, 0], c[:, 1])))) for q in json.load(open(f'{SRC}/stadsontwikkeling-in-erfgoedkaart-historisch-landschap.geojson', encoding='utf8'))['features']])
box = [int(b[:, 0].min()) - 10, -int(b[:, 3].max()) - 10, int(b[:, 2].max()) + 10, -int(b[:, 1].min()) + 10]
json.dump({'credit': 'Municipality of Eindhoven', 'box': box, 'areas': out}, open(f'{OUT}/growth.json', 'w'), separators=(',', ':'))
print(len(maps), 'years of photographs,', maps[0]['year'], 'to', maps[-1]['year'], '|', len(out), 'areas,', sorted({a[0] for a in out}), '|', os.path.getsize(f'{OUT}/growth.json') >> 10, 'kB')
