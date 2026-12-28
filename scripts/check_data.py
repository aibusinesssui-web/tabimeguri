"""作り直したデータを、いま公開しているものと比べる。大きく崩れていたら終了コード1で止める。
使い方: python check_data.py <前の public/data> [今の public/data]"""
import sys, os, json, glob
from collections import Counter
OLD = sys.argv[1]; NEW = sys.argv[2] if len(sys.argv) > 2 else os.path.dirname(os.path.abspath(__file__)) + '/../public/data'
load = lambda d, f: json.load(open(f'{d}/{f}', encoding='utf8')); bad = []
def near(label, a, b, tol):
    ok = a * (1 - tol) <= b <= a * (1 + tol); print(f"{'  ' if ok else 'NG'} {label}: {a} → {b}")
    if not ok: bad.append(label)
def need(label, ok, more=''):
    print(f"{'  ' if ok else 'NG'} {label}{more}")
    if not ok: bad.append(label)

a, b, ca, cb = load(OLD, 'spots.json'), load(NEW, 'spots.json'), load(OLD, 'curated.json'), load(NEW, 'curated.json')
print('版', a['version'], '→', b['version'])
need('列の長さがそろっている', len({len(b[k]) for k in 'nyxgmfcl' if k in b}) == 1)
near('見どころの数', len(a['n']), len(b['n']), .08); near('公式サイトのある見どころ', len(a['w']), len(b['w']), .12)
need('日本の範囲に入っている', all(2400000 < y < 4560000 for y in b['y']) and all(12290000 < x < 14600000 for x in b['x']))
need('番号が一覧の中にある', all(0 <= g < len(cb['genres']) for g in b['g']) and all(0 <= m < len(b['muni']) for m in b['m']))
gen = lambda s, c: Counter(c['genres'][g]['id'] for g in s['g']); ga, gb = gen(a, ca), gen(b, cb)
for g, n in ga.items():
    if n >= 200: near(f'種類 {g}', n, gb[g], .2)
pref = lambda s: Counter((lambda t: t[:4] if t[3:4] == '県' else t[:3])(s['muni'][m]) for m in s['m']); pa, pb = pref(a), pref(b)
need('47都道府県がそろっている', len(pb) == 47, f' ({len(pb)})')
for p, n in pa.items():
    if not n * .8 <= pb[p] <= n * 1.25: near(p, n, pb[p], .2)
# 前にあった見どころが、同じ名前で近く(約1km)に残っているか。記録とのつながりを保つため
at = {}
for n, y, x in zip(b['n'], b['y'], b['x']): at.setdefault(n, []).append((y, x))
gone = [n for n, y, x in zip(a['n'], a['y'], a['x']) if not any(abs(y - q) < 1000 and abs(x - r) < 1000 for q, r in at.get(n, []))]
need('前の見どころの94%以上が残っている', len(gone) <= .06 * len(a['n']), f' (なくなる {len(gone)}: {"、".join(gone[:8])})')

need('厳選スポットが減っていない', {s['id'] for s in ca['spots']} <= {s['id'] for s in cb['spots']})
old = {s['id']: s for s in ca['spots']}
moved = [s['name'] for s in cb['spots'] if s['id'] in old and (abs(s['lat'] - old[s['id']]['lat']) > .01 or abs(s['lon'] - old[s['id']]['lon']) > .012)]
need('厳選スポットの位置が約1km以上動いていない', not moved, ' ' + '、'.join(moved))
KNOWN = {'清水寺': (34.9948, 135.7850), '金閣寺': (35.0394, 135.7292), '東大寺 大仏殿': (34.6890, 135.8398), '伏見稲荷大社': (34.9671, 135.7727), '兼六園': (36.5621, 136.6625), '姫路城': (34.8394, 134.6939), '出雲大社': (35.4019, 132.6855)}
for n, (y, x) in KNOWN.items(): need(f'{n}の位置', any(s['name'] == n and abs(s['lat'] - y) < .006 and abs(s['lon'] - x) < .007 for s in cb['spots']))

near('駅の数', len(load(OLD, 'stations.json')['n']), len(load(NEW, 'stations.json')['n']), .05)
size = lambda d, k: (len(f := glob.glob(f'{d}/shops/{k}-*.json')), sum(map(os.path.getsize, f)))
for k, n in (('f', '飲食店'), ('i', '宿')): (na, sa), (nb, sb) = size(OLD, k), size(NEW, k); near(f'{n}の区画', na, nb, .05); near(f'{n}の容量', sa, sb, .12)
def times(d):
    h=0; p=0
    for f in glob.glob(f'{d}/shops/*-*.json'): t=json.load(open(f,encoding='utf8')); h+=len(t.get('h',())); p+=len(t.get('p',()))
    return h,p,len(load(d,'hours.json')) if os.path.exists(d+'/hours.json') else 0
for n,x,y in zip(('営業時間のある店','決済方法のある店','時間の分かる見どころ'),times(OLD),times(NEW)): need(n,y>=x*.8,f': {x} → {y}')
if os.path.exists(NEW+'/find/index.json'):
    i=load(NEW,'find/index.json'); f=glob.glob(NEW+'/find/*'); have={os.path.basename(x) for x in f}
    need('全国の場所の一覧がそろっている', all(f't-{t}.json' in have for t in i['tiles']) and all(f'n-{k}.txt' in have for k in range(len(i['cuts']))) and 'famous.json' in have)
    need('見出しが順に並んでいる', i['cuts']==sorted(i['cuts'])); need('1ファイルが25MBより小さい', max(map(os.path.getsize,f))<20e6)
    need('公開するファイルが2万より少ない', (n:=sum(len(x) for *_,x in os.walk(NEW)))<18000, f' ({n})')
    if os.path.exists(OLD+'/find/index.json'): near('全国の場所の数', load(OLD,'find/index.json')['count'], i['count'], .15); near('よく知られた場所', len(load(OLD,'find/famous.json')['n']), len(load(NEW,'find/famous.json')['n']), .15)
print('問題なし' if not bad else f'{len(bad)}件の異常。公開しません: ' + '、'.join(bad)); sys.exit(1 if bad else 0)
