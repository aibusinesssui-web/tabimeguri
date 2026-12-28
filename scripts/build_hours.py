"""OpenStreetMap の営業時間と決済方法を、店と宿のデータ(public/data/shops)と見どころ(public/data/hours.json)に重ねる。
使い方: python build_hours.py <fetch_osm.py の保存先>   build_shops.py と clean_names.py のあとに動かす。何度動かしても同じ結果になる"""
import sys,os,re,json,glob,math,unicodedata
from collections import defaultdict,Counter
W=sys.argv[1]; HERE=os.path.dirname(os.path.abspath(__file__))+'/../public/data'
norm=lambda s: re.sub(r"[\s・·,、。「」『』()\[\]【】〈〉《》\-‐～~'’.&＆!！]",'',unicodedata.normalize('NFKC',s).lower()).replace('ヶ','ケ')
def tel(v):
    d=re.sub(r'\D','',unicodedata.normalize('NFKC',(v or '').split(';')[0])); d='0'+d[2:].lstrip('0') if d.startswith('81') else d
    return d if re.fullmatch(r'0\d{9,10}',d) else None
KM=lambda a,b,c,d: 111.2*math.hypot(a-c,(b-d)*math.cos(math.radians(a)))
GENERIC=set('海鮮寿司 居酒屋 ラーメン らーめん 中華そば 食堂 レストラン カフェ 焼肉 焼鳥 とんかつ 喫茶店 珈琲店 お好み焼き 中華料理 cafe restaurant ramen dining sushi'.split())
gram=lambda n: {n[i:i+2] for i in range(max(1,len(n)-1))}
def alike(a,b):
    if not a or not b: return 0
    if a==b: return 1
    s,l=sorted((a,b),key=len)
    if len(s)>=(4 if s.isascii() else 3) and s in l and s not in GENERIC and not l.startswith('第二'): return .9
    if len(s)==2 and l.startswith(s) and len(l)<=6: return .8
    p,q=gram(a),gram(b); r=2*len(p&q)/(len(p)+len(q)); return r if r>=(.86 if l.endswith('店') else .7) else 0

# 画面側(src/lib/hours.ts)と同じ書き方だけを受け付ける
MO='(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)'; D='(?:Su|Mo|Tu|We|Th|Fr|Sa)'; MD=MO+r'(?: \d{1,2})?'; R=rf'{MD}(?:-(?:{MD}|\d{{1,2}}))?'
ONE=rf'(?:PH|{D}\[[1-5](?:[,-][1-5])*\]|{D}(?:-{D})?)'; T=r'\d{1,2}:\d{2}(?:-\d{1,2}:\d{2}\+?|\+)'
MON=rf'(?:{R}(?:, ?{R})*):? ?'; DAY=rf'(?:{ONE}(?:, ?{ONE})*):? ?'
RULE=re.compile(rf'(?:(?:{MON})?(?:{DAY})?(?:{T}(?:, ?{T})*|24/7|open)|(?:{MON})(?:{DAY})?(?:off|closed)|(?:{DAY})(?:off|closed)|{MON})')
def hours(s):
    if not s: return None
    s=re.sub(r'\s+',' ',unicodedata.normalize('NFKC',s)).strip().rstrip('; ')
    s=re.sub(r'\s*-\s*(?=\d|[A-Z])','-',s); s=re.sub(r'(?<=[\d\]a-zH]) ?, ?(?=[\dA-Z])',',',s); s=re.sub(r'\bSH,?\s*(?=[A-Z\d])','',s) if 'SH' in s else s
    s=re.sub(r'(?<=\d),(?=(?:Mo|Tu|We|Th|Fr|Sa|Su|PH)\b)','; ',s); s=re.sub(r'\s*;\s*','; ',s); s=re.sub(r'(?<!\d)(\d):',r'0\1:',s)
    s=re.sub(r'\b(?:Off|OFF|Closed|CLOSED)\b','off',s)
    if len(s)>160 or s=='24/7': return s if s=='24/7' else None
    p=[x.strip() for x in re.split(r';| \|\| ',s) if x.strip()]
    if not p or not all(RULE.fullmatch(x) for x in p) or not any(re.search(r'\d:\d\d|open|24/7',x) for x in p): return None
    if any(int(h)>29 or int(m)>59 for h,m in re.findall(r'(\d{1,2}):(\d{2})',s)): return None
    return '; '.join(p)
