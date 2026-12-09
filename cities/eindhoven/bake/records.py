"""Give each baked building its record from the BAG, the national register of buildings and addresses.
  records.py <G>/bag <OUT>     reads <OUT>/b/*.bin.gz, writes <OUT>/r/<tx>_<ty>.json.gz and <OUT>/r/meta.json
The tiles themselves are not changed. A baked building is matched by the middle of its box falling inside a BAG
building (pand) footprint from the 3D BAG, or within 4 m of one.

A record (keys as web/src/live/records.ts reads them), shared by every part of one BAG building:
  a address(es) · y year built (oorspronkelijk bouwjaar) · u what its units are for · n homes in it · t status, when
  the building is not simply in use (being built, for instance) · f storeys, where the 3D BAG has counted them
Everything shown is in the BAG, open data (CC0) from the Kadaster. Nothing about who lives or owns there."""
import glob, gzip, json, os, re, struct, sys, time, collections, hashlib
import numpy as np, shapely
from shapely.geometry import shape
from geo import fwd, TILE
SRC, OUT = sys.argv[1], sys.argv[2]
log = lambda *a: print(time.strftime('%H:%M:%S'), *a, flush=True)

def info(path):
    b = gzip.open(path).read(); assert b[:4] == b'LBT2', path
    n = struct.unpack_from('<I', b, 4)[0]; o, c, t, w = json.loads(b[8:8 + n])['s']['info']; rows = c // w; raw = np.frombuffer(b, 'u1', rows * w * 2, 8 + n + o).reshape(w, 2, rows)
    z = raw[:, 0].astype('i4') | (raw[:, 1].astype('i4') << 8); d = (z >> 1) ^ -(z & 1)
    return np.cumsum(d, axis=1).astype('i2').T          # rows of [x0, n0, x1, n1, base, top, name], quarter metres from the tile's middle
TILES = {}
for f in sorted(glob.glob(f'{OUT}/b/*.bin.gz')):
    tx, ty = map(int, os.path.basename(f)[:-7].split('_')); I = info(f)
    if len(I): TILES[tx, ty] = np.column_stack([tx * TILE + 500 + (I[:, 0].astype('f8') + I[:, 2]) / 8, ty * TILE + 500 + (I[:, 1].astype('f8') + I[:, 3]) / 8])
log('buildings', sum(len(v) for v in TILES.values()), 'in', len(TILES), 'tiles')

# ---- BAG buildings: footprints, year and status from the 3D BAG
geoms, ids, PAND, seen = [], [], {}, set()
for f in sorted(glob.glob(f'{SRC}/3dbag/*.json.gz')):
    for p, g in json.load(gzip.open(f)):
        k = (p['identificatie'], p.get('b3_pand_deel_id'), p.get('fid'))
        if k in seen: continue
        seen.add(k); bid = p['identificatie'].rsplit('.', 1)[-1]
        try: geom = shapely.transform(shape(g), lambda c: np.column_stack(fwd(c[:, 0], c[:, 1])))
        except Exception: continue
        geom = geom if geom.is_valid else shapely.make_valid(geom)
        geoms.append(geom); ids.append(bid)
        if bid not in PAND: PAND[bid] = dict(y=p.get('oorspronkelijkbouwjaar'), s=p.get('status'), f=p.get('b3_bouwlagen'))
TREE = shapely.STRtree(geoms); log('BAG building parts', len(geoms), 'buildings', len(PAND))

# ---- units (verblijfsobjecten): use, address
USE = {'woonfunctie': 'homes', 'winkelfunctie': 'shops', 'kantoorfunctie': 'offices', 'industriefunctie': 'industry', 'bijeenkomstfunctie': 'gathering (restaurants, worship, venues)',
       'onderwijsfunctie': 'education', 'gezondheidszorgfunctie': 'health care', 'logiesfunctie': 'lodging', 'sportfunctie': 'sport', 'celfunctie': 'detention', 'overige gebruiksfunctie': 'other use'}
UNITS = collections.defaultdict(list)
for f in glob.glob(f'{SRC}/vbo/*.json.gz'):
    for r in json.load(gzip.open(f)):
        if str(r.get('status') or '').startswith(('Verblijfsobject ingetrokken', 'Niet gerealiseerd', 'Verblijfsobject buiten gebruik', 'Verblijfsobject ten onrechte')): continue
        for pid in str(r.get('pandidentificatie') or '').split(','):
            if pid.strip(): UNITS[pid.strip()].append(r)
