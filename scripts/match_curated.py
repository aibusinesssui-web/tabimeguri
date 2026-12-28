"""厳選スポットの座標を Overture Maps の公開データと照合する。
使い方: python match_curated.py <parquetフォルダ> <出力json>"""
import sys,json,math,struct,unicodedata,re
import numpy as np, pyarrow.parquet as pq
D,OUT=sys.argv[1:3]
def norm(s):
    s=unicodedata.normalize('NFKC',s or '')
    return re.sub(r'[\s・·,、。「」『』()\[\]【】]','',s).replace('ヶ','ケ').replace('之','の')
def km(a,b,c,d):
    x=math.radians(d-b)*math.cos(math.radians((a+c)/2)); return 6371*math.hypot(x,math.radians(c-a))
rows=[]
for l in open(__file__.replace('match_curated.py','curated.txt'),encoding='utf8'):
    if l.startswith('#') or not l.strip(): continue
    n,cat,pref,la,lo,pop,stay,desc,al=l.rstrip('\n').split('|')
    rows.append(dict(name=n,cat=cat,pref=pref,lat=float(la),lon=float(lo),pop=int(pop),stay=int(stay),desc=desc,aliases=[a for a in al.split(',') if a]))
good={'temple':{'buddhist_place_of_worship','religious_landmark','place_of_worship'},'shrine':{'religious_landmark','place_of_worship','shinto_place_of_worship'},'castle':{'castle','historic_site','monument','park'},'museum':{'museum','art_gallery','zoo','aquarium'},'historic':{'historic_site','monument','museum','religious_landmark'},'scenic':{'park','waterfall','nature_reserve','beach','national_park'},'garden':{'garden','park'},'onsen':{'hot_springs','wellness_service'}}
bad={'parking','hotel','lodging','inn','restaurant','cafe','bar','casual_eatery','coffee_shop','specialty_store','pharmacy_and_drug_store','books_music_and_video_store','flowers_and_gifts_store','food_and_drink','shopping','train_station','osm:bridge','osm:river','travel_service','public_transit_facility_or_service','bus_stop','gas_station','real_estate_service'}
grid={}
def add(name,lat,lon,kind,conf,web=None,addr=None):
    grid.setdefault((int(lat*20),int(lon*20)),[]).append((norm(name),name,lat,lon,kind,conf,web,addr))
cells={(int(r['lat']*20)+i,int(r['lon']*20)+j) for r in rows for i in(-1,0,1) for j in(-1,0,1)}
def near(lat,lon): return (int(lat*20),int(lon*20)) in cells
t=pq.read_table(D+'/places.parquet',columns=['names','geometry','confidence','basic_category','websites','addresses'])
xy=np.frombuffer(b''.join(g[5:21] for g in t['geometry'].to_pylist()),'<f8').reshape(-1,2)
xs,ys=xy[:,0].tolist(),xy[:,1].tolist()
idx=[i for i,(x,y) in enumerate(zip(xs,ys)) if near(y,x)]
for r in t.take(idx).to_pylist():
    if not r['names'] or not r['names']['primary']: continue
    ja=dict(r['names'].get('common') or []).get('ja')
    lon,lat=struct.unpack('<dd',r['geometry'][5:21])
    a=(r['addresses'] or [{}])[0]
    if a.get('country') not in ('JP',None): continue
    add(ja or r['names']['primary'],lat,lon,r['basic_category'],r['confidence'],(r['websites'] or [None])[0],((a.get('locality') or '')+(a.get('freeform') or '')) or None)
for f in ['land_use','land','water','infrastructure']:
    t=pq.read_table(D+f'/{f}.parquet',columns=['names','bbox','class','wikidata'])
    for r in t.to_pylist():
        b=r['bbox'];lat=(b['ymin']+b['ymax'])/2;lon=(b['xmin']+b['xmax'])/2
        if near(lat,lon) and r['names'] and r['names']['primary'] and r['class'] not in('bus_stop','parking','railway_station','stop_position','traffic_signals','information','school','residential'):
            add(r['names']['primary'],lat,lon,'osm:'+str(r['class']),0.95+(0.05 if r['wikidata'] else 0))
import pickle;pickle.dump(grid,open(D+'/grid.pkl','wb'))
out=[];miss=[]
for r in rows:
    base=re.sub(r'\(.*\)','',r['name']); keys=[norm(base)]+[norm(a) for a in r['aliases']]
    best=None
    for i in(-1,0,1):
        for j in(-1,0,1):
            for (nn,raw,la,lo,k,c,w,ad) in grid.get((int(r['lat']*20)+i,int(r['lon']*20)+j),[]):
                d=km(r['lat'],r['lon'],la,lo)
                if d>4 or k in bad: continue
                s=0
                for q,key in enumerate(keys):
                    if nn==key: s=max(s,3-.15*q)
                    elif len(key)>2 and key in nn: s=max(s,1.6-.1*q-min(.8,.1*(len(nn)-len(key))))
                if not s: continue
                s+= .8*(k in good[r['cat']])+ .7*str(k).startswith('osm:')+c-d*(.7 if r['cat']=='scenic' else 2.2)
                if best is None or s>best[0]: best=(s,raw,la,lo,k,round(c,2),w,ad,round(d,2))
    if best and best[0]>1.2:
        out.append({**r,'m':dict(name=best[1],lat=best[2],lon=best[3],kind=best[4],conf=best[5],web=best[6],addr=best[7],d=best[8],s=round(best[0],2))})
    else: miss.append((r['name'],best and best[:6]))
json.dump(out,open(OUT,'w'),ensure_ascii=False)
print(len(rows),len(out)); print('MISS'); [print(' ',m) for m in miss]
print('FAR/WEAK'); [print(f"  {o['name']} -> {o['m']['name']} {o['m']['kind']} d={o['m']['d']} s={o['m']['s']}") for o in out if o['m']['d']>.5 or o['m']['s']<2.8]
