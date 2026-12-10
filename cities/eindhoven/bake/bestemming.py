"""Zoning for the data layer: the main use (enkelbestemming) of every area in the frame, from the plans in force on
Ruimtelijke plannen (API "Ruimtelijke plannen opvragen" v4, DSO / Informatiehuis Ruimte).

Writes, beside buurten.json and on the same 20 m grid:
  bestemming.png   red + 256 * green is the index + 1 of an entry in 'zones', 0 is none
  bestemming.json  {source, note, box, w, h, cell, groups: [[id, label, colour]], plans: [[id, name, authority, date]],
                    zones: [[group, name, plan]]}

A zone is one bestemming of one plan (all its areas share an entry). Where plans overlap, the most recently adopted one
is painted last, so it wins. Parapluplannen (archaeology, parking, ...) carry no main use and add nothing. Areas smaller
than a cell can vanish.

Needs the bake's venv (numpy, shapely, rasterio) and a key from developer.omgevingswet.overheid.nl, read from the
environment variable RUIMTELIJKE_PLANNEN_API_KEY or the file ~/.living-eindhoven-ruimtelijke-plannen-key. Never put the
key in the repository. Answers are kept in a cache folder (first argument, default .geo/ruimtelijke-plannen), so a second
run asks the API nothing.

  CITY=eindhoven PYTHONPATH=tools/bake .geo/venv-world/bin/python cities/eindhoven/bake/bestemming.py [cache folder]"""
import os, sys, json, time, zlib, struct, hashlib, urllib.request, urllib.error
import numpy as np, shapely
from shapely.geometry import shape
from rasterio.features import rasterize
from rasterio.transform import Affine
from geo import fwd, to_local, X0, X1, N0, N1, CITY, CITY_DIR

BASE = 'https://ruimte.omgevingswet.overheid.nl/ruimtelijke-plannen/api/opvragen/v4'
CELL = 20
OUT = os.path.join(CITY_DIR, 'static', 'stats')
CACHE = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(CITY_DIR), '..', '.geo', 'ruimtelijke-plannen')
os.makedirs(CACHE, exist_ok=True)
KEY = os.environ.get('RUIMTELIJKE_PLANNEN_API_KEY') or open(os.path.expanduser('~/.living-eindhoven-ruimtelijke-plannen-key')).read().strip()
UA = os.environ.get('USER_AGENT') or 'living-eindhoven/1.0 (+https://livingehv.vandendungen.com)'
# plan types that carry bestemmingsvlakken. The POST search ignores planType, so the types are filtered here.
TYPES = {'bestemmingsplan', 'inpassingsplan', 'wijzigingsplan', 'uitwerkingsplan', 'rijksbestemmingsplan', 'beheersverordening',
         'gemeentelijk plan; bestemmingsplan artikel 10', 'gemeentelijk plan; uitwerkingsplan artikel 11',
         'gemeentelijk plan; wijzigingsplan artikel 11'}
# kept: what the API itself calls 'geldend' (regelStatus), i.e. in force; that leaves out drafts, withdrawn and superseded plans
TILE = 4000   # the search returns at most 12 000 results, so the frame is asked for in squares of 4 km

# the main groups of the national standard (SVBP 2012), with colours close to its own
GROUPS = [
    ('wonen', 'Wonen', '#f3e15b'), ('woongebied', 'Woongebied', '#f3e15b'), ('tuin', 'Tuin', '#c8e6a0'),
    ('centrum', 'Centrum', '#e8a66b'), ('gemengd', 'Gemengd', '#ffbe87'), ('detailhandel', 'Detailhandel', '#ffa096'),
    ('horeca', 'Horeca', '#ff6923'), ('dienstverlening', 'Dienstverlening', '#f0c3e1'), ('kantoor', 'Kantoor', '#ebc3d7'),
    ('bedrijf', 'Bedrijf', '#b45ad2'), ('bedrijventerrein', 'Bedrijventerrein', '#9b4bb9'),
    ('maatschappelijk', 'Maatschappelijk', '#dc9b78'), ('cultuur en ontspanning', 'Cultuur en ontspanning', '#ff3c82'),
    ('sport', 'Sport', '#82c88c'), ('recreatie', 'Recreatie', '#b9d746'), ('groen', 'Groen', '#28c846'),
    ('bos', 'Bos', '#4f8a2e'), ('natuur', 'Natuur', '#7fa37a'), ('agrarisch', 'Agrarisch', '#e4ecc4'),
    ('agrarisch met waarden', 'Agrarisch met waarden', '#cfdca0'), ('verkeer', 'Verkeer', '#cdcdcd'),
    ('water', 'Water', '#8fb8d8'), ('overig', 'Overig', '#a0a0a0'),
]
GI = {g[0]: i for i, g in enumerate(GROUPS)}
ALIAS = {'ontspanning en vermaak': 'cultuur en ontspanning', 'waterstaat': 'water', 'woondoeleinden': 'wonen',
         'bedrijfsdoeleinden': 'bedrijf', 'groenvoorzieningen': 'groen', 'verkeersdoeleinden': 'verkeer'}


