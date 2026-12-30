"""全国の飲食店(f)と宿(i)を public/data/shops/{f|i}-{x}-{y}.json に書き出す。宿は少なく、広い範囲で探すので大きな区切りにする。
使い方: python build_shops.py <fetch_overture.py の保存先>"""
import sys,os,re,json,bisect,math,shutil,time,unicodedata
from collections import Counter,defaultdict
from multiprocessing import Pool
from drop_places import bad
import numpy as np, pyarrow as pa, pyarrow.parquet as pq, pyarrow.compute as pc
D=sys.argv[1]; HERE=os.path.dirname(os.path.abspath(__file__)); OUT=HERE+'/../public/data/shops'; ZOOM={'f':12,'i':9}
T0=time.time(); log=lambda *a: print(f'[{time.time()-T0:5.1f}s]',*a,flush=True)

# 表示する種類と、絞り込みの区分
GROUPS=[('noodle','そば・うどん'),('sushi','寿司・海鮮'),('washoku','和食'),('ramen','ラーメン'),('meat','肉料理'),('western','洋食'),('asia','中華・アジア'),('cafe','カフェ・甘味'),('bread','パン・菓子'),('izakaya','居酒屋・バー'),('other','その他'),
 ('ryokan','旅館'),('hotel','ホテル'),('minshuku','民宿・ゲストハウス'),('pension','ペンション・貸別荘'),('camp','キャンプ場')]
KINDS={}  # 種類の名前 -> 区分
def K(group,*names):
    for n in names: KINDS[n]=group
K('noodle','そば','うどん','そうめん'); K('sushi','寿司','海鮮料理','かに料理','ふぐ料理'); K('washoku','和食','食堂・定食','うなぎ','天ぷら','とんかつ','懐石・料亭','郷土料理','豆腐・湯葉料理','精進料理','釜飯・丼','お好み焼き','たこ焼き','おでん','鍋料理','おにぎり・弁当','カレー')
K('ramen','ラーメン'); K('meat','焼肉','焼鳥','ステーキ・鉄板焼き','ジンギスカン','しゃぶしゃぶ・すき焼き','ホルモン','鶏料理')
K('western','洋食','イタリア料理','フランス料理','ピザ','ハンバーガー','スペイン料理','ビストロ'); K('asia','中華料理','餃子','韓国料理','タイ料理','ベトナム料理','インド・ネパール料理','アジア料理','沖縄料理'); KINDS['沖縄料理']='washoku'
K('cafe','カフェ','喫茶店','甘味処','アイス・かき氷','日本茶'); K('bread','パン','和菓子','洋菓子','菓子'); K('izakaya','居酒屋','バー','スナック','酒蔵・醸造所','ビアホール'); K('other','飲食店','軽食','ビュッフェ','フードコート')
K('ryokan','旅館','温泉旅館','宿坊'); K('hotel','ホテル','温泉ホテル'); K('minshuku','民宿','ゲストハウス','農家民宿','公共の宿','宿'); K('pension','ペンション','貸別荘・コテージ','山小屋'); K('camp','キャンプ場')
LAB=list(KINDS); GI={g[0]:i for i,g in enumerate(GROUPS)}

