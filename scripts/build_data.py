"""全国の観光スポットと駅を public/data/*.json に書き出す。
使い方: python build_data.py <parquetフォルダ>   (README「データの作り直し」を参照)"""
import sys,json,math,re,unicodedata,time,os
from collections import Counter,defaultdict
import numpy as np, pyarrow as pa, pyarrow.parquet as pq, pyarrow.compute as pc
from scipy.spatial import cKDTree
D=sys.argv[1]; HERE=os.path.dirname(os.path.abspath(__file__)); OUT=HERE+'/../public/data'
T0=time.time(); log=lambda *a: print(f'[{time.time()-T0:5.1f}s]',*a,flush=True)

# id, 表示名, 大分類, 滞在分の目安
GENRES=[('temple','寺院','temple',35),('sekibutsu','石仏・磨崖仏','temple',20),
('shrine','神社','shrine',25),('inari','稲荷・天神・八幡','shrine',25),
('castle','城・城跡','castle',50),
('kofun','古墳・遺跡','historic',35),('house','古民家・洋館・近代建築','historic',40),('town','町並み・宿場','historic',60),
('industry','産業遺産','historic',40),('war','戦争遺跡','historic',30),('road','古道・峠・関所','historic',45),('oldbridge','名橋','historic',15),
('monument','石碑・記念碑','historic',10),('site','史跡・旧跡','historic',20),
('art','美術館','museum',80),('history','歴史・郷土資料館','museum',60),('science','科学・産業博物館','museum',80),('person','記念館・文学館','museum',50),('animal','動物園・水族館','museum',120),('museum','その他の博物館','museum',60),
('waterfall','滝','scenic',35),('gorge','渓谷','scenic',60),('coast','海岸・岬','scenic',35),('view','展望地','scenic',25),('lake','湖・池','scenic',30),('cave','洞窟','scenic',45),('tree','巨木','scenic',15),('rock','奇岩・巨石','scenic',20),('spring','湧水・名水','scenic',15),('lighthouse','灯台','scenic',25),('dam','ダム','scenic',25),
('garden','庭園','garden',45),('botanical','植物園・花の名所','garden',60),
('onsen','温泉・共同浴場','onsen',70)]
GI={g[0]:i for i,g in enumerate(GENRES)}
PREF=['','北海道','青森県','岩手県','宮城県','秋田県','山形県','福島県','茨城県','栃木県','群馬県','埼玉県','千葉県','東京都','神奈川県','新潟県','富山県','石川県','福井県','山梨県','長野県','岐阜県','静岡県','愛知県','三重県','滋賀県','京都府','大阪府','兵庫県','奈良県','和歌山県','鳥取県','島根県','岡山県','広島県','山口県','徳島県','香川県','愛媛県','高知県','福岡県','佐賀県','長崎県','熊本県','大分県','宮崎県','鹿児島県','沖縄県']

# 旧字体や中国語の字体で登録された名前(京都金閤寺、教王護國寺など)も、同じ名前とみなす
OLD=str.maketrans('國阁閤寶廣藏圓澤櫻馆宫东门园鸟龙岛桥禪觀觉濱邊嶽壽稻佛','国閣閣宝広蔵円沢桜館宮東門園鳥龍島橋禅観覚浜辺岳寿稲仏')
def norm(s): return re.sub(r'[\s・·,、。「」『』()\[\]【】〈〉《》\-‐―—–～~]','',unicodedata.normalize('NFKC',s or '')).replace('ヶ','ケ').replace('ヵ','カ').translate(OLD)
def clean(s):
    s=unicodedata.normalize('NFKC',s).replace('\u3000',' ').split(';')[0].strip()
    s=re.sub(r'\s*[\(（][A-Za-z0-9 ,.\'’\-āīūēōĀĪŪĒŌ&/]*[\)）]\s*$','',s)        # 末尾の英語併記を外す
    if re.search('[ぁ-んァ-ヶ一-龥]',s): s=re.sub(r"\s+[A-Za-zāīūēōĀĪŪĒŌ][A-Za-z .,'’\-āīūēōĀĪŪĒŌ]*$",'',s)
    return re.sub(r'\s+',' ',s)
