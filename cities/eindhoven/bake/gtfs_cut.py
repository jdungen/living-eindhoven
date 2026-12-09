"""Cut the nationwide Dutch GTFS (gtfs.ovapi.nl/nl/gtfs-nl.zip, about 280 MB zipped and 1.6 GB inside) down to the
lines that serve this place, in two pieces:

  <out.zip>         agency, routes, trips and shapes of every route with a stop near the bounds. tools/bake/shapes.py
                    draws its lines from this, as from any agency's zip.
  <rail.json.gz>    the timetable of the trains that call near the bounds: their stops in the area (with one stop either
                    side), times, distances along the track, the track itself and the days each runs. The Dutch national
                    feed has no train positions, so adapters/transit/ns.ts places trains from this and the live delays.

  python gtfs_cut.py gtfs-nl.zip out.zip rail.json.gz

Stops, trips and times are CC0; shapes are ODbL (derived from OpenStreetMap), per the feed's licenses.txt."""
import sys, os, io, csv, json, gzip, zipfile, collections

SRC, OUT_ZIP, OUT_RAIL = sys.argv[1:4]
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B = json.load(open(os.path.join(HERE, 'city.json')))['bounds']
M = 0.06   # stops this far (degrees) outside the bounds still count: a bus or train just outside is about to come in
S, W, N, E = B['south'] - M, B['west'] - M * 1.6, B['north'] + M, B['east'] + M * 1.6
z = zipfile.ZipFile(SRC)
def rows(name):
    return csv.reader(io.TextIOWrapper(z.open(name), 'utf-8-sig', newline=''))
def table(name):
    r = rows(name); h = next(r); return h, r

def rail(t):
    t = int(t or 3); return t == 2 or 100 <= t < 200

h, r = table('stops.txt'); ix = {k: i for i, k in enumerate(h)}
STOP = {}; AREA = set()
for x in r:
    try: la, lo = float(x[ix['stop_lat']]), float(x[ix['stop_lon']])
    except ValueError: continue
    STOP[x[ix['stop_id']]] = (round(la, 6), round(lo, 6), x[ix['stop_name']])
    if S < la < N and W < lo < E: AREA.add(x[ix['stop_id']])
print('stops', len(STOP), 'in area', len(AREA), flush=True)

h, r = table('routes.txt'); routes_h = h; ix = {k: i for i, k in enumerate(h)}
ROUTES = {x[ix['route_id']]: x for x in r}
RTYPE = {k: v[ix['route_type']] for k, v in ROUTES.items()}

h, r = table('trips.txt'); trips_h = h; tix = {k: i for i, k in enumerate(h)}
TRIPS = {}
for x in r: TRIPS[x[tix['trip_id']]] = x
RAIL_TRIPS = {t for t, x in TRIPS.items() if rail(RTYPE.get(x[tix['route_id']]))}
print('trips', len(TRIPS), 'rail', len(RAIL_TRIPS), flush=True)

h, r = table('stop_times.txt'); six = {k: i for i, k in enumerate(h)}
i_t, i_s, i_q, i_a, i_d, i_dist = six['trip_id'], six['stop_id'], six['stop_sequence'], six['arrival_time'], six['departure_time'], six['shape_dist_traveled']
i_pick, i_drop = six.get('pickup_type'), six.get('drop_off_type')
HIT = set(); RST = collections.defaultdict(list); n = 0
def sec(s):
    a, b, c = s.split(':'); return int(a) * 3600 + int(b) * 60 + int(c)
for x in r:
    n += 1
    t = x[i_t]
    if x[i_s] in AREA: HIT.add(t)
    if t in RAIL_TRIPS:
        try: d = float(x[i_dist] or 'nan')
        except ValueError: d = float('nan')
        # stops a train passes without calling (pickup and drop-off both 1) still pin its time and place
        RST[t].append((int(x[i_q]), x[i_s], sec(x[i_a] or x[i_d]), sec(x[i_d] or x[i_a]), d))
print('stop_times', n, 'trips near the area', len(HIT), flush=True)

keep_trips = [TRIPS[t] for t in HIT]
keep_routes = {x[tix['route_id']] for x in keep_trips}
keep_shapes = {x[tix['shape_id']] for x in keep_trips if x[tix['shape_id']]}

