"""The buildings as they are: the 3D BAG's LoD2.2 models (CC BY 4.0, 3dbag.nl), with their roofs, ridges, dormers and towers,
put into the building tiles in place of the extruded footprints the worldwide bake made. Modelled on cities/boston/bake/bake.py,
which does the same with Boston's own city model.

  meshes.py <G> <OUT>    reads <G>/bag/lod22/*.city.json.gz (fetch_lod22.py), <G>/bag/vbo (what the units are for),
                         <G>/overture/building.parquet (Overture, kept where the 3D BAG has nothing), <G>/osm/layers.pkl (names),
                         <OUT>/height.bin.gz and meta.json (the ground the worldwide bake laid); rewrites <OUT>/b, m and l.
Run codec.py <OUT> afterwards for the city's new version.

Three levels, as Boston has them:
  b  (under ~2 km)  every building's full LoD2.2 model, its ground surface dropped and its walls sunk 4 m so none floats.
  m  (2 to 6 km)    a building that shapes the skyline keeps its form, vertex-clustered to 1.5 m; any other becomes one block
                    at the height its roof has on average, so a street of gables reads as a street of houses, not of towers.
  l  (4 km tiles)   the mid models of buildings over 10 m or 320 m2, for the far city.
The material (style) of each building comes from what the BAG says about it: the year it was built and what its units are for.
LoD1.3 is used for a building the 3D BAG has no LoD2.2 model of."""
import sys, os, json, gzip, glob, pickle, math, re, time, collections, struct
import numpy as np, shapely, mapbox_earcut as earcut, duckdb
from shapely.geometry import Polygon, box
from multiprocessing import Pool
import rasterio.warp as rw
from geo import fwd, TILE, CITY_DIR
import codec
G, OUT = sys.argv[1], sys.argv[2]
Q = 16.0
t0 = time.time()
def log(*a): print(f'[{time.time() - t0:6.1f}]', *a, flush=True)
META = json.load(open(f'{OUT}/meta.json')); GX0, GN0, GW, GH, CELL = META['gx0'], META['gn0'], META['gw'], META['gh'], META['cell']
STY = {k: i for i, k in enumerate(META['styles'])}
BAKE = json.load(open(os.path.join(CITY_DIR, 'bake.json')))

# ---- the ground, exactly as the worldwide bake laid it (LBH2: byte planes of zigzag deltas of row deltas)
raw = gzip.open(f'{OUT}/height.bin.gz').read()
if raw[:4] == b'LBH2':
    n = GW * GH; z = np.frombuffer(raw, 'u1', n, 4).astype('i4') | (np.frombuffer(raw, 'u1', n, 4 + n).astype('i4') << 8)
    d = np.cumsum((z >> 1) ^ -(z & 1)).astype('i2'); HG = np.cumsum(d.reshape(GH, GW).astype('i4'), axis=1).astype('i2').astype('f4') / Q
else: HG = np.frombuffer(raw, '<i2').reshape(GH, GW).astype('f4') / Q
def height(x, n):
    fx = np.clip((np.asarray(x) - GX0) / CELL, 0, GW - 1.001); fn = np.clip((np.asarray(n) - GN0) / CELL, 0, GH - 1.001)
    i, j = fx.astype(int), fn.astype(int); a, b = fx - i, fn - j
    return (HG[j, i] * (1 - a) + HG[j, i + 1] * a) * (1 - b) + (HG[j + 1, i] * (1 - a) + HG[j + 1, i + 1] * a) * b

# ---- phase 1: one 3D BAG tile -> its buildings as meshes in the local frame
def tri3(P, ends):
    """Triangulate one planar 3D polygon (outer ring then holes, ends = cumulative ring ends) by projecting on its main plane."""
    k = len(P)
    if len(ends) == 1 and k == 3: return np.array([[0, 1, 2]])
    if len(ends) == 1 and k == 4: return np.array([[0, 1, 2], [0, 2, 3]])
    o = P[:ends[0]]; nx = np.sum((o[:, 1] - np.roll(o[:, 1], -1)) * (o[:, 2] + np.roll(o[:, 2], -1))); ny = np.sum((o[:, 2] - np.roll(o[:, 2], -1)) * (o[:, 0] + np.roll(o[:, 0], -1))); nz = np.sum((o[:, 0] - np.roll(o[:, 0], -1)) * (o[:, 1] + np.roll(o[:, 1], -1)))
    ax = int(np.argmax(np.abs([nx, ny, nz]))); uv = np.delete(P, ax, axis=1)
    try: return earcut.triangulate_float64(np.ascontiguousarray(uv, 'f8'), np.asarray(ends, 'u4')).reshape(-1, 3)
    except Exception: return np.zeros((0, 3), int)