JA=re.compile('[ぁ-んァ-ヶ一-龥]'); FOREIGN=re.compile('[\uac00-\ud7af\u0400-\u04ff]|风|岛|区级|门|馆|园|寺庙|瀑布|沙灘|海灘|公園內|國家|溫|澤溪')
NG=re.compile(r'児童館|図書館|仏壇|裏門$|駐車場|踏切|漁港|案内板|説明板|タイムシェア|駐輪|パーキング|トイレ|御手洗|売店|ショップ|(?<!茶)店$|本舗|株式会社|有限会社|\(株\)|㈱|\(有\)|合同会社|法人|組合|バス停|停留所|停車場|乗り?場$|事務所|事務局|案内所|管理所|役場|市役所|保育園|幼稚園|学校|学園|大学|病院|医院|クリニック|整骨|整体|鍼灸|接骨|ホテル|旅館|民宿|ゲストハウス|ペンション|カフェ|喫茶|レストラン|食堂|居酒屋|焼肉|ラーメン|美容|サロン|エステ|マンション|アパート|ハイツ|コーポ|団地|駅$|駅前|駅跡?ビル|インターチェンジ|[ISPJ][ACT]$|公民館|集会所|研究会|協会|協議会|実行委員会|保存会|ポスト$|郵便|マンホール|教室|スクール|道場|霊園|墓地|墓苑|霊廟管理|葬|斎場|セレモニー|納骨|自宅|実家|我が?家|うちの|の家$|ん[家ち]$|さんち|さん宅|様邸|マイホーム|別荘|自動車|建設|工務|不動産|商店|商会|酒場|スナック|キャバ|パチンコ|カラオケ|ネットカフェ|快活|撮影|閉店|閉館|閉業|休業|工事|営業所|出張所|支店|支部|支所|派出所|交番|警察|消防|自衛隊|駐屯地|基地局|ドコモ|中継局|変電所|浄水場|下水|ゴルフ|テニス|野球|グラウンド|体育館|プール|キャンプ|オートキャンプ|スキー|フィットネス|ジム$|放課後|デイサービス|介護|老人|福祉|イベント|フェス|祭り?$|大会|ライブ|ツアー|体験会|会場$|テスト|\d{4}年|[!！?？☆★♪♡♥〇○◯…]|です|ます$|した$|から見た|より望む|へ$|なう')
GENERIC={'庭','水族館','動物園','美術館','博物館','資料館','道標','古道','鳥居','本堂','観音堂','不動堂','山門','記念碑','石碑','歌碑','句碑','石仏','石塔','展望台','展望所','見晴台','海岸','灯台','滝','洞窟','井戸','慰霊碑','胸像','銅像','神社','寺院','城跡','古墳','遺跡','道祖神','温泉','露天風呂','庭園','日本庭園','洋館','住宅','大木','御神木','巨石','稲荷','地蔵','お地蔵さん','お寺','足湯','随神門','隨神門','鐘楼','手水舎','ギャラリー','防空壕','湧水','名水','一里塚','峠','清水'}
def genre(name,cat,tax,osm):
    g=genre0(name,cat,tax,osm)
    if not g or name in GENERIC: return None
    if re.search('橋$',name) and g!='oldbridge': return genre0(name,'bridge',None,osm) if cat=='bridge' and re.search('眼鏡橋|めがね橋|石橋|アーチ橋',name) else None
    if re.search('公園$|広場$|緑地$|山$|ビル$|交差点|踏切|漁港|案内板|説明板|町名案内|タイムシェア|道具|プラザ|跨線橋|架道橋|アクアパーク|信号|会館$',name) and g in('inari','shrine','temple','sekibutsu','road','industry','monument','site','house','town','spring','rock','view','art') and not re.search('展望公園$|高原|砂丘',name): return None
    if g=='animal' and not re.search('館|園|ランド|パーク|ワールド|センター|牧場|サファリ|アクアス|うみたまご|マリン',name): return None
    if g=='botanical' and re.search('湯$|風呂|ロード$|温泉',name): return None
    return g
