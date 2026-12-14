"""The trees the municipality of Eindhoven keeps, from its open data portal (data.eindhoven.nl, dataset "bomen", public domain,
about 128,000 trees): where each stands, its height class and its species. Trees in woods are mostly not in it; the bake
keeps its own scatter there. Writes <G>/nl/bomen-eindhoven.json.gz: [[lon, lat, height class, species], ...].

  python fetch_trees.py <G>/nl          (does nothing when the file is there; delete it to take the register again)"""
import sys, os, csv, io, json, gzip, time, urllib.request

OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True)
PATH = f'{OUT}/bomen-eindhoven.json.gz'
URL = ('https://data.eindhoven.nl/api/explore/v2.1/catalog/datasets/bomen/exports/csv'
       '?select=geo_point_2d,hoogte,boomsoort&delimiter=%3B&lang=nl')
if os.path.exists(PATH): print('trees of Eindhoven already fetched'); sys.exit(0)
for k in range(5):
    try:
        with urllib.request.urlopen(urllib.request.Request(URL, headers={'user-agent': 'open-data-client/1.0'}), timeout=600) as r: raw = r.read().decode('utf-8-sig')
        break
    except Exception:
        if k == 4: raise
        time.sleep(5 + 10 * k)
out = []
for row in csv.DictReader(io.StringIO(raw), delimiter=';'):
    p = (row.get('geo_point_2d') or '').split(',')
    if len(p) != 2: continue
    try: lat, lon = float(p[0]), float(p[1])
    except ValueError: continue
    out.append([round(lon, 7), round(lat, 7), (row.get('hoogte') or '').strip(), (row.get('boomsoort') or '').strip()])
if len(out) < 50000: raise SystemExit(f'only {len(out)} trees read; the export may have changed')
with gzip.open(PATH + '.part', 'wt') as f: json.dump(out, f, separators=(',', ':'))
os.replace(PATH + '.part', PATH)
print('trees of Eindhoven:', len(out))