def parse(path):
    d = json.load(gzip.open(path)); sc, tr = np.array(d['transform']['scale']), np.array(d['transform']['translate'])
    V = np.array(d['vertices'], 'f8') * sc + tr
    lon, lat = rw.transform('EPSG:28992', 'EPSG:4326', V[:, 0], V[:, 1]); x, n = fwd(np.array(lon), np.array(lat)); L = np.column_stack([x, n, V[:, 2]])
    co = d['CityObjects']; out = []
    for bid, b in co.items():
        if b['type'] != 'Building': continue
        a = b.get('attributes', {})
        if str(a.get('status') or '').startswith(('Pand gesloopt', 'Niet gerealiseerd', 'Pand ten onrechte')): continue
        mv = a.get('b3_h_maaiveld'); faces = []; ground = []; lod = None
        for cid in b.get('children', []):
            geo = {g['lod']: g for g in co[cid].get('geometry', [])}
            g = geo.get('2.2') or geo.get('1.3') or geo.get('1.2')
            if g is None or g['type'] != 'Solid': continue
            lod = lod or g['lod']; sem = g.get('semantics'); vals = sem['values'][0] if sem else None
            for si, surf in enumerate(g['boundaries'][0]):
                st = sem['surfaces'][vals[si]]['type'] if vals is not None and vals[si] is not None else ''
                if st == 'GroundSurface':
                    ground.append(L[surf[0], :2]); continue
                idx = np.concatenate(surf); P = V[idx]; ends = np.cumsum([len(r) for r in surf])
                t = tri3(P, ends)
                if len(t): faces.append(idx[t])
        if not faces: continue
        F = np.concatenate(faces); used, inv = np.unique(F, return_inverse=True); v = L[used].astype('f8'); f = inv.reshape(-1, 3).astype('i4')
        if mv is None: mv = float(v[:, 2].min())
        fp = None
        polys_ = [Polygon(r) for r in ground if len(r) >= 3]
        polys_ = [p if p.is_valid else p.buffer(0) for p in polys_]
        if polys_: fp = shapely.union_all(polys_)
        if fp is None or fp.is_empty: fp = shapely.convex_hull(shapely.multipoints(v[:, :2]))
        roof = a.get('b3_dak_type'); top = a.get('b3_h_dak_max') or float(v[:, 2].max()); h50 = a.get('b3_h_dak_50p') or top; h70 = a.get('b3_h_dak_70p') or top
        out.append(dict(id=bid.rsplit('.', 1)[-1], y=a.get('oorspronkelijkbouwjaar'), s=a.get('status'), roof=roof, mv=float(mv), top=float(top), h50=float(h50), h70=float(h70),
                        v=v.astype('f4'), f=f, fp=fp, lod=lod, fl=a.get('b3_bouwlagen')))
    return out

# ---- what the BAG units in a building are for, and how many homes
def uses():
    area = collections.defaultdict(collections.Counter); homes = collections.Counter()
    for fn in glob.glob(f'{G}/bag/vbo/*.json.gz'):
        for r in json.load(gzip.open(fn)):
            ks = [u.strip() for u in str(r.get('gebruiksdoel') or '').split(',') if u.strip()]
            for pid in str(r.get('pandidentificatie') or '').split(','):
                pid = pid.strip()
                if not pid: continue
                for u in ks: area[pid][u] += (r.get('oppervlakte') or 1) / len(ks)
                if 'woonfunctie' in ks: homes[pid] += 1
    return {k: v.most_common(1)[0][0] for k, v in area.items()}, homes

