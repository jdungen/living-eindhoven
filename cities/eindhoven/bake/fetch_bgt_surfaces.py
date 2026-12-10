"""The street as it is laid: the BGT's wegdeel and ondersteunend wegdeel (Basisregistratie Grootschalige Topografie, via
PDOK's OGC API, CC BY 4.0). Each is a surveyed polygon with what it is for (functie: rijbaan, fietspad, voetpad,
voetgangersgebied, parkeervlak, berm ...) and what it is made of (fysiek voorkomen: gesloten verharding = asphalt,
open verharding = clinkers or slabs, half verhard, onverhard, groenvoorziening). Only current objects at ground level
are kept: decks and tunnels (relatieve hoogteligging other than 0) stay with the OpenStreetMap roads, which carry them.

Writes <G>/bgt/surfaces.pkl.gz: {"keys": [(functie, fysiek voorkomen), ...], "k": uint16 per polygon, "wkb": [bytes, ...]}
with the polygons in longitude and latitude.

  python fetch_bgt_surfaces.py <G>/bgt"""
import sys, os, json, gzip, time, pickle, urllib.request, urllib.parse, concurrent.futures as cf
import numpy as np, shapely
from shapely.geometry import shape
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B = json.load(open(os.path.join(HERE, 'city.json')))['bounds']
OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True); PATH = f'{OUT}/surfaces.pkl.gz'
API = 'https://api.pdok.nl/lv/bgt/ogc/v1/collections'
if os.path.exists(PATH): print('surfaces already fetched'); sys.exit(0)

def get(url, tries=6):
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'user-agent': 'open-data-client/1.0', 'accept': 'application/geo+json'}), timeout=180) as r: return json.load(r)
        except Exception:
            if k == tries - 1: raise
            time.sleep(2 + 4 * k)

def cell(coll, bb):
    """Every current ground-level polygon whose first vertex lies in the cell, so one on a border is taken once."""
    url = f'{API}/{coll}/items?' + urllib.parse.urlencode(dict(f='json', limit=1000, bbox=','.join(f'{v:.5f}' for v in bb)))
    out = []
    while url:
        d = get(url)
        for f in d['features']:
            p = f['properties']; g = f.get('geometry')
            if not g or g['type'] not in ('Polygon', 'MultiPolygon'): continue
            if p.get('eind_registratie') or p.get('termination_date') or p.get('status') != 'bestaand' or (p.get('relatieve_hoogteligging') or 0) != 0: continue
            c = g['coordinates'][0][0] if g['type'] == 'Polygon' else g['coordinates'][0][0][0]
            if not (bb[0] <= c[0] < bb[2] and bb[1] <= c[1] < bb[3]): continue
            try: s = shapely.force_2d(shape(g))
            except Exception: continue
            out.append((p.get('functie') or '', p.get('fysiek_voorkomen') or '', shapely.to_wkb(shapely.set_precision(s, 1e-7))))
        url = next((l['href'] for l in d.get('links', []) if l.get('rel') == 'next'), None)
    return out

DX, DY = 0.012, 0.008
xs = np.arange(B['west'], B['east'], DX); ys = np.arange(B['south'], B['north'], DY)
CELLS = [(float(x), float(y), float(x + DX), float(y + DY)) for x in xs for y in ys]
keys, K, W = {}, [], []; t0 = time.time()
for coll in ('wegdeel', 'ondersteunendwegdeel'):
    with cf.ThreadPoolExecutor(8) as ex:
        for n, rows in enumerate(ex.map(lambda bb: cell(coll, bb), CELLS)):
            for fn, fy, w in rows: K.append(keys.setdefault((fn, fy), len(keys))); W.append(w)
            if n % 100 == 0: print(f'[{time.time() - t0:5.0f}s] {coll} {n}/{len(CELLS)} cells, {len(W)} polygons', flush=True)
with gzip.open(PATH + '.part', 'wb', compresslevel=4) as f: pickle.dump({'keys': list(keys), 'k': np.asarray(K, 'u2'), 'wkb': W}, f, protocol=4)
os.replace(PATH + '.part', PATH)
cnt = np.bincount(np.asarray(K), minlength=len(keys))
print(f'surfaces: {len(W)} polygons')
for (fn, fy), c in sorted(zip(keys, cnt), key=lambda kv: -kv[1]): print(f'  {c:7d}  {fn} / {fy}')