def genre0(name,cat,tax,osm):
    n=name; h=lambda p: re.search(p,n)
    if h('古墳|貝塚|遺跡|環状列石|ストーンサークル|住居跡|横穴|石室|窯跡|国分寺跡|国分尼寺|国府跡|廃寺|官衙|埋蔵文化財'):
        return 'history' if h('資料館|博物館|センター$|展示館') else 'kofun'
    if h('城跡|城址|城趾|城阯|陣屋|砦|館跡|館址|曲輪|本丸|二の丸|天守|グスク|御?城$|大手門|追手門|櫓$') and not h('結城$|宮城$|茨城$|温泉'): return 'castle'
    if h('磨崖仏|摩崖仏|石仏|五百羅漢|石塔|宝篋印塔|五輪塔|国東塔|大仏|道祖神|庚申塔|地蔵|観音像|青面金剛'): return 'sekibutsu'
    if h('水族館|動物園|動物公園|サファリ|シーパラダイス|マリンワールド') or cat in('aquarium','zoo'): return 'animal'
    if h('美術館|アートミュージアム|美術博物館|ギャラリー|美術センター|彫刻の?森') : return 'art'
    if h('記念館|文学館|生家|旧居|生誕地|旧宅') : return 'person' if not h('生誕地') else 'monument'
    if h('科学館|科学博物館|自然史|恐竜|化石|プラネタリウム|天文台|鉄道博物館|鉄道資料館|産業技術|交通博物館|航空|宇宙|工場見学|地質|ジオパーク|自然博物館'): return 'science'
    if h('資料館|郷土館|民俗館|歴史館|博物館|史料館|考古館|伝承館|民藝館|民芸館|宝物館|宝物殿|歴史民俗|ふるさと館'): return 'history'
    if h('ミュージアム|展示館|陳列館') : return 'museum'
    if h('トーチカ|掩体|砲台|防空壕|特攻|戦跡|戦災|被爆|軍司令部|陸軍|海軍|要塞|地下壕|慰霊碑|平和の礎') : return 'war'
    if h('鉱山|銀山|金山跡|炭鉱|炭坑|坑口|竪坑|間歩|反射炉|製鉄|高炉|発電所跡|旧.*発電所|煉瓦窯|レンガ|煉瓦|隧道|旧.*トンネル|製糸|紡績|廃線|転車台|給水塔|閘門|水門跡|たたら|煙突|軌道跡|扇形車庫|塩田跡|疏水|用水') : return 'industry'
    if h('灯台|燈台|灯明台|常夜灯') or cat=='lighthouse': return 'lighthouse'
    if h('街道|古道|峠|関所|一里塚|本陣|道標|追分|参道|石畳|の道$|関跡') and not h('神社$|[^宿]寺$'):
        return 'road'
    if h('宿場|町並|街並|武家屋敷|茶屋街|伝統的建造物|蔵の街|の集落|集落$|小路$') : return 'town'
    if h('旧.+(住宅|邸|家|校舎|庁舎|銀行|役所|郵便局|教会|館|駅舎|本店|倉庫|病院|医院|学校)|家住宅|住宅$|洋館|異人館|曲家|曲り家|古民家|合掌造|武家|邸$|天主堂|教会堂|薬医門|芝居小屋|煉瓦館') : return 'house'
    if h('洞窟|鍾乳洞|風穴|氷穴|洞穴|洞門|溶岩洞|石灰洞|ガマ$|[^水]洞$') or osm=='cave_entrance': return 'cave'
    if h(r'[滝瀧]$|の滝|大滝|瀑布|ノ滝|[滝瀧][ \(]') and not h('神社|寺$|不動|橋|公園$|茶屋|町$') or cat=='waterfall' and h('[滝瀧]') or osm=='waterfall': return 'waterfall'
    if h('渓谷|渓流|峡$|溪|峡谷|渓$|瀞|甌穴') : return 'gorge'
    if h('湧水|名水|霊水|清水$|の水$|湧玉|井戸|の泉$|弘法水|御神水|水源$') or osm=='spring': return 'spring'
    if h('大?[杉楠桜松欅樫藤梅槇桧檜椎]$|大銀杏|大イチョウ|イチョウ$|ケヤキ$|クスノキ|大クス|の大木|巨木|御神木|老樹|夫婦杉|一本桜|しだれ桜|枝垂れ?桜|スギ$|の木$|カヤ$') and cat not in('buddhist_place_of_worship','religious_landmark') and not h('神社|寺') : return 'tree'
    if osm=='tree': return 'tree' if h('木|樹|杉|楠|桜|松|銀杏|欅|藤|梅|スギ|クス|サクラ|マツ|イチョウ|ケヤキ|カツラ|大') else None
    if h('岩$|石$|巨石|奇岩|柱状節理|玄武洞|材木岩|立神$|夫婦岩|屏風岩|の岩') or osm in('rock','stone'): return 'rock'
    if h('植物園|薬草園|バラ園|ばら園|ローズガーデン|梅林|梅園|花畑|あじさい|つつじ|菖蒲園|フラワー|花の|ハーブ園|桜堤|桜並木|千本桜|ひまわり|藤棚|花園$|温室'): return 'botanical'
    if h('庭園|枯山水|回遊式|御苑|名勝庭') or (cat=='garden' and h('園$|庭$')) or (osm=='garden' and h('園$|庭$|ガーデン')): return 'garden'
    if h('神社|神宮|大社|天満宮|八幡宮|稲荷|明神|権現|天神|宮$|社$|御嶽$|拝所|鳥居|東照宮|皇大神') :
        return 'inari' if h('稲荷|天満|天神|八幡') else 'shrine'
    if h(r'[寺院庵坊]$|寺[ \(]|本堂|五重塔|三重塔|多宝塔|観音|不動|薬師|阿弥陀|弁財天|弁天|毘沙門|山門|仁王門|鐘楼|寺跡|[^会]堂$|大師|札所|霊場|別院|本山'):
        if h('会堂|公会堂|食堂|講堂$'): return 'house' if h('公会堂|講堂') and cat in('historic_site',) else None
        if cat in('arts_and_entertainment','cultural_center','wellness_service','park'): return None
        return 'temple'
    if cat=='shrine_tax': return None if not JA.search(n) else 'shrine' if h('[社宮神様]') else None
    if h('岬|崎$|鼻$|海岸|海浜|浜$|浦$|ビーチ|海水浴場|海食|断崖|海中公園') and cat not in('buddhist_place_of_worship',) or osm in('cape','beach'):
        return 'coast' if osm!='cape' or h('岬|崎|鼻|ノ|埼') else None
    if h('展望台|展望所|展望塔|展望広場|展望公園|見晴|ビューポイント|パノラマ|物見|望楼|タワー$|の丘$|夜景|眺望') or osm=='viewpoint': return 'view'
    if osm=='dam' or (h('ダム$') and cat in('geographic_entities','lake')): return 'dam'
    if osm in('lake','geyser') or (cat=='lake' and h('[湖沼池潟]$')): return 'spring' if osm=='geyser' else 'lake'
    if h('湿原|高原|砂丘|棚田|千枚田|カルスト|カルデラ|火口') : return 'view'
    if osm=='bridge' or (cat=='bridge' and h('眼鏡橋|めがね橋|石橋|アーチ橋|かずら橋|太鼓橋|沈下橋|流れ橋|屋根付橋|錦帯橋|吊り?橋|潜水橋')): return 'oldbridge'
    if cat in('hot_springs','onsen_tax') or osm=='hot_spring' : return 'onsen' if h('湯|温泉|浴場') else None
    if h('歌碑|句碑|詩碑|文学碑|記念碑|顕彰碑|石碑|の碑|碑$|之碑|銅像|胸像|の像$|モニュメント|生誕|発祥|終焉の地|首塚|塚$|墓$|之地|ゆかりの地') : return 'monument'
    if cat=='historic_site' : return 'site' if h('跡|址|趾|史跡|旧|古|御?殿|門$|井$|石|塚|蔵$|屋敷|堀|塁|楼|番所|会所|奉行所|伝説|伝承|遺構|処刑|古戦場|古城|史') else None
    if cat=='museum_hist': return 'history'
    if cat=='museum_art' : return 'art' if h('館|美術') else None
    if cat=='museum' and h('館$|館 ') : return 'museum'
    return None