# ---- the material each building gets. Styles as web/src/engine/buildings.ts draws them: brick = red-brown walls, grey roof tiles;
# brownstone = darker brown brick, near-black roofs; concrete = grey-beige panels with banded floors; modern = render and glass;
# glass = curtain wall; industrial = sheet cladding with wide bays; civic = stone or brick public building; stone = pale ashlar; wood = pale render.
LANDMARKS = [(re.compile(p, re.I), s, t) for p, s, t in BAKE.get('landmarks', [])]
def style(y, use, h, area, roof, name, btype, r):
    for rx, s, t in LANDMARKS:
        if rx.search(name or ''): return s, t
    y = y if y and 1000 < y < 2100 else None
    if btype in ('church', 'chapel', 'cathedral', 'religious') or re.search(r'\bkerk\b|kapel|basiliek', name or '', re.I):
        return ('brick' if (y or 1900) < 1960 or r < .5 else 'civic'), 0
    if use == 'industriefunctie' or btype in ('industrial', 'warehouse', 'factory', 'hangar', 'barn', 'farm_auxiliary', 'greenhouse'):
        return ('industrial' if area > 250 or r < .5 else 'brick'), 0
    if h > 45: return ('glass' if r < .55 else 'modern'), 0
    if use in ('kantoorfunctie', 'winkelfunctie', 'logiesfunctie'):
        if y and y < 1940: return ('brick' if r < .7 else 'civic'), 0
        if h > 24: return ('glass' if r < .4 else 'modern'), 0
        if area > 1500 and h < 12: return ('industrial' if r < .5 else 'modern'), 0
        return ('modern' if r < .5 else 'brick' if r < .8 else 'concrete'), 0
    if use in ('onderwijsfunctie', 'gezondheidszorgfunctie', 'bijeenkomstfunctie', 'sportfunctie', 'celfunctie'):
        if y and y < 1945: return ('civic' if r < .5 else 'brick'), 0
        if use == 'sportfunctie' and area > 800: return 'industrial', 0
        return ('brick' if r < .45 else 'modern' if r < .8 else 'concrete'), 0
    if use == 'woonfunctie':
        # houses under a pitched roof: half get the brownstone palette for its near-black roof tiles, the other half brick's greys
        dark = .5 if roof == 'slanted' else .15
        if y and y < 1945: return ('brownstone' if r < dark + .1 else 'brick'), 0
        if y and y < 1975: return (('concrete' if r < .55 else 'brick') if h > 11 else ('brownstone' if r < dark else 'brick')), 0
        if y and y < 2000: return (('brick' if r < .6 else 'concrete') if h > 15 else ('brownstone' if r < dark else 'brick')), 0
        return (('modern' if r < .55 else 'brick' if r < .85 else 'glass') if h > 18 else ('brick' if r < .7 else 'modern')), 0
    if area > 1200 and h < 14: return 'industrial', 0
    if area < 80: return 'brick', 0                                    # garages and sheds: brick in the Netherlands
    return ('brick' if r < .7 else 'modern'), 0

# the year a building went up, for the years slider: 0 (always shown) where the BAG has none or a placeholder (1005)
THIS_YEAR = int(time.strftime('%Y'))
def year(y): return int(y) if y and 1200 <= y <= THIS_YEAR else 0
def rnd01(x, n): return (math.sin(x * 12.9898 + n * 78.233) * 43758.5453) % 1.0
class BMesh:
    def __init__(s): s.p = []; s.a = []; s.i = []; s.n = 0; s.y = []
    def add(s, v, base, sty, rnd, idx, top, ox, on, tint=0, yr=0):
        q = np.empty((len(v), 4), 'i2'); q[:, 0] = np.clip(np.round((v[:, 0] - ox) * Q), -32767, 32767); q[:, 1] = np.clip(np.round(v[:, 2] * Q), -32767, 32767)
        q[:, 2] = np.clip(np.round(-(v[:, 1] - on) * Q), -32767, 32767); q[:, 3] = np.clip(np.round((v[:, 2] - base) * 8), -32767, 32767)
        a = np.tile(np.array([sty, int(rnd * 255), min(255, int(round(top - base))), tint], 'u1'), (len(v), 1))
        s.p.append(q); s.a.append(a); s.i.append(np.asarray(idx, 'i8').reshape(-1) + s.n); s.n += len(v); s.y.append(np.full(len(v), yr, 'u2'))
    def years(s, path):
        """years/<kind>/<tx>_<ty>.bin.gz: runs of [count, year] as uint16 pairs in vertex order (web/src/engine/tiles.ts)."""
        y = np.concatenate(s.y); cut = np.flatnonzero(np.diff(y)) + 1; st = np.concatenate([[0], cut]); en = np.concatenate([cut, [len(y)]]); o = []
        for a, b in zip(st, en):
            while b - a > 65535: o += [65535, int(y[a])]; a += 65535
            o += [int(b - a), int(y[a])]
        os.makedirs(os.path.dirname(path), exist_ok=True); open(path, 'wb').write(gzip.compress(np.array(o, '<u2').tobytes(), 9, mtime=0)); return int((y > 0).sum()), len(y)
    def secs(s):
        if not s.n: return {}
        i = np.concatenate(s.i).astype('u4'); i = i.astype('u2') if s.n < 65536 else i
        return {'p': np.concatenate(s.p), 'a': np.concatenate(s.a), 'i': i}