# ---------------------------------------------------------------- RD New <-> WGS84 (Schreutelaar's series, about 1 m)
def rd_to_wgs(x, y):
    dx, dy = (np.asarray(x) - 155000) * 1e-5, (np.asarray(y) - 463000) * 1e-5
    K = [(0, 1, 3235.65389), (2, 0, -32.58297), (0, 2, -0.24750), (2, 1, -0.84978), (0, 3, -0.06550), (2, 2, -0.01709),
         (1, 0, -0.00738), (4, 0, 0.00530), (2, 3, -0.00039), (4, 1, 0.00033), (1, 1, -0.00012)]
    L = [(1, 0, 5260.52916), (1, 1, 105.94684), (1, 2, 2.45656), (3, 0, -0.81885), (1, 3, 0.05594), (3, 1, -0.05607),
         (0, 1, 0.01199), (3, 2, -0.00256), (1, 4, 0.00128), (0, 2, 0.00022), (2, 0, -0.00022), (5, 0, 0.00026)]
    lat = 52.15517440 + sum(k * dx ** p * dy ** q for p, q, k in K) / 3600
    lon = 5.38720621 + sum(k * dx ** p * dy ** q for p, q, k in L) / 3600
    return lon, lat


def wgs_to_rd(lon, lat):
    dp, dl = 0.36 * (lat - 52.15517440), 0.36 * (lon - 5.38720621)
    R = [(0, 1, 190094.945), (1, 1, -11832.228), (2, 1, -114.221), (0, 3, -32.391), (1, 0, -0.705), (3, 1, -2.340),
         (1, 3, -0.608), (0, 2, -0.008), (2, 3, 0.148)]
    S = [(1, 0, 309056.544), (0, 2, 3638.893), (2, 0, 73.077), (1, 2, -157.984), (3, 0, 59.788), (0, 1, 0.433),
         (2, 2, -6.439), (1, 1, -0.032), (0, 4, 0.092), (1, 4, -0.054)]
    return 155000 + sum(r * dp ** p * dl ** q for p, q, r in R), 463000 + sum(s * dp ** p * dl ** q for p, q, s in S)


# ---------------------------------------------------------------- the API, with a cache
def call(method, path, body=None, tries=5):
    url = path if path.startswith('http') else BASE + path
    k = hashlib.sha1((method + url + json.dumps(body, sort_keys=True)).encode()).hexdigest()
    f = os.path.join(CACHE, k + '.json')
    if os.path.exists(f): return json.load(open(f))
    data = None if body is None else json.dumps(body).encode()
    hdr = {'x-api-key': KEY, 'accept': 'application/hal+json', 'accept-crs': 'epsg:28992', 'user-agent': UA}
    if data is not None: hdr.update({'content-type': 'application/json', 'content-crs': 'epsg:28992'})
    for t in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data=data, method=method, headers=hdr), timeout=120) as r: d = json.load(r)
            json.dump(d, open(f, 'w')); time.sleep(0.15)   # the fair use policy: no more than a few calls a second
            return d
        except urllib.error.HTTPError as e:
            if e.code in (400, 401, 403, 404, 406): raise RuntimeError(f'{method} {url}: HTTP {e.code} {e.read()[:300]!r}')
            if t == tries - 1: raise
        except Exception:
            if t == tries - 1: raise
        time.sleep(2 + 3 * t)


def pages(method, path, key, body=None, size=100):
    sep = '&' if '?' in path else '?'; page = 1
    while True:
        d = call(method, f'{path}{sep}pageSize={size}&page={page}', body)
        items = (d.get('_embedded') or {}).get(key) or []
        yield from items
        if not items or not (d.get('_links') or {}).get('next'): return
        page += 1