NAME=[(re.compile(p),k) for p,k in [
 ('ラーメン|らーめん|らあめん|ら[ー~〜]麺|拉麺|中華そば|支那そば|つけ麺|担々麺|ら[ぁあ]?[~〜ー]?めん|麺処|麺屋|麺や|(?i:ramen)','ラーメン'),('沖縄そば|沖縄料理|琉球料理|八重山そば|宮古そば|ソーキ','沖縄料理'),('焼きそば|焼そば|お好み焼|お好焼|もんじゃ|(?i:okonomiyaki)','お好み焼き'),
 ('そうめん|素麺','そうめん'),('うどん|饂飩|ほうとう|きしめん|ひもかわ|(?i:udon)','うどん'),('蕎麦|そば(?!屋敷)|手打ち?(?!うどん)|(?i:soba)','そば'),
 ('うなぎ|鰻|(?i:unagi)','うなぎ'),('とんかつ|トンカツ|豚カツ|かつ丼|カツ丼|(?i:tonkatsu)','とんかつ'),('天ぷら|天麩羅|てんぷら|天婦羅|天丼|(?i:tempura)','天ぷら'),
 ('寿司|鮨|すし|寿し|(?i:sushi)','寿司'),('ふぐ|河豚|ふく料理','ふぐ料理'),('かに料理|蟹|かに道楽|カニ','かに料理'),('海鮮|魚料理|漁師|浜焼|(?<!や)磯料理|かき小屋|牡蠣|漁港食堂|魚市場','海鮮料理'),
 ('しゃぶしゃぶ|すき焼|すきやき|(?i:shabu|sukiyaki)','しゃぶしゃぶ・すき焼き'),('ジンギスカン|成吉思汗','ジンギスカン'),('ホルモン|もつ焼','ホルモン'),('焼肉|焼き肉|(?i:yakiniku)','焼肉'),('焼鳥|焼き鳥|焼とり|やきとり|ヤキトリ|(?i:yakitori)','焼鳥'),('ステーキ|鉄板焼|(?i:steak|teppan)','ステーキ・鉄板焼き'),('水炊|鶏料理|地鶏|唐揚|から揚|からあげ','鶏料理'),
 ('ちゃんこ|もつ鍋|鍋料理|ちり鍋','鍋料理'),('おでん','おでん'),('たこ焼|たこやき|明石焼','たこ焼き'),('精進料理','精進料理'),('湯葉|ゆば|豆腐料理|湯豆腐|とうふ料理','豆腐・湯葉料理'),('懐石|会席|料亭|割烹|京料理','懐石・料亭'),('郷土料理|田舎料理|だご汁|山菜料理|川魚料理|きりたんぽ|わっぱ','郷土料理'),('釜飯|釜めし|丼|どんぶり','釜飯・丼'),('おにぎり|おむすび|弁当','おにぎり・弁当'),
 ('餃子|ギョーザ|ぎょうざ','餃子'),('中華料理|中国料理|四川|台湾料理|飲茶|飯店$','中華料理'),('カレー|カリー|(?i:curry)','カレー'),('ピザ|ピッツァ|ピッツェリア|(?i:pizz)','ピザ'),('イタリアン|トラットリア|リストランテ|パスタ|(?i:trattoria|ristorante|osteria)','イタリア料理'),('フレンチ|フランス料理|(?i:french)','フランス料理'),('ビストロ|(?i:bistro)','ビストロ'),('バーガー|(?i:burger)','ハンバーガー'),('洋食|グリル|オムライス|ハンバーグ','洋食'),
 ('かき氷|アイスクリーム|ジェラート|ソフトクリーム|(?i:gelato)','アイス・かき氷'),('甘味|茶寮|茶屋$|茶店$|だんご|団子|ぜんざい|おはぎ|大福|餅菓子','甘味処'),('珈琲|喫茶|コーヒー|(?i:coffee|kissa)','喫茶店'),('カフェ|(?i:caf[eé])','カフェ'),('ベーカリー|パン屋|ブーランジェリ|パン工房|ぱん屋|(?i:bakery|boulangerie)','パン'),('和菓子|菓舗|御菓子|製菓|煎餅|せんべい|まんじゅう|饅頭|羊羹|(?<!洋)菓子司','和菓子'),('洋菓子|パティスリー|ケーキ|(?i:patisserie)','洋菓子'),
 ('居酒屋|酒場|酒処|酒肴|酒菜|赤提灯|炉端|ろばた|(?i:izakaya)','居酒屋'),('スナック|(?i:snack)','スナック'),('酒造|酒蔵|醸造所|ブルワリー|ワイナリー|蒸留所|(?i:brewery|winery|brewing)','酒蔵・醸造所'),('食堂|定食|めし処|めし屋|食事処|(?i:shokudo)','食堂・定食')]]
