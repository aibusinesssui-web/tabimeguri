"""国土数値情報「鉄道」(N02-24)から、路線ごとの駅名の一覧を作る。時刻表の側に路線名がない便に、名前を付けるために使う。
使い方: python3 scripts/build_lines.py N02-24_GML.zip"""
import collections, json, pathlib, re, sys, zipfile
OUT = pathlib.Path(__file__).resolve().parent.parent / 'public/data/lines.json'
SHORT = {'近畿日本鉄道': '近鉄', '阪急電鉄': '阪急', '京阪電気鉄道': '京阪', '阪神電気鉄道': '阪神', '南海電気鉄道': '南海', '名古屋鉄道': '名鉄', '西日本鉄道': '西鉄', '山陽電気鉄道': '山陽電車', '京福電気鉄道': '嵐電', '神戸電鉄': '神戸電鉄', '東武鉄道': '東武', '西武鉄道': '西武', '小田急電鉄': '小田急', '京王電鉄': '京王', '東急電鉄': '東急', '京浜急行電鉄': '京急', '京成電鉄': '京成', '相模鉄道': '相鉄', '東京地下鉄': '東京メトロ', '東京都': '都営', '大阪市高速電気軌道': '大阪メトロ'}
def op(o, line):
    if o.endswith('旅客鉄道'): return 'JR'
    if o in SHORT: return SHORT[o]
    return f'{o}営' if o.endswith('市') else o
def name(l):
    m = re.search(r'\((.+?)\)$', l) or re.match(r'\d+号線(.+)$', l); return m[1] if m else l
def main():
    with zipfile.ZipFile(sys.argv[1]) as z: d = json.loads(z.read('UTF-8/N02-24_Station.geojson'))
    by = collections.defaultdict(dict)
    for f in d['features']:
        p = f['properties']; l = p['N02_003']
        if '貨物' in l: continue
        by[(op(p['N02_004'], l), name(l))][p['N02_005']] = 1
    names = sorted({s for v in by.values() for s in v}); at = {n: i for i, n in enumerate(names)}
    out = {'s': names, 'l': [[o, l, sorted(at[s] for s in v)] for (o, l), v in sorted(by.items())]}
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8'); print(len(out['l']), '路線', len(names), '駅名', OUT.stat().st_size // 1024, 'KB')
main()
