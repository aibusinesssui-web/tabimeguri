"""見どころの一覧(spots.json)に、抜けていた有名な寺社や名所を足し、地元の人や檀家だけが訪れる寺社に印(l)をつける。
build_data.py と clean_spots.py のあとに実行する。何度実行しても同じ結果になる。
使い方: python rank_spots.py <fetch_fame.py の保存先> <fetch_osm.py の保存先> [-v]"""
import sys,os,re,json,glob
from collections import Counter,defaultdict
from names import fold,fame,KM,clean,PREF
F,O=[a for a in sys.argv[1:] if a[0]!='-'][:2]; HERE=os.path.dirname(os.path.abspath(__file__)); P=HERE+'/../public/data'
s=json.load(open(P+'/spots.json',encoding='utf8')); c=json.load(open(P+'/curated.json',encoding='utf8')); G=[g['id'] for g in c['genres']]; gi={g:i for i,g in enumerate(G)}; grp={g['id']:g['group'] for g in c['genres']}
FIX={'あだし野念仏寺':'化野念仏寺'}; was={int(k):v for k,v in s.get('p',{}).items()}; old=s['n']; s['n']=[FIX.get(n) or re.sub(r'\s*[/／|]\s*$','',n) for n in old]; [was.setdefault(i,a) for i,(a,b) in enumerate(zip(old,s['n'])) if a!=b]   # 書き方の直し
W=fame(F); near=defaultdict(list)   # 名前(別名も) -> ウィキペディアの項目
for w in W:
    for n in {fold(a) for a in [w[0]]+w[5]}: near[n].append(w)
def wiki(n,la,lo,km=1.2):
    # 「龍谷山本願寺」「南禅寺 金地院」のように、山号や本山の名前が付くことがある
    for k in dict.fromkeys([fold(n)]+[fold(x) for x in n.split() if len(x)>2]+[fold(re.sub(r'^.{1,4}[山岳](?=.{2,}[寺院]$)','',n)),fold(re.sub(r'(?<=[寺院社宮])[ 　]*(?:本堂|本殿|拝殿|山門|三門|仁王門|楼門|方丈|庫裏|鐘楼|三重塔|五重塔|多宝塔|庭園)$','',n))]):
        l=[w for w in near.get(k,()) if KM(w[1],w[2],la,lo)<km]
        if l: return max(l,key=lambda w:w[4])
have=defaultdict(list); cur=defaultdict(list)
for x in c['spots']:
    for n in [x['name']]+x['alias']: have[fold(n)].append((x['lat'],x['lon'])); cur[fold(n)].append((x['lat'],x['lon']))
for n,y,x in zip(s['n'],s['y'],s['x']): have[fold(n)].append((y/1e5,x/1e5))
# 抜けていた有名な場所。いまもあることを OpenStreetMap で確かめられたものだけを足す
osm={}; names=defaultdict(list)
for f in glob.glob(O+'/*.names.tsv'):
    for l in open(f,encoding='utf8'):
        kv,y,x,n,alt,yomi,ph,web,wd=l.rstrip('\n').split('\t')
        if wd and not re.match('highway|railway|amenity=parking|tourism=information',kv): osm.setdefault(wd,(kv,float(y),float(x),web,n))
        if re.search('worship|historic|tourism|temple|shrine|castle|leisure=(?:garden|park)|natural',kv): names[fold(n)].append((kv,float(y),float(x),web,n))
