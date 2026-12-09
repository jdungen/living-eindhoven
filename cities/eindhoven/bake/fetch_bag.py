"""Fetch the measured buildings and the address register for the bounds, in 1 km squares, into <G>/bag/.

  3dbag/<e>_<n>.json.gz   3D BAG LoD1.3 parts (3dbag.nl, CC BY 4.0): footprint in WGS84 from the WFS, roof heights
                          (b3_h_70p, b3_h_max), ground height (b3_h_maaiveld), roof type, BAG id, year built, status.
  vbo/<e>_<n>.json.gz     BAG verblijfsobjecten (Kadaster via PDOK, CC0): use, address, floor area, the building they are in.

Squares already on disk are not fetched again. Both services are open and need no key.

  python fetch_bag.py <G>/bag"""
import sys, os, json, gzip, math, time, urllib.request, urllib.parse, concurrent.futures as cf
import numpy as np
from rasterio.warp import transform
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B = json.load(open(os.path.join(HERE, 'city.json')))['bounds']
OUT = sys.argv[1]
for d in ('3dbag', 'vbo'): os.makedirs(f'{OUT}/{d}', exist_ok=True)
xs, ys = transform('EPSG:4326', 'EPSG:28992', [B['west'], B['east'], B['west'], B['east']], [B['south'], B['south'], B['north'], B['north']])
E0, E1, N0, N1 = math.floor(min(xs) / 1000), math.ceil(max(xs) / 1000), math.floor(min(ys) / 1000), math.ceil(max(ys) / 1000)
SQ = [(e, n) for e in range(E0, E1) for n in range(N0, N1)]
print(f'{len(SQ)} squares of 1 km, RD {E0}..{E1} km E, {N0}..{N1} km N', flush=True)

def get(url, tries=5):
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'user-agent': 'open-data-client/1.0'}), timeout=180) as r: return json.load(r)
        except Exception as e:
            if k == tries - 1: raise
            time.sleep(2 + 4 * k)

BAG3D = 'https://data.3dbag.nl/api/BAG3D/wfs'
P3 = 'identificatie,b3_h_70p,b3_h_max,b3_h_min,b3_h_maaiveld,b3_dak_type,oorspronkelijkbouwjaar,status,b3_pand_deel_id,b3_bouwlagen,geom'
VBO = 'https://service.pdok.nl/lv/bag/wfs/v2_0'
PV = 'identificatie,gebruiksdoel,openbare_ruimte,huisnummer,huisletter,toevoeging,postcode,woonplaats,oppervlakte,status,pandidentificatie'

def pages(base, layer, props, bbox, page, srs):
    out, start = [], 0
    while True:
        q = dict(service='WFS', version='2.0.0', request='GetFeature', typeNames=layer, count=page, startIndex=start, outputFormat='application/json',
                 propertyName=props, bbox=f'{bbox},urn:ogc:def:crs:EPSG::28992', sortBy='identificatie')
        if srs: q['srsName'] = srs
        f = get(base + '?' + urllib.parse.urlencode(q))['features']; out += f; start += page
        if len(f) < page: return out

def one(kind, e, n):
    path = f'{OUT}/{kind}/{e}_{n}.json.gz'
    if os.path.exists(path): return 0
    bb = f'{e * 1000},{n * 1000},{e * 1000 + 1000},{n * 1000 + 1000}'
    if kind == '3dbag':
        f = pages(BAG3D, 'BAG3D:lod13', P3, bb, 5000, 'EPSG:4326')
        rows = [[x['properties'], x['geometry']] for x in f if x.get('geometry')]
    else:
        f = pages(VBO, 'bag:verblijfsobject', PV, bb, 1000, None)
        # a point on the edge of two squares comes back in both; it is kept in the square it lies in
        rows = [x['properties'] for x in f if x.get('geometry') and e * 1000 <= x['geometry']['coordinates'][0] < e * 1000 + 1000 and n * 1000 <= x['geometry']['coordinates'][1] < n * 1000 + 1000]
    with gzip.open(path + '.part', 'wt', encoding='utf8') as fh: json.dump(rows, fh, separators=(',', ':'), ensure_ascii=False)
    os.replace(path + '.part', path); return len(rows)

t0 = time.time()
for kind, workers in (('3dbag', 4), ('vbo', 4)):
    tot = 0
    with cf.ThreadPoolExecutor(workers) as ex:
        for k, r in enumerate(ex.map(lambda s: one(kind, *s), SQ)):
            tot += r
            if k % 100 == 0: print(f'[{time.time() - t0:6.0f}s] {kind} {k}/{len(SQ)} squares, {tot} new rows', flush=True)
    print(f'{kind}: {tot} new rows', flush=True)
