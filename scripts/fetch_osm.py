"""OpenStreetMap から、名前のある場所を取り出す。使い方: python fetch_osm.py <保存先>
<地方>.jsonl は営業時間や決済方法が登録された場所、<地方>.names.tsv は名前で探すための一覧(種類、緯度、経度、名前、別名、読み、電話、サイト、Wikidataの番号)
OpenStreetMap フランスが配る地方ごとのファイルを順に読み、読み終えたものは消す"""
import json,os,sys,urllib.request
from concurrent.futures import ThreadPoolExecutor
import osmium
from osmium.filter import KeyFilter
W=sys.argv[1]; os.makedirs(W,exist_ok=True); URL='https://download.openstreetmap.fr/extracts/asia/japan/{}-latest.osm.pbf'
AREA='shikoku hokkaido chugoku tohoku kyushu kansai chubu kanto'.split()
KEEP=('name','name:ja','opening_hours','opening_hours:kitchen','phone','contact:phone','website','contact:website','amenity','tourism','shop','historic','leisure','building','cuisine','fee','charge','smoking','outdoor_seating','takeaway','reservation','check_date','check_date:opening_hours','brand','branch')
PLACE=('amenity','tourism','shop','historic','leisure','man_made','building','office','craft')
# 名前で探せるようにする種類。先に当てはまったものを採る
FIND=('amenity','tourism','shop','healthcare','office','leisure','historic','craft','aeroway','railway','highway','natural','waterway','man_made','sport','landuse','building')
ROADS={'bus_stop','services','rest_area','motorway_junction'}; RAIL={'station','halt','tram_stop'}
SKIP={'parking_space','bench','vending_machine','waste_basket','recycling','grit_bin','hunting_stand','clock','bicycle_parking','post_box','telephone','drinking_water','smoking_area'}
def kind(t):
    for k in FIND:
        v=t.get(k)
        if not v or v in('no','disused','vacant') or v in SKIP: continue
        if k=='highway' and v not in ROADS or k=='railway' and v not in RAIL or k=='waterway' and v not in('waterfall','dam') or k=='landuse' and v not in('industrial','commercial','retail','cemetery','military','education'): continue
        return f'{k}={v}'
one=lambda s: ' '.join((s or '').split())
def get(a):
    f=f'{W}/{a}.pbf'
    if not os.path.exists(f):
        q=urllib.request.Request(URL.format(a),headers={'User-Agent':'data-build/1.0'})
        with urllib.request.urlopen(q,timeout=120) as r, open(f+'.part','wb') as o:
            while b:=r.read(1<<20): o.write(b)
        os.rename(f+'.part',f)
    return f
def read(a):
    out=f'{W}/{a}.jsonl'
    if os.path.exists(out): return
    f=get(a); n=0; m=0
    with open(out+'.part','w',encoding='utf8') as o, open(f'{W}/{a}.names.tsv','w',encoding='utf8') as names:
        for x in osmium.FileProcessor(f).with_areas(KeyFilter(*FIND)).with_filter(KeyFilter(*FIND)):
            if x.is_relation() or x.is_area() and x.from_way(): continue
            t=dict(x.tags)
            if not (t.get('name') or t.get('name:ja')): continue
            if x.is_area(): p=[(m_.lat,m_.lon) for r in x.outer_rings() for m_ in r]
            elif x.is_way(): p=[(m_.location.lat,m_.location.lon) for m_ in x.nodes if m_.location.valid()]
            else: p=[(x.location.lat,x.location.lon)]
            if not p: continue
            la=(min(v[0] for v in p)+max(v[0] for v in p))/2; lo=(min(v[1] for v in p)+max(v[1] for v in p))/2
            if k:=kind(t):
                m+=1; b=t.get('branch') or ''; name=one(t.get('name:ja') or t['name']); name=f'{name} {one(b)}' if b and b not in name else name
                names.write('\t'.join([k,f'{la:.5f}',f'{lo:.5f}',name,one(';'.join(filter(None,(t.get('alt_name'),t.get('loc_name'),t.get('official_name'),t.get('short_name'),t.get('old_name'))))),one(t.get('name:ja-Hira') or t.get('name:ja_kana') or t.get('name:ja_hira')),one(t.get('phone') or t.get('contact:phone')),one(t.get('website') or t.get('contact:website')),one(t.get('wikidata')).split(';')[0]])+'\n')
            if not any(k in t for k in PLACE): continue
            pay={k[8:]:v for k,v in t.items() if k.startswith('payment:')}
            if not (t.get('opening_hours') or pay or t.get('fee') or t.get('smoking')) or not (t.get('name') or t.get('name:ja')): continue
            r={k:t[k] for k in KEEP if k in t}; r['y']=round(la,5); r['x']=round(lo,5); r['ts']=x.timestamp.strftime('%Y-%m')
            if pay: r['pay']=pay
            o.write(json.dumps(r,ensure_ascii=False)+'\n'); n+=1
    os.rename(out+'.part',out); os.remove(f); print(a,n,m,flush=True)
from multiprocessing import Process
if __name__=='__main__':
    with ThreadPoolExecutor(3) as ex: files=[ex.submit(get,a) for a in AREA if not os.path.exists(f'{W}/{a}.jsonl')]
    for i in range(0,len(AREA),2):
        ps=[Process(target=read,args=(a,)) for a in AREA[i:i+2]]; [p.start() for p in ps]; [p.join() for p in ps]
        if any(p.exitcode for p in ps): raise SystemExit('読み取りに失敗しました')