RULE=[('temple',r'(?:寺|院|大仏|大仏殿|本坊|不動尊|観音|薬師|大師|(?<!公会)(?<!食)(?<!会)堂)$'),('shrine',r'(?:神社|神宮|大社|天満宮|八幡宮|東照宮|稲荷|大明神|宮)$'),('castle','城$'),('museum',r'(?:美術館|博物館|記念館|資料館|文学館|科学館)$'),('garden','(?:庭園|植物園|梅林)$')]
muni={m:i for i,m in enumerate(s['muni'])}; import numpy as np; from scipy.spatial import cKDTree
tree=cKDTree(np.array(list(zip(s['y'],s['x'])))/1e5); add=[]; ren=[]; part=defaultdict(list); part2=defaultdict(list)
for i,n in enumerate(s['n']): part[fold(n)[-3:]].append(i); part2[fold(n)[:3]].append(i)
for n,y,x,q,v,al in W:
    if v<8 or re.search('旧|跡$|病院|学院|大学|高等|書院$|寺院$|城下|幼稚園|議院|裁判|少年院|修道院|廃寺|検査院|学士院|人事院|芸術院|西寺$|(?:難波|平城|長岡|藤原|紫香楽|恭仁)宮$|離宮|^江戸城$|石山本願寺|大津宮|^庭園$|^山城$|シンデレラ|^櫻田山|議事堂|講堂|亜細亜|^菩提寺$',n): continue
    g=next((g for g,p in RULE if g in gi and re.search(p,n)),None)
    if not g: continue
    o=osm.get(q) or next((z for z in names.get(fold(n),()) if KM(y,x,z[1],z[2])<.8 and not re.search('information|memorial',z[0])),None); same={fold(a) for a in [n]+al}
    if o and o[4]!=n and fold(o[4]) in same and re.search(dict(RULE)[g],o[4]) and not n.endswith(o[4]): n=re.sub(r'(?<=[ぁ-んァ-ヶ一-龥])\s+(?=[ぁ-んァ-ヶ一-龥])','',o[4])   # 「華厳寺」より「鈴虫寺」のように、現地の地図で使われている名前にする
    if any(KM(y,x,a,b)<1.2 for a,b in have.get(fold(n),())) or any(KM(y,x,a,b)<1.2 for m in same for a,b in cur.get(m,())): continue
    if any(KM(y,x,z['lat'],z['lon'])<6 and z['name'].startswith(n) for z in c['spots']): continue
    # 「大本山東福寺」のように、前に語が付いて登録されていたら、ふだんの名前に直す
    k=fold(n); D=lambda i: KM(y,x,s['y'][i]/1e5,s['x'][i]/1e5); ok=lambda i: grp[G[s['g'][i]]]==grp[g] and not re.search(r'[\[(【/]|[院寺]\s*[-－ー]|橋|跡|碑|道標|是空|^旧',s['n'][i])
    def like(i):
        z=fold(s['n'][i]); d=D(i); return ok(i) and (d<.6 and z.endswith(k) and len(z)-len(k)<=5 or d<.25 and (z in same or g in('temple','shrine') and z[0]==k[0] and z[-3:]==k[-3:]!='八幡宮' and abs(len(z)-len(k))<=2 or z.startswith(k) and k[-1] in '堂庵' and z[-1]=='寺' and len(z)-len(k)<=4))
    long=[i for i in {*part.get(k[-3:],()),*part2.get(k[:3],())} if like(i)]
    if long: i=min(long,key=D); ren.append((s['n'][i],n)); was.setdefault(i,s['n'][i]); s['n'][i]=n; s['y'][i],s['x'][i]=(round(o[1]*1e5),round(o[2]*1e5)) if o and KM(y,x,o[1],o[2])<.6 else (s['y'][i],s['x'][i]); have[fold(n)].append((s['y'][i]/1e5,s['x'][i]/1e5)); continue
    # 地図に本体の名前がなくても、「御香宮神社大鳥居」のような一部があれば、いまもある
    if not o and v>=20 and g in('temple','shrine') and any(D(i)<.4 and fold(s['n'][i]).startswith(k) for i in part2.get(k[:3],())): o=('tourism=attraction',y,x,'',n)
    if not o or KM(y,x,o[1],o[2])>1.5 or re.search('railway|highway|building=yes|amenity=(?!place|arts)',o[0]): continue
    if g=='castle' and v<45 or g in('temple','shrine') and not re.search('worship|historic|temple|shrine|tourism=(?:attraction|museum)',o[0]) or g in('temple','shrine') and re.search('memorial|archaeological|ruins|monument|boundary',o[0]): continue
    _,i=tree.query([o[1],o[2]],k=5); add.append((n,o[1],o[2],g,Counter(s['m'][k] for k in i).most_common(1)[0][0],v,o[3])); have[fold(n)].append((o[1],o[2]))
for n,y,x,g,m,v,web in add:
    if web.startswith('http') and len(web)<120: s['w'][str(len(s['n']))]=web
    s['n'].append(n); s['y'].append(round(y*1e5)); s['x'].append(round(x*1e5)); s['g'].append(gi[g]); s['m'].append(m); s['f'].append(min(9,max(1,round(v/6)))); s['c'].append(2)