log('読み込み')
t=pq.read_table(D+'/places.parquet',columns=['geometry','confidence','websites','names','basic_category','taxonomy','addresses','operating_status'])
a0=pc.list_element(pc.if_else(pc.greater(pc.fill_null(pc.list_value_length(t['addresses']),0),0),t['addresses'],pa.scalar([{'country':None}],t['addresses'].type)),0)
country=pc.struct_field(a0,'country'); t=t.append_column('loc',pc.struct_field(a0,'locality')).append_column('reg',pc.struct_field(a0,'region'))
t=t.filter(pc.fill_null(pc.equal(country,'JP'),False)).drop(['addresses']).combine_chunks()
xy=np.frombuffer(b''.join(t['geometry'].to_pylist()),dtype=np.dtype([('h','V5'),('x','<f8'),('y','<f8')])); LON=xy['x'];LAT=xy['y']
prim=pc.struct_field(t['names'],'primary').to_pylist(); loc=t['loc'].to_pylist(); reg=t['reg'].to_pylist(); conf=t['confidence'].to_numpy()
cats=t['basic_category'].to_pylist(); taxp=pc.struct_field(t['taxonomy'],'primary').to_pylist()
log('国内の施設',len(prim))

# 市区町村・都道府県を近傍から補う
P=np.c_[LAT,LON*math.cos(math.radians(36))]
ri=np.array([i for i,r in enumerate(reg) if r and r[:3]=='JP-']); rv=np.array([int(reg[i][3:]) for i in ri])
LR=re.compile(r'^[ぁ-んァ-ヶ一-龥々]+[市区町村]$'); li=np.array([i for i,l in enumerate(loc) if l and LR.match(l)])
sub=np.random.default_rng(0).permutation(len(ri))[:400000]; rtree=cKDTree(P[ri[sub]]); rsub=rv[sub]
sub=np.random.default_rng(1).permutation(len(li))[:700000]; ltree=cKDTree(P[li[sub]]); lsub=[loc[li[k]] for k in sub]
log('地域索引')

