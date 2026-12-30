"""全国の場所を名前や種類で探すためのデータを public/data/find/ に書き出す。飲食店と宿は build_shops.py の結果を使うので、clean_names.py のあとに実行する。
使い方: python build_places.py <fetch_overture.py の保存先> <fetch_osm.py の保存先> <fetch_fame.py の保存先> [-v]
  t-*.json 地域ごとの一覧(飲食店と宿を除く)。混んだ所ほど細かく区切る。近くの場所を探すときに読む
  n-*.txt  名前の見出し順に並べた全国の一覧。名前、位置、種類、市区町村
  s-*.json 当てはまる場所が多すぎる見出し(「イオン」など)の、おもなもの
  famous.json よく知られた場所。別の呼び名、読み、目立ちやすさ付き。打ち始めた言葉から、全国の有名な場所をすぐ出すために使う
  index.json 種類、市区町村、区切りの一覧"""
import sys,os,re,json,glob,math,shutil,time,unicodedata,bisect
from collections import Counter,defaultdict
from multiprocessing import Pool
import numpy as np, pyarrow.parquet as pq
from scipy.spatial import cKDTree
from drop_places import bad
from names import JA,KANA,KM,clean,usable,fold,fame,PREF
D,O,F=[a for a in sys.argv[1:] if a[0]!='-'][:3]; HERE=os.path.dirname(os.path.abspath(__file__)); PUB=HERE+'/../public/data'; OUT=PUB+'/find'
T0=time.time(); log=lambda *a: print(f'[{time.time()-T0:5.1f}s]',*a,flush=True)

# 種類の名前 -> (印の区分, 目立ちやすさ)
KIND={}
def K(kind,w,names):
    for n in names.split(): KIND[n]=(kind,w)
K('buy',3,'ショッピングモール 百貨店 アウトレット'); K('buy',2,'スーパー 家電量販店 ホームセンター ディスカウントストア 市場 道の駅'); K('buy',1,'コンビニ ドラッグストア 書店 衣料品店 家具・雑貨店 スポーツ用品店 おもちゃ店 みやげ・贈り物 食品店 酒店 花店 眼鏡店 時計・宝飾店 靴店 自転車店 携帯電話店 楽器店 リサイクルショップ 文具店 ペットショップ 店')
K('med',3,'病院'); K('med',1,'クリニック 歯科 薬局 眼科 小児科 整骨・鍼灸 動物病院 医療施設 介護・福祉施設')
K('car',1,'ガソリンスタンド 駐車場 充電スタンド レンタカー 車の販売・整備 洗車場 駐輪場 シェアサイクル'); K('bus',3,'空港'); K('bus',2,'サービスエリア パーキングエリア インターチェンジ バスターミナル フェリーのりば 港・マリーナ'); K('bus',1,'バス停 タクシー 交通施設')
K('etc',3,'大学 スタジアム・競技場 遊園地 動物園 水族館 展示場・ホール'); K('etc',2,'役所 図書館 高校 美術館・博物館 劇場 映画館 スポーツ施設 ゴルフ場 スキー場 公園 警察署・交番 裁判所 温浴施設 商業ビル 観光地'); K('etc',1,'郵便局 銀行 ATM 小学校 中学校 学校 幼稚園・保育園 専門学校 塾・習い事 公民館 消防署 官公庁 ジム プール カラオケ ゲームセンター 美容室・サロン クリーニング・コインランドリー 教会 寺社 墓地・斎場 会社 工場 建物 マンション 団体 橋 山 川・湖 海辺 滝 塔 農園 ギャラリー イベント会場 宅配・倉庫 ネットカフェ 施設')
K('etc',1,'史跡 像・作品'); K('wc',1,'トイレ'); K('food',1,'飲食店'); K('cafe',1,'カフェ'); K('bar',1,'酒場'); K('inn',2,'宿 キャンプ場')

OV={}
def V(k,s):
    for x in s.split(): OV[x]=k
