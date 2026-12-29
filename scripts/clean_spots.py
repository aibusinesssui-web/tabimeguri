"""public/data/spots.json から、本来と違う場所に登録された項目を除く。build_data.py の直後に1回実行する。
1. 市町村の代表点などの仮の位置  2. 名前の市区町村と所在地の食い違い  3. drop.txt の一覧  4. 保養所などの施設名  5. 同じ館や園が離れた所にもう1つあり、裏付けの差がはっきりしているもの
差が小さい組は両方を残し、確かさを「低め」にする"""
import json,math,os,re,unicodedata
from collections import Counter,defaultdict
HERE=os.path.dirname(os.path.abspath(__file__)); F=HERE+'/../public/data/spots.json'
S=json.load(open(F,encoding='utf8')); N=len(S['n']); area=[S['muni'][m] for m in S['m']]
# 同じ点に多くが並んでいても、実際にその場所にあるもの(貴船の奉納物、大阪城、神代植物公園、三峯神社)
REAL={(35.07399,135.81173),(34.68609,135.52595),(35.67144,139.54578),(35.9258,138.93003)}
def minute(v):  # 35.3167 = 35度19分 のように、分単位の値を丸めたもの
    x=v/1e5; return v in {round(round(k/60,d)*1e5) for d in(3,4,5) for k in(math.floor(x*60),math.ceil(x*60))}
at=defaultdict(list)
for i in range(N): at[(S['y'][i],S['x'][i])].append(i)
why={}
for (y,x),v in at.items():
    if (y/1e5,x/1e5) in REAL: continue
    if minute(y) and minute(x) or len({S['n'][i] for i in v})>=3 and len({S['g'][i] for i in v})>=2:
        for i in v: why[i]='仮の位置'
def km(i,j): return 111.2*math.hypot(S['y'][i]-S['y'][j],(S['x'][i]-S['x'][j])*math.cos(math.radians(S['y'][i]/1e5)))/1e5
members=defaultdict(list)
for i,a in enumerate(area):
    for c in re.findall(r'^.{2,3}?[都道府県](.+?市)(.+区)?$',a): members[c[0]].append(i); members[c[0]+c[1]].append(i)
HEAD=re.compile(r'^(?:[^\s]{2,3}[都道府県])?\s*([一-龥ヶ]{1,5}市(?!場)(?:[一-龥]{1,3}区)?)')
for i,n in enumerate(S['n']):
    m=HEAD.match(n)
    if i in why or not m or m[1] not in members or m[1] in area[i] or n.startswith('越前市織田町') or len(n)<=len(m[0])+1: continue
    if min(km(i,j) for j in members[m[1]])>3: why[i]='市区町村の食い違い'
drop=[l.rstrip('\n').split('|') for l in open(HERE+'/drop.txt',encoding='utf8') if l.strip() and l[0]!='#']; used=Counter()
for i,n in enumerate(S['n']):
    for d,a,*force in drop:  # 周辺の施設がその名を名乗っている(知名度2以上)なら本物とみて残す。「必ず」は例外
        at_=a[:1]=='@' and [float(v) for v in a[1:].split(',')]
        if n==d and (abs(S['y'][i]/1e5-at_[0])<.012 and abs(S['x'][i]/1e5-at_[1])<.015 if at_ else area[i].startswith(a)) and (S['f'][i]<=1 or force): used[d,a]+=1; why.setdefault(i,'一覧')
    if re.search('ハーヴェストクラブ|グランドE[xX][iI][vV]|ダイアパレス|ハイメディック|ヴェレーナ|交通教育センター|アクティブ浜名湖',n): why.setdefault(i,'施設名')
# 同じ館や園の二重登録。公式サイト、周辺での知名度、確かさ、名前と市の名前の一致を点数にして比べる
GN=[g['id'] for g in json.load(open(HERE+'/../public/data/curated.json',encoding='utf8'))['genres']]; KIND={'museum','art','science','animal','castle','botanical','garden'}
OLD=str.maketrans('國阁閤寶廣藏圓澤櫻馆宫东门园鸟龙岛桥禪觀觉濱邊嶽壽稻佛','国閣閣宝広蔵円沢桜館宮東門園鳥龍島橋禅観覚浜辺岳寿稲仏')
fold=lambda t: re.sub(r'[\W_ー]','',unicodedata.normalize('NFKC',t).lower().translate(OLD))
same=defaultdict(list)
for i,n in enumerate(S['n']):
    if i not in why and GN[S['g'][i]] in KIND: same[fold(n)].append(i)
def proof(i):
    town=re.sub(r'^.{2,3}?[都道府県]','',area[i],count=1); stem=re.match(r'(.{2,5}?)(?:市|郡|町|村|区)',town)
    return S['c'][i]+1.5*(str(i) in S['w'])+min(3,S['f'][i])+2*bool(stem and stem[1] in S['n'][i])
low=set()
for k,v in same.items():
    if len(k)<5 or not 2<=len(v)<=6: continue   # 「つつじ公園」のように各地にある名前は対象にしない
    v=sorted(v,key=proof,reverse=True); a=v[0]
    for j in v[1:]:
        if not .5<km(a,j)<60: continue
        d=proof(a)-proof(j)
        if d>=2.5 or d>=1.5 and S['c'][j]<=1: why[j]='二重登録'
        else: low|={j}|({a} if d<1 else set())
for i in low: S['c'][i]=0
print('二重登録のうち決めきれないもの',len(low))
print(Counter(why.values()),N,'→',N-len(why)); print('一覧のうち該当なし',[d for d in drop if not used[d[0],d[1]]])
if '--show' in os.sys.argv:
    for i,w in why.items():
        if S['f'][i]>=2 or w=='市区町村の食い違い': print(' ',w,S['n'][i],area[i],S['f'][i])
    raise SystemExit
keep=[i for i in range(N) if i not in why]
new={k:j for j,k in enumerate(keep)}
for k in 'nyxgmfc': S[k]=[S[k][i] for i in keep]
S['w']={str(new[int(i)]):u for i,u in S['w'].items() if int(i) in new}
# 事務所などの位置に付いていたものを、乗り場へ移す。名前が同じで3km以内のものだけ
for l in open(HERE+'/spot_places.txt',encoding='utf8'):
    if not l.strip() or l[0]=='#': continue
    n,la,lo,*_=l.rstrip('\n').split('|'); y,x=round(float(la)*1e5),round(float(lo)*1e5)
    for i,m in enumerate(S['n']):
        if m==n and abs(S['y'][i]-y)<2700 and abs(S['x'][i]-x)<3300: S['y'][i],S['x'][i]=y,x
json.dump(S,open(F,'w',encoding='utf8'),ensure_ascii=False,separators=(',',':'))
