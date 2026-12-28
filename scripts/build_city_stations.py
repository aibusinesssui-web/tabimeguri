"""特定都区市内(旅客営業規則 第86条)に入る駅の一覧を作る。駅の位置がどの市区町村かを、国土地理院の逆ジオコーダーで調べる。
使い方: python3 -I scripts/build_city_stations.py  (先に build_fares.py を動かしておく)"""
import concurrent.futures as cf, json, pathlib, urllib.request
R = pathlib.Path(__file__).resolve().parent.parent; d = json.loads((R / 'public/data/fares.json').read_text(encoding='utf-8'))
# 市区町村コードの範囲、中心の駅、囲む範囲。市の外でも含める駅・外す駅は規則のとおり
C = {'札幌': ((1101, 1110), '札幌', (141.1, 42.95, 141.6, 43.25), '', ''), '仙台': ((4101, 4105), '仙台', (140.45, 38.1, 141.1, 38.45), '', ''), '東京': ((13101, 13123), '東京', (139.55, 35.5, 139.93, 35.83), '', ''), '横浜': ((14101, 14118), '横浜', (139.45, 35.28, 139.8, 35.65), '川崎 尻手 八丁畷 川崎新町 小田栄 浜川崎 昭和 扇町 武蔵白石 大川 安善 浅野 新芝浦 海芝浦 弁天橋 鶴見小野 国道', ''), '名古屋': ((23101, 23116), '名古屋', (136.75, 35.0, 137.1, 35.3), '', ''), '京都': ((26101, 26111), '京都', (135.55, 34.85, 135.9, 35.2), '', ''), '大阪': ((27102, 27128), '大阪', (135.35, 34.55, 135.65, 34.8), '南吹田 久宝寺', ''), '神戸': ((28101, 28111), '神戸', (134.9, 34.6, 135.35, 34.95), '', '道場'), '広島': ((34101, 34108), '広島', (132.25, 34.3, 132.75, 34.65), '海田市 向洋', ''), '北九州': ((40101, 40109), '小倉', (130.65, 33.7, 131.05, 33.98), '', ''), '福岡': ((40131, 40137), '博多', (130.2, 33.45, 130.55, 33.75), '', '')}
S = [d['s'][i:i + 4] for i in range(0, len(d['s']), 4)]
def muni(x, y):
    q = urllib.request.Request(f'https://mreversegeocoder.gsi.go.jp/reverse-geocoder/LonLatToAddress?lat={y / 1e3}&lon={x / 1e3}', headers={'User-Agent': 'data-build/1.0'})
    try: return int(json.load(urllib.request.urlopen(q, timeout=20)).get('results', {}).get('muniCd') or 0)
    except Exception as e: return -1
out = {}
with cf.ThreadPoolExecutor(6) as ex:
    for c, ((a, b), mid, (w, s, e, n), more, less) in C.items():
        l = [(d['n'][k], x, y) for k, x, y, o in S if o == 0 and w <= x / 1e3 <= e and s <= y / 1e3 <= n]; m = list(ex.map(lambda t: muni(t[1], t[2]), l))
        out[c] = [mid, sorted(t for t, v in zip(l, m) if (a <= v <= b or t[0] in more.split()) and t[0] not in less.split())]; print(c, len(l), len(out[c][1]), 'エラー', m.count(-1))
(R / 'scripts/city_stations.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