V('ショッピングモール','shopping_mall'); V('百貨店','department_store'); V('スーパー','superstore warehouse_club_store'); V('コンビニ','convenience_store'); V('家電量販店','electronics_store'); V('ホームセンター','hardware_home_and_garden_store'); V('ディスカウントストア','discount_store'); V('市場','market farmers_market'); V('ドラッグストア','pharmacy_and_drug_store'); V('書店','books_music_and_video_store'); V('衣料品店','fashion_and_apparel_store'); V('スポーツ用品店','sporting_goods_store'); V('おもちゃ店','toys_and_games_store'); V('みやげ・贈り物','flowers_and_gifts_store arts_crafts_and_hobby_store'); V('食品店','food_and_beverage_store'); V('楽器店','musical_instrument_and_pro_audio_store'); V('リサイクルショップ','second_hand_store'); V('文具店','office_supply_store'); V('ペットショップ','animal_and_pet_store'); V('店','shopping specialty_store personal_care_and_beauty_store kiosk vehicle_parts_store')
V('病院','hospital specialty_hospital general_hospital'); V('歯科','dental_clinic'); V('眼科','vision_or_eye_care_clinic'); V('小児科','pediatric_clinic'); V('整骨・鍼灸','complementary_and_alternative_medicine physical_medicine_and_rehabilitation'); V('動物病院','animal_or_pet_service'); V('クリニック','health_care specialized_health_care primary_care_or_general_clinic outpatient_care_facility surgery medical_service behavioral_or_mental_health_clinic reproductive_perinatal_and_womens_care specialized_medical_facility walk_in_clinic urgent_care_clinic emergency_department emergency_or_urgent_care_facility'); V('医療施設','diagnostics_imaging_or_lab_service'); V('介護・福祉施設','senior_living_facility')
V('ガソリンスタンド','gas_station fueling_station'); V('駐車場','parking'); V('充電スタンド','ev_charging_station'); V('車の販売・整備','automotive_service auto_dealer vehicle_dealer vehicle_service'); V('空港','airport'); V('交通施設','public_transit_facility_or_service travel_and_transportation ground_transport_facility_or_service air_transport_facility_or_service rail_facility_or_service ferry_service rest_stop'); V('タクシー','taxi_or_ride_share_service'); V('港・マリーナ','marina pier')
V('大学','college_university'); V('高校','high_school'); V('中学校','middle_school'); V('小学校','elementary_school'); V('幼稚園・保育園','preschool kindergarten'); V('専門学校','specialty_school'); V('学校','education place_of_learning campus_building academy educational_facility'); V('塾・習い事','tutoring_service educational_service'); V('スタジアム・競技場','stadium_arena'); V('遊園地','amusement_park'); V('動物園','zoo'); V('水族館','aquarium'); V('展示場・ホール','fairgrounds performing_arts_venue'); V('劇場','theatre_venue music_venue comedy_club'); V('映画館','movie_theater'); V('図書館','library'); V('美術館・博物館','museum planetarium science_attraction'); V('ギャラリー','art_gallery arts_and_crafts_space'); V('スポーツ施設','sport_or_fitness_facility sports_and_recreation sport_court sport_field skating_rink skate_park'); V('ゴルフ場','golf_course country_club'); V('ジム','gym fitness_studio'); V('プール','swimming_pool'); V('公園','park playground dog_park garden public_plaza'); V('温浴施設','hot_springs'); V('カラオケ','karaoke'); V('ゲームセンター','arcade gaming_venue casino')
V('役所','government_office government_department community_and_government civic_center'); V('公民館','community_center cultural_center'); V('警察署・交番','police_station'); V('消防署','fire_station'); V('裁判所','courthouse'); V('郵便局','post_office'); V('宅配・倉庫','shipping_or_delivery_service storage_facility'); V('銀行','bank_or_credit_union'); V('ATM','atm'); V('トイレ','public_restroom'); V('美容室・サロン','personal_or_beauty_service wellness_service'); V('クリーニング・コインランドリー','laundry_service'); V('教会','christian_place_of_worship'); V('寺社','buddhist_place_of_worship place_of_worship religious_landmark'); V('墓地・斎場','cemetery'); V('橋','bridge'); V('山','mountain'); V('川・湖','river lake'); V('海辺','beach'); V('滝','waterfall'); V('農園','farm'); V('塔','lighthouse'); V('マンション','condominium apartment'); V('工場','manufacturer industrial_facility_or_service'); V('イベント会場','event_or_party_service event_venue'); V('観光地','historic_site monument castle memorial_site amusement_attraction')
V('団体','social_or_community_service civic_organization religious_organization political_organization labor_union youth_organization'); V('会社','rental_service professional_service home_service real_estate_service building_or_construction_service corporate_or_business_office supplier_or_distributor financial_service travel_service b2b_service b2b_transportation_and_storage_service media_service technical_service printing_service design_service attorney_or_law_firm legal_service family_service agricultural_service wholesaler b2b_office_and_professional_service b2b_industrial_and_machine_service housing_or_property_service radio_station television_station research_institute')
# 名前を見れば分かる種類。元の分類より確か
BY=[(re.compile(p),k) for p,k in [('(?:イオン銀行|セブン銀行|ローソン銀行|イーネット)(?:ATM)?$|ATM','ATM'),('シャトルバス乗り?場|高速バス乗り?場','バス停'),('郵便局$|^ゆうちょ','郵便局'),('バス停$|停留所$','バス停'),('[^っ]駐車場|パーキング$|^(?:タイムズ|リパーク|三井のリパーク|NPC24H)','駐車場'),('駐輪場','駐輪場'),('公衆トイレ|公衆便所','トイレ'),('コインランドリー','クリーニング・コインランドリー'),('ヤマダデンキ|ヨドバシカメラ|ビックカメラ|ケーズデンキ|エディオン|ジョーシン|ヤマダ電機|ベスト電器|ノジマ','家電量販店'),('カラオケ','カラオケ'),('歯科|デンタル','歯科'),('薬局','薬局'),('眼科','眼科'),('接骨院|整骨院|鍼灸|整体','整骨・鍼灸'),('動物病院','動物病院'),('コンタクト|メガネ|眼鏡','眼鏡店'),('レンタカー','レンタカー'),('ネットカフェ|まんが喫茶|漫画喫茶|快活CLUB','ネットカフェ'),('道の駅','道の駅'),('(?:SA|サービスエリア)$','サービスエリア'),('(?:PA|パーキングエリア)$','パーキングエリア'),('保育園$|幼稚園$|こども園$|保育所$','幼稚園・保育園'),('小学校$','小学校'),('中学校$','中学校'),('高等学校$|高校$','高校'),('(?:市役所|区役所|町役場|村役場|県庁|府庁|都庁|道庁)$','役所'),('交番$|駐在所$|警察署$','警察署・交番'),('スーパー銭湯|健康ランド','温浴施設'),('自転車','自転車店'),('アウトレット(?:パーク|モール)','アウトレット'),('^(?:イオン|イトーヨーカドー|西友|ライフ|マックスバリュ|業務スーパー|オーケー|成城石井)','スーパー')]]
OS={}
def S(k,s):
    for x in s.split(): OS[x]=k
