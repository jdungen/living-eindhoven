"""Terraces of cafes, restaurants and shops from OpenStreetMap (ODbL), for the panel "Sun on your terrace" (web/src/ui/sun.ts).

Writes cities/<CITY>/static/terraces/terraces.json: { osm, credit, url, terraces: [[name, exact, x, z, sx, sz], ...] }, in scene
metres (x east, z south of the city's centre).

  exact 1     the terrace itself is mapped (leisure=outdoor_seating). Most have no name; one takes the name of the nearest
              place to eat or drink within 30 m, and stays without a name when there is none.
  exact 0     only a place that says it has outdoor seating. Its point is mostly inside the building, so the nearest point of a
              street goes with it (sx, sz) and the panel looks at the pavement on that side. Left out when its terrace is mapped.

The municipality's own map of terraces states no licence, so it is not used. The Overpass API is not reachable from every host:
fetch the two answers elsewhere and pass their paths.

  python terraces.py [places.json streets.json]      (needs only the standard library; without files it asks the Overpass API)"""
import json, math, os, sys, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__)); CITY_DIR = os.path.dirname(HERE)
CITY = json.load(open(os.path.join(CITY_DIR, 'city.json'), encoding='utf8'))
OUT = os.path.join(CITY_DIR, 'static', 'terraces')
LAT0, LON0 = CITY['center']['lat'], CITY['center']['lon']
_p = math.radians(LAT0)
M_LAT = 111132.954 - 559.822 * math.cos(2 * _p) + 1.175 * math.cos(4 * _p)      # the same frame as shared/geo.ts
M_LON = 111412.84 * math.cos(_p) - 93.5 * math.cos(3 * _p) + 0.118 * math.cos(5 * _p)
B = CITY['bounds']; HEAD = f"[out:json][timeout:90][bbox:{B['south']},{B['west']},{B['north']},{B['east']}];"
PLACES = HEAD + """(nwr[outdoor_seating]["outdoor_seating"!="no"];nwr[leisure=outdoor_seating];
nwr[amenity~"^(cafe|restaurant|bar|pub|biergarten|ice_cream|fast_food)$"];);out center;"""
STREETS = HEAD + """nwr[outdoor_seating]["outdoor_seating"!="no"]->.a;
way(around.a:45)[highway~"^(pedestrian|living_street|residential|unclassified|tertiary|secondary|primary|footway|cycleway)$"];out geom;"""
NAMED, SAME = 30, 30        # metres: a mapped terrace takes a name from, and stands in for, a place this near

def ask(q):
    req = urllib.request.Request('https://overpass-api.de/api/interpreter', urllib.parse.urlencode({'data': q}).encode(), {'User-Agent': 'open-data-client/1.0'})
    return json.load(urllib.request.urlopen(req, timeout=300))
def xz(lat, lon): return (lon - LON0) * M_LON, -(lat - LAT0) * M_LAT
def where(e): c = e.get('center', e); return xz(c['lat'], c['lon'])

def nearest_street(x, z, streets):
    best, at = 45.0, None
    for w in streets:
        # a path may run through a courtyard or an arcade: the street itself is the better guess when it is about as near
        more = 6 if w['tags']['highway'] in ('footway', 'cycleway') else 0; g = w['pts']
        for (ax, az), (bx, bz) in zip(g, g[1:]):
            dx, dz = bx - ax, bz - az; L = dx * dx + dz * dz; t = max(0, min(1, ((x - ax) * dx + (z - az) * dz) / L)) if L else 0
            px, pz = ax + dx * t, az + dz * t; d = math.hypot(px - x, pz - z) + more
            if d < best: best, at = d, (px, pz)
    return at

def main():
    places, streets = (json.load(open(p, encoding='utf8')) for p in sys.argv[1:3]) if len(sys.argv) > 2 else (ask(PLACES), ask(STREETS))
    for w in streets['elements']: w['pts'] = [xz(g['lat'], g['lon']) for g in w['geometry'] if g]
    areas, venues = [], []
    for e in places['elements']: (areas if e['tags'].get('leisure') == 'outdoor_seating' else venues).append((e['tags'], *where(e)))
    out, taken, n = [], set(), {'mapped': 0, 'mapped, no name': 0, 'by place': 0, 'place already mapped': 0}
    for t, x, z in areas:
        near = sorted((math.hypot(v[1] - x, v[2] - z), i) for i, v in enumerate(venues) if v[0].get('name') and v[0].get('outdoor_seating') != 'no')
        # one that says it has a terrace is the likelier owner than a neighbour a little closer
        own = min((q for q in near if q[0] <= NAMED), key=lambda q: q[0] - (8 if venues[q[1]][0].get('outdoor_seating') else 0), default=None)
        name = t.get('name') or (venues[own[1]][0]['name'] if own else '')
        if own and own[0] <= SAME: taken.add(own[1])
        out.append([name, 1, round(x, 1), round(z, 1)]); n['mapped' if name else 'mapped, no name'] += 1
    for i, (t, x, z) in enumerate(venues):
        if t.get('outdoor_seating', 'no') == 'no' or not t.get('name'): continue
        if i in taken: n['place already mapped'] += 1; continue
        s = nearest_street(x, z, streets['elements']); out.append([t['name'], 0, round(x, 1), round(z, 1), *([round(s[0], 1), round(s[1], 1)] if s else [])]); n['by place'] += 1
    out.sort(key=lambda r: (r[0].lower(), r[2], r[3])); os.makedirs(OUT, exist_ok=True)
    head = json.dumps({'osm': places['osm3s']['timestamp_osm_base'], 'credit': '© OpenStreetMap contributors (ODbL)', 'url': 'https://www.openstreetmap.org/copyright'}, ensure_ascii=False)
    open(os.path.join(OUT, 'terraces.json'), 'w', encoding='utf8').write(head[:-1] + ', "terraces": [\n' + ',\n'.join(json.dumps(r, ensure_ascii=False) for r in out) + '\n]}\n')
    print(len(out), n, 'without a street', sum(1 for r in out if not r[1] and len(r) < 6))

if __name__ == '__main__': main()
