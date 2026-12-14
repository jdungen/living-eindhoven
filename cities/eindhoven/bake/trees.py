"""Put the municipality's own trees (fetch_trees.py) into the baked tree tiles, with the height class and the kind of tree the
register gives. A tree the bake already had within a few metres of one in the register (OpenStreetMap's, the BGT's or the
scatter in a park) makes way for it, so running this twice changes nothing more.

The height is kept as the tiles keep it (metres x 10), plus 500 for a broadleaf or 1000 for a conifer, so the renderer
(web/src/engine/trees.ts) draws a pine as a pine and an oak as an oak; a tree from anywhere else still gets the old guess.

  trees.py <G> <OUT>    reads <G>/nl/bomen-eindhoven.json.gz and <OUT>/meta.json, height.bin.gz and t/; rewrites t/
Run codec.py <OUT> afterwards for the city's new version."""
import sys, os, json, gzip, glob, re, collections
import numpy as np
from scipy.spatial import cKDTree
from geo import fwd, TILE
import codec

G, OUT = sys.argv[1], sys.argv[2]
Q = 16.0
NEAR = 3.0          # metres: a tree already in the tiles this close to a register tree is the same tree
CAP = 6000          # trees in one tile at most, as the renderer can carry them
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

# the register's height classes, in metres (a class's middle; an open class a little above its floor)
CLASS = {'0-6': 4.5, '6-9': 7.5, '9-12': 10.5, '12-15': 13.5, '15-18': 16.5, '18-24': 20.5, '>24': 25.5}
CONIFER = re.compile(r'^(Pinus|Picea|Abies|Larix|Pseudotsuga|Taxus|Thuja|Chamaecyparis|Cupressus|Cupressocyparis|Juniperus|Cedrus|'
                     r'Sequoia|Sequoiadendron|Metasequoia|Taxodium|Tsuga|Cryptomeria|Araucaria|Calocedrus)\b', re.I)

reg = json.load(gzip.open(f'{G}/nl/bomen-eindhoven.json.gz'))
lon = np.array([r[0] for r in reg]); lat = np.array([r[1] for r in reg]); X, N = fwd(lon, lat)
jit = (np.sin(X * 12.9898 + N * 78.233) * 43758.5453) % 1.0
H = np.array([CLASS.get(r[2], 0.0) for r in reg]) + (jit - 0.5) * 2.4
H = np.where(H > 1, H, 8.0 + jit * 5.0)                       # no class: a middling street tree
W = np.clip(np.round(H * 10), 20, 350) + np.where([bool(CONIFER.search(r[3] or '')) for r in reg], 1000, 500)
byt = collections.defaultdict(list)
for k, (a, b) in enumerate(zip(np.floor(X / TILE).astype(int), np.floor(N / TILE).astype(int))): byt[(int(a), int(b))].append(k)
print('register trees', len(reg), 'conifers', int((W >= 1000).sum()), 'in tiles', len(byt), flush=True)

have = {tuple(map(int, os.path.basename(f)[:-7].split('_'))) for f in glob.glob(f'{OUT}/t/*.bin.gz')}
cnt = collections.Counter()
for key, ks in sorted(byt.items()):
    tx, ty = key; x0, n0 = tx * TILE, ty * TILE; ks = np.array(ks)
    t = np.zeros((0, 4), 'i2'); l = None
    if key in have:
        _, s = codec.read(f'{OUT}/t/{tx}_{ty}.bin.gz'); t = s.get('t', t).reshape(-1, 4); l = s.get('l')
    ex = x0 + 500 + t[:, 0] / Q; en = n0 + 500 - t[:, 2] / Q
    if len(t):
        d, _ = cKDTree(np.column_stack([X[ks], N[ks]])).query(np.column_stack([ex, en]), distance_upper_bound=NEAR)
        keep = ~np.isfinite(d); cnt['replaced'] += int((~keep).sum()); t = t[keep]
    new = np.zeros((len(ks), 4), 'i2')
    new[:, 0] = np.clip(np.round((X[ks] - x0 - 500) * Q), -32767, 32767)
    new[:, 1] = np.clip(np.round(height(X[ks], N[ks]) * Q), -32767, 32767)
    new[:, 2] = np.clip(np.round(-(N[ks] - n0 - 500) * Q), -32767, 32767)
    new[:, 3] = W[ks]
    rng = np.random.default_rng((tx + 100) * 1000 + ty + 100)
    t = t[rng.permutation(len(t))][:max(0, CAP - len(new))]       # the register first; others fill what room is left
    allt = np.concatenate([new[:CAP], t]); allt = allt[rng.permutation(len(allt))]   # shuffled, as the renderer thins from the end
    codec.write(f'{OUT}/t/{tx}_{ty}.bin', {}, {'t': allt, 'l': l if l is not None and len(l) else None})
    cnt['added'] += min(len(new), CAP); cnt['tiles'] += 1; cnt['max'] = max(cnt['max'], len(allt))
print('trees:', dict(cnt), flush=True)
