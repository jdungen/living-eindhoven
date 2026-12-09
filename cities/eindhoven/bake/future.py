"""The city to come: buildings the BAG has a permit or a start of construction for, as one small mesh for web/src/live/future.ts.
  future.py <G> <OUT>     reads <G>/bag/future (fetch_future.py), <G>/bag/vbo and <G>/bag/3dbag (fetch_bag.py), <OUT>/height.bin.gz;
                          writes <OUT>/future/meta.json and mesh.bin.gz

What is measured and what is not: the footprint is the BAG's own (Kadaster, CC0). The BAG has no height for a building that
is not built, so the height here is an ESTIMATE: the floor area of the units the BAG already lists in it, spread over the
footprint (80% of it usable; a unit in two panden counted half in each), at most
three floors for a house or a footprint under 150 m2, no more floors than a quarter of its units (a block
of flats has some four a floor or more), and forty at most, at 3 m a floor for homes and 3.6 m for anything else; with no units listed, two floors for a
footprint the size of a house or a hall, one for a shed. The card and the credit both say so.

Left out: a pand the 3D BAG already models above 2 m (it stands, and is in the tiles), and a permit whose expected year
(bouwjaar) is more than three years past: the register keeps permits that were never used, some from 2009.

mesh.bin: "LBF2", vertex count, index count (uint32 each), then positions (float32 x east, y up, z south, in metres from
the city's centre), indices (uint32), and one float32 per vertex: 0 approved, 1 under construction (as Boston's future.py)."""
import sys, os, json, gzip, glob, hashlib, math, time, struct, collections
import numpy as np, shapely, mapbox_earcut as earcut
from shapely.geometry import shape
from rasterio.warp import transform
from geo import fwd

G, OUT = sys.argv[1], sys.argv[2]; os.makedirs(f'{OUT}/future', exist_ok=True)
THIS_YEAR = int(time.strftime('%Y')); Q = 16.0
META = json.load(open(f'{OUT}/meta.json')); GX0, GN0, GW, GH, CELL = META['gx0'], META['gn0'], META['gw'], META['gh'], META['cell']
raw = gzip.open(f'{OUT}/height.bin.gz').read()
if raw[:4] == b'LBH2':
    n = GW * GH; z = np.frombuffer(raw, 'u1', n, 4).astype('i4') | (np.frombuffer(raw, 'u1', n, 4 + n).astype('i4') << 8)
    d = np.cumsum((z >> 1) ^ -(z & 1)).astype('i2'); HG = np.cumsum(d.reshape(GH, GW).astype('i4'), axis=1).astype('i2').astype('f4') / Q
else: HG = np.frombuffer(raw, '<i2').reshape(GH, GW).astype('f4') / Q
def height(x, n):
    fx = np.clip((np.asarray(x) - GX0) / CELL, 0, GW - 1.001); fn = np.clip((np.asarray(n) - GN0) / CELL, 0, GH - 1.001)
    i, j = fx.astype(int), fn.astype(int); a, b = fx - i, fn - j
    return (HG[j, i] * (1 - a) + HG[j, i + 1] * a) * (1 - b) + (HG[j + 1, i] * (1 - a) + HG[j + 1, i + 1] * a) * b

# what stands already, by the 3D BAG
standing = set()
for fn in glob.glob(f'{G}/bag/3dbag/*.json.gz'):
    for p, _ in json.load(gzip.open(fn)):
        if (p.get('b3_h_max') or 0) - (p.get('b3_h_maaiveld') or 0) > 2: standing.add(str(p['identificatie']).split('.')[-1])
# the units the BAG lists in each pand
units = collections.defaultdict(list)
for fn in glob.glob(f'{G}/bag/vbo/*.json.gz'):
    for r in json.load(gzip.open(fn)):
        for pid in str(r.get('pandidentificatie') or '').split(','):
            if pid.strip(): units[pid.strip()].append(r)

USE = {'woonfunctie': 'homes', 'kantoorfunctie': 'offices', 'winkelfunctie': 'shops', 'onderwijsfunctie': 'a school', 'gezondheidszorgfunctie': 'health care',
       'bijeenkomstfunctie': 'gatherings', 'industriefunctie': 'industry', 'logiesfunctie': 'lodging', 'sportfunctie': 'sport', 'celfunctie': 'a prison', 'overige gebruiksfunctie': 'other use'}
def address(us):
    by = collections.defaultdict(list); place = ''
    for u in us:
        if u.get('openbare_ruimte') and u.get('huisnummer') is not None: by[u['openbare_ruimte']].append(int(u['huisnummer'])); place = u.get('woonplaats') or place
    if not by: return None
    st, nums = max(by.items(), key=lambda kv: len(kv[1])); lo, hi = min(nums), max(nums)
    return f"{st} {lo}{'–' + str(hi) if hi != lo else ''}{' and more' if len(by) > 1 else ''}, {place}".strip(', ')