TAX={'sushi_restaurant':'寿司','ramen_restaurant':'ラーメン','noodles_restaurant':'ラーメン','barbecue_restaurant':'焼肉','seafood_restaurant':'海鮮料理','italian_restaurant':'イタリア料理','french_restaurant':'フランス料理','bistro':'ビストロ','pizza_restaurant':'ピザ','chinese_restaurant':'中華料理','sichuan_restaurant':'中華料理','cantonese_restaurant':'中華料理','dim_sum_restaurant':'中華料理','taiwanese_restaurant':'中華料理','dumpling_restaurant':'餃子','korean_restaurant':'韓国料理','thai_restaurant':'タイ料理','vietnamese_restaurant':'ベトナム料理','indian_restaurant':'インド・ネパール料理','north_indian_restaurant':'インド・ネパール料理','south_indian_restaurant':'インド・ネパール料理','nepalese_restaurant':'インド・ネパール料理','sri_lankan_restaurant':'インド・ネパール料理','asian_restaurant':'アジア料理','asian_fusion_restaurant':'アジア料理','indonesian_restaurant':'アジア料理','steakhouse':'ステーキ・鉄板焼き','chicken_restaurant':'鶏料理','chicken_wings_restaurant':'鶏料理','burger_restaurant':'ハンバーガー','spanish_restaurant':'スペイン料理','tapas_bar':'スペイン料理',
 'cafe':'カフェ','animal_cafe':'カフェ','coffee_shop':'喫茶店','coffee_roastery':'喫茶店','tea_room':'日本茶','ice_cream_shop':'アイス・かき氷','gelato_shop':'アイス・かき氷','shaved_ice_shop':'アイス・かき氷','frozen_yogurt_shop':'アイス・かき氷','bakery':'パン','bagel_shop':'パン','sandwich_shop':'パン','dessert_shop':'洋菓子','chocolatier':'洋菓子','cupcake_shop':'洋菓子','donut_shop':'洋菓子','pie_shop':'洋菓子','candy_store':'菓子','pancake_house':'カフェ',
 'sake_bar':'居酒屋','gastropub':'居酒屋','pub':'バー','bar':'バー','wine_bar':'バー','cocktail_bar':'バー','whiskey_bar':'バー','beer_bar':'バー','dive_bar':'バー','sports_bar':'バー','speakeasy':'バー','irish_pub':'バー','hotel_bar':'バー','gay_bar':'バー','beer_garden':'ビアホール','brewery':'酒蔵・醸造所','winery':'酒蔵・醸造所','distillery':'酒蔵・醸造所',
 'japanese_restaurant':'和食','soup_restaurant':'和食','diner':'食堂・定食','cafeteria':'食堂・定食','comfort_food_restaurant':'食堂・定食','delicatessen':'おにぎり・弁当','fast_food_restaurant':'軽食','food_truck_stand':'軽食','hot_dog_restaurant':'軽食','bubble_tea_shop':'軽食','smoothie_juice_bar':'軽食','buffet_restaurant':'ビュッフェ','food_court':'フードコート','european_restaurant':'洋食','american_restaurant':'洋食','german_restaurant':'洋食','breakfast_and_brunch_restaurant':'カフェ'}