def extrude(p, z0, z1, below=4.0):
    p = shapely.geometry.polygon.orient(p); ext = [np.asarray(p.exterior.coords)[:-1, :2]] + [np.asarray(r.coords)[:-1, :2] for r in p.interiors]
    V, I, n = [], [], 0
    for r in ext:
        k = len(r); V.append(np.column_stack([r, np.full(k, z0 - below)])); V.append(np.column_stack([r, np.full(k, z1)])); j = (np.arange(k) + 1) % k; a = np.arange(k)
        I.append(np.column_stack([n + a, n + j, n + k + a, n + j, n + k + j, n + k + a])); n += 2 * k
    v = np.concatenate(ext); t = earcut.triangulate_float64(v, np.cumsum([len(r) for r in ext]).astype('u4')).reshape(-1, 3)
    if len(t): V.append(np.column_stack([v, np.full(len(v), z1)])); I.append(t + n)
    return np.concatenate(V), np.concatenate([x.reshape(-1) for x in I])
def obb(p):
    r = shapely.minimum_rotated_rectangle(p)
    if r.geom_type != 'Polygon': return None
    c = np.asarray(shapely.geometry.polygon.orient(r).exterior.coords)[:4, :2]; return c, r.area
def cluster(v, f, g):
    """Vertex-cluster simplification (as Boston's bake): keeps silhouettes at a fraction of the triangles."""
    key = np.round(v / g).astype('i8'); u, inv_ = np.unique(key, axis=0, return_inverse=True); inv_ = inv_.reshape(-1); cnt = np.bincount(inv_, minlength=len(u)).astype('f8')
    nv = np.column_stack([np.bincount(inv_, weights=v[:, k], minlength=len(u)) / cnt for k in range(3)]); nv[:, 2] = np.where(np.bincount(inv_, weights=(v[:, 2] <= v[:, 2].min() + .01), minlength=len(u)) > 0, v[:, 2].min(), nv[:, 2])
    f2 = inv_[f]; ok = (f2[:, 0] != f2[:, 1]) & (f2[:, 1] != f2[:, 2]) & (f2[:, 0] != f2[:, 2]); f2 = f2[ok]
    if len(f2) < 4 or len(f2) > .9 * len(f): return v, f
    _, ui = np.unique(np.sort(f2, axis=1), axis=0, return_index=True); return nv, f2[np.sort(ui)].astype('i4')
def polys(g):
    for p in shapely.get_parts(g):
        if p.geom_type == 'Polygon' and p.area > 0.05: yield p
        elif p.geom_type in ('MultiPolygon', 'GeometryCollection'): yield from polys(p)

# ---- landmarks drawn as they are where the 3D BAG cannot: bake.json "models", each found by a point inside its footprint.
#   style, tint   the material, in place of what style() gives (tints as web/src/engine/buildings.ts draws them)
#   saucer        the model is replaced by a dish turned about its centre: a glazed foot, a conical underside, a rim and a
#                 low dome, filling the measured footprint and height (the Evoluon)
#   spires        [[lat, lon], ...] with spireTop (m above the ground) and spireR (m): an eight-sided slate spire on each tower,
#                 from the highest point the 3D BAG measured there up to the known height (the 3D BAG stops at the stone)
MODELS = []
for m_ in BAKE.get('models', []):
    q = dict(m_); q['pt'] = shapely.Point(*[float(c) for c in fwd(m_['at'][1], m_['at'][0])])
    q['sp'] = [tuple(float(c) for c in fwd(lo, la)) for la, lo in m_.get('spires', [])]; MODELS.append(q)