CARD={'credit_cards','cards','visa','mastercard','jcb','american_express','diners_club','unionpay','debit_cards'}; IC={'icsf','suica','pasmo','icoca','kitaca','toica','manaca','sugoca','nimoca','hayakaken','pitapa','transportation_ic'}
EM={'electronic_purses','nanaco','edy','rakuten_edy','waon','id','quicpay','ep_nanaco','ep_edy','ep_waon','quicpay+','contactless','nfc','apple_pay','google_pay'}; QR={'qr_code','qrcode','d_barai','line_pay','rakuten_pay','au_pay','merpay','alipay','wechat','wechat_pay','famipay','j-coin_pay'}
def pay(p):
    if not p: return None
    f=defaultdict(set)
    for k,v in p.items():
        k=k.lower().replace('ep_','') if k.lower() not in EM else k.lower()
        g='C' if k in CARD else 'I' if k in IC else 'E' if k in EM else 'P' if k=='paypay' else 'Q' if k in QR else 'M' if k in('cash','coins','notes') else None
        if g: f[g].add(1 if v in('yes','only') else 0 if v=='no' else 2)
        if v=='only' and g=='M': f['C'].add(0)
    s=''.join(g if 1 in f[g] else g.lower() if f[g]=={0} else '' for g in 'CIEPQM' if g in f and (g!='M' or 1 in f[g])); return s or None
def when(r):
    for k in('check_date:opening_hours','check_date'):
        if re.match(r'\d{4}-\d\d',r.get(k,'')): return r[k][:7]
    return r['ts']

O=[]; why=Counter()
for f in sorted(glob.glob(W+'/*.jsonl')):
    for l in open(f,encoding='utf8'):
        r=json.loads(l); why['全体']+=1; h=hours(r.get('opening_hours')); p=pay(r.get('pay'))
        if r.get('opening_hours'): why['営業時間']+=1; why['営業時間(読めた)']+=bool(h)
        if r.get('opening_hours') and not h and '-v' in sys.argv: print('読めない',r['opening_hours'][:90])
        if not h and not p: continue
        O.append(dict(n={norm(r[k]) for k in('name','name:ja') if r.get(k)},y=r['y'],x=r['x'],h=h,p=p,t=tel(r.get('phone') or r.get('contact:phone')),d=when(r),a=r.get('amenity',''),s=r))
FOOD={'restaurant','cafe','fast_food','bar','pub','food_court','ice_cream','biergarten','izakaya'}; SWEET={'bakery','confectionery','pastry','tea','coffee','deli','alcohol','wine'}
STAY={'hotel','hostel','guest_house','motel','camp_site','chalet','apartment','alpine_hut','caravan_site'}
def sort(o):
    r=o['s']
    if o['a'] in FOOD or r.get('shop') in SWEET: return 'f'
    if r.get('tourism') in STAY: return 'i'
    return 's' if r.get('tourism') or r.get('historic') or o['a'] in('place_of_worship','public_bath','arts_centre','theatre','library','marketplace') or r.get('leisure') or r.get('man_made') in('tower','observatory') else None
grid=defaultdict(list)
for i,o in enumerate(O):
    o['k']=sort(o); why['種類 '+str(o['k'])]+=1
    if o['k']: grid[(o['k'],int(o['y']*200),int(o['x']*160))].append(i)
def around(k,y,x,near):
    a,b=int(y*200),int(x*160)
    for dy in(-1,0,1):
        for dx in(-1,0,1):
            for i in grid.get((k,a+dy,b+dx),()):
                d=KM(y,x,O[i]['y'],O[i]['x'])
                if d<near: yield i,d
