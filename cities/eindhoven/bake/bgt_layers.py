"""Add the BGT's street trees and street lamps (fetch_bgt.py) to the OpenStreetMap layers the bake reads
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
pickle.dump(L, open(P + '.part', 'wb')); os.replace(P + '.part', P)
