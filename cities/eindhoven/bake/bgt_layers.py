"""Add the BGT's street trees and street lamps (fetch_bgt.py) and its street surfaces (fetch_bgt_surfaces.py) to the OpenStreetMap layers the bake reads
(<G>/osm/layers.pkl), skipping any within a few metres of one OpenStreetMap already has. The layers as extracted from
OpenStreetMap are kept beside them as layers.osm.pkl, so this can run again.

  python bgt_layers.py <G>        (needs CITY and tools/bake on PYTHONPATH)"""
import sys, os, gzip, json, pickle, shutil
import numpy as np
from scipy.spatial import cKDTree
from geo import fwd, X0, X1, N0, N1
G = sys.argv[1]; P = f'{G}/osm/layers.pkl'; ORIG = f'{G}/osm/layers.osm.pkl'
if not os.path.exists(ORIG): shutil.copyfile(P, ORIG)
L = pickle.load(open(ORIG, 'rb'))
for key, name, near in (('tree', 'trees', 2.5), ('lamp', 'lamps', 4.0)):
    f = f'{G}/bgt/{name}.json.gz'
    if not os.path.exists(f): print('no', f); continue
    a = np.array([r[:2] for r in json.load(gzip.open(f))], 'f8')
    if not len(a): continue
    x, n = fwd(a[:, 0], a[:, 1]); ok = (x > X0) & (x < X1) & (n > N0) & (n < N1); x, n = x[ok], n[ok]
    have = np.array([(r[0], r[1]) for r in L[key]], 'f8').reshape(-1, 2)
    if len(have): d, _ = cKDTree(have).query(np.column_stack([x, n]), distance_upper_bound=near); new = ~np.isfinite(d)
    else: new = np.ones(len(x), bool)
    before = len(L[key])
    L[key] += [(float(a_), float(b_), '', '') for a_, b_ in zip(x[new], n[new])] if key == 'tree' else [(float(a_), float(b_)) for a_, b_ in zip(x[new], n[new])]
    print(f'{key}: OpenStreetMap {before}, BGT {len(x)}, added {int(new.sum())}', flush=True)
# the street as it is laid (fetch_bgt_surfaces.py): what each surveyed polygon is for and made of decides how it is drawn
f = f'{G}/bgt/surfaces.pkl.gz'
if os.path.exists(f):
    import pickle as _p, shapely
    from geo import to_local
    S = _p.load(gzip.open(f, 'rb'))
    def material(fn, fy):
        if fy in ('groenvoorziening',): return 'grass'
        if fy in ('onverhard',): return 'land'
        if fy in ('half verhard',): return 'footpath'
        hard = fy == 'gesloten verharding'
        if fn in ('fietspad',): return 'cyclepath'
        if fn in ('voetpad', 'voetpad op trap', 'ruiterpad'): return 'paving'
        if fn in ('voetgangersgebied',): return 'square'
        if fn in ('parkeervlak',): return 'parking' if hard else 'clinker'
        if fn in ('verkeerseiland', 'berm'): return 'paving'
        if fn in ('spoorbaan', 'baan voor vliegverkeer', 'overweg'): return None
        return 'asphalt' if hard else 'clinker'      # rijbaan (autosnelweg .. lokale weg), woonerf, inrit, OV-baan
    mats = [material(fn, fy) for fn, fy in S['keys']]
    geoms = to_local(shapely.from_wkb(S['wkb'])); geoms = shapely.make_valid(geoms)
    out = []
    for g, k in zip(geoms, S['k']):
        m = mats[k]
        if m is None: continue
        for q in shapely.get_parts(g):
            if q.geom_type == 'Polygon' and q.area > 0.5: out.append((q, m))
    L['surface'] = out
    by = {}
    for _, m in out: by[m] = by.get(m, 0) + 1
    print('surfaces:', len(out), by, flush=True)
pickle.dump(L, open(P + '.part', 'wb')); os.replace(P + '.part', P)