# ---- the timetable of trains in the area
rail_trips, shape_rng, services = [], {}, set()
for t in HIT & RAIL_TRIPS:
    st = sorted(RST[t]); inside = [k for k, s in enumerate(st) if s[1] in AREA]
    if not inside: continue
    a, b = max(0, inside[0] - 1), min(len(st) - 1, inside[-1] + 1); st = st[a:b + 1]
    if len(st) < 2 or any(s[4] != s[4] for s in st): continue   # no distances, no placing
    x = TRIPS[t]; sh = x[tix['shape_id']]
    if not sh: continue
    lo, hi = st[0][4], st[-1][4]; o = shape_rng.get(sh); shape_rng[sh] = (min(lo, o[0]), max(hi, o[1])) if o else (lo, hi)
    services.add(x[tix['service_id']])
    rail_trips.append([t, x[tix['route_id']], x[tix['service_id']], x[tix['trip_short_name']], x[tix['trip_headsign']], sh,
                       x[tix.get('realtime_trip_id', tix['trip_id'])] if 'realtime_trip_id' in tix else '',
                       [[s[1], s[2], s[3], round(s[4])] for s in st]])
print('rail trips in the timetable', len(rail_trips), 'shapes', len(shape_rng), flush=True)

# ---- shapes: every point for the bus/rail lines; for trains only the stretch they run here
h, r = table('shapes.txt'); shx = {k: i for i, k in enumerate(h)}
shape_rows, rail_shapes = [], collections.defaultdict(list)
for x in r:
    sid = x[shx['shape_id']]
    if sid in keep_shapes: shape_rows.append(x)
    rg = shape_rng.get(sid)
    if rg:
        d = float(x[shx['shape_dist_traveled']] or 0)
        if rg[0] - 400 <= d <= rg[1] + 400: rail_shapes[sid].append((int(x[shx['shape_pt_sequence']]), float(x[shx['shape_pt_lat']]), float(x[shx['shape_pt_lon']]), d))
shapes_h = h

h, r = table('calendar_dates.txt'); cix = {k: i for i, k in enumerate(h)}
dates = collections.defaultdict(list)
for x in r:
    if x[cix['service_id']] in services and x[cix['exception_type']] == '1': dates[x[cix['service_id']]].append(x[cix['date']])

def out_csv(zo, name, head, items):
    b = io.StringIO(); w = csv.writer(b, lineterminator='\n'); w.writerow(head); w.writerows(items); zo.writestr(name, b.getvalue())
with zipfile.ZipFile(OUT_ZIP + '.part', 'w', zipfile.ZIP_DEFLATED) as zo:
    zo.writestr('agency.txt', z.read('agency.txt'))
    zo.writestr('feed_info.txt', z.read('feed_info.txt'))
    zo.writestr('licenses.txt', z.read('licenses.txt'))
    out_csv(zo, 'routes.txt', routes_h, [ROUTES[k] for k in sorted(keep_routes)])
    out_csv(zo, 'trips.txt', trips_h, keep_trips)
    out_csv(zo, 'shapes.txt', shapes_h, shape_rows)
os.replace(OUT_ZIP + '.part', OUT_ZIP)

used_stops = {s[0] for t in rail_trips for s in t[7]}
rix = {k: i for i, k in enumerate(routes_h)}
doc = dict(
    feed=z.read('feed_info.txt').decode('utf-8-sig').strip().splitlines()[-1],
    stops={k: STOP[k] for k in used_stops},
    routes={k: [ROUTES[k][rix['agency_id']], ROUTES[k][rix['route_short_name']], ROUTES[k][rix['route_long_name']], ROUTES[k][rix['route_type']], ROUTES[k][rix['route_color']]] for k in {t[1] for t in rail_trips}},
    services={k: sorted(v) for k, v in dates.items()},
    shapes={k: [[round(p[1], 6), round(p[2], 6), round(p[3])] for p in sorted(v)] for k, v in rail_shapes.items()},
    trips=rail_trips)
os.makedirs(os.path.dirname(OUT_RAIL) or '.', exist_ok=True)
with gzip.open(OUT_RAIL + '.part', 'wt', encoding='utf8') as f: json.dump(doc, f, separators=(',', ':'), ensure_ascii=False)
os.replace(OUT_RAIL + '.part', OUT_RAIL)
print(f'cut: {len(keep_routes)} routes, {len(keep_trips)} trips, {len(keep_shapes)} shapes -> {OUT_ZIP} ({os.path.getsize(OUT_ZIP) >> 10} kB); '
      f'trains: {len(rail_trips)} trips, {len(used_stops)} stops, {len(rail_shapes)} shapes -> {OUT_RAIL} ({os.path.getsize(OUT_RAIL) >> 10} kB)', flush=True)