SKIP={'internet_cafe','hookah_bar','airport_lounge','lounge','motel','ski_resort','rv_park'}
INN=[(re.compile(p),k) for p,k in [('宿坊','宿坊'),('キャンプ|オートビレッジ|グランピング|(?i:camp|glamping)','キャンプ場'),('ゲストハウス|ホステル|ドミトリー|(?i:guest ?house|hostel|backpackers)','ゲストハウス'),('農家民宿|農家民泊|農泊','農家民宿'),('民宿|民泊|(?i:minshuku)','民宿'),('ペンション|(?i:pension)','ペンション'),('コテージ|ロッジ|貸別荘|バンガロー|ログハウス|ヴィラ|(?i:cottage|villa|lodge)','貸別荘・コテージ'),('ヒュッテ|山荘$|山小屋','山小屋'),('国民宿舎|休暇村|かんぽの宿|少年自然の家|青年の家|保養センター|ユースホステル','公共の宿'),('温泉.*(ホテル|(?i:hotel))|(ホテル|(?i:hotel)).*温泉','温泉ホテル'),('ホテル|イン$|イン |(?i:hotel|\\binn\\b)','ホテル'),('温泉.*(旅館|荘$|閣$|館$|亭$)|湯宿','温泉旅館'),('旅館|旅荘|(?<!ホテル)[荘閣楼]$|(?i:ryokan)','旅館')]]
ITAX={'hotel':'ホテル','resort':'ホテル','beach_resort':'ホテル','inn':'旅館','hostel':'ゲストハウス','guest_house':'ゲストハウス','bed_and_breakfast':'宿','campground':'キャンプ場','cottage':'貸別荘・コテージ','cabin':'貸別荘・コテージ','holiday_rental_home':'貸別荘・コテージ','mountain_hut':'山小屋','service_apartment':'宿','lodge':'宿','lodging':'宿'}
JA=re.compile('[ぁ-んァ-ヶ一-龥]'); FOREIGN=re.compile('[\uac00-\ud7af\u0400-\u04ff\u0e00-\u0e7f]|饭|馆|餐厅|咖啡|门|烧|鸡|鱼|们|这')
NG=re.compile('キャバ|ガールズ|(?i:girls)|ニュークラブ|ホストクラブ|セクシー|風俗|ソープランド|ヘルス|ラブホ|レンタルルーム|不動産|会議室|駐車場|本社|事務所|マンション|アパート|コーポ|ハイツ|社員寮|給食|食品工場|製麺所?株式会社|学生食堂|社員食堂|セブン-?イレブン|ファミリーマート|(?<!キッチン)ローソン|閉店|閉業|移転|(?i:closed)|自動販売機|喫煙所|ペットホテル|(?i:pet hotel)|トランクルーム')
CORP=re.compile(r'(株式会社|有限会社|合同会社|\(株\)|\(有\)|㈱|㈲)')
def clean(s):
    s=re.sub('[\u200b-\u200f\u2028-\u202e\u2600-\u27bf\ufe00-\ufe0f\ufeff\U0001f000-\U0001faff\U000e0000-\U000e01ef]','',s)  # 絵文字や見えない文字
    s=unicodedata.normalize('NFKC',s).split(';')[0].strip(); s=CORP.sub('',s).strip()
    s=re.sub(r"\s*[\(\[][A-Za-z0-9 ,.'&/āīūēōĀĪŪĒŌ-]*[\)\]]\s*$",'',s) if JA.search(s) else s
    s=re.sub(r'^【[^】]*】|【[^】]*】$|[★☆♪♡♥◎●■◆]+','',s); return re.sub(r'\s+',' ',s).strip(' 、。・/|')
norm=lambda s: re.sub(r"[\s・·,、。「」『』()\[\]【】〈〉《》\-‐～~'’.&＆!！]",'',unicodedata.normalize('NFKC',s).lower()).replace('ヶ','ケ')
SITE=re.compile(r'hakone-tozanbus\.co\.jp|tabelog|gnavi|hotpepper|locoplace|savorjapan|picbear|ekiten|retty|jalan\.net|travel\.rakuten|booking\.com|agoda|tripadvisor|airbnb|hitosara|navitime|mapion|goo\.ne\.jp|itp\.ne\.jp|google\.|foursquare|yelp|twitter|x\.com|ikyu|expedia|trivago')
def tel(v):
    d=re.sub(r'\D','',unicodedata.normalize('NFKC',v or '')); d='0'+d[2:].lstrip('0') if d.startswith('81') else d
    return d if re.fullmatch(r'0\d{9,10}',d) else None

COLS=['geometry','confidence','websites','names','taxonomy','addresses','operating_status','phones','brand']
def part(gs):
    t=pq.ParquetFile(D+'/places.parquet').read_row_groups(gs,columns=COLS,use_threads=False).combine_chunks()
    h=pc.struct_field(t['taxonomy'],'hierarchy'); h=h.combine_chunks() if isinstance(h,pa.ChunkedArray) else h; par=pc.list_parent_indices(pc.list_slice(h,0,1)); top=pc.list_flatten(pc.list_slice(h,0,1))
    t=t.take(pc.filter(par,pc.is_in(top,value_set=pa.array(['food_and_drink','lodging'])))).combine_chunks()
    xy=np.frombuffer(b''.join(t['geometry'].to_pylist()),dtype=np.dtype([('h','V5'),('x','<f8'),('y','<f8')]))
    why=Counter(); R=[]
    for x,y,c,web,nm,tax,ad,st,ph,br in zip(xy['x'].tolist(),xy['y'].tolist(),*[t[k].to_pylist() for k in ('confidence','websites','names','taxonomy','addresses','operating_status','phones','brand')]):
        if not ad or ad[0]['country']!='JP': why['国外']+=1; continue
        if st and st.endswith('closed') and st.startswith('perm'): why['閉店']+=1; continue
        if (c or 0)<0.5: why['確度']+=1; continue
        leaf=tax['hierarchy'][-1]; inn=tax['hierarchy'][0]=='lodging'
        if leaf in SKIP: why['対象外の種類']+=1; continue
        name=clean((nm or {}).get('primary') or ''); ja=dict((nm or {}).get('common') or []).get('ja')
        if ja and JA.search(ja) and not JA.search(name): name=clean(ja)
        if not 1<len(name)<=40 and not re.fullmatch('[一-龥ぁ-ん]',name): why['名前']+=1; continue
        if FOREIGN.search(name) or NG.search(name): why['名前']+=1; continue
        if inn: k=next((k for p,k in INN if p.search(name)),None) or ITAX.get(leaf,'宿')
        else: k=next((k for p,k in NAME if p.search(name)),None) or TAX.get(leaf,'飲食店')
        if not inn and leaf in('bar','lounge','pub') and k=='カフェ': k='バー'
        s=next((w for w in web or [] if w.startswith('http') and not SITE.search(w)),None); s=s and re.sub(r'[?#].*(utm_|fbclid|gclid|y_source).*$','',s)
        R.append([name,y,x,k,c,s if s and len(s)<110 else None,next((v for v in map(tel,ph or []) if v),None),((br or {}).get('names') or {}).get('primary'),inn])
    return R,why