P, I, ST, models, nv, skipped = [], [], [], [], 0, collections.Counter()
rows = {r['id']: r for fn in sorted(glob.glob(f'{G}/bag/future/*.json.gz')) for r in json.load(gzip.open(fn))}
for pid, r in sorted(rows.items()):
    y = r.get('year') or 0
    if y and y < THIS_YEAR - 3: skipped['stale permit'] += 1; continue
    if pid in standing: skipped['already standing in the 3D BAG'] += 1; continue
    g = shape(r['geom']); g = max(g.geoms, key=lambda p: p.area) if g.geom_type == 'MultiPolygon' else g
    if g.area < 6: skipped['under 6 m2'] += 1; continue
    ring = np.asarray(g.exterior.coords)[:-1]
    lon, lat = transform('EPSG:28992', 'EPSG:4326', ring[:, 0].tolist(), ring[:, 1].tolist()); x, n = fwd(np.asarray(lon), np.asarray(lat))
    if not shapely.Polygon(np.column_stack([x, n])).is_valid or len(x) < 3: skipped['bad outline'] += 1; continue
    if shapely.Polygon(np.column_stack([x, n])).exterior.is_ccw is False: x, n = x[::-1], n[::-1]
    us = units.get(pid, []); kinds = collections.Counter(); area = 0.0
    for u in us:
        ks = [k.strip() for k in str(u.get('gebruiksdoel') or '').split(',') if k.strip()]
        share = max(1, len([q for q in str(u.get('pandidentificatie') or '').split(',') if q.strip()]))   # a unit in two panden counts half in each
        for k in ks: kinds[k] += (u.get('oppervlakte') or 1) / len(ks)
        area += (u.get('oppervlakte') or 0) / share
    use = kinds.most_common(1)[0][0] if kinds else ''; homes = sum(1 for u in us if 'woonfunctie' in str(u.get('gebruiksdoel') or ''))
    fh = 3.0 if use == 'woonfunctie' else 3.6
    floors = max(1, min(40, round(area / (0.8 * g.area)))) if area > 0 else (1 if g.area < 40 else 2)
    floors = min(floors, max(3, math.ceil(len(us) / 4)))         # a block of flats has some four units a floor or more
    if len(us) <= 2 or g.area < 150: floors = min(floors, 3)   # a house, or a footprint too small for a tower: the units' area is
                                                                 # then more likely spread over panden the register has not split yet
    z0 = float(np.min(height(x, n))); z1 = z0 + floors * fh
    rising = r['status'] == 'Bouw gestart'
    # walls and a flat roof
    m = len(x); top = earcut.triangulate_float64(np.column_stack([x, n]), np.array([m], 'u4')).reshape(-1, 3)
    V = np.concatenate([np.column_stack([x, np.full(m, z1), -n]), np.column_stack([x, np.full(m, z0 - 1), -n]), np.column_stack([x, np.full(m, z1), -n])]).astype('<f4')
    k = np.arange(m); k2 = (k + 1) % m
    walls = np.concatenate([np.column_stack([m + k, m + k2, 2 * m + k2]), np.column_stack([m + k, 2 * m + k2, 2 * m + k])])
    F = np.concatenate([top, walls]).astype('<u4') + nv
    P.append(V); I.append(F.ravel()); ST.append(np.full(len(V), 1 if rising else 0, '<f4')); nv += len(V)
    name = address(us) or ('Building under construction' if rising else 'Approved building')
    what = ', '.join(USE.get(k, k) for k, _ in kinds.most_common(2)) if kinds else 'use not yet registered'
    status = ('construction started' if rising else 'permit granted') + (f', expected {y}' if y else '') + f', for {what}' + f', about {floors} floor{"s" if floors > 1 else ""} (estimated)'
    models.append({'n': name, 's': 1 if rising else 0, 'b': [round(float(x.min()), 1), round(float(-n.max()), 1), round(float(x.max()), 1), round(float(-n.min()), 1), round(z0, 1), round(z1, 1)],
                   'p': [name, status, f'https://bagviewer.kadaster.nl/lvbag/bag-viewer/?objectId={pid}', homes or None, None, None],
                   'a': round(g.area), 'u': len(us)})

P, I, ST = np.concatenate(P), np.concatenate(I), np.concatenate(ST)
body = gzip.compress(struct.pack('<4sII', b'LBF2', len(P), len(I)) + P.tobytes() + I.tobytes() + ST.tobytes(), 9, mtime=0); open(f'{OUT}/future/mesh.bin.gz', 'wb').write(body)
for m in models: m.pop('a'); m.pop('u')
meta = {'v': hashlib.sha256(body).hexdigest()[:10], 'built': time.strftime('%Y-%m-%d'),
        'credit': 'footprint from the BAG (Kadaster, CC0); height estimated from the floor area of its units, not measured', 'models': models}
json.dump(meta, open(f'{OUT}/future/meta.json', 'w'), separators=(',', ':'), ensure_ascii=False)
print(len(models), 'models:', sum(1 - m['s'] for m in models), 'approved,', sum(m['s'] for m in models), 'under construction,', sum(m['p'][3] or 0 for m in models), 'homes | left out:', dict(skipped),
      '|', len(P), 'vertices |', len(body) >> 10, 'kB | version', meta['v'])
