"""Measured buildings in place of estimated ones: rewrite <G>/overture/building.parquet, which tools/bake/bake.py reads,
from the 3D BAG (LoD1.3 parts, each with its own measured roof height) and keep Overture's buildings only where the
3D BAG has none. The original Overture clip is kept beside it as building.overture.parquet.

Heights are the 3D BAG's roof height above its ground height: the ridge (b3_h_max) for slanted roofs, so the bake's
gables top out at the ridge, and the 70th percentile of the roof (b3_h_70p) for flat ones, as the 3D BAG advises.
A part without a measured roof keeps no height, and the bake falls back to OpenStreetMap's or to an estimate.
"subtype" comes from what the BAG says the building's units are for (most floor area wins), which the bake's styles read.

  python bag_buildings.py <G>"""
import sys, os, json, gzip, glob, collections, tempfile, shutil
import numpy as np, shapely, duckdb
from shapely.geometry import shape
G = sys.argv[1]; P = f'{G}/overture/building.parquet'; ORIG = f'{G}/overture/building.overture.parquet'
if not os.path.exists(ORIG): shutil.copyfile(P, ORIG)

# what the units in a building are for -> the Overture subtype the bake's styles know
USE = {'woonfunctie': 'residential', 'industriefunctie': 'industrial', 'onderwijsfunctie': 'education', 'gezondheidszorgfunctie': 'medical',
       'celfunctie': 'civic', 'bijeenkomstfunctie': 'entertainment', 'kantoorfunctie': 'commercial', 'winkelfunctie': 'commercial',
       'logiesfunctie': 'commercial', 'sportfunctie': 'entertainment', 'overige gebruiksfunctie': 'outbuilding'}
area = collections.defaultdict(collections.Counter)
for f in glob.glob(f'{G}/bag/vbo/*.json.gz'):
    for r in json.load(gzip.open(f)):
        for u in str(r.get('gebruiksdoel') or '').split(','):
            u = u.strip()
            if u: area[r.get('pandidentificatie')][u] += (r.get('oppervlakte') or 1) / max(1, len(str(r.get('gebruiksdoel')).split(',')))
SUB = {k: USE.get(v.most_common(1)[0][0]) for k, v in area.items()}
print('BAG units in', len(area), 'buildings', flush=True)

seen, rows, geoms = set(), [], []
for f in sorted(glob.glob(f'{G}/bag/3dbag/*.json.gz')):
    for p, g in json.load(gzip.open(f)):
        k = (p['identificatie'], p.get('b3_pand_deel_id'), p.get('fid'))
        if k in seen: continue
        seen.add(k)
        if str(p.get('status') or '').startswith(('Pand gesloopt', 'Niet gerealiseerd', 'Pand ten onrechte')): continue
        try: geom = shape(g); geom = geom if geom.is_valid else shapely.make_valid(geom)
        except Exception: continue
        if geom.is_empty or geom.geom_type not in ('Polygon', 'MultiPolygon'): continue
        top = p.get('b3_h_max') if p.get('b3_dak_type') == 'slanted' else (p.get('b3_h_70p') or p.get('b3_h_max'))
        gr = p.get('b3_h_maaiveld'); hgt = round(top - gr, 2) if top is not None and gr is not None and top - gr > 1.5 else None
        bid = p['identificatie'].rsplit('.', 1)[-1]
        rows.append(dict(id=f"bag:{bid}:{p.get('b3_pand_deel_id') or 0}", height=hgt, num_floors=p.get('b3_bouwlagen'), min_height=None,
                         roof_shape='gabled' if p.get('b3_dak_type') == 'slanted' else 'flat', roof_height=None, wkb=shapely.to_wkb(geom, hex=True),
                         name=None, subtype=SUB.get(bid), **{'class': None}, has_parts=False, ds='3D BAG'))
        geoms.append(geom)
print('3D BAG parts', len(rows), 'with a measured height', sum(r['height'] is not None for r in rows), flush=True)

# Overture's buildings where the 3D BAG has nothing (a building too new for it, or across a border)
tree = shapely.STRtree(geoms); c = duckdb.connect()
ov = c.execute(f"select id,height,num_floors,min_height,roof_shape,roof_height,wkb,name,subtype,class,has_parts,ds from '{ORIG}'").fetchall()
og = shapely.from_wkb([bytes(r[6]) for r in ov]); pts = shapely.point_on_surface(og)
hit = np.zeros(len(ov), bool); hit[tree.query(pts, predicate='within')[0]] = True
# a footprint that mostly overlaps a 3D BAG one is the same building drawn again (machine-traced ones are often offset)
gs = np.asarray(geoms, dtype=object); oa, ga = tree.query(og, predicate='intersects'); oa, ga = oa[~hit[oa]], ga[~hit[oa]]
if len(oa):
    share = shapely.area(shapely.intersection(og[oa], gs[ga])) / np.maximum(shapely.area(og[oa]), 1e-12)
    cover = np.zeros(len(ov)); np.add.at(cover, oa, share); hit |= cover > 0.3
keep = 0
for r, h in zip(ov, hit):
    if h: continue
    if 'Microsoft' in (r[11] or ''): continue      # traced from aerial photographs by a model: here they are terraces, parasols and lorries; the BAG has every real building
    keep += 1; rows.append(dict(id=r[0], height=r[1], num_floors=r[2], min_height=r[3], roof_shape=r[4], roof_height=r[5], wkb=bytes(r[6]).hex(), name=r[7], subtype=r[8], **{'class': r[9]}, has_parts=r[10], ds=r[11]))
print('Overture buildings kept where the 3D BAG has none:', keep, 'of', len(ov), flush=True)

tmp = tempfile.NamedTemporaryFile('w', suffix='.ndjson', delete=False, dir=f'{G}/overture')
for r in rows: tmp.write(json.dumps(r) + '\n')
tmp.close()
c.execute(f"""copy (select id, height::double height, num_floors::integer num_floors, min_height::double min_height, roof_shape, roof_height::double roof_height,
  from_hex(wkb) wkb, name, subtype, "class", has_parts::boolean has_parts, ds
  from read_json('{tmp.name}', format='newline_delimited', columns={{id:'VARCHAR',height:'DOUBLE',num_floors:'INTEGER',min_height:'DOUBLE',roof_shape:'VARCHAR',roof_height:'DOUBLE',wkb:'VARCHAR',name:'VARCHAR',subtype:'VARCHAR',"class":'VARCHAR',has_parts:'BOOLEAN',ds:'VARCHAR'}}))
  to '{P}.part' (format parquet)""")
os.replace(P + '.part', P); os.remove(tmp.name)
print('building.parquet:', c.execute(f"select count(*), count(height) from '{P}'").fetchone(), flush=True)