cand=[]  # name,lat,lon,genre,conf,web,wikidata,osm
CAT={'historic_site','buddhist_place_of_worship','religious_landmark','museum','monument','hot_springs','castle','garden','waterfall','beach','national_park','nature_reserve','aquarium','zoo','place_of_worship','cultural_center','bridge','mountain','lake','island','geographic_entities','science_attraction','art_gallery','park','river','forest','arts_and_entertainment','lighthouse','fort','recreational_trail_or_path','wellness_service','religious_organization'}
webs=t['websites']; st=t['operating_status'].to_pylist(); rej=Counter()
for i,c in enumerate(cats):
    if c not in CAT or conf[i]<.6 or st[i]=='permanently_closed': continue
    x=taxp[i]
    if c=='wellness_service':
        if x not in('onsen','public_bath_house'): continue
        c='onsen_tax'
    if x=='shrine': c='shrine_tax'
    if x=='history_museum' or x=='community_museum': c='museum_hist'
    if c=='museum' and x and 'art_museum' in x: c='museum_art'
    raw=prim[i]
    if not raw or FOREIGN.search(raw): continue
    n=clean(raw)
    if not JA.search(n) or len(n)<2 or len(n)>26 or NG.search(n): rej['名前']+=1; continue
    g=genre(n,c,x,None)
    if not g: rej['分類なし']+=1; continue
    # 分類と名前が食い違いやすいカテゴリは名前の根拠を強く求める
    if c in('park','river','mountain','arts_and_entertainment','cultural_center','recreational_trail_or_path','geographic_entities','religious_organization','art_gallery') and conf[i]<.75: continue
    if c=='art_gallery' and '館' not in n: continue
    cand.append([n,float(LAT[i]),float(LON[i]),g,float(conf[i]),i,0,0])
log('施設由来',len(cand),dict(rej))
def injp(la,lo): return not((lo<129.15 and la>33.9)or(lo<130.7 and la>34.9)or(lo<135 and la>37.6)or(lo<127.3 and la>31.5)or(la>45.6)or(lo>145.3 and la>43.75)or(lo>145.83))
OSM={'land':{'tree','rock','stone','cave_entrance','beach'},'water':{'waterfall','spring','hot_spring','cape','lake','geyser'},'infrastructure':{'viewpoint','dam','bridge'},'land_use':{'religious','garden','zoo','protected'}}
stations=[]
for f,cl in OSM.items():
    tt=pq.read_table(f'{D}/{f}.parquet',columns=['names','class','bbox','wikidata','source_tags'],filters=[('class','in',list(cl|({'railway_station','subway_station','ferry_terminal'} if f=='infrastructure' else set())))])
    for r in tt.to_pylist():
        nm=dict(r['names'].get('common') or []).get('ja') or r['names']['primary']; b=r['bbox']; k=r['class']; la=(b['ymin']+b['ymax'])/2; lo=(b['xmin']+b['xmax'])/2
        if not nm or not injp(la,lo) or re.search('[\uac00-\ud7af\u0400-\u04ff]',nm): continue
        n=clean(nm)
        if not JA.search(n) or len(n)>26: continue
        if k.endswith('station') or k=='ferry_terminal': stations.append((re.sub('駅$','',n) if k!='ferry_terminal' else n,la,lo,1 if k=='ferry_terminal' else 0)); continue
        tags=dict(r['source_tags'] or [])
        if k=='bridge' and (not r['wikidata'] or not tags.get('wikipedia') or tags.get('railway') or tags.get('highway') in('motorway','trunk','primary','motorway_link') or re.search('線$|道路|自動車道|ジャンクション|国道|高架|通り?$|バイパス|歩道橋',n)): continue
        if k in('religious','garden') and not re.search('[寺院社宮園庭堂]$',n): continue
        if NG.search(n) or FOREIGN.search(n): continue
        g=genre(n,'',None,k)
        if g: cand.append([n,la,lo,g,.9,None,1 if r['wikidata'] else 0,1])