log('units in', len(UNITS), 'buildings')

def num_key(r): return (int(r.get('huisnummer') or 0), str(r.get('huisletter') or ''), str(r.get('toevoeging') or ''))
def nr(r): return f"{r.get('huisnummer') or ''}{r.get('huisletter') or ''}{('-' + str(r['toevoeging'])) if r.get('toevoeging') else ''}"
def address(units):
    by = collections.defaultdict(list)
    for r in units:
        if r.get('openbare_ruimte') and r.get('huisnummer'): by[(r['openbare_ruimte'], r.get('woonplaats') or '')].append(r)
    if not by: return None
    parts = []
    for (street, place), l in sorted(by.items(), key=lambda kv: -len(kv[1]))[:2]:
        l = sorted(l, key=num_key); a, b = nr(l[0]), nr(l[-1])
        parts.append(f'{street} {a}' + (f'–{b}' if b != a else '') + (f', {place}' if place else ''))
    return '; '.join(parts) + (' and more' if len(by) > 2 else '')

REC = {}
for bid, p in PAND.items():
    rec = {}; u = UNITS.get(bid, [])
    if p['y'] and 1000 < p['y'] < 2030: rec['y'] = int(p['y'])
    if p['s'] and p['s'] != 'Pand in gebruik': rec['t'] = p['s']
    if p['f'] and 0 < p['f'] < 100: rec['f'] = int(p['f'])
    if u:
        a = address(u)
        if a: rec['a'] = a
        area = collections.Counter()
        for r in u:
            ks = [x.strip() for x in str(r.get('gebruiksdoel') or '').split(',') if x.strip()]
            for k in ks: area[USE.get(k, k)] += (r.get('oppervlakte') or 1) / len(ks)
        if area: rec['u'] = ', '.join(k for k, _ in area.most_common(3)).capitalize()
        homes = sum(1 for r in u if 'woonfunctie' in str(r.get('gebruiksdoel')))
        if homes: rec['n'] = homes
    if rec: REC[bid] = rec
log('records', len(REC))

os.makedirs(f'{OUT}/r', exist_ok=True)
for f in glob.glob(f'{OUT}/r/*'): os.remove(f)
tot = got = withy = 0; H256 = hashlib.sha256()
for (tx, ty), c in sorted(TILES.items()):
    pts = shapely.points(c); b = np.full(len(c), -1, 'i4'); pi, gi = TREE.query(pts, predicate='within'); b[pi] = gi
    miss = np.flatnonzero(b < 0)
    if len(miss):
        near = TREE.query_nearest(pts[miss], max_distance=4, all_matches=False); b[miss[near[0]]] = near[1]
    recs, idx, out = [], {}, []
    for g in b:
        k = ids[g] if g >= 0 else None; r = REC.get(k) if k else None
        if not r: out.append(-1); continue
        if k not in idx: idx[k] = len(recs); recs.append(r)
        out.append(idx[k]); got += 1; withy += 'y' in r
    tot += len(c)
    if recs:
        body = gzip.compress(json.dumps({'p': recs, 'b': out}, separators=(',', ':'), ensure_ascii=False).encode(), 9, mtime=0); H256.update(body); open(f'{OUT}/r/{tx}_{ty}.json.gz', 'wb').write(body)
meta = {'v': H256.hexdigest()[:10], 'built': time.strftime('%Y-%m-%d'), 'by': 'building',
        'sources': {'y': 'BAG (Kadaster), via the 3D BAG', 'a': 'BAG (Kadaster), via PDOK', 'u': 'BAG (Kadaster), via PDOK', 'n': 'BAG (Kadaster), via PDOK', 't': 'BAG (Kadaster)', 'f': '3D BAG'}}
json.dump(meta, open(f'{OUT}/r/meta.json', 'w'), separators=(',', ':'))
log('records for', got, 'of', tot, 'buildings;', withy, 'with a year built;', len(glob.glob(f'{OUT}/r/*.json.gz')), 'tiles;', sum(os.path.getsize(f) for f in glob.glob(f'{OUT}/r/*')) >> 10, 'kB; version', meta['v'])