# ---------------------------------------------------------------- plans in the frame
B = CITY['bounds']
corners = [wgs_to_rd(lon, lat) for lon, lat in ((B['west'], B['south']), (B['east'], B['south']), (B['east'], B['north']), (B['west'], B['north']))]
xs, ys = [c[0] for c in corners], [c[1] for c in corners]
plans = {}
for x in range(int(min(xs)) // TILE * TILE, int(max(xs)) + 1, TILE):
    for y in range(int(min(ys)) // TILE * TILE, int(max(ys)) + 1, TILE):
        sq = {'type': 'Polygon', 'coordinates': [[[x, y], [x + TILE, y], [x + TILE, y + TILE], [x, y + TILE], [x, y]]]}
        for p in pages('POST', '/plannen/_zoek?regelStatus=geldend', 'plannen', {'_geo': {'intersects': sq}}):
            if p.get('type') in TYPES: plans[p['id']] = p
print(len(plans), 'plans in force touch the frame', flush=True)


def status(p):
    s = (p.get('planstatusInfo') or {}); return (s.get('planstatus') or '').lower(), s.get('datum') or ''


def keep(p):
    return not (p.get('isParapluplan') or p.get('isHistorisch') or p.get('verwijderdOp')) and p.get('regelStatus') == 'geldend'


kept = sorted((p for p in plans.values() if keep(p)), key=lambda p: (status(p)[1], p['id']))
print(len(kept), 'adopted plans in force', flush=True)

# ---------------------------------------------------------------- their areas, oldest plan first
to_wgs = lambda g: shapely.transform(g, lambda c: np.column_stack(rd_to_wgs(c[:, 0], c[:, 1])))
shapes, zones, zi, plan_rows, pi = [], [], {}, [], {}
for p in kept:
    try: vlakken = list(pages('GET', f"/plannen/{p['id']}/bestemmingsvlakken?expand=geometrie", 'bestemmingsvlakken'))   # without expand, no geometry
    except RuntimeError as e: print('skipped', p['id'], e); continue
    for v in vlakken:
        if (v.get('type') or '').lower() != 'enkelbestemming' or not v.get('geometrie'): continue
        g = (v.get('bestemmingshoofdgroep') or '').lower()
        if not g:   # IMRO2006 plans name functions instead of a main group
            f = [b.get('bestemmingsfunctie') for b in v.get('bestemmingsfuncties') or [] if b.get('functieniveau') == 'hoofdfunctie']
            g = (f[0] if f else 'overig').lower()
        g = ALIAS.get(g, g)
        if g not in GI: g = 'overig'
        if p['id'] not in pi:
            pi[p['id']] = len(plan_rows)
            auth = (p.get('beleidsmatigVerantwoordelijkeOverheid') or {}).get('naam') or ''
            plan_rows.append([p['id'], p.get('naam') or p['id'], auth, status(p)[1][:10]])
        key = (GI[g], v.get('naam') or GROUPS[GI[g]][1], pi[p['id']])
        if key not in zi: zi[key] = len(zones); zones.append(list(key))
        geom = to_local(to_wgs(shapely.make_valid(shape(v['geometrie']))))
        shapes.append((geom, zi[key] + 1))
print(len(shapes), 'areas,', len(zones), 'zones from', len(plan_rows), 'plans', flush=True)
assert len(zones) < 65535, 'too many zones for a 16-bit raster'

W, H = int((X1 - X0) // CELL), int((N1 - N0) // CELL)
T = Affine(CELL, 0, X0, 0, -CELL, N0 + H * CELL)
ras = rasterize(shapes, out_shape=(H, W), transform=T, dtype='uint16') if shapes else np.zeros((H, W), 'uint16')

# drop zones no cell kept, and number the rest again
used = np.unique(ras); used = used[used > 0]; remap = np.zeros(len(zones) + 1, 'uint16')
for n, z in enumerate(used): remap[z] = n + 1
ras = remap[ras]; zones = [zones[z - 1] for z in used]


def png(path, a):
    rgb = np.zeros(a.shape + (3,), 'u1'); rgb[..., 0] = a & 255; rgb[..., 1] = a >> 8
    raw = b''.join(b'\0' + rgb[r].tobytes() for r in range(a.shape[0]))
    def chunk(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', a.shape[1], a.shape[0], 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))


os.makedirs(OUT, exist_ok=True)
png(f'{OUT}/bestemming.png', ras)
json.dump(dict(source='Ruimtelijke plannen (DSO, Informatiehuis Ruimte), bestemmingsplannen van de gemeenten',
               note='De hoofdbestemming van elk vlak in de geldende bestemmingsplannen, zoals gelezen op ' + time.strftime('%d-%m-%Y') + '. Dubbelbestemmingen en aanduidingen zijn weggelaten. Juridisch geldt alleen het plan zelf.',
               box=[X0, N0, X0 + W * CELL, N0 + H * CELL], w=W, h=H, cell=CELL,
               groups=[list(g) for g in GROUPS], plans=plan_rows, zones=zones),
          open(f'{OUT}/bestemming.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print('wrote', OUT, os.path.getsize(f'{OUT}/bestemming.json') >> 10, 'kB json,', os.path.getsize(f'{OUT}/bestemming.png') >> 10, 'kB png')
