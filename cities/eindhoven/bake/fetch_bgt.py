"""Street trees and street lamps from the BGT (Basisregistratie Grootschalige Topografie, via PDOK's OGC API, CC BY 4.0):
vegetatieobject_punt with plus_type "boom" and paal with plus_type "lichtmast", as kept by the municipalities. Only
objects that are current (no end of registration) are kept. Writes <G>/bgt/trees.json.gz and lamps.json.gz:
[[lon, lat, bronhouder], ...]. The plus-types are optional in the BGT, so a municipality that does not record them
has none; the bake keeps OpenStreetMap's trees and lamps beside these.

  python fetch_bgt.py <G>/bgt"""
import sys, os, json, gzip, time, urllib.request, urllib.parse, concurrent.futures as cf
import numpy as np
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B = json.load(open(os.path.join(HERE, 'city.json')))['bounds']
OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True)
API = 'https://api.pdok.nl/lv/bgt/ogc/v1/collections'

def get(url, tries=5):
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'user-agent': 'open-data-client/1.0', 'accept': 'application/geo+json'}), timeout=180) as r: return json.load(r)
        except Exception:
            if k == tries - 1: raise
            time.sleep(2 + 4 * k)

def cell(coll, ptype, bb):
    url = f'{API}/{coll}/items?' + urllib.parse.urlencode(dict(f='json', limit=1000, plus_type=ptype, bbox=','.join(f'{v:.5f}' for v in bb)))
    out = {}
    while url:
        d = get(url)
        for f in d['features']:
            p = f['properties']; g = f.get('geometry')
            if not g or g['type'] != 'Point' or p.get('eind_registratie') or p.get('termination_date') or p.get('status') != 'bestaand': continue
            x, y = g['coordinates'][:2]
            if bb[0] <= x < bb[2] and bb[1] <= y < bb[3]: out[p['lokaal_id']] = [round(x, 7), round(y, 7), p.get('bronhouder')]
        url = next((l['href'] for l in d.get('links', []) if l.get('rel') == 'next'), None)
    return list(out.values())

xs = np.arange(B['west'], B['east'], 0.03); ys = np.arange(B['south'], B['north'], 0.02)
CELLS = [(float(x), float(y), float(min(x + 0.03, B['east'])), float(min(y + 0.02, B['north']))) for x in xs for y in ys]
for name, coll, ptype in (('trees', 'vegetatieobject_punt', 'boom'), ('lamps', 'paal', 'lichtmast')):
    path = f'{OUT}/{name}.json.gz'
    if os.path.exists(path): print(name, 'already fetched'); continue
    t0 = time.time(); rows = []
    with cf.ThreadPoolExecutor(6) as ex:
        for k, r in enumerate(ex.map(lambda bb: cell(coll, ptype, bb), CELLS)):
            rows += r
            if k % 50 == 0: print(f'[{time.time() - t0:5.0f}s] {name} {k}/{len(CELLS)} cells, {len(rows)}', flush=True)
    with gzip.open(path + '.part', 'wt') as f: json.dump(rows, f, separators=(',', ':'))
    os.replace(path + '.part', path)
    by = {}
    for r in rows: by[r[2]] = by.get(r[2], 0) + 1
    print(f'{name}: {len(rows)} current, by keeper {dict(sorted(by.items(), key=lambda kv: -kv[1]))}', flush=True)
