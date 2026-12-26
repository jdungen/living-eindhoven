"""Noise and heat for the data layer: two national maps of the RIVM (public domain), cut to the frame of buurten.json.

  geluid   Geluid in Nederland (Lden): the yearly mean noise of roads, rail, aircraft, industry and wind turbines together
  hitte    Stedelijk hitte-eiland effect: how much warmer the air is than in the countryside around, as a yearly mean

Both are 10 m rasters in RD New; each cell of the 20 m grid takes the value at its centre. Writes, beside buurten.json:
  velden.json          {fields: [{id, label, unit, digits, min, step, lo, hi, stops, src, note}]}
  veld-<id>.png        grey, 0 is no value, else value = min + (grey - 1) * step

Needs numpy.   python velden.py [folder of buurten.json] [cache folder]"""
import os, sys, re, json, time, zlib, struct, urllib.request
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
WCS = 'https://data.rivm.nl/geo/{ws}/wcs?service=WCS&version=2.0.1&request=GetCoverage&coverageId={ws}__{layer}&subset=X({x0},{x1})&subset=Y({y0},{y1})&format=text/plain'
STEP = 4000   # metres asked for at a time
FIELDS = [
    dict(id='geluid', label='Geluid: gemiddeld over het jaar', unit='dB', digits=0, min=20, step=1, lo=45, hi=75, ws='alo',
         layer='rivm_Geluid_lden_allebronnen_actueel', stops=['#2f6f8f', '#58a89a', '#cfd98a', '#f3c65b', '#ea8a45', '#cf4a3c', '#8e2347'],
         src='RIVM, Geluid in Nederland (Lden, alle bronnen; publiek domein)',
         note='Berekend, niet gemeten: het jaargemiddelde van wegen, spoor, vliegverkeer, industrie en windturbines samen. Avond en nacht tellen zwaarder mee. Geschikt als indicatie, niet voor een afzonderlijk huis.'),
    dict(id='hitte', label='Hitte: warmer dan het buitengebied', unit='°C', digits=1, min=0, step=0.02, lo=0, hi=2.5, ws='ank',
         layer='Stedelijk_hitte_eiland_effect_01062022_v2', stops=['#33506e', '#6f8fa0', '#e6d9a8', '#f2b45f', '#e2703f', '#b5303a'],
         src='RIVM, Stedelijk hitte-eiland effect (versie 2022; publiek domein)',
         note='Berekend gemiddeld verschil in luchttemperatuur met het landelijk gebied eromheen. Het verschil is het grootst in de nacht.'),
]


def wgs_to_rd(lon, lat):
    """WGS84 to RD New (Schreutelaar's series, about 1 m)."""
    dp, dl = 0.36 * (lat - 52.15517440), 0.36 * (lon - 5.38720621)
    R = [(0, 1, 190094.945), (1, 1, -11832.228), (2, 1, -114.221), (0, 3, -32.391), (1, 0, -0.705), (3, 1, -2.340),
         (1, 3, -0.608), (0, 2, -0.008), (2, 3, 0.148)]
    S = [(1, 0, 309056.544), (0, 2, 3638.893), (2, 0, 73.077), (1, 2, -157.984), (3, 0, 59.788), (0, 1, 0.433),
         (2, 2, -6.439), (1, 1, -0.032), (0, 4, 0.092), (1, 4, -0.054)]
    return 155000 + sum(r * dp ** p * dl ** q for p, q, r in R), 463000 + sum(s * dp ** p * dl ** q for p, q, s in S)


def cells(d, center):
    """RD coordinates of the centre of every cell, as two h x w arrays (row 0 is the north edge)."""
    p = np.radians(center['lat'])
    m_lat = 111132.954 - 559.822 * np.cos(2 * p) + 1.175 * np.cos(4 * p)
    m_lon = 111412.84 * np.cos(p) - 93.5 * np.cos(3 * p) + 0.118 * np.cos(5 * p)
    x = d['box'][0] + (np.arange(d['w']) + 0.5) * d['cell']; n = d['box'][3] - (np.arange(d['h']) + 0.5) * d['cell']
    X, N = np.meshgrid(x, n); return wgs_to_rd(X / m_lon + center['lon'], N / m_lat + center['lat'])