A=lambda key,s: ' '.join(f'{key}={x}' for x in s.split())
S('病院',A('amenity','hospital')+' healthcare=hospital'); S('クリニック',A('amenity','clinic doctors')+' '+A('healthcare','clinic doctor')); S('歯科','amenity=dentist healthcare=dentist'); S('薬局','amenity=pharmacy healthcare=pharmacy'); S('動物病院','amenity=veterinary'); S('介護・福祉施設','amenity=social_facility amenity=nursing_home'); S('幼稚園・保育園','amenity=kindergarten amenity=childcare'); S('学校','amenity=school landuse=education building=school'); S('大学','amenity=university building=university'); S('専門学校','amenity=college'); S('塾・習い事','amenity=prep_school amenity=language_school amenity=music_school amenity=driving_school amenity=dojo amenity=dancing_school')
S('図書館','amenity=library'); S('役所','amenity=townhall'); S('郵便局','amenity=post_office'); S('警察署・交番','amenity=police'); S('消防署','amenity=fire_station'); S('裁判所','amenity=courthouse'); S('公民館','amenity=community_centre'); S('銀行','amenity=bank'); S('ATM','amenity=atm'); S('駐車場','amenity=parking'); S('駐輪場','amenity=motorcycle_parking'); S('ガソリンスタンド','amenity=fuel'); S('充電スタンド','amenity=charging_station'); S('レンタカー','amenity=car_rental'); S('シェアサイクル','amenity=bicycle_rental'); S('洗車場','amenity=car_wash'); S('トイレ','amenity=toilets'); S('寺社','amenity=place_of_worship building=temple building=shrine'); S('映画館','amenity=cinema'); S('劇場','amenity=theatre amenity=arts_centre amenity=music_venue'); S('展示場・ホール','amenity=conference_centre amenity=exhibition_centre'); S('イベント会場','amenity=events_venue'); S('バスターミナル','amenity=bus_station'); S('フェリーのりば','amenity=ferry_terminal'); S('タクシー','amenity=taxi'); S('市場','amenity=marketplace'); S('温浴施設','amenity=public_bath leisure=sauna'); S('カラオケ','amenity=karaoke_box amenity=karaoke'); S('ネットカフェ','amenity=internet_cafe'); S('墓地・斎場','amenity=crematorium amenity=funeral_hall amenity=grave_yard landuse=cemetery'); S('飲食店','amenity=restaurant amenity=fast_food amenity=food_court'); S('カフェ','amenity=cafe amenity=ice_cream'); S('酒場','amenity=bar amenity=pub amenity=biergarten')
S('ショッピングモール','shop=mall'); S('百貨店','shop=department_store'); S('スーパー','shop=supermarket shop=wholesale'); S('コンビニ','shop=convenience'); S('ドラッグストア','shop=chemist'); S('家電量販店','shop=electronics shop=appliance'); S('ホームセンター','shop=doityourself shop=hardware'); S('ディスカウントストア','shop=variety_store'); S('書店','shop=books'); S('衣料品店','shop=clothes shop=fashion shop=boutique'); S('家具・雑貨店','shop=furniture shop=interior_decoration shop=houseware'); S('スポーツ用品店','shop=sports shop=outdoor'); S('おもちゃ店','shop=toys'); S('みやげ・贈り物','shop=gift'); S('食品店','shop=greengrocer shop=butcher shop=seafood shop=deli shop=bakery shop=confectionery shop=pastry shop=farm shop=tea shop=rice'); S('酒店','shop=alcohol shop=wine shop=beverages'); S('花店','shop=florist'); S('眼鏡店','shop=optician'); S('時計・宝飾店','shop=jewelry shop=watches'); S('靴店','shop=shoes'); S('自転車店','shop=bicycle'); S('携帯電話店','shop=mobile_phone'); S('楽器店','shop=musical_instrument'); S('リサイクルショップ','shop=second_hand'); S('文具店','shop=stationery'); S('ペットショップ','shop=pet'); S('車の販売・整備','shop=car shop=car_repair shop=tyres shop=motorcycle shop=car_parts'); S('美容室・サロン','shop=hairdresser shop=beauty shop=massage shop=cosmetics'); S('クリーニング・コインランドリー','shop=laundry shop=dry_cleaning')
S('宿',A('tourism','hotel hostel motel guest_house apartment chalet alpine_hut')+' building=hotel'); S('キャンプ場','tourism=camp_site tourism=caravan_site'); S('美術館・博物館','tourism=museum'); S('ギャラリー','tourism=gallery'); S('遊園地','tourism=theme_park leisure=water_park'); S('動物園','tourism=zoo'); S('水族館','tourism=aquarium'); S('観光地','tourism=attraction tourism=viewpoint'); S('史跡',A('historic','castle ruins monument archaeological_site building yes memorial')); S('像・作品','tourism=artwork historic=statue'); S('公園',A('leisure','park playground garden dog_park nature_reserve common')); S('スポーツ施設',A('leisure','sports_centre sports_hall pitch track ice_rink')); S('スタジアム・競技場','leisure=stadium building=stadium'); S('ゴルフ場','leisure=golf_course'); S('ジム','leisure=fitness_centre'); S('プール','leisure=swimming_pool'); S('港・マリーナ','leisure=marina'); S('ゲームセンター','leisure=amusement_arcade leisure=adult_gaming_centre'); S('官公庁','office=government building=government building=public building=civic'); S('空港','aeroway=aerodrome'); S('交通施設','aeroway=terminal aeroway=heliport'); S('バス停','highway=bus_stop'); S('サービスエリア','highway=services'); S('パーキングエリア','highway=rest_area'); S('インターチェンジ','highway=motorway_junction'); S('山','natural=peak natural=volcano natural=saddle'); S('海辺','natural=beach natural=cape natural=bay'); S('川・湖','natural=water natural=spring waterway=dam'); S('滝','waterway=waterfall'); S('塔','man_made=tower man_made=lighthouse man_made=communications_tower'); S('橋','man_made=bridge'); S('工場','man_made=works building=industrial landuse=industrial'); S('マンション','building=apartments building=residential building=dormitory'); S('商業ビル','building=commercial building=retail landuse=retail landuse=commercial'); S('建物','building=yes building=office building=warehouse building=service')
OSKEY={'shop':'店','office':'会社','craft':'店','healthcare':'医療施設'}

