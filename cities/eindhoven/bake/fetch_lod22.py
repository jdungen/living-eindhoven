"""3D BAG (CC BY 4.0, 3dbag.nl) CityJSON tiles for the bounds: the LoD2.2 roof shapes the bake turns into meshes.
  python fetch_lod22.py <G>   -> <G>/bag/lod22/<tile>.city.json.gz, checked against the index's sha256
"""
import sys, os, json, hashlib, subprocess, concurrent.futures as cf
import duckdb, rasterio.warp as w
G = sys.argv[1]; D = f'{G}/bag/lod22'; os.makedirs(D, exist_ok=True)
REL = 'https://3dbag.fsn1.your-objectstorage.com/v20250903'
idx = f'{D}/tile_index.fgb'
if not os.path.exists(idx): subprocess.run(['curl', '-fsSL', '--retry', '3', '-o', idx, f'{REL}/tile_index.fgb'], check=True)
b = json.load(open(os.path.join(os.path.dirname(__file__), '..', 'city.json')))['bounds']
xs, ys = w.transform('EPSG:4326', 'EPSG:28992', [b['west'], b['east'], b['west'], b['east']], [b['south'], b['south'], b['north'], b['north']])
con = duckdb.connect(); con.execute('load spatial')
rows = con.execute(f"select tile_id, cj_download, cj_sha256 from st_read('{idx}') where st_intersects(geom, st_makeenvelope({min(xs)},{min(ys)},{max(xs)},{max(ys)}))").fetchall()
def get(r):
    tid, url, sha = r; out = f"{D}/{tid.replace('/', '-')}.city.json.gz"
    if os.path.exists(out) and hashlib.sha256(open(out, 'rb').read()).hexdigest() == sha: return 0
    for _ in range(3):
        subprocess.run(['curl', '-fsSL', '--retry', '3', '-o', out + '.part', url], check=False)
        if os.path.exists(out + '.part') and hashlib.sha256(open(out + '.part', 'rb').read()).hexdigest() == sha: os.replace(out + '.part', out); return os.path.getsize(out)
    print('failed', tid, flush=True); return -1
with cf.ThreadPoolExecutor(8) as ex: res = list(ex.map(get, rows))
print(len(rows), 'tiles,', sum(1 for r in res if r < 0), 'failed,', round(sum(r for r in res if r > 0) / 1e6), 'MB new')