n=pq.ParquetFile(D+'/places.parquet').num_row_groups; job=[list(range(i,min(i+2,n))) for i in range(0,n,2)]
R=[]; why=Counter()
with Pool() as pool:
    for a,b in pool.imap(part,job): R+=a; why+=b
log('国内',len(R),dict(why))

# 同じ店の重複をまとめる。確かなもの、日本語の名前のものを残す
KM=lambda a,b: 111.2*math.hypot(a[1]-b[1],(a[2]-b[2])*math.cos(math.radians(a[1])))
GRAM=lambda n: {n[i:i+3] for i in range(len(n)-2)}
def keys(r,n):   # 照合に使う見出しと、同じ店とみなす距離(km)
    yield ('n',n),.15
    if r[6]: yield ('t',r[6]),.3
    if r[5]: yield ('w',r[5]),.05
def dedupe(R):
    R.sort(key=lambda r:(-bool(JA.search(r[0])),-r[4])); index=defaultdict(list); keep=[]; dup=0
    for r in R:
        n=norm(r[0]); cy,cx=int(r[1]*300),int(r[2]*250); hit=None; g=GRAM(n)
        ask=[(k,d,0) for k,d in keys(r,n)]+([(('g',n[:3]),.1,1)]+[(('h',x),.1,2) for x in g] if g else [])
        for k,d,how in ask:
            for dy in(-1,0,1):
                for dx in(-1,0,1):
                    for o,m in index.get((cy+dy,cx+dx,k),()):
                        if o[8]==r[8] and (how==0 or (n in m if how==1 else m in n)) and KM(o,r)<d: hit=o; break
                    if hit: break
                if hit: break
            if hit: break
        if hit:
            dup+=1; hit[5]=hit[5] or r[5]; hit[6]=hit[6] or r[6]; hit[7]=hit[7] or r[7]; continue
        for k,_ in keys(r,n): index[(cy,cx,k)].append((r,n))
        if g:
            index[(cy,cx,('h',n[:3]))].append((r,n))
            for x in g: index[(cy,cx,('g',x))].append((r,n))
        keep.append(r)
    return keep,dup