def tel(v):
    d=re.sub(r'\D','',unicodedata.normalize('NFKC',(v or '').split(';')[0])); d='0'+d[2:].lstrip('0') if d.startswith('81') else d
    return d if re.fullmatch(r'0\d{9,10}',d) else None
SITE=re.compile(r'hakone-tozanbus\.co\.jp|tabelog|gnavi|hotpepper|locoplace|ekiten|jalan\.net|rakuten|booking\.com|agoda|tripadvisor|navitime|mapion|goo\.ne\.jp|itp\.ne\.jp|google\.|foursquare|yelp|twitter|x\.com|facebook|instagram|ameblo|youtube|wikipedia|mynavi|homes\.co|suumo')
def site(l):
    s=next((w for w in l if w.startswith('http') and not SITE.search(w)),None); s=s and re.sub(r'[?#].*$','',s); return s if s and len(s)<90 else None
# 種類がはっきりしない登録は、確かなものだけを採る
LOW={'会社','団体','イベント会場','店','美容室・サロン','クリニック','農園','学校','専門学校'}
# 旅先や街なかで探すことが少なく、間違いも多いもの。確度が高く、電話かサイトのあるものだけにする
RARE={'会社','団体','工場','マンション','建物','施設','塾・習い事','イベント会場','農園','宅配・倉庫','官公庁','学校','専門学校'}
# 分類が当てにならない種類。名前で確かめ、合わなければ大まかな種類にする
CVS=re.compile('セブン.?イレブン|7.?ELEVEN|ファミリーマート|ローソン|ミニストップ|デイリーヤマザキ|ヤマザキ|セイコーマート|ポプラ|NewDays|ニューデイズ|生活彩家|コミュニティ|キ[ヨオ]スク|コンビニ|スリーエフ|ローソンストア',re.I)
SURE={'コンビニ':(CVS,'店'),'スーパー':(re.compile('スーパー|マート|マーケット|マルシェ|ストア|市場|生協|コープ|Aコープ|フレスコ|イオン|ライフ|西友|ヨーカドー|ダイエー|マルエツ|サミット|オーケー|ヤオコー|ベルク|バロー|平和堂|万代|関西スーパー|阪急オアシス|成城石井|紀[ノ伊]国屋|ハーベス|KOHYO|コーヨー|フジ|ゆめタウン|ハローズ|サンリブ|トライアル|ロピア|オオゼキ|いなげや|東急|コストコ|ラルズ|アークス|フード|食品館|百貨|マルト|ヨーク|カスミ|とりせん|ツルヤ|西鉄|サニー|ハロー|マルナカ|マミー|三和|富士|まいばすけっと|デイ',re.I),'店'),
 'ホームセンター':(re.compile('カインズ|コーナン|コメリ|DCM|ナフコ|ビバホーム|ケーヨー|ケイヨー|ジュンテンドー|ロイヤル|ハンズマン|グッデイ|ホームセンター|ホームマート|ホームズ|ホームピック|ホーマック|カーマ|ダイキ|サンデー|ジョイフル|タイム|ユーホー|ムサシ|ビーバー|アヤハ|コーナンプロ|島忠|ニトリ|カンセキ|山新|ジャンボエンチョー|バロー|ひまわり|メイクマン|さくもと|プラザ|セキチュー',re.I),'店'),
 '病院':(re.compile('病院|医療センター|メディカルセンター|医大|医科大|がんセンター|療養|日赤|赤十字|ホスピタル|hospital',re.I),'クリニック')}
BRAND=[(re.compile(p,re.I),b) for p,b in [('セブン.?イレブン|7.?ELEVEN','cvs7'),('ファミリーマート','cvsf'),('ローソンストア','cvsl1'),('ローソン','cvsl'),('ミニストップ','cvsm'),('デイリーヤマザキ','cvsd'),('セイコーマート','cvss'),('エネオス|ENEOS','gase'),('出光|apollo|アポロステーション','gasi'),('コスモ石油|^コスモ','gasc'),('キグナス','gask'),('JA-?SS','gasj'),('三菱UFJ銀行','bkm'),('三井住友銀行','bks'),('みずほ銀行','bkz'),('りそな銀行','bkr')]]
KINDBRAND={'コンビニ':'cvs','ガソリンスタンド':'gas','銀行':'bk'}
def brand(n,k):
    p=KINDBRAND.get(k)
    if not p: return None
    b=next((b for x,b in BRAND if b.startswith(p) and x.search(n)),None)
    if not b and k=='銀行' and (m:=re.match('(.+?(?:銀行|信用金庫|信用組合|信金))',n)): b=fold(m[1])
    return b
bare=lambda n: not re.search(r'.[店支局所SS]$',re.sub(r'(?:銀行|信用金庫|信用組合|ENEOS|エネオス|サービスステーション)$','',n)) or len(n)<=6

