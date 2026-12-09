"""Ground heights from the AHN (Actueel Hoogtebestand Nederland, via PDOK's WCS, CC0): the 0.5 m terrain model
(dtm_05m), read at 10 m in 5 km squares, gaps under buildings and water filled from the nearest measured ground.
Writes <ras>/dtm10.npy on the bake's 10 m grid, in metres above NAP; tools/bake/fill_dtm.py then fills anything outside
the AHN (nothing, inside these bounds) from the worldwide elevation tiles.

  python ahn.py <G>/ras          (needs CITY and tools/bake on PYTHONPATH, as npm run bake sets them)"""
import sys, os, math, time, urllib.request, concurrent.futures as cf
import numpy as np, rasterio
from rasterio.io import MemoryFile
from rasterio.warp import transform
from scipy import ndimage
from geo import *

R = sys.argv[1]; os.makedirs(R + '/ahn', exist_ok=True)
N_END = (TY1 + 1) * TILE
w = int(round(((TX1 - TX0 + 1) * TILE) / 10)); h = int(round(((TY1 - TY0 + 1) * TILE) / 10))
xs = GX0 + (np.arange(w) + .5) * 10; ns = N_END - (np.arange(h) + .5) * 10
X, Nn = np.meshgrid(xs, ns); lon, lat = inv(X.ravel(), Nn.ravel())
ex, ny = transform('EPSG:4326', 'EPSG:28992', lon.tolist(), lat.tolist()); ex, ny = np.array(ex), np.array(ny)
S5 = 5000; e0, e1 = math.floor((ex.min() - 200) / S5) * S5, math.ceil((ex.max() + 200) / S5) * S5; n0, n1 = math.floor((ny.min() - 200) / S5) * S5, math.ceil((ny.max() + 200) / S5) * S5
W5, H5 = (e1 - e0) // 10, (n1 - n0) // 10
M = np.full((H5, W5), np.nan, 'f4')
URL = 'https://service.pdok.nl/rws/ahn/wcs/v1_0?service=WCS&version=2.0.1&request=GetCoverage&CoverageId=dtm_05m&format=image/tiff'

def get(sq):
    e, n = sq; path = f'{R}/ahn/{e}_{n}.tif'
    if not os.path.exists(path):
        for k in range(5):
            try:
                b = urllib.request.urlopen(f'{URL}&subset=x({e},{e + S5})&subset=y({n},{n + S5})&scalesize=x(500),y(500)', timeout=180).read()
                if b[:2] not in (b'II', b'MM'): raise RuntimeError(b[:300].decode('utf8', 'replace'))
                open(path + '.part', 'wb').write(b); os.replace(path + '.part', path); break
            except Exception:
                if k == 4: raise
                time.sleep(3 + 5 * k)
    with rasterio.open(path) as d:
        a = d.read(1).astype('f4'); nd = d.nodata
    a[(a == nd) | ~np.isfinite(a) | (a > 1e4) | (a < -100)] = np.nan
    r0 = (n1 - (n + S5)) // 10; c0 = (e - e0) // 10
    M[r0:r0 + 500, c0:c0 + 500] = a

sq = [(e, n) for e in range(e0, e1, S5) for n in range(n0, n1, S5)]
print(f'AHN: {len(sq)} squares of 5 km at 10 m', flush=True)
with cf.ThreadPoolExecutor(4) as x: list(x.map(get, sq))
gap = np.isnan(M); print(f'AHN gaps (buildings, water): {gap.mean() * 100:.1f}%', flush=True)
if gap.any() and (~gap).any():
    idx = ndimage.distance_transform_edt(gap, return_distances=False, return_indices=True); M = M[idx[0], idx[1]]
# bilinear, in the mosaic's pixel space (pixel centres at +5 m)
pc = (ex - e0) / 10 - .5; pr = (n1 - ny) / 10 - .5
out = ndimage.map_coordinates(M, [pr, pc], order=1, mode='constant', cval=np.nan).reshape(h, w).astype('f4')
np.save(R + '/dtm10.npy', out)
print('dtm10 (AHN) saved:', out.shape, 'm NAP', round(float(np.nanmin(out)), 1), '..', round(float(np.nanmax(out)), 1), flush=True)