log('OSMを追加',len(cand),'駅',len(stations))

# 厳選スポット
over={}
for l in open(HERE+'/overrides.txt',encoding='utf8'):
    if l.strip() and l[0]!='#': n,a,b,_=l.rstrip('\n').split('|'); over[n]=(float(a),float(b))
m={r['name']:r['m'] for r in json.load(open(D+'/curated_match.json',encoding='utf8'))}
cur=[]
for l in open(HERE+'/curated.txt',encoding='utf8'):
    if l[0]=='#' or not l.strip(): continue
    n,cat,pref,la,lo,pop,stay,desc,al=l.rstrip('\n').split('|')
    c=over.get(n) or (m[n]['lat'],m[n]['lon'])
    nm=re.sub(r'\((鎌倉|奈良|高山)\)','',n)
    g=genre(nm,'',None,None); grp={x[0]:x[2] for x in GENRES}
    dflt={'temple':'temple','shrine':'shrine','castle':'castle','historic':'house','museum':'museum','scenic':'view','garden':'garden','onsen':'onsen'}
    if not g or grp[g]!=cat: g=dflt[cat]
    cur.append(dict(n=nm,la=c[0],lo=c[1],g=g,pref=pref,pop=int(pop),stay=int(stay),d=desc,al=[x for x in al.split(',') if x]))
log('厳選',len(cur))

def km(a,b,c,d): return 6371*math.hypot(math.radians(d-b)*math.cos(math.radians((a+c)/2)),math.radians(c-a))
CELL=200
# 知名度の手がかり: 周辺の店や駐車場などが、その名前をどれだけ含むか
cg=defaultdict(list); need=set()
for c in cand:
    y,x=int(c[1]*CELL),int(c[2]*CELL); need|={(y+i,x+j) for i in(-1,0,1) for j in(-1,0,1)}
yy=(LAT*CELL).astype(int).tolist(); xx=(LON*CELL).astype(int).tolist()
for i,k in enumerate(zip(yy,xx)):
    if k in need and prim[i]: cg[k].append(prim[i])