def overture(gs):
    t=pq.ParquetFile(D+'/places.parquet').read_row_groups(gs,columns=['geometry','confidence','websites','names','basic_category','taxonomy','addresses','operating_status','phones'],use_threads=False).combine_chunks()
    xy=np.frombuffer(b''.join(t['geometry'].to_pylist()),dtype=np.dtype([('h','V5'),('x','<f8'),('y','<f8')])); R=[]; ref=[]; why=Counter()
    for x,y,c,web,nm,b,tax,ad,st,ph in zip(xy['x'].tolist(),xy['y'].tolist(),*[t[k].to_pylist() for k in ('confidence','websites','names','basic_category','taxonomy','addresses','operating_status','phones')]):
        if not ad or ad[0]['country']!='JP': why['国外']+=1; continue
        l=ad[0]['locality']; r=ad[0]['region']
        if l and r and re.fullmatch('[一-龥ぁ-んァ-ヶ々]{1,12}[市区町村]',l) and re.fullmatch(r'JP-\d\d',r): ref.append((y,x,int(r[3:]),l))
        if st=='permanently_closed': continue
        top=tax['hierarchy'][0] if tax and tax['hierarchy'] else None; raw=(nm or {}).get('primary') or ''; ja=dict((nm or {}).get('common') or []).get('ja')
        name=clean(ja if ja and JA.search(ja) and not JA.search(raw) else raw)
        if b=='train_station' or (b in ('geographic_entities','sport_team','sport_league','adult_entertainment_venue','street_art','sculpture_statue','psychic_advising','astrological_advising')): why['対象外']+=1; continue
        k=next((k for p,k in BY if p.search(name)),None) or OV.get(b)
        if not k:
            if top in ('food_and_drink','lodging'): why['店・宿']+=1; continue
            k='施設'
        if top in ('food_and_drink','lodging') and k not in ('コンビニ','スーパー','薬局','ショッピングモール','家電量販店','百貨店','郵便局','ドラッグストア'): why['店・宿']+=1; continue
        if k in SURE and not SURE[k][0].search(name): k=SURE[k][1]
        if (c or 0)<(.9 if k in RARE else .77 if k in LOW else .55) or k in RARE and not (ph or site(web or [])) or k=='マンション': why['確度']+=1; continue
        if not usable(name): why['名前']+=1; continue
        R.append((name,round(y,5),round(x,5),k,1+(c or 0),site(web or []),next((v for v in map(tel,ph or []) if v),None),''))
    return R,ref,why
def osm(f):
    R=[]; why=Counter()
    for l in open(f,encoding='utf8'):
        kv,y,x,n,alt,yomi,ph,web,wd=l.rstrip('\n').split('\t'); key,v=kv.split('=',1); k=OS.get(kv) or OSKEY.get(key)
        if not k: why[kv]+=1; continue
        n=clean(n)
        if k=='インターチェンジ' and not re.search('IC|JCT|インター|出口|入口|ランプ|料金所',n): n+=' IC'
        if k in ('サービスエリア','パーキングエリア') and re.search(r'(?:[^A-Z]PA|パーキングエリア)$',n): k='パーキングエリア'
        g=next((q for p,q in BY if p.search(n)),None); k=g if g and k in ('学校','建物','店','会社','官公庁','商業ビル','飲食店','クリニック','薬局') else k
        if not usable(n): why['名前']+=1; continue
        names=[a for a in (clean(a) for a in alt.split(';')) if usable(a) and a!=n]+([yomi] if yomi and KANA.search(yomi) and len(yomi)<=40 else [])
        R.append((n,float(y),float(x),k,3,site([web]),tel(ph),';'.join(names[:4])))
    return R,why
PLACE={}   # 位置の補正。{名称: (緯度, 経度, 別の場所を指すので外す呼び名)}
for l in open(os.path.dirname(os.path.abspath(__file__))+'/spot_places.txt',encoding='utf8'):
    if l.strip() and l[0]!='#': _n,_a,_b,_,_d=l.rstrip('\n').split('|'); PLACE[_n]=(float(_a),float(_b),_d.split(','))
def moved(r): p=PLACE.get(r[0]); return (r[0],p[0],p[1],*r[3:]) if p and abs(r[1]-p[0])<.027 and abs(r[2]-p[1])<.033 else r
def dedupe(R):   # 同じ名前で近いものをまとめる。先にあるもの(OpenStreetMap)を残し、電話とサイトだけ引き継ぐ
    at=defaultdict(list); keep=[]; R[:]=[moved(r) for r in R if not bad(r[0],r[1],r[2])]
    R.sort(key=lambda r:(-r[4],r[0],r[1],r[2]))
    for r in R:
        n=fold(r[0]); far=KIND[r[3]][1]>1 or r[3] in ('バス停','学校','小学校','中学校'); km=.45 if far else .15; cy,cx=int(r[1]*200),int(r[2]*160); hit=None
        for dy in(-1,0,1):
            for dx in(-1,0,1):
                for o in at.get((cy+dy,cx+dx,n),()):
                    if 111.2*math.hypot(o[1]-r[1],(o[2]-r[2])*math.cos(math.radians(r[1])))<km: hit=o; break
                if hit: break
            if hit: break
        if hit:
            hit[5]=hit[5] or r[5]; hit[6]=hit[6] or r[6]
            if hit[3] in ('建物','商業ビル','施設','会社','店') and r[3] not in ('建物','施設','会社','店'): hit[3]=r[3]
            continue
        r=list(r); at[(cy,cx,n)].append(r); keep.append(r)
    # チェーン店は、一方が「ローソン」だけ、もう一方が「ローソン 京都駅前店」のように登録されていることがある
    b2=defaultdict(list); out=[]
    for r in sorted(keep,key=lambda r:(bare(r[0]),-len(r[0]))):   # 店名まで分かるものを先に
        b=brand(r[0],r[3])
        if not b: out.append(r); continue
        cy,cx=int(r[1]*500),int(r[2]*400); km=.06 if b.startswith('cvs') else .09; hit=None
        for dy in(-1,0,1):
            for dx in(-1,0,1):
                for o in b2[(cy+dy,cx+dx,b)]:
                    if (bare(r[0]) or bare(o[0])) and 111.2*math.hypot(o[1]-r[1],(o[2]-r[2])*math.cos(math.radians(r[1])))<km: hit=o
        if hit: hit[5]=hit[5] or r[5]; hit[6]=hit[6] or r[6]; hit[7]=hit[7] or r[7]; continue
        b2[(cy,cx,b)].append(r); out.append(r)
    return out