def model_at(fp):
    # radius (m) with minArea (m2): also every big building whose centre lies that close, for a landmark the BAG splits up (a stadium's stands)
    for m_ in MODELS:
        if fp.contains(m_['pt']) or (m_.get('radius') and fp.area >= m_.get('minArea', 0) and fp.centroid.distance(m_['pt']) < m_['radius']): return m_
    return None
def lathe(cx, cn, prof, seg=48):
    """A surface of revolution about (cx, cn): prof is [(radius, z), ...] from the bottom up; a radius of 0 closes it."""
    a = np.linspace(0, 2 * np.pi, seg, endpoint=False); V = []; I = []
    for r_, z_ in prof: V.append(np.column_stack([cx + r_ * np.cos(a), cn + r_ * np.sin(a), np.full(seg, z_)]))
    for k in range(len(prof) - 1):
        j = np.arange(seg); j1 = (j + 1) % seg; o0, o1 = k * seg, (k + 1) * seg
        I.append(np.column_stack([o0 + j, o0 + j1, o1 + j, o0 + j1, o1 + j1, o1 + j]))
    return np.concatenate(V), np.concatenate(I).reshape(-1, 3)
def saucer(fp, z0, top):
    c = fp.centroid; cx, cn = c.x, c.y; d = np.hypot(*(shapely.get_coordinates(fp) - [cx, cn]).T)
    R = 0.5 * (d.max() + math.sqrt(fp.area / math.pi)); h = top - z0
    prof = [(0.6 * R, z0 - 4), (0.6 * R, z0 + 0.22 * h), (0.7 * R, z0 + 0.26 * h), (R, z0 + 0.5 * h), (R, z0 + 0.55 * h)]
    prof += [(R * math.cos(t), z0 + 0.55 * h + 0.45 * h * math.sin(t)) for t in np.linspace(0.25, math.pi / 2, 7)]
    prof[-1] = (0.0, top); return lathe(cx, cn, prof)
def spire(x, n, base, apex, r):
    return lathe(x, n, [(r, base - 0.5), (r * 0.98, base + 0.6), (0.0, apex)], seg=8)

BY = None; OV = None; OSMN = None; USE = HOMES = None
def name_at(fp):
    if OSMN is None: return '', ''
    hit = OSMN[1].query(fp.representative_point(), predicate='within')
    if not len(hit): hit = OSMN[1].query(fp, predicate='intersects')
    best = ('', '')
    for j in hit:
        nm, bt = OSMN[0][j]
        if nm and not best[0]: best = (nm, bt or best[1])
        elif bt and not best[1]: best = (best[0], bt)
    return best

