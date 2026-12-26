"""Stories at buildings: the monuments, post-war art and Stolpersteine the municipality records, and Wikipedia.
  CITY=eindhoven python3 cities/eindhoven/bake/stories.py <SRC> <TILES>/city
Writes cities/eindhoven/static/stories/{stories,wiki}.json, which ship with the app: no new tiles are needed. <SRC> holds
  monumenten.geojson, wederopbouwkunst.geojson, struikelstenen-punt.geojson
      https://data.eindhoven.nl/api/explore/v2.1/catalog/datasets/<name>/exports/geojson (public domain)
  wikidata.json     from fetch_wikidata.mjs beside this file (CC0)
Each story is tied to the middle of the box of the baked building it belongs to, which is what a click on a building gives,
so the list keeps working when the city is baked again from the same footprints."""
import collections, glob, gzip, json, os, re, struct, sys
import numpy as np, shapely
from shapely.geometry import shape
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../tools/bake'))
from geo import fwd, TILE, CITY_DIR, S, W, N, E as EAST
SRC, TILES = sys.argv[1], sys.argv[2]; OUT = f'{CITY_DIR}/static/stories'; os.makedirs(OUT, exist_ok=True)
load = lambda n: json.load(open(f'{SRC}/{n}', encoding='utf8'))
clean = lambda s: re.sub(r'\s+', ' ', str(s or '')).strip()

# ---- the baked buildings: a box each, in metres (see records.py for the format)
B = []
for f in sorted(glob.glob(f'{TILES}/b/*.bin.gz')):
    tx, ty = map(int, os.path.basename(f)[:-7].split('_')); b = gzip.open(f).read(); n = struct.unpack_from('<I', b, 4)[0]
    o, c, t, w = json.loads(b[8:8 + n])['s']['info']; rows = c // w; raw = np.frombuffer(b, 'u1', rows * w * 2, 8 + n + o).reshape(w, 2, rows)
    z = raw[:, 0].astype('i4') | (raw[:, 1].astype('i4') << 8); I = np.cumsum((z >> 1) ^ -(z & 1), axis=1).astype('i2').T
    if len(I): B.append(np.column_stack([tx * TILE + 500 + I[:, 0] / 4, ty * TILE + 500 + I[:, 1] / 4, tx * TILE + 500 + I[:, 2] / 4, ty * TILE + 500 + I[:, 3] / 4, (I[:, 5] - I[:, 4]) / 4]))
B = np.concatenate(B); MID = shapely.points((B[:, 0] + B[:, 2]) / 2, (B[:, 1] + B[:, 3]) / 2); BOX = shapely.box(*B[:, :4].T); AREA = shapely.area(BOX)
MTREE, BTREE = shapely.STRtree(MID), shapely.STRtree(BOX); print('buildings', len(B))
AT = collections.defaultdict(list)                                         # building -> stories
def tie(i, ref):
    if ref not in AT[i]: AT[i].append(ref)
def holder(x, n, near):
    """the building a point belongs to: the smallest box around it, else the nearest within `near` metres"""
    p = shapely.points(x, n); hit = [i for i in BTREE.query(p, predicate='within') if B[i][4] > 2]
    if hit: return min(hit, key=lambda i: AREA[i])
    best = BTREE.query_nearest(p, max_distance=near); return int(best[0]) if len(best) else None

# ---- monuments: one per number; a complex of many houses is one story tied to each of them
MON = {}; parts = collections.defaultdict(list)
for q in load('monumenten.geojson')['features']: parts[q['properties']['object_nummer']].append(q)
for k, qs in sorted(parts.items()):
    first = lambda f: next((clean(q['properties'][f]) for q in qs if clean(q['properties'][f])), None)
    pts, addr = [], []
    for q in qs:
        g = shapely.make_valid(shapely.transform(shape(q['geometry']), lambda c: np.column_stack(fwd(c[:, 0], c[:, 1])))); a = clean(q['properties']['adres'])
        if a and a not in addr: addr.append(a)
        p = shapely.point_on_surface(g); pts.append((g.area, shapely.get_x(p), shapely.get_y(p)))
        hit = MTREE.query(g, predicate='contains')
        if not len(hit):                                                    # no building's middle inside: the one that overlaps most
            c = [i for i in BTREE.query(g, predicate='intersects')]; c.sort(key=lambda i: -shapely.area(shapely.intersection(BOX[i], g)) / max(AREA[i], g.area)); hit = c[:1]
        for i in hit: tie(int(i), k)
    _, x, n = max(pts)
    MON[k] = dict(x=round(x), z=round(-n), n=first('naam'), a=addr[0] if len(addr) == 1 else f'{addr[0]} (+{len(addr) - 1})', t=first('aanduiding'), y=first('bouwjaar'), w=first('architect'), c=re.sub(r'^CW\d+ - ', '', first('complex') or '') or None, d=int(first('aanwijsdatum')[-4:]) if re.search(r'\d{4}$', first('aanwijsdatum') or '') else None)
    MON[k] = {a: v for a, v in MON[k].items() if v is not None}
