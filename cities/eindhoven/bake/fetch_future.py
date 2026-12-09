"""Fetch the buildings the BAG says are coming: panden with status "Bouwvergunning verleend" (permit granted) or "Bouw gestart"
(construction started), from the PDOK BAG WFS (Kadaster, CC0), in 3 km squares over the bounds, into <G>/bag/future/<e>_<n>.json.gz.
A query over the whole bounds at once runs past the service's time limit; one square takes a second or two.

  python fetch_future.py <G>/bag

Each row: identificatie, status, bouwjaar (the year the building is expected), and the footprint in RD (EPSG:28992).
Squares already on disk are kept; delete the folder to fetch afresh (the statuses change from week to week)."""
import sys, os, json, gzip, math, time, urllib.request, urllib.parse
from rasterio.warp import transform
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B = json.load(open(os.path.join(HERE, 'city.json')))['bounds']
OUT = f'{sys.argv[1]}/future'; os.makedirs(OUT, exist_ok=True)
STEP = 3000
xs, ys = transform('EPSG:4326', 'EPSG:28992', [B['west'], B['east'], B['west'], B['east']], [B['south'], B['south'], B['north'], B['north']])
E0, E1, N0, N1 = math.floor(min(xs) / STEP), math.ceil(max(xs) / STEP), math.floor(min(ys) / STEP), math.ceil(max(ys) / STEP)
WFS = 'https://service.pdok.nl/lv/bag/wfs/v2_0'
EQ = '<fes:PropertyIsEqualTo><fes:ValueReference>status</fes:ValueReference><fes:Literal>{}</fes:Literal></fes:PropertyIsEqualTo>'
def flt(x0, y0, x1, y1):
    return ('<fes:Filter xmlns:fes="http://www.opengis.net/fes/2.0" xmlns:gml="http://www.opengis.net/gml/3.2"><fes:And><fes:BBOX><fes:ValueReference>geom</fes:ValueReference>'
            f'<gml:Envelope srsName="urn:ogc:def:crs:EPSG::28992"><gml:lowerCorner>{x0} {y0}</gml:lowerCorner><gml:upperCorner>{x1} {y1}</gml:upperCorner></gml:Envelope></fes:BBOX>'
            '<fes:Or>' + EQ.format('Bouwvergunning verleend') + EQ.format('Bouw gestart') + '</fes:Or></fes:And></fes:Filter>')
def get(url, tries=5):
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'user-agent': 'open-data-client/1.0'}), timeout=120) as r: return json.load(r)
        except Exception:
            if k == tries - 1: raise
            time.sleep(2 + 4 * k)

tot = 0
for e in range(E0, E1):
    for n in range(N0, N1):
        path = f'{OUT}/{e}_{n}.json.gz'
        if os.path.exists(path): continue
        x0, y0 = e * STEP, n * STEP; rows, start = [], 0
        while True:
            q = dict(service='WFS', version='2.0.0', request='GetFeature', typeNames='bag:pand', count=1000, startIndex=start, outputFormat='application/json',
                     sortBy='identificatie', filter=flt(x0, y0, x0 + STEP, y0 + STEP))
            f = get(WFS + '?' + urllib.parse.urlencode(q))['features']; start += 1000
            for x in f:
                g = x.get('geometry')
                if not g: continue
                c = g['coordinates'][0][0] if g['type'] == 'Polygon' else g['coordinates'][0][0][0]
                if x0 <= c[0] < x0 + STEP and y0 <= c[1] < y0 + STEP:     # a pand on the edge of two squares is kept once
                    p = x['properties']; rows.append({'id': p['identificatie'], 'status': p['status'], 'year': p.get('bouwjaar'), 'geom': g})
            if len(f) < 1000: break
        with gzip.open(path + '.part', 'wt', encoding='utf8') as fh: json.dump(rows, fh, separators=(',', ':'))
        os.replace(path + '.part', path); tot += len(rows)
print(f'{(E1 - E0) * (N1 - N0)} squares, {tot} new panden', flush=True)