def building_tile(key):
    tx, ty = key; x0, n0 = tx * TILE, ty * TILE; ox, on = x0 + 500, n0 + 500; B, M = BMesh(), BMesh(); names = {}; info = []; tall = []; cnt = collections.Counter()
    def rec(bounds, z0, top, name):
        k = names.setdefault(name, len(names) + 1) if name else 0
        info.append([round((bounds[0] - ox) * 4), round((bounds[1] - on) * 4), round((bounds[2] - ox) * 4), round((bounds[3] - on) * 4), round(z0 * 4), round(top * 4), k])
    def block(foot, z0, top, sty, r, tint=0, yr=0):
        o = obb(foot)
        if o is None: return
        c, ar = o
        if foot.area / max(ar, 1) > 0.72 or foot.area < 350: v, i = extrude(Polygon(c), z0, top, 3)
        else:
            s = foot.simplify(2.5); s = s if (s.is_valid and s.geom_type == 'Polygon') else Polygon(c); v, i = extrude(Polygon(s.exterior), z0, top, 3)
        M.add(v, z0, sty, r, i, top, ox, on, tint, yr); tall.append((v, z0, sty, r, i, top, foot.area, tint, yr))
    for b in BY.get(key, []):
        v = b['v'].astype('f8'); f = b['f']; fp = b['fp']; c = shapely.get_coordinates(fp)
        if not len(c): continue
        z0 = float(height(c[:, 0], c[:, 1]).min()); mv = b['mv']; v[:, 2] = z0 + (v[:, 2] - mv); low = v[:, 2] < z0 + 0.35; v[low, 2] -= 4.0
        h = max(2.0, b['top'] - mv); top = z0 + h; r = rnd01(*c.mean(0)); area = fp.area
        nm, bt = name_at(fp); sty_n, tint = style(b['y'], USE.get(b['id']), h, area, b['roof'], nm, bt, r); sty = STY[sty_n]
        mdl = model_at(fp)
        if mdl:
            sty = STY[mdl.get('style', sty_n)]; tint = mdl.get('tint', tint); cnt['model'] += 1
            if mdl.get('saucer'): v, f = saucer(fp, z0, top)
        if np.abs(v[:, :2] - [ox, on]).max() > 2040: continue
        yr = year(b['y']); B.add(v, z0, sty, r, f, top, ox, on, tint, yr); rec(fp.bounds, z0, top, nm); cnt['lod' + (b['lod'] or '?')] += 1
        for sx, sn in (mdl or {}).get('sp', []):
            near = np.hypot(v[:, 0] - sx, v[:, 1] - sn) < mdl.get('spireR', 4.0) + 1
            base = max(z0 + 12, float(v[near, 2].max()) if near.any() else top); apex = z0 + mdl.get('spireTop', 60)
            sv, sf = spire(sx, sn, base, apex, mdl.get('spireR', 4.0)); cnt['spire'] += 1
            B.add(sv, base, sty, r, sf, apex, ox, on, 4, yr); M.add(sv, base, sty, r, sf, apex, ox, on, 4, yr); tall.append((sv, base, sty, r, sf, apex, 400, 4, yr))
        if h > 26 or area > 2200 or tint or mdl or (len(f) > 300 and h > 14):
            vs, fs = cluster(v, f, 1.1 if h > 60 else 1.5) if len(f) > 120 else (v, f)
            M.add(vs, z0, sty, r, fs, top, ox, on, tint, yr); tall.append((vs, z0, sty, r, fs, top, area, tint, yr))
        else:
            mid = (b['h70'] - mv) if b['roof'] == 'slanted' else h
            for p in polys(fp):
                if p.area > 5: block(p, z0, z0 + max(2.0, mid), sty, r, tint, yr)
    for hgt, sub, cls, name, g in OV.get(key, []):
        h = float(hgt) if hgt and hgt > 2 else (3.0 if g.area < 40 else 6.5 if g.area < 400 else 8.0); r = rnd01(*shapely.get_coordinates(g.centroid)[0])
        for p in polys(g):
            c = shapely.get_coordinates(p); z0 = float(height(c[:, 0], c[:, 1]).min())
            sty_n, tint = style(None, {'industrial': 'industriefunctie', 'residential': 'woonfunctie', 'commercial': 'kantoorfunctie'}.get(sub), h, p.area, '', name or '', cls or '', r); sty = STY[sty_n]
            ps = p.simplify(0.35); ps = ps if (ps.geom_type == 'Polygon' and ps.is_valid) else p
            try: v, t = extrude(ps, z0, z0 + h)
            except Exception: continue
            B.add(v, z0, sty, r, t, z0 + h, ox, on, tint); rec(p.bounds, z0, z0 + h, name or ''); cnt['overture'] += 1
            block(p, z0, z0 + h, sty, r, tint)
    if not B.n: return key, None, [], cnt
    nl = [''] * (len(names) + 1)
    for k, v in names.items(): nl[v] = k
    codec.write(f'{OUT}/b/{tx}_{ty}.bin', {'names': nl}, {**B.secs(), 'info': np.clip(np.array(info), -32767, 32767).astype('i2')})
    if M.n: codec.write(f'{OUT}/m/{tx}_{ty}.bin', {}, M.secs()); cnt['ym'] += M.years(f'{OUT}/years/m/{tx}_{ty}.bin.gz')[0]
    d_, n_ = B.years(f'{OUT}/years/b/{tx}_{ty}.bin.gz'); cnt['yb'] += d_; cnt['vb'] += n_
    keep = [t for t in tall if t[5] - t[1] > 10 or t[6] > 320]
    return key, (B.n, M.n), keep, cnt

