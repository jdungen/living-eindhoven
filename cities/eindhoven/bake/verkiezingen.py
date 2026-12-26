"""The council election of 18 March 2026 per polling station, for the data layer.

Votes: the Kiesraad's count files (EML 510b, "Telling", CC0), one per municipality in the national zip.
Places: Waar is mijn stemlokaal (Open State Foundation and the municipalities, CC0), matched by municipality and station number.
Every municipality of buurten.json is taken. Stations in one building become one place. The sum of the stations is checked
against the municipality's own total in the same file. Stations without a place (a mobile one, or one missing in the list)
are counted in 'unplaced', so the panel can say what is not on the map.

A municipality without a place in the frame is left out.

Writes stemmen.json beside buurten.json:
  {source, date, parties: [name], towns: [{name, total, unplaced, votes: [[party, n]]}],
   places: [{t: town, n: name, x, y, s: [station numbers], v: [[party, votes]]}]}      x east, y north, metres from the centre

Needs only the standard library.   python verkiezingen.py [folder of buurten.json] [cache folder]"""
import os, sys, io, re, json, math, zipfile, urllib.request, unicodedata
import xml.etree.ElementTree as ET
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
ZIP = 'https://data.overheid.nl/sites/default/files/dataset/09cf04e7-11ac-4b53-a2cc-baccf95e82fd/resources/GR2026_2026_07_03T10.45.zip'
PLACES = 'https://data.waarismijnstemlokaal.nl/api/3/action/datastore_search?resource_id=ff973715-2f66-4421-a860-10cc0b8d6295&limit=100000'
SOURCE = 'Uitslag: Kiesraad, gemeenteraadsverkiezingen 18 maart 2026 (CC0). Stembureaus: Waar is mijn stemlokaal, Open State Foundation (CC0)'
tag = lambda e: e.tag.rsplit('}', 1)[-1]
kids = lambda e, name: [c for c in e if tag(c) == name]
key = lambda s: re.sub(r'[^a-z0-9]', '', unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode().lower())


def fetch(url, path):
    if not os.path.exists(path):
        with urllib.request.urlopen(urllib.request.Request(url, headers={'user-agent': 'open-data-client/1.0'}), timeout=600) as r, open(path + '.part', 'wb') as f:
            while b := r.read(1 << 20): f.write(b)
        os.replace(path + '.part', path)
    return path


def counts(z, towns):
    """{town: xml bytes} of the count files; the zip may hold a zip per municipality."""
    out = {}
    for n in z.namelist():
        base = os.path.basename(n)
        if n.lower().endswith('.zip'): out.update(counts(zipfile.ZipFile(io.BytesIO(z.read(n))), towns))
        elif re.match(r'(?i)telling.*\.xml$', base):
            k = key(re.sub(r'(?i)^telling_?(gr\d{4})?_?|(\.eml)?\.xml$', '', base))
            for t in towns:
                if key(t) == k: out[t] = z.read(n)
    return out


def votes(e):
    """[(party, votes)] of a TotalVotes or ReportingUnitVotes: the selections that name a list, not those of its candidates."""
    out = []
    for s in kids(e, 'Selection'):
        a = kids(s, 'AffiliationIdentifier')
        if not a: continue
        name = next((c.text for c in a[0] if tag(c) == 'RegisteredName' and c.text and c.text.strip()), None) or f'Lijst {a[0].get("Id")}'
        out.append((name.strip(), int(kids(s, 'ValidVotes')[0].text)))
    return out


def stations(xml):
    """The stations [(number, name, votes)] and the municipality's own total."""
    root = ET.fromstring(xml); units, total = [], None
    for e in root.iter():
        if tag(e) == 'TotalVotes': total = votes(e)
        elif tag(e) == 'ReportingUnitVotes':
            i = kids(e, 'ReportingUnitIdentifier')[0]; m = re.search(r'SB(\d+)', i.get('Id') or '')
            units.append((int(m.group(1)) if m else None, (i.text or '').strip(), votes(e)))
    return units, total


def tidy(name, town):
    """One spelling for a party across municipalities; a list without a name is told apart by its municipality."""
    m = re.fullmatch(r'Lijst (\d+)', name)
    return f'Blanco lijst {m[1]} ({town})' if m else re.sub(r'\s*/\s*', ' / ', name).replace('GROENLINKS', 'GroenLinks')


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '..', 'static', 'stats')
    cache = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, '..', '..', '..', '.geo', 'verkiezingen'); os.makedirs(cache, exist_ok=True)
    d = json.load(open(os.path.join(out, 'buurten.json'), encoding='utf8')); city = json.load(open(os.path.join(HERE, '..', 'city.json'), encoding='utf8'))
    towns = sorted({z[2] for z in d['zones']}); c = city['center']; p = math.radians(c['lat'])
    m_lat = 111132.954 - 559.822 * math.cos(2 * p) + 1.175 * math.cos(4 * p); m_lon = 111412.84 * math.cos(p) - 93.5 * math.cos(3 * p) + 0.118 * math.cos(5 * p)
    files = counts(zipfile.ZipFile(fetch(ZIP, os.path.join(cache, 'gr2026.zip'))), towns)
    recs = json.load(open(fetch(PLACES, os.path.join(cache, 'stemlokalen.json')), encoding='utf8'))['result']['records']
    where = {(key(r['Gemeente']), int(r['Nummer stembureau'])): r for r in recs if r.get('Nummer stembureau') and r.get('Latitude')}
    parties, tl, places = [], [], []
    pid = lambda n: parties.index(n) if n in parties else (parties.append(n) or len(parties) - 1)
    for t in towns:
        if t not in files: print('no count file for', t); continue
        units, total = stations(files[t]); units = [(a, b, [(tidy(p, t), n) for p, n in v]) for a, b, v in units]; total = [(tidy(p, t), n) for p, n in total]; ti = len(tl); lost = 0; lostv = 0; by = {}; s = defaultdict(int)
        for num, name, v in units:
            for a, n in v: s[a] += n
            r = where.get((key(t), num))
            x, y = ((float(r['Longitude']) - c['lon']) * m_lon, (float(r['Latitude']) - c['lat']) * m_lat) if r else (None, None)
            if r is None: lost += 1; lostv += sum(n for _, n in v); print('  no place:', t, num, name); continue
            if not (d['box'][0] <= x <= d['box'][2] and d['box'][1] <= y <= d['box'][3]): continue   # outside the map's frame
            q = by.setdefault((round(x / 25), round(y / 25)), {'t': ti, 'n': r['Naam stembureau'].strip(), 'x': round(x), 'y': round(y), 's': [], 'v': defaultdict(int)})
            q['s'].append(num)
            for a, n in v: q['v'][a] += n
        if dict(s) != dict(total): raise SystemExit(f'{t}: the stations do not add up to the total')
        if not by: print('nothing on the map:', t); continue
        for q in by.values(): q['v'] = sorted(([pid(a), n] for a, n in q['v'].items() if n), key=lambda b: -b[1]); places.append(q)
        tl.append({'name': t, 'total': sum(n for _, n in total), 'unplaced': [lost, lostv], 'votes': sorted(([pid(a), n] for a, n in total), key=lambda b: -b[1])})
        print(t, len(units), 'stations,', len(by), 'places on the map,', tl[-1]['total'], 'votes; largest', max(total, key=lambda b: b[1]))
    json.dump({'source': SOURCE, 'date': '2026-03-18', 'parties': parties, 'towns': tl, 'places': places}, open(os.path.join(out, 'stemmen.json'), 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))


if __name__ == '__main__': main()