STOP={'店','支店','本店','営業所','出張所','号店','前','内','他','駅前','駅','様','工場','分室','本社','様方','新店','駐車場','第一','第二','第三','東','西','南','北','口','通','中央','店舗'}
CLS=lambda c: 0 if '一'<=c<='龥' or c in '々ヶ' else 1 if 'ァ'<=c<='ヿ' else 2 if 'ぁ'<=c<='ゖ' else 3 if c.isalnum() else 4
def heads(n):   # 見出しにする位置。先頭、空白や記号のあと、漢字・カタカナ・英数字に切り替わる所
    out=[0]
    for i in range(1,len(n)-1):
        a,b=CLS(n[i-1]),CLS(n[i])
        if b==4 or n[i]=='ー' or a==b: continue
        if a==4 or b in (0,1) and a!=b or b==3 and a!=3 and not n[i].isdigit():
            rest=n[i:]
            if rest not in STOP and len(rest)>=2 and not re.fullmatch(r'\d*[一-龥]{0,3}店|[0-9]+.{0,3}',rest): out.append(i)
    return out[:4]
A36='0123456789abcdefghijklmnopqrstuvwxyz'
def b36(n,w=0):
    s=''
    while n: n,r=divmod(n,36); s=A36[r]+s
    return s.rjust(w,'0') or '0'
def entries(rows):   # (見出し, 行, 目立ちやすさ)
    E=[]
    for name,y,x,k,w,m,alt in rows:
        if w<0: continue
        line=f'{name}\t{b36(round((y-20)*1e5),5)}{b36(round((x-120)*1e5),5)}\t{b36(k)}\t{b36(m)}'; seen=set()
        for a,h in [(name,i) for i in heads(name)[:3 if w>=2 else 2]]+[(a,0) for a in alt.split(';') if a]:
            q=fold(a[h:])[:24]
            if len(q)<2 or q in seen: continue
            seen.add(q); E.append((q,line+(f'\t{a}' if a!=name else ''),w-(0 if h==0 else 1.2)-min(len(name),30)*.05))
    return E