# 地元の寺社。ウィキペディアに記事がなく、公式サイトも、見どころとしての登録もないもの。
# 大きな本山の境内や門前の塔頭は、ふだん閉じていても特別公開があるので除く
HEAD='妙心寺 大徳寺 南禅寺 東福寺 相国寺 建仁寺 天龍寺 仁和寺 知恩院 泉涌寺 黒谷 金戒光明寺 清水寺 高台寺 東寺 西本願寺 東本願寺 醍醐寺 萬福寺 大覚寺 青蓮院 本法寺 妙顕寺 妙覚寺 頂妙寺 本圀寺 平等院 法然院 永観堂 東大寺 興福寺 薬師寺 唐招提寺 法隆寺 長谷寺 建長寺 円覚寺 浄智寺 鶴岡八幡宮 高野山 金剛峯寺 比叡山 延暦寺 三井寺 園城寺 増上寺 浅草寺 寛永寺 善光寺 永平寺 中尊寺 瑞巌寺'.split()
heads=[(w[1],w[2]) for w in W if w[0] in HEAD and w[4]>=35]+[(x['lat'],x['lon']) for x in c['spots'] if x['name'] in HEAD]
ht=cKDTree(np.array([(a,b*.81) for a,b in heads])); near_head=ht.query(np.array([(y/1e5,x/1e5*.81) for y,x in zip(s['y'],s['x'])]))[0]*111.2<.7
SIGHT=re.compile('historic|tourism|castle'); ls=[]; inner=0; why=Counter(); KYOTO=re.compile('^京都府京都市|^奈良県(?:奈良市|斑鳩町)|^神奈川県鎌倉市')
for i,(n,y,x,g,m,f) in enumerate(zip(s['n'],s['y'],s['x'],s['g'],s['m'],s['f'])):
    la,lo=y/1e5,x/1e5
    w=wiki(n,la,lo)
    # 「東本願寺 鐘楼」のような境内の一部は、本体が別に載っていれば、本体の知名度を受け継がせない。「南禅寺 金地院」のように自分の記事があれば、その知名度にする
    own=[z for k in {fold(n),fold(n.split()[-1])} for z in near.get(k,()) if KM(z[1],z[2],la,lo)<1.2]
    if w and not own and any(KM(la,lo,a,b)<1.2 for k in {fold(a) for a in [w[0]]+w[5]}-{fold(n)} if k and fold(n).startswith(k) for a,b in have.get(k,())): f=s['f'][i]=min(f,2); w=None; inner+=1
    elif own: w=max(own,key=lambda z:z[4])
    if w: s['f'][i]=f=max(f,min(9,round(w[4]/6)))   # 閲覧の多さを知名度に反映する
    if grp[G[g]] not in('temple','shrine'): ls.append('0'); continue
    r='知名度' if f>=3 or w and (w[4]>=6 or KYOTO.search(s['muni'][m])) else '塔頭' if near_head[i] or '塔頭' in n else '名所の登録' if any(SIGHT.search(k) and KM(la,lo,a,b)<.3 for k,a,b,*_ in names.get(fold(n),())) else '公式サイト' if str(i) in s['w'] else '古都の院や庵' if KYOTO.search(s['muni'][m]) and re.search('[院庵]$',n) else ''
    why[r or '地元']+=1; ls.append('0' if r else '1')
# 同じ名前で同じ場所にあるものは1つにする
seen=defaultdict(list); drop=set()
for i in sorted(range(len(s['n'])),key=lambda i:(str(i) not in s['w'],-s['f'][i],i)):
    if grp[G[s['g'][i]]] not in('temple','shrine'): continue
    q=seen[fold(s['n'][i])]
    if any(KM(s['y'][i]/1e5,s['x'][i]/1e5,a,b)<.12 for a,b in q): drop.add(i)
    else: q.append((s['y'][i]/1e5,s['x'][i]/1e5))
left=[i for i in range(len(s['n'])) if i not in drop]; s['w']={str(j):s['w'][str(i)] for j,i in enumerate(left) if str(i) in s['w']}; near_head=near_head[left]; ls=[ls[i] for i in left]
for z in 'nyxgmfc': s[z]=[s[z][i] for i in left]
s['l']=''.join(ls); s['p']={str(j):was[i] for j,i in enumerate(left) if i in was}   # 前の名前。保存済みの記録をつなぎ直すのに使う
json.dump(s,open(P+'/spots.json','w',encoding='utf8'),ensure_ascii=False,separators=(',',':'))
print('境内の一部',inner); print('同じ場所',len(drop)); print('名前を直した場所',len(ren),ren); print('足した場所',len(add),Counter(a[3] for a in add)); print('寺社',dict(why)); print('・'.join(f'{a[0]}({a[5]})' for a in add[:150]))
if '-v' in sys.argv:
    import random; random.seed(5); L=[i for i,v in enumerate(ls) if v=='1']; print('地元:','・'.join(s['n'][i]+'/'+s['muni'][s['m'][i]] for i in random.sample(L,60))); K=[i for i in L if s['muni'][s['m'][i]].startswith('京都府京都市')]; print('京都の地元',len(K),'・'.join(s['n'][i] for i in random.sample(K,60)))
