"""中国語に訳された名前や、宿に紛れた酒屋を除く。build_data.py / clean_spots.py / build_shops.py のあとに実行する(何度実行しても同じ結果になる)。
看板そのものが中国語の店(麻辣烫など)は残す。日本の古い字(國、廣、萬など)は中国語とみなさない。 --show で一覧だけを出す"""
import json,glob,os,re,sys
HERE=os.path.dirname(os.path.abspath(__file__)); D=HERE+'/../public/data'; SHOW='--show' in sys.argv
read=lambda f: json.load(open(f,encoding='utf8'))
def write(f,j): json.dump(j,open(f,'w',encoding='utf8'),ensure_ascii=False,separators=(',',':'))
KANA=re.compile('[ぁ-んァ-ヶー]')
# 中国の字の形や書き方を、日本の表記へ。「濵」「閒」「髙」は日本の店名や人名で使うので直さない
FIX=str.maketrans('戶產鄉內敎歲姬絕彥','戸産郷内教歳姫絶彦')
WORD=[('迴轉壽司','回転寿司'),('鐵板燒','鉄板焼'),('燒肉','焼肉'),('沖繩','沖縄'),('溫泉','温泉'),('大眾','大衆')]
# 宿: 「○○酒店」は日本では酒屋、中国語ではホテルのこと。どちらも宿の名前ではない
INN=re.compile('酒店|飯店|饭店|(?<!迎)賓館|宾馆|渡假|度假|公寓|套房|套間|旅舍|旅店|旅馆|车站|車站|機場|海灘|沙灘|溫|沖繩|別墅|青年旅|客栈|住宿|之家|希爾頓|喜來登|萬豪|的家|环球|環球|旅途|包棟|广州|日本[,,]|橫|[戶產鄉姬]')
SHOP=re.compile('機場|车站|車站|飯糰|專賣|冰淇淋|牛排|螃蟹|購物|^大江戶溫泉$|^神戶港$|食 放題|服務區|日本[,,]|福冈县|美食广场|餐廳|星巴克|的店|东三国站|标茶站|^曰本|^日本神戶三宮$|^日本沖繩|吃到飽|麥當勞|^沖繩(美國村|浦添市|座喜味城跡)$|^水戶市|神戶站|沙勞|炸豬排')
KEEP=re.compile('御所別墅|百貨店')
# 元のデータで、遠く離れた所に置かれているもの(名前、緯度と経度の10万倍)。正しい場所のものは別にある
WRONG={('十津川温泉 ホテル昴',3451449,13583419)}
def tidy(n):
    for x,y in WORD: n=n.replace(x,y)
    return n.translate(FIX)
def shops():
    gone={'i':[],'f':[]}; ren=[]; count=[0,0]; empty=[]
    for f in sorted(glob.glob(D+'/shops/[fi]-*.json')):
        p=os.path.basename(f)[0]; j=read(f); keep=[]; names=[tidy(n) for n in j['n']]; ren+=[(a,b) for a,b in zip(j['n'],names) if a!=b]
        for i,(a,n) in enumerate(zip(j['n'],names)):
            bad=not KANA.search(a) and not KEEP.search(a) and bool((INN if p=='i' else SHOP).search(a)) or (a,j['o'][0]+j['y'][i],j['o'][1]+j['x'][i]) in WRONG
            if bad: gone[p].append(a)
            else: keep.append(i)
        count[p=='i']+=len(keep)
        if SHOW or len(keep)==len(names) and names==j['n']: continue
        if not keep: empty.append(os.path.basename(f)[:-5]); os.remove(f); continue
        at={o:k for k,o in enumerate(keep)}
        for k in 'yxk': j[k]=[j[k][i] for i in keep]
        j['n']=[names[i] for i in keep]; j['c']=[at[i] for i in j['c'] if i in at]
        for k in 'wthp':
            if k in j: j[k]={str(at[int(i)]):v for i,v in j[k].items() if int(i) in at}
        write(f,j)
    idx=read(D+'/shops/index.json')
    if not SHOW: idx['count']=count; idx['tiles']=[t for t in idx['tiles'] if t not in empty]; write(D+'/shops/index.json',idx)
    return gone,ren,count
def spots():
    s=read(D+'/spots.json'); rule={}
    for l in open(HERE+'/chinese.txt',encoding='utf8'):
        if l.strip() and l[0]!='#': a,b=l.rstrip('\n').split('|'); rule[a]=b
    keep=[]; hit=set(); have=set(s['n']); near=lambda a,b: abs(a[0]-b[0])<.03 and abs(a[1]-b[1])<.035; at_=lambda i: (s['y'][i]/1e5,s['x'][i]/1e5)
    pos={}
    for i,n in enumerate(s['n']): pos.setdefault(n,[]).append(at_(i))
    for c in read(D+'/curated.json')['spots']:
        for n in [c['name']]+c['alias']: pos.setdefault(n,[]).append((c['lat'],c['lon']))
    for i,n in enumerate(s['n']):
        if n in rule:
            hit.add(n)
            if not rule[n] or any(near(at_(i),q) for q in pos.get(rule[n],[])): continue  # 日本語名のほうが別にある
            s['n'][i]=rule[n]
        keep.append(i)
    if len(keep)<len(s['n']) or hit:
        at={o:k for k,o in enumerate(keep)}
        for k in 'nyxgmfc': s[k]=[s[k][i] for i in keep]
        s['w']={str(at[int(i)]):v for i,v in s['w'].items() if int(i) in at}
        if not SHOW: write(D+'/spots.json',s)
    return len(have),len(keep),sorted(hit)
if __name__=='__main__':
    g,r,c=shops(); print('宿から除く',len(g['i']),'店から除く',len(g['f']),'字を直す',len(r),'残り',c)
    if SHOW: print('宿',[n for n in g['i'] if not re.search('^[一-龥々ヶ]{1,6}酒店$|飯店',n)]); print('飯店',[n for n in g['i'] if re.search('^[一-龥]{1,5}飯店$',n)]); print('店',sorted(set(g['f']))); print('字',sorted(set(r))[:150])
    if os.path.exists(HERE+'/chinese.txt'): print('見どころ',spots())