if __name__=='__main__':
    pool=Pool(); n=pq.ParquetFile(D+'/places.parquet').num_row_groups; R=[]; ref=[]; why=Counter()
    jobs=pool.imap(overture,[list(range(i,min(i+2,n))) for i in range(0,n,2)]); W2=Counter()
    for a,b,c in jobs: R+=a; ref+=b; why+=c
    log('Overture',len(R),dict(why)); m=0
    for a,c in pool.imap_unordered(osm,sorted(glob.glob(O+'/*.names.tsv'))): R+=a; m+=len(a); W2+=c
    log('OpenStreetMap',m,W2.most_common(30))
    xs=sorted(r[2] for r in R); cut=[xs[len(xs)*i//24] for i in range(1,24)]; band=[[] for _ in range(24)]
    for r in R: band[bisect.bisect_right(cut,r[2])].append(r)
    R=[r for a in pool.imap(dedupe,band,chunksize=1) for r in a]; R.sort(key=lambda r:(r[2],r[1],r[0])); log('重複を除いて',len(R),Counter(r[3] for r in R).most_common())
    # 飲食店と宿は、整えた一覧から
    si=json.load(open(PUB+'/shops/index.json',encoding='utf8')); kinds=[[l,g] for l,g in si['kinds']]; SH=[]
    for f in sorted(glob.glob(PUB+'/shops/[fi]-*.json')):
        j=json.load(open(f,encoding='utf8')); oy,ox=j['o']; SH+=[(a,(oy+y)/1e5,(ox+x)/1e5,k,1.6 if f.split('/')[-1][0]=='i' else 1.2,'') for a,y,x,k in zip(j['n'],j['y'],j['x'],j['k'])]
    # OpenStreetMap の店と宿のうち、整えた一覧にもう入っているもの(まわり70mで、名前の頭が同じ)は省く
    G=defaultdict(list); EAT={'飲食店','酒場','カフェ','宿'}
    for a,y,x,*_ in SH: G[(int(y*800),int(x*650))].append((fold(a),y,x))
    def there(r):
        n=fold(r[0]); cy,cx=int(r[1]*800),int(r[2]*650)
        return any(111.2*math.hypot(y-r[1],(x-r[2])*.81)<.07 and (n in a or a in n or n[:4]==a[:4] and len(n)>4) for dy in(-1,0,1) for dx in(-1,0,1) for a,y,x in G.get((cy+dy,cx+dx),()))
    n0=len(R); R=[r for r in R if r[3] not in EAT or not there(r)]; log('一覧にある店を省く',n0-len(R))
    # 遠くの有名な場所と同じ名前の書き込み(京都の街なかの「羽田空港」など)は、位置を間違えた登録とみなして省く
    FAR=defaultdict(list); n0=len(R); ONE={'観光地','公園','空港','動物園','水族館','遊園地','山','川・湖','橋','美術館・博物館','スタジアム・競技場','施設','役所','官公庁','劇場','塔','滝','海辺','イベント会場','スポーツ施設','展示場・ホール','港・マリーナ'}
    for n,y,x,q,v,al in fame(F):
        if v>=30:
            for a in [n]+al:
                if len(fold(a))>=3: FAR[fold(a)].append((y,x))
    R=[r for r in R if r[4]>=3 or r[3] not in ONE or not (l:=FAR.get(fold(r[0]))) or any(KM(r[1],r[2],y,x)<4 for y,x in l)]; log('位置の違う有名な名前を省く',n0-len(R))
    base=len(kinds); own=sorted(KIND); ki={k:base+i for i,k in enumerate(own)}; kinds+=[[k,'@'+KIND[k][0],KIND[k][1]] for k in own]
    # 市区町村。住所の付いた近くの場所から決める
    real=set(json.load(open(PUB+'/muni.json',encoding='utf8')).values()); warded={re.match('(.+?市).+区$',v)[1] for v in real if re.match('(.+?市).+区$',v)}
    good=[(y,x,PREF[r-1]+l) for y,x,r,l in ref if 1<=r<=47 and PREF[r-1]+l in real and PREF[r-1]+l not in warded]; names=sorted({g[2] for g in good}); ni={v:i for i,v in enumerate(names)}
    tree=cKDTree(np.array([(y,x*.81) for y,x,_ in good])); lab=np.array([ni[g[2]] for g in good]); _,ix=tree.query(np.array([(r[1],r[2]*.81) for r in R]+[(r[1],r[2]*.81) for r in SH]),k=5,workers=-1); L=lab[ix]; same=(L[:,:,None]==L[:,None,:]).sum(2); M=L[np.arange(len(L)),same.argmax(1)].tolist()
    log('市区町村',len(names),'基準',len(good))
    # よく知られた場所。いまもあることを、見どころ・駅・店・施設のどれかの一覧で確かめられたものだけにする
    sp=json.load(open(PUB+'/spots.json',encoding='utf8')); cu=json.load(open(PUB+'/curated.json',encoding='utf8')); st=json.load(open(PUB+'/stations.json',encoding='utf8')); at=defaultdict(list); short=lambda n: re.sub(r'^.{1,4}山(?=.{2,}[寺院]$)','',n)
    for x in cu['spots']:
        for a in [x['name']]+x['alias']: at[fold(a)].append((x['lat'],x['lon'],0,x['id'],x['name']))
    for i,(a,y,x) in enumerate(zip(sp['n'],sp['y'],sp['x'])):
        for b in {fold(a),fold(short(a)),*[fold(z) for z in a.split() if len(z)>2]}: at[b].append((y/1e5,x/1e5,1,i,a))
    ROWS=[(r[0],r[1],r[2],r[3]) for r in R]+[(a,y,x,kinds[k][0]) for a,y,x,k,_,_ in SH]
    for i,(a,y,x,k) in enumerate(ROWS):
        if k not in('ATM','マンション','宅配・倉庫','バス停') or k=='バス停' and a.endswith('バス停'): at[fold(a)].append((y,x,3,i,a))
    YOMI={}   # 現地の地図に書かれた読み
    for f in glob.glob(O+'/*.names.tsv'):
        for l in open(f,encoding='utf8'):
            v=l.rstrip('\n').split('\t')
            if v[8] and v[5] and KANA.fullmatch(v[5].replace(' ','')): YOMI.setdefault(v[8],(fold(v[3]),fold(v[5])))
    BADALT=re.compile('の(?:年表|歴史|タイムライン|交通|空港|政治|郡|地理|食文化|要素|学校|地域|自治体|駅)|一覧|市長|知事|都市圏|選挙|年表|曖昧|関連')
    for a,y,x in zip(st['n'],st['y'],st['x']):
        for z in (a,a+'駅'): at[fold(z)].append((y/1e5,x/1e5,2,f'駅{a}{y}',a))
    from sudachipy import Dictionary,SplitMode
    tok=Dictionary().tokenizer(); yomi=lambda n: ''.join(m.reading_form() if re.search('[一-龥々]',m.surface()) else m.surface() for m in tok.tokenize(n,SplitMode.C))
    AREA=re.compile('[都道府県市区町村]$'); NO=re.compile('線$|道路$|自動車道$|号$|県道|国道|事件|事故|地震|戦い$|空襲|送信所|中継局|跡地$|^旧|計画$|信号場$|操車場'); FM=[]; boost={}; miss=[]; used=set(); half=[n for n in real]
    for n,y,x,q,v,al in fame(F):
        if v<8 or n in('庭園','山城'): continue
        c=None; al=[a for a in al if not BADALT.search(a)]; z=next((q for q in cu['spots'] if (q['name'].startswith(n) or n in q['alias']) and KM(y,x,q['lat'],q['lon'])<6),None)
        if z and len(n)>2: c=(z['lat'],z['lon'],0,z['id'],z['name'])
        if not c and AREA.search(n):   # 市区町村そのもの。いまある名前だけ
            m=[z for z in half if z.endswith(n) and (z[len(PREF[0]) if z.startswith('北海道') else 3:]==n or z[4:]==n or z==n or z.endswith('市'+n))]
            if m or n in PREF: c=(y,x,4,m[0] if len(m)==1 else '',n)
            elif re.search('[市町村]$',n) and not at.get(fold(n)): continue
        if not c:
            l=[(KM(y,x,a,b),kd,i,nm,a,b,fold(nm)!=fold(z)) for j,z in enumerate([n]+al) for a,b,kd,i,nm in at.get(fold(z),())]; lead={fold(n),fold(n)+'駅'}; l=[z for z in l if z[0]<(1.6 if z[1]<3 else .8)]
            if n.endswith('駅'): l=[z for z in l if z[1]==2] or l
            if l: z=min(l,key=lambda z:(fold(z[3]) not in lead,z[6] and z[1]<2,z[1],z[0])); c=(z[4],z[5],z[1],z[2],z[3])
        if not c:
            if v>=48: miss.append(f'{n}({v})')
            continue
        if NO.search(n) and c[2]>2: continue
        key=(c[2],c[3]) if c[2]!=4 else (4,n)
        if key in used: continue
        used.add(key); nm=c[4]+'駅' if c[2]==2 else n if c[2]==4 else c[4]; extra=[a for a in dict.fromkeys([n]+al) if fold(a)!=fold(nm) and a not in PLACE.get(nm,(0,0,()))[2]][:7]
        if c[2]==3: boost[c[3]]=(v,extra)
        k='駅' if c[2]==2 else '地名' if c[2]==4 else ROWS[c[3]][3] if c[2]==3 else ''
        if k in('会社','工場','団体','施設','建物'): v=min(45,round(v*.6))
        FM.append((v,nm,extra,c[0],c[1],k,c[3] if c[2]<2 else -1,YOMI[q][1] if YOMI.get(q,('',))[0]==fold(nm) else fold(yomi(nm)) if re.search('[一-龥々]',nm) else ''))
    FM.sort(key=lambda z:(-z[0],z[1])); FM=FM[:45000]; fk=sorted({z[5] for z in FM}); _,ix=tree.query(np.array([(z[3],z[4]*.81) for z in FM]),k=5,workers=-1); L=lab[ix]; fm=L[np.arange(len(L)),(L[:,:,None]==L[:,None,:]).sum(2).argmax(1)].tolist()
    log('有名な場所',len(FM),Counter(z[5] for z in FM).most_common(12),'確かめられない',len(miss)); print('・'.join(miss[:120]))
    famous=dict(kinds=fk,n=[z[1] for z in FM],a={i:z[2] for i,z in enumerate(FM) if z[2]},r=[z[7] for z in FM],y=[round(z[3]*1e5) for z in FM],x=[round(z[4]*1e5) for z in FM],s=[z[0] for z in FM],k=[fk.index(z[5]) for z in FM],m=fm,i=[z[6] for z in FM])
    rows=[(r[0],r[1],r[2],ki[r[3]],(-9 if r[3]=='ATM' else KIND[r[3]][1])+(.5 if r[4]>=3 else 0)+(.2 if r[5] else 0)+boost.get(i,(0,))[0]/12,mm,';'.join(filter(None,[r[7]]+(boost[i][1] if i in boost else [])))) for i,(r,mm) in enumerate(zip(R,M))]+[(a,y,x,k,w+boost.get(i,(0,))[0]/12,mm,'') for i,((a,y,x,k,w,_),mm) in enumerate(zip(SH,M[len(R):]),len(R))]
    shutil.rmtree(OUT,ignore_errors=True); os.makedirs(OUT); jd=lambda o,p: open(f'{OUT}/{p}','w',encoding='utf8').write(json.dumps(o,ensure_ascii=False,separators=(',',':')))
    jd(famous,'famous.json')
    # 地域ごとの一覧。1つに入る数がそろうよう、混んだ所を四つに割っていく
    MAX=2500; leaves=[]
    def xyz(la,lo,z): N=2**z; return int((lo+180)/360*N),int((1-math.asinh(math.tan(math.radians(la)))/math.pi)/2*N)
    full=[xyz(r[1],r[2],16) for r in R]
    def split(z,x,y,ids):
        if len(ids)>MAX and z<15:
            q=defaultdict(list); s=16-z-1
            for i in ids: q[(full[i][0]>>s,full[i][1]>>s)].append(i)
            for (a,b),v in sorted(q.items()): split(z+1,a,b,v)
            return
        lat=lambda yy: math.degrees(math.atan(math.sinh(math.pi*(1-2*yy/2**z)))); oy=round(lat(y+1)*1e5); ox=round((x/2**z*360-180)*1e5); v=sorted(ids,key=lambda i:(R[i][3],R[i][0],R[i][1]))
        jd(dict(o=[oy,ox],n=[R[i][0] for i in v],y=[round(R[i][1]*1e5)-oy for i in v],x=[round(R[i][2]*1e5)-ox for i in v],k=[ki[R[i][3]] for i in v],c=[],w={j:R[i][5] for j,i in enumerate(v) if R[i][5]},t={j:R[i][6] for j,i in enumerate(v) if R[i][6]}),f't-{z}-{x}-{y}.json'); leaves.append(f'{z}-{x}-{y}')
    top=defaultdict(list)
    for i,(a,b) in enumerate(full): top[(a>>8,b>>8)].append(i)
    for (a,b),v in sorted(top.items()): split(8,a,b,v)
    log('地域の区切り',len(leaves))
    step=60000; E=[e for a in pool.imap(entries,[rows[i:i+step] for i in range(0,len(rows),step)]) for e in a]; E.sort(key=lambda e:(e[0],e[1])); log('見出し',len(E))
    CH=2600; cuts=[]; keys=[e[0] for e in E]; i=0
    while i<len(E):
        j=min(len(E),i+CH); cuts.append(keys[i]); open(f'{OUT}/n-{len(cuts)-1}.txt','w',encoding='utf8').write('\n'.join(dict.fromkeys(e[1] for e in E[i:j]))); i=j
    # 3つ以上のファイルにまたがる見出しは、おもなものだけを別に用意する
    many=[]; lo=0
    def dig(p,lo,hi):
        if hi-lo<=CH: return
        if p: many.append((p,lo,hi))
        i=lo
        while i<hi:
            if len(keys[i])<=len(p): i+=1; continue
            q=keys[i][:len(p)+1]; j=bisect.bisect_left(keys,q+'\uffff',i,hi); dig(q,i,j); i=max(j,i+1)
    dig('',0,len(E)); B=defaultdict(dict)
    for p,a,b in many: B[ord(p[0])%64][p]=list(dict.fromkeys(e[1] for e in sorted(E[a:b],key=lambda e:-e[2])[:160]))[:80]
    for k,v in B.items(): jd(v,f's-{k}.json')
    import zlib; jd(dict(version=open(D+'/VERSION').read().strip()+'-'+format(zlib.crc32('\n'.join(cuts).encode())^len(E),'x'),count=len(rows),kinds=kinds,muni=names,tiles=leaves,cuts=cuts,many=[p for p,_,_ in many]),'index.json')
    fs=glob.glob(OUT+'/*'); log('ファイル',len(fs),'容量',sum(map(os.path.getsize,fs))>>20,'MB','最大',max(map(os.path.getsize,fs))>>10,'KB','全国',len(rows),'かたまり',len(cuts),'多い見出し',len(many))
    if '-v' in sys.argv:
        import random; random.seed(3)
        for k in own: print(k,'/'.join(random.sample([r[0] for r in R if r[3]==k][:200000],min(9,sum(r[3]==k for r in R)))))