# 経度で区切って分担する(境目をまたぐ重複はごくわずか)
xs=sorted(r[2] for r in R); cut=[xs[len(xs)*i//32] for i in range(1,32)]; band=[[] for _ in range(32)]
for r in R: band[bisect.bisect_right(cut,r[2])].append(r)
keep=[]; dup=0
with Pool() as pool:
    for a,b in pool.imap_unordered(dedupe,band,chunksize=1): keep+=a; dup+=b
keep.sort(key=lambda r:(r[2],r[1],r[0]))
log('重複',dup,'残り',len(keep))

# 「○○ △△店」の形で各地にある名前を、チェーン店とみなす
def stem(n):
    m=re.match(r'^(.+?)\s+\S*店$',n) or re.match(r'^(.{2,}?)(?:[一-龥ァ-ヶぁ-ん]{1,6})店$',n); return norm(m[1]) if m else None
full=Counter(norm(r[0]) for r in keep); branch=Counter(); heads=Counter()
for r in keep:
    m=re.match(r'^(\S+)\s+\S+店$',r[0]); 
    if m: branch[norm(m[1])]+=1
brand=Counter(norm(r[7]) for r in keep if r[7])
GENERIC={norm(x) for x in '居酒屋 カフェ ラーメン 焼肉 食堂 レストラン 喫茶 スナック 寿司 鮨 そば処 ホテル 旅館 民宿 中華料理 酒場 麺屋 らーめん 中華そば お好み焼き 炭火焼肉 大衆酒場 cafe bar the hotel'.split()}
CH={k for k,v in branch.items() if v>=10 and k not in GENERIC and len(k)>=2}|{k for k,v in brand.items() if v>=10 and len(k)>=3}
CHL=defaultdict(list)
for k in CH: CHL[k[:2]].append(k)
def chain(r):
    n=norm(r[0])
    if r[7] and brand[norm(r[7])]>=10: return True
    return any(n==k or n.startswith(k) and (n.endswith('店') or len(k)>=5) for k in CHL.get(n[:2],()))
C=[chain(r) for r in keep]; log('チェーン',sum(C),len(CH)); 

tiles=defaultdict(list)
for r,c in zip(keep,C):
    if bad(r[0],r[1],r[2]): continue   # 位置の誤りが分かっているもの
    k='i' if r[8] else 'f'; N=2**ZOOM[k]; x=int((r[2]+180)/360*N); y=int((1-math.asinh(math.tan(math.radians(r[1])))/math.pi)/2*N); tiles[(k,x,y)].append((r,c))
shutil.rmtree(OUT,ignore_errors=True); os.makedirs(OUT); size=[]
jd=lambda o,p: open(p,'w',encoding='utf8').write(json.dumps(o,ensure_ascii=False,separators=(',',':')))
for (k,x,y),v in tiles.items():
    N=2**ZOOM[k]
    v.sort(key=lambda a:(a[0][3],a[0][0])); oy=round(math.degrees(math.atan(math.sinh(math.pi*(1-2*(y+1)/N))))*1e5); ox=round((x/N*360-180)*1e5)
    o=dict(o=[oy,ox],n=[r[0] for r,_ in v],y=[round(r[1]*1e5)-oy for r,_ in v],x=[round(r[2]*1e5)-ox for r,_ in v],k=[LAB.index(r[3]) for r,_ in v],c=[i for i,(_,c) in enumerate(v) if c],w={i:r[5] for i,(r,_) in enumerate(v) if r[5]},t={i:r[6] for i,(r,_) in enumerate(v) if r[6]})
    size.append((jd(o,f'{OUT}/{k}-{x}-{y}.json'),len(v),k,x,y))
ver=open(D+'/VERSION').read().strip() if os.path.exists(D+'/VERSION') else ''
jd(dict(version=ver,zoom=ZOOM,groups=GROUPS,kinds=[[k,g] for k,g in KINDS.items()],count=[sum(not r[8] for r in keep),sum(r[8] for r in keep)],tiles=sorted(f'{k}-{x}-{y}' for k,x,y in tiles)),OUT+'/index.json')
log('タイル',len(tiles),'文字数',sum(s[0] for s in size),'最大',sorted(size)[-3:]); print(Counter(r[3] for r in keep).most_common(80))
print('サイト',sum(bool(r[5]) for r in keep),'電話',sum(bool(r[6]) for r in keep))
import random; random.seed(1)
def near(la,lo,km,k): 
    q=[(r,c) for r,c in zip(keep,C) if KM(r,(0,la,lo))<km]; print('--',len(q)); print(' / '.join(f"{r[0]}[{r[3]}{'*' if c else ''}]" for r,c in sorted(q,key=lambda a:a[0][3])[:k]))
if '-v' in sys.argv: near(32.7115,131.3078,.7,90); near(36.572,136.6665,.2,60); print(' '.join(sorted(CH,key=lambda k:-branch[k]-brand[k])[:160])); print(random.sample([r[0] for r,c in zip(keep,C) if c],50)); print(random.sample([(r[0],r[3]) for r,c in zip(keep,C) if not c],90))