log('知名度索引')
# 並び: OSM+wikidata, 信頼度 を優先して重複をまとめる
cand.sort(key=lambda c:(-c[6],-c[4],len(c[0])))
SUFFIX=re.compile(r'(本堂|山門|仁王門|鐘楼|三門|総門|中門|参道|境内|入口|正門|社務所|寺務所|庫裏|手水舎|拝殿|本殿|絵馬殿|鳥居|授与所|境内社|駐車|裏門|表門|宝物殿|宝物館|前|内)$')
curN=[(norm(x),c) for c in cur for x in [c['n']]+c['al'] if len(norm(x))>2]
generic={'妙心寺','長谷寺','善光寺','清水寺','円覚寺','千光寺','薬師寺','東照宮','中岳','上社本宮','時計台','建長寺','報国寺','日本寺','内宮','外宮','一の湯','大湯','修善寺','善通寺','東寺','松陰神社','白鬚神社','金の湯','久遠寺','毛越寺','新勝寺','箱根神社','青島神社','竹林寺','南禅寺','天龍寺','平等院','輪王寺','四天王寺','阿蘇神社','興福寺','後楽園','観音','恐山','奥之院','高山寺'}
near=defaultdict(list); out=[]
for c in cur: near[(int(c['la']*100),int(c['lo']*100))].append((norm(c['n']),c['la'],c['lo'],c)); 
drop=Counter()
curTree=cKDTree(np.array([[c['la'],c['lo']*.81] for c in cur]))
curAl=[[k for k in [norm(x) for x in [c['n']]+c['al']] if len(k)>1] for c in cur]
far=[(k,c) for k,c in curN if k not in generic and c['pop']>=2]
farRe=re.compile('|'.join(sorted({re.escape(k) for k,c in far},key=len,reverse=True)))
farC=defaultdict(list); REGION=re.compile('^(?:日本|京都|奈良|大阪|鎌倉|東京|神戸|金沢|日光|広島|国宝)')
for k,c in far: farC[k].append(c)
for c in cand:
    k=norm(c[0]); la,lo=c[1],c[2]; dup=sub=False
    for q in curTree.query_ball_point([la,lo*.81],.012):       # 厳選スポットの構成要素・同一物
        d=km(la,lo,cur[q]['la'],cur[q]['lo'])
        # 「妙心寺 桂春院」のような塔頭は、別の見どころとして残す
        sub=sub or c[3]=='temple' and any(re.fullmatch(re.escape(a)+r'(?:塔頭)?(?!本院|奥の院|奥之院)[一-龥]{2,4}[院庵軒]',k) for a in curAl[q])
        if not sub and any((a in k or (k in a and len(k)>2)) and d<1.1 for a in curAl[q]): dup=True;break
    if dup: drop['厳選と重複']+=1; continue
    ja=re.sub('[A-Za-z]+','',k) if re.search('[ぁ-ん一-龥]',k) else k   # 「Nijo Castle 二条城」は二条城として比べる
    mm=farRe.search(ja)
    # 名前がそっくり同じなら1.1km、前後に語が付くなら3kmより離れていれば、位置違いとみなす
    if mm and len(mm.group())>=len(ja)-3 and min(km(la,lo,q['la'],q['lo']) for q in farC[mm.group()])>(1.1 if mm.group()==REGION.sub('',ja) else 3): drop['位置違いの有名地']+=1; continue
    y,x=int(la*100),int(lo*100); base=SUFFIX.sub('',k)
    for i in(-1,0,1):
        for j in(-1,0,1):
            for (kk,a,b,ref) in near.get((y+i,x+j),[]):
                if sub and isinstance(ref,dict): continue   # 厳選スポット本体とは別の塔頭
                d=km(la,lo,a,b)
                if d<.6 and (kk==k or kk==base) or d<.3 and len(kk)>2 and (kk in k or k in kk): dup=True;break
            if dup: break
        if dup: break
    if dup: drop['近接重複']+=1; continue
    near[(y,x)].append((k,la,lo,c)); out.append(c)
log('重複整理後',len(out),dict(drop))
Q=np.array([[c[1],c[2]*math.cos(math.radians(36))] for c in out]); C=np.array([[c['la'],c['lo']*math.cos(math.radians(36))] for c in cur])
def region(X):
    _,a=rtree.query(X,k=7,workers=-1); _,b=ltree.query(X,k=7,workers=-1)
    def muni(l):   # 「京都市」とだけ書かれた住所より、区まで書かれたものを採る
        top=Counter(l).most_common(1)[0][0]; ward=Counter(x for x in l if x.startswith(top) and x!=top) if top.endswith('市') else None
        return ward.most_common(1)[0][0] if ward else top
    return [PREF[np.bincount(rsub[r]).argmax()] for r in a],[muni([lsub[q] for q in r]) for r in b]
pr,mu=region(Q); cpr,cmu=region(C)
for c,p in zip(cur,cpr):
    if p!=c['pref']: print('  県の不一致',c['n'],c['pref'],p)
log('地域付け')
SOC=re.compile('facebook|instagram|twitter|x\\.com|tabelog|jalan|rakuten|ameblo|blog|youtube|tripadvisor|hotpepper|navitime|mapion|wikipedia|google|goo\\.gl|line\\.me|retty|booking|loco\\.yahoo|ekiten|itp\\.ne|4travel|foursquare|note\\.com|peraichi')
def web(i):
    if i is None: return ''
    w=webs[i].as_py() or []
    for u in w:
        if u.startswith('http') and not SOC.search(u) and len(u)<90: return u.split('?')[0]
    return ''
