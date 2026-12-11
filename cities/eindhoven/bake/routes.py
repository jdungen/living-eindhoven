"""Walking, cycling and horse riding routes from OpenStreetMap (ODbL), as switchable line layers beside the city.

Writes cities/<CITY>/static/overlays/meta.json and one <id>.json per layer, in the overlay format the engine draws
(web/src/live/overlays.ts): { lines: [[x, n, x, n, ...], ...], points: [x, n, ...] }, metres east and north of the
city's centre. These files are small enough to keep in the repository, so the tiles need no new bake.

  trails      long-distance walking trails: the LAW routes of Wandelnet (Pelgrimspad, Grenslandpad, Dwars door
              Brabant), GR routes, pilgrim routes, streekpaden such as Het Groene Woud Pad
  walknodes   the walking node network (wandelknooppunten) with its junctions as dots
  walklocal   local walks signposted by a municipality, Staatsbosbeheer, Natuurmonumenten or Brabants Landschap
  horse       the horse riding network (ruiterroutenetwerk De Kempen and others) and local riding routes, junctions as dots
  bridleways  paths for horses: highway=bridleway, and tracks and paths with horse=designated
  cyclenodes  the cycle node network (fietsknooppunten) with its numbered junctions as dots
  lf          long-distance cycle routes: the LF routes of the Fietsplatform and EuroVelo
  cyclelocal  other signposted cycle routes: themed and regional loops such as the Van Gogh route
  mtb         mountain bike routes (MTB-routes) in the woods and heaths

OpenStreetMap's routes are mapped by volunteers from the signs on the ground; the official files of Wandelnet and the
Fietsplatform (the Landelijke Routedatabank) are licensed for policy use only and not open, and Strava's terms forbid
showing its data to others, so this is the open source for them. The Overpass API is not reachable from every host:
fetch the answer elsewhere and pass its path.

  python routes.py [overpass.json]      (needs only the standard library; without a file it asks the Overpass API)"""
import hashlib, json, math, os, sys, time, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__)); CITY_DIR = os.path.dirname(HERE)
CITY = json.load(open(os.path.join(CITY_DIR, 'city.json'), encoding='utf8'))
OUT = os.path.join(CITY_DIR, 'static', 'overlays')
LAT0, LON0 = CITY['center']['lat'], CITY['center']['lon']
_p = math.radians(LAT0)
M_LAT = 111132.954 - 559.822 * math.cos(2 * _p) + 1.175 * math.cos(4 * _p)      # the same frame as shared/geo.ts
M_LON = 111412.84 * math.cos(_p) - 93.5 * math.cos(3 * _p) + 0.118 * math.cos(5 * _p)
B = CITY['bounds']; S, W, N, E = B['south'], B['west'], B['north'], B['east']
BOX = f'{S},{W},{N},{E}'
QUERY = f"""[out:json][timeout:180];
relation["route"~"^(hiking|foot|walking)$"]({BOX});out geom;
relation["route"="horse"]({BOX});out geom;
relation["route"~"^(bicycle|mtb)$"]({BOX});out geom;
way["highway"="bridleway"]({BOX});out geom;
way["horse"="designated"]({BOX});out geom;
node["rwn_ref"]({BOX});out;
node["rhn_ref"]({BOX});out;
node["rcn_ref"]({BOX});out;"""

LAYERS = [
    dict(id='trails', name='Long-distance walking trails', color='#d9472b', group='Nature', note='OSM'),
    dict(id='walknodes', name='Walking node network', color='#3f9a5a', group='Nature', note='OSM'),
    dict(id='walklocal', name='Local walks', color='#8a6fc9', group='Nature', note='OSM'),
    dict(id='horse', name='Horse riding routes', color='#a8642f', group='Nature', note='OSM'),
    dict(id='bridleways', name='Bridleways', color='#d9a23f', group='Nature', note='OSM'),
    dict(id='cyclenodes', name='Cycle node network', color='#2f7fd1', group='Nature', note='OSM'),
    dict(id='lf', name='Long-distance cycle routes (LF)', color='#e0389a', group='Nature', note='OSM'),
    dict(id='cyclelocal', name='Signposted cycle routes', color='#16a3a3', group='Nature', note='OSM'),
    dict(id='mtb', name='Mountain bike routes', color='#7a4a22', group='Nature', note='OSM'),
]
TOL = 3.0          # metres a simplified line may stray from the mapped one

def fetch():
    body = urllib.parse.urlencode({'data': QUERY}).encode()
    req = urllib.request.Request('https://overpass-api.de/api/interpreter', body, {'User-Agent': 'open-data-client/1.0'})
    return json.load(urllib.request.urlopen(req, timeout=300))