# ---- post-war art. What cannot be seen where the list puts it (in storage, lost, or behind a wall) says so in its note.
ART = {}
for q in load('wederopbouwkunst.geojson')['features']:
    p = q['properties']; x, n = (float(v) for v in fwd(*q['geometry']['coordinates'])); k = p['object_nummer']; ti = clean(p['titel'])
    ART[k] = {a: v for a, v in dict(x=round(x), z=round(-n), n=None if ti.lower() in ('', 'zonder titel', 'geen', 'onbekend') else ti, o=clean(p['kunstobject']), w=clean(p['kunstenaar']) or None, y=clean(p['datering']) or None, a=clean(p['adres']), l=clean(p['locatie_in_aan_gebouw']) or None, r=clean(p['opmerkingen']).capitalize() or None).items() if v is not None}
    i = holder(x, n, 12)
    if i is not None: tie(i, k)
# ---- Stolpersteine: the people remembered at each address, families together, oldest first
# names are written both ways in the register: "Vries, de-Bosman", "Cahn-Dam, van" and "van Dam-de Haas"
surname = lambda s: re.sub(r'^(.*-)?([^-,]+),\s*(van der|van|de)(-[^,]*)?,?$', lambda m: f"{m[1] or ''}{m[3]} {m[2]}{m[4] or ''}", s)
SHORT = {"A'dam": 'Amsterdam', "R'dam": 'Rotterdam', "M'tricht": 'Maastricht', 'Frankfurt a/M': 'Frankfurt am Main'}
place = lambda s: SHORT.get(clean(s), re.sub(r'(?<=\w)\(', ' (', clean(s)).rstrip('*')) or None
STONES = collections.defaultdict(lambda: dict(p=[]))
for q in load('struikelstenen-punt.geojson')['features']:
    p = q['properties']; x, n = (float(v) for v in fwd(*q['geometry']['coordinates'])); s = STONES[str(p['strid'])]; s['x'], s['z'] = round(x), round(-n)
    s['p'].append((p['familie'], p['geboortedatum'] or '9', [f"{clean(p['voornaam'])} {surname(clean(p['naam']))}", p['geboortedatum'], place(p['geboorteplaats']), p['overlijdensdatum'], place(p['plaats_van_overlijden'])]))
for s in STONES.values(): s['p'] = [t[2] for t in sorted(s['p'], key=lambda t: (t[0], t[1]))]
# ---- Wikipedia and Commons: only things that are structures, tied to one building
# Left out: what is gone, and kinds that are not a building though the box of one may lie around their point (streets, squares,
# former city gates, sports grounds, motorway stops, a neighbourhood, a tunnel, bridges, war memorials, graves, pumps, gates).
NOT = set('Q79007 Q174782 Q801740 Q2205760 Q82117 Q16363669 Q2022036 Q786014 Q123705 Q1311958 Q10594991 Q12280 Q575759 Q860861 Q721747 Q11734477 Q116452632 Q179700 Q173387 Q2245442 Q18752456 Q2309609 Q1836990 Q1107656'.split())
WIKI = {}
for w in load('wikidata.json'):
    if not w['b'] or w.get('x') or NOT & set(w['t']): continue
    x, n = (float(v) for v in fwd(w['lon'], w['lat'])); i = holder(x, n, 6)
    if i is None: continue
    WIKI[w['q']] = [w.get('aen'), w.get('i'), w.get('anl'), w.get('nl') or w.get('en') or w.get('anl') or w.get('aen') or '', w.get('en') or None, w.get('rm')]; tie(i, w['q'])
# a building carries one article: the one that is written about, then the one with a picture
for i, l in AT.items():
    q = sorted((r for r in l if r[0] == 'Q'), key=lambda r: (-bool(WIKI[r][0]) - bool(WIKI[r][2]), -bool(WIKI[r][1]), int(r[1:])))
    for r in q[1:]: l.remove(r)
used = {r for l in AT.values() for r in l}; WIKI = {q: v for q, v in WIKI.items() if q in used}
at = [[round(float((B[i][0] + B[i][2]) / 2), 1), round(-float((B[i][1] + B[i][3]) / 2), 1), *l] for i, l in sorted(AT.items()) if l]
json.dump({'monuments': MON, 'art': ART, 'stones': dict(sorted(STONES.items(), key=lambda kv: int(kv[0]))), 'wiki': {q: [v[3], v[4], int(bool(v[0])), int(bool(v[2])), int(bool(v[1])), v[5]] for q, v in WIKI.items()}, 'at': at}, open(f'{OUT}/stories.json', 'w', encoding='utf8'), separators=(',', ':'), ensure_ascii=False)
json.dump({q: v[:3] for q, v in WIKI.items()}, open(f'{OUT}/wiki.json', 'w', encoding='utf8'), separators=(',', ':'), ensure_ascii=False)
tied = lambda d: sum(k in used for k in d)
print('monuments', len(MON), 'tied', tied(MON), '| art', len(ART), 'tied', tied(ART), '| addresses with stones', len(STONES), 'people', sum(len(s['p']) for s in STONES.values()), '| wiki', len(WIKI), 'with an article', sum(bool(v[0] or v[2]) for v in WIKI.values()), '| buildings with a story', len(at))