pair=[]; T={}
for f in glob.glob(HERE+'/shops/[fi]-*.json'):
    t=json.load(open(f,encoding='utf8')); T[f]=t; t.pop('h',None); t.pop('p',None); k=os.path.basename(f)[0]; near=.15 if k=='f' else .3
    for j,n in enumerate(t['n']):
        y=(t['o'][0]+t['y'][j])/1e5; x=(t['o'][1]+t['x'][j])/1e5; m=None; ph=t['t'].get(str(j))
        for i,d in around(k,y,x,near):
            m=m or norm(n); o=O[i]; s=max((alike(m,a) for a in o['n']),default=0); s=max(s,.95 if ph and ph==o['t'] else 0)
            if s: pair.append((-s,d,i,f,j))
pair.sort(); shopPair=pair; usedO=set(); usedS=set(); got=Counter()
for s,d,i,f,j in pair:
    if i in usedO or (f,j) in usedS: continue
    usedO.add(i); usedS.add((f,j)); o=O[i]; t=T[f]; k=os.path.basename(f)[0]
    if o['h']: t.setdefault('h',{})[str(j)]=[o['h'],o['d']]; got[k+' 営業時間']+=1
    if o['p']: t.setdefault('p',{})[str(j)]=o['p'] if o['h'] else [o['p'],o['d']]; got[k+' 決済']+=1
# 見どころは、画面と同じ印(src/lib/data.ts の id)で引けるように別のファイルにする
S=json.load(open(HERE+'/spots.json',encoding='utf8')); C=json.load(open(HERE+'/curated.json',encoding='utf8'))['spots']; spots=[(c['id'],[c['name'],*c.get('alias',[])],c['lat'],c['lon'],.4) for c in C]
spots+=[(f"o:{n}@{y/1e5:.3f},{x/1e5:.3f}",[n],y/1e5,x/1e5,.25) for n,y,x in zip(S['n'],S['y'],S['x'])]; pair=[]
# 「○○神社」と「○○神社宝物館」のように、中の一部や隣の施設だけを指す名前は別の場所とみなす
PART=re.compile('館|堂|殿|市場|鳥居|鐘楼|塔|センター|家|茶|灯|庫|風呂|ショップ|店|駐車場|カフェ|門|間|足湯|案内|池|亭|院|リラク|温泉$|公園$|参道|通り$|支所|分室|道標|屋形|遺跡|寺号|標$|碑|ギャラリー|ミュージアム')
def place(a,b):
    r=alike(a,b)
    if r!=.9: return r
    s,l=sorted((a,b),key=len); return 0 if PART.search(l.replace(s,'',1)) or re.fullmatch('(?:稲荷|八幡|八坂|天満|熊野|諏訪|白山|日枝|住吉|春日|氷川|浅間|日吉|愛宕|秋葉|金刀比羅|厳島|天神|神明).{0,2}',s) else r
for sid,names,y,x,near in spots:
    m=[norm(n) for n in names]
    for i,d in around('s',y,x,near):
        s=max((place(a,b) for a in m for b in O[i]['n']),default=0)
        if s>=.8: pair.append((-s,d,i,sid))
pair.sort(); spot={}; used=set()
for s,d,i,sid in pair:
    if sid in spot or (i in used and s>-1): continue
    used.add(i); o=O[i]; spot[sid]=[o['h'] or '',o['d']]+([o['p']] if o['p'] else []); got['見どころ 営業時間']+=bool(o['h']); got['見どころ 決済']+=bool(o['p'])
got['店で突き合わなかったもの']=sum(1 for i,o in enumerate(O) if o['k']=='f' and i not in usedO)
print(dict(why)); print(dict(got))
if '-n' not in sys.argv:
    for f,t in T.items(): json.dump(t,open(f,'w',encoding='utf8'),ensure_ascii=False,separators=(',',':'))
    json.dump(dict(sorted(spot.items())),open(HERE+'/hours.json','w',encoding='utf8'),ensure_ascii=False,separators=(',',':'))
if '-v' in sys.argv:
    import random; random.seed(3)
    for s,d,i,f,j in random.sample([p for p in shopPair if -.95<p[0]<0 and p[0]>-.95 and p[2] in usedO and (p[3],p[4]) in usedS],70): print('近い店',T[f]['n'][j],'=',O[i]['n'],round(-s,2),round(d,3))
    for s,d,i,sid in random.sample([p for p in pair if p[0]>-1 and spot.get(p[3])],40): print('近い名前',sid[:40],'=',O[i]['n'],round(-s,2),round(d,3))