# 厳選スポットの公式サイト: 同じ名前で登録された施設が挙げる、最も多いサイト
webmap={l.split('|')[0]:l.rstrip('\n').split('|')[1] for l in open(HERE+'/curated_web.txt',encoding='utf8') if l.strip() and l[0]!='#'} if os.path.exists(HERE+'/curated_web.txt') else {}
want=defaultdict(list)
for q,c in enumerate(cur):
    for i in range(-3,4):
        for j2 in range(-3,4): want[(int(c['la']*CELL)+i,int(c['lo']*CELL)+j2)].append(q)
votes=[Counter() for _ in cur]
for i,k in enumerate(zip(yy,xx)):
    if k in want and prim[i]:
        nn=norm(prim[i])
        for q in want[k]:
            if nn in curAl[q]:
                w=web(i)
                if w: votes[q][w]+=1
for q,c in enumerate(cur):
    c['web']=webmap.get(c['n']) if c['n'] in webmap else (votes[q].most_common(1)[0][0] if votes[q] else '')
fame=[]
for c in out:
    k=c[0]; y,x=int(c[1]*CELL),int(c[2]*CELL); s=0
    if len(k)>=3:
        for i in(-1,0,1):
            for j in(-1,0,1): s+=sum(1 for z in cg.get((y+i,x+j),()) if k in z)
    fame.append(min(9,(s-(0 if c[7] else 1)) + 3*c[6]))
log('知名度')
muni=sorted({(p,m) for p,m in zip(pr+cpr,mu+cmu)}); mi={v:i for i,v in enumerate(muni)}
order=sorted(range(len(out)),key=lambda i:(mi[(pr[i],mu[i])],out[i][0]))
o=[out[i] for i in order]
W={}
for j,c in enumerate(o):
    w=web(c[5])
    if w: W[j]=w
def slug(s): return re.sub(r'\s','',s)
data=dict(version=open(D+'/VERSION').read().strip(),muni=[p+m for p,m in muni],
 n=[c[0] for c in o],y=[round(c[1]*1e5) for c in o],x=[round(c[2]*1e5) for c in o],g=[GI[c[3]] for c in o],
 m=[mi[(pr[i],mu[i])] for i in order],f=[max(0,fame[i]) for i in order],c=[2 if c[7] or c[4]>=.9 else 1 if c[4]>=.75 else 0 for c in o],w=W)
jd=lambda x,f: (json.dump(x,open(f'{OUT}/{f}','w',encoding='utf8'),ensure_ascii=False,separators=(',',':')),print('   ',f,os.path.getsize(f'{OUT}/{f}')//1024,'KB'))
os.makedirs(OUT,exist_ok=True); jd(data,'spots.json')
jd(dict(genres=[dict(id=a,label=b,group=c,stay=d) for a,b,c,d in GENRES],
 spots=[dict(id='c:'+c['n']+(':'+c['pref'] if sum(z['n']==c['n'] for z in cur)>1 else ''),name=c['n'],lat=round(c['la'],5),lon=round(c['lo'],5),genre=c['g'],area=c['pref']+(cmu[i] if cpr[i]==c['pref'] else ''),pop=c['pop'],stay=c['stay'],desc=c['d'],alias=c['al'],**({'web':c['web']} if c['web'] else {})) for i,c in enumerate(cur)]),'curated.json')
stations.sort(); S=[]; sg=defaultdict(list)
for n,la,lo,k in stations:
    key=(n,int(la*50),int(lo*50))
    if any(km(la,lo,a,b)<.7 for i in(-1,0,1) for j in(-1,0,1) for a,b in sg.get((n,key[1]+i,key[2]+j),[])): continue
    sg[key].append((la,lo)); S.append((n,la,lo,k))
spr,_=region(np.array([[s[1],s[2]*math.cos(math.radians(36))] for s in S]))
jd(dict(n=[s[0] for s in S],y=[round(s[1]*1e5) for s in S],x=[round(s[2]*1e5) for s in S],p=[PREF.index(p) for p in spr],k=[s[3] for s in S]),'stations.json')
log('完了',len(o),'駅',len(S))
import random; random.seed(3); by=defaultdict(list)
for c,f in zip(o,data['f']): by[c[3]].append(f'{c[0]}({f})')
for g in GENRES: print(f"{g[1]} {len(by[g[0]])}:",' / '.join(random.sample(by[g[0]],min(9,len(by[g[0]])))))