def parse(text):
    """GeoServer's text/plain coverage: a header with the affine transform, then rows of values from the north."""
    el = {k: float(v) for k, v in re.findall(r'"elt_(\d_\d)", (-?[\d.]+)', text)}
    c0, _, r0, _ = (int(v) for v in re.search(r'GridEnvelope2D\[(-?\d+)\.\.(-?\d+), (-?\d+)\.\.(-?\d+)\]', text).groups())
    rows = [r.split() for r in text[text.index('Band 0:') + 7:].strip().splitlines()]
    # the transform gives the centre of a cell; the corner is half a cell to the north-west
    return np.array(rows, dtype=np.float32), el['0_2'] + el['0_0'] * (c0 - 0.5), el['1_2'] + el['1_1'] * (r0 - 0.5), el['0_0']


def get(url, cache):
    f = os.path.join(cache, re.sub(r'\W+', '_', url.split('coverageId=')[1]) + '.txt')
    if not os.path.exists(f):
        for t in range(5):
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers={'user-agent': 'open-data-client/1.0'}), timeout=180) as r: s = r.read()
                if b'Band 0:' not in s: raise RuntimeError(s[:300])
                open(f, 'wb').write(s); time.sleep(0.3); break
            except Exception:
                if t == 4: raise
                time.sleep(3 + 4 * t)
    return open(f, encoding='utf8').read()


def sample(fld, X, Y, cache):
    out = np.full(X.shape, np.nan, np.float32)
    for y0 in range(int(Y.min() // STEP) * STEP, int(Y.max()) + 1, STEP):
        for x0 in range(int(X.min() // STEP) * STEP, int(X.max()) + 1, STEP):
            m = (X >= x0) & (X < x0 + STEP) & (Y >= y0) & (Y < y0 + STEP)
            if not m.any(): continue
            a, west, north, size = parse(get(WCS.format(x0=x0, x1=x0 + STEP, y0=y0, y1=y0 + STEP, **fld), cache))
            c = np.clip(((X[m] - west) / size).astype(int), 0, a.shape[1] - 1); r = np.clip(((north - Y[m]) / size).astype(int), 0, a.shape[0] - 1)
            out[m] = a[r, c]
    out[(out < -100) | (out > 1000)] = np.nan   # the maps' no-value marks
    return out


def encode(v, fld):
    ok = np.isfinite(v); q = np.zeros(v.shape, np.uint8)
    q[ok] = np.clip(np.round((v[ok] - fld['min']) / fld['step']) + 1, 1, 255); return q


def png(path, a):
    def chunk(k, b): return struct.pack('>I', len(b)) + k + b + struct.pack('>I', zlib.crc32(k + b))
    h, w = a.shape; raw = np.zeros((h, w + 1), np.uint8); raw[:, 1:] = a
    raw[1:, 0] = 2; raw[1:, 1:] = a[1:] - a[:-1]   # filter "up": neighbouring rows are alike
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 0, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw.tobytes(), 9)) + chunk(b'IEND', b''))


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '..', 'static', 'stats')
    cache = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, '..', '..', '..', '.geo', 'rivm-velden'); os.makedirs(cache, exist_ok=True)
    d = json.load(open(os.path.join(out, 'buurten.json'), encoding='utf8')); city = json.load(open(os.path.join(HERE, '..', 'city.json'), encoding='utf8'))
    X, Y = cells(d, city['center']); fields = []
    for f in FIELDS:
        v = sample(f, X, Y, cache); ok = np.isfinite(v); png(os.path.join(out, f'veld-{f["id"]}.png'), encode(v, f))
        fields.append({k: x for k, x in f.items() if k not in ('ws', 'layer')})
        print(f['id'], f'{ok.mean():.1%} with a value;', 'min/median/p95/max', *(round(float(q), 2) for q in np.nanpercentile(v, [0, 50, 95, 100])))
    json.dump({'fields': fields}, open(os.path.join(out, 'velden.json'), 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))


if __name__ == '__main__': main()