def inside(lat, lon): return S <= lat <= N and W <= lon <= E
def xn(lat, lon): return (lon - LON0) * M_LON, (lat - LAT0) * M_LAT

def simplify(pts, tol=TOL):
    """Douglas-Peucker on [(x, n), ...]."""
    if len(pts) < 3: return pts
    keep = [False] * len(pts); keep[0] = keep[-1] = True; stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop(); (ax, an), (bx, bn) = pts[a], pts[b]; dx, dn = bx - ax, bn - an; L = math.hypot(dx, dn)
        far, at = 0.0, -1
        for i in range(a + 1, b):
            px, pn = pts[i]
            d = abs(dx * (an - pn) - (ax - px) * dn) / L if L else math.hypot(px - ax, pn - an)
            if d > far: far, at = d, i
        if far > tol: keep[at] = True; stack += [(a, at), (at, b)]
    return [p for p, k in zip(pts, keep) if k]

def runs(geom):
    """A way's geometry -> the runs of it inside the city's bounds, simplified, as flat [x, n, ...]."""
    out, cur = [], []
    for g in geom or []:
        if g and inside(g['lat'], g['lon']): cur.append(xn(g['lat'], g['lon']))
        elif cur: out.append(cur); cur = []
    if cur: out.append(cur)
    res = []
    for r in out:
        r = simplify(r)
        if len(r) >= 2 and sum(math.hypot(r[i + 1][0] - r[i][0], r[i + 1][1] - r[i][1]) for i in range(len(r) - 1)) >= 10:
            res.append([round(v, 1) for p in r for v in p])
    return res

def kind(t):
    """Which layer a route relation belongs to, from its tags."""
    r = t.get('route'); net = t.get('network')
    if r == 'horse': return 'horse'
    if r == 'mtb': return 'mtb'
    if r == 'bicycle':
        if net in ('icn', 'ncn'): return 'lf'
        if net == 'rcn' and t.get('network:type') == 'node_network': return 'cyclenodes'
        return 'cyclelocal'
    if net in ('nwn', 'iwn'): return 'trails'
    if net == 'rwn': return 'walknodes' if t.get('network:type') == 'node_network' else 'trails'
    return 'walklocal'

def main():
    d = json.load(open(sys.argv[1], encoding='utf8')) if len(sys.argv) > 1 else fetch()
    ways = {l['id']: {} for l in LAYERS}; pts = {l['id']: {} for l in LAYERS}; names = {l['id']: set() for l in LAYERS}
    for e in d['elements']:
        t = e.get('tags', {})
        if e['type'] == 'relation':
            k = kind(t); names[k].add(t.get('name') or t.get('ref') or '')
            for m in e.get('members', []):
                if m['type'] == 'way' and m.get('geometry'): ways[k].setdefault(m['ref'], m['geometry'])
        elif e['type'] == 'way': ways['bridleways'].setdefault(e['id'], e.get('geometry'))
        elif e['type'] == 'node' and inside(e['lat'], e['lon']):
            for tag, k in (('rwn_ref', 'walknodes'), ('rhn_ref', 'horse'), ('rcn_ref', 'cyclenodes')):
                if tag in t: pts[k][e['id']] = xn(e['lat'], e['lon'])
    os.makedirs(OUT, exist_ok=True); H = hashlib.sha256(); made = []
    for l in LAYERS:
        i = l['id']; lines = [r for g in ways[i].values() for r in runs(g)]
        dots = [round(v, 1) for p in pts[i].values() for v in p]
        if not lines and not dots: print('skipped, empty:', i); continue
        body = json.dumps({'lines': lines, 'points': dots}, separators=(',', ':')).encode()
        open(os.path.join(OUT, i + '.json'), 'wb').write(body); H.update(body); made.append(l)
        km = sum(math.hypot(s[j + 2] - s[j], s[j + 3] - s[j + 1]) for s in lines for j in range(0, len(s) - 2, 2)) / 1e3
        print(f'{i}: {len(ways[i])} ways, {km:.0f} km, {len(dots) // 2} junctions, {len(body) >> 10} kB, {len(names[i])} routes')
    json.dump({'v': H.hexdigest()[:10], 'built': time.strftime('%Y-%m-%d'), 'osm': d.get('osm3s', {}).get('timestamp_osm_base', ''), 'overlays': made},
              open(os.path.join(OUT, 'meta.json'), 'w'), separators=(',', ':'))

if __name__ == '__main__': main()