if __name__ == '__main__':
    import multiprocessing; multiprocessing.set_start_method('fork')   # the workers read BY, OV and the rest from this process; macOS would start them empty
    files = sorted(glob.glob(f'{G}/bag/lod22/*.city.json.gz')); BY = collections.defaultdict(list); seen = set(); nb = 0
    with Pool(4) as p:
        for k, out in enumerate(p.imap_unordered(parse, files)):
            for b in out:
                if b['id'] in seen: continue
                seen.add(b['id']); c = b['fp'].centroid; BY[(math.floor(c.x / TILE), math.floor(c.y / TILE))].append(b); nb += 1
            if k % 40 == 0: log('3D BAG tiles read', k + 1, '/', len(files), 'buildings', nb)
    log('3D BAG buildings', nb)
    USE, HOMES = uses(); log('BAG units in', len(USE), 'buildings')
    con = duckdb.connect()
    rows = con.execute(f"select height, subtype, class, name, wkb from '{G}/overture/building.parquet' where not starts_with(id, 'bag:')").fetchall()
    og = shapely.transform(shapely.from_wkb([bytes(r[4]) for r in rows]), lambda c: np.column_stack(fwd(c[:, 0], c[:, 1])))
    # Overture where no 3D BAG model stands (the parquet kept those already; this drops any the LoD2.2 tiles do cover)
    allfp = [b['fp'] for bs in BY.values() for b in bs]; tree = shapely.STRtree(allfp); pts = shapely.point_on_surface(og)
    hit = np.zeros(len(og), bool); hit[tree.query(pts, predicate='within')[0]] = True
    OV = collections.defaultdict(list)
    for (h, sub, cls, nm, _), g, ht in zip(rows, og, hit):
        if ht or g.area < 12: continue
        c = g.centroid; OV[(math.floor(c.x / TILE), math.floor(c.y / TILE))].append((h, sub, cls, nm, g))
    log('Overture kept', sum(len(v) for v in OV.values()), 'of', len(rows))
    L = pickle.load(open(f'{G}/osm/layers.pkl', 'rb')); ob = [(g, nm, bt) for g, bt, nm, *_ in L.get('osm_building', []) if nm or (bt and bt != 'yes')]
    OSMN = ([(nm, bt) for _, nm, bt in ob], shapely.STRtree([g for g, _, _ in ob])); del L
    for d in ['b', 'm', 'l', 'years/b', 'years/m', 'years/l']:
        for fn in glob.glob(f'{OUT}/{d}/*.bin.gz'): os.remove(fn)
    keys = sorted(set(BY) | set(OV)); man = {'b': [], 'm': [], 'l': []}; far = collections.defaultdict(list); tot = collections.Counter()
    with Pool(4) as p:
        for k, (key, r, keep, cnt) in enumerate(p.imap_unordered(building_tile, keys, chunksize=2)):
            tot.update(cnt)
            if r: man['b'].append(list(key)); tot['bv'] += r[0]; tot['mv'] += r[1]
            if r and r[1]: man['m'].append(list(key))
            far[(math.floor(key[0] / 4), math.floor(key[1] / 4))] += keep
            if k % 100 == 0: log('tiles', k, '/', len(keys), dict(tot))
    for (tx, ty), items in far.items():
        B = BMesh(); ox, on = tx * 4000 + 2000, ty * 4000 + 2000
        for v, z0, sty, r, i, top, a, tint, yr in items: B.add(v, z0, sty, r, i, top, ox, on, tint, yr)
        if B.n: codec.write(f'{OUT}/l/{tx}_{ty}.bin', {}, B.secs()); B.years(f'{OUT}/years/l/{tx}_{ty}.bin.gz'); man['l'].append([tx, ty]); tot['lv'] += B.n
    import hashlib; H = hashlib.sha256()
    for fn in sorted(glob.glob(f'{OUT}/years/*/*.bin.gz')): H.update(open(fn, 'rb').read())
    ys = np.array([year(b['y']) for bs in BY.values() for b in bs]); ys = ys[ys > 0]; yfrom = int(np.percentile(ys, 0.5) // 50 * 50)
    log('years: dated', len(ys), 'undated or placeholder', sum(len(v) for v in BY.values()) - len(ys), 'from', yfrom)
    json.dump(dict(v=H.hexdigest()[:10], built=time.strftime('%Y-%m-%d'), **{'from': yfrom}, to=int(time.strftime('%Y')), tiles={k: [f'{a}_{b}' for a, b in man[k]] for k in 'bml'}), open(f'{OUT}/years/meta.json', 'w'))
    META['tiles'].update(man); json.dump(META, open(f'{OUT}/meta.json', 'w'), separators=(',', ':'))
    log('done', dict(tot), {k: len(v) for k, v in man.items()})
