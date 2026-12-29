"""運賃の計算に使うデータ(public/data/fares.json)を作る。
・JRの駅と営業キロ: MARS for Windows(SWA、転載可)の mars_sd.csv と lines.txt
・私鉄などの駅間の距離: 国土数値情報「鉄道」(N02-24、CC BY 4.0)の線路から
・私鉄などの運賃表: まなびの運賃(Subara3、CC BY 4.0)の data/fares/rail
使い方: python3 -I scripts/build_fares.py N02-24_GML.zip marsw039.zip manabi-no-unchin/data"""
import collections, heapq, json, math, pathlib, re, sys, unicodedata, zipfile
OUT = pathlib.Path(__file__).resolve().parent.parent / 'public/data/fares.json'
CITY = pathlib.Path(__file__).resolve().parent / 'city_stations.json'
nfkc = lambda s: unicodedata.normalize('NFKC', s)
clean = lambda s: re.sub(r'^\(.+?\)|\s*\(.*?\)$', '', nfkc(s).replace(' ', '')).replace('ヶ', 'ケ').replace('ヵ', 'カ')
def dist(a, b):
    k = math.cos(math.radians((a[1] + b[1]) / 2)); return math.hypot((a[0] - b[0]) * k, a[1] - b[1]) * 111.195
# JRの路線がどの会社か。境の駅で分かれる路線は (駅, 前の会社, 後の会社)
HOK, EAST, CEN, WEST, SHI, KYU = 'HECWSK'
JR_OP = {**{l: HOK for l in '海峡 札沼 石勝 石北 釧網 宗谷 千歳 千歳２ 根室１ 根室２ 函館 函館２ 日高 富良野 室蘭 室蘭２ 留萌'.split()}, '北海道新幹線': ('新青森', EAST, HOK),
  **{l: CEN for l in '新幹線 御殿場 身延 飯田 中央２ 太多 武豊 名松 参宮'.split()}, **{l: WEST for l in 'おおさか東１ おおさか東２ 山陽 山陽２ 東海道２ 北陸 湖西 越美北 七尾 氷見 城端 草津 奈良 片町 大阪環状 和歌山 桜井 阪和 阪和２ 関西空港 小浜 舞鶴 山陰 福知山 加古川 山陰２ 美祢 山口 可部 宇部 小野田 小野田２ 呉 伯備 播但 赤穂 姫新 津山 因美 吉備 芸備 木次 福塩 境 宇野 桜島 博多南 岩徳 ＪＲ東西'.split()},
  **{l: SHI for l in '予讃 予讃２ 予讃３ 内子 土讃 予土 高徳 鳴門 徳島 牟岐'.split()}, **{l: KYU for l in '九州新幹線 鹿児島１ 鹿児島２ 筑豊 香椎 篠栗 後藤寺 日田彦山 日豊 久大 豊肥 三角 指宿枕崎 日南 長崎 長崎２ 唐津 筑肥 筑肥２ 佐世保 大村 肥薩 吉都 宮崎空港 西九州新幹線'.split()},
  '東海道': [('熱海', EAST), ('米原', CEN), (None, WEST)], '新幹線': [('新大阪', CEN), (None, WEST)], '関西': [('亀山', CEN), (None, WEST)], '紀勢': [('新宮', CEN), (None, WEST)], '高山': [('猪谷', CEN), (None, WEST)], '中央西': [('塩尻', CEN)], '大糸': [('南小谷', EAST), (None, WEST)], '北陸新幹線': [('上越妙高', EAST), (None, WEST)], '本四備讃': [('児島', WEST), (None, SHI)], '伊東': [(None, EAST)], '東海道３': [(None, EAST)]}
JR_OP['北海道新幹線'] = [(None, HOK)]
# 大阪附近の電車特定区間(旅客営業規則 第78条、2026年3月14日施行)。() は全線
ZONE = {'東海道': ('野洲', '神戸'), '山陽': ('神戸', '網干'), '湖西': ('山科', '堅田'), 'おおさか東': (), '大阪環状': (), '桜島': (), 'JR東西': (), '福知山': ('尼崎', '新三田'), '山陰': ('京都', '亀岡'), '関西': ('奈良', 'JR難波'), '奈良': ('城陽', '京都'), '片町': ('松井山手', '京橋'), '阪和': (), '関西空港': ()}
SHINKAN = {'北海道新幹線', '北陸新幹線', '東北新幹線', '山形新幹線', '上越新幹線', '新幹線', '九州新幹線', '西九州新幹線'}
NOT_JR = {'伊勢鉄道', '土佐くろしお', '智頭急行', '北越急行', 'WT宮津', 'WT宮福', '青い森鉄道', 'いわて銀河', '気仙沼BRT', '大船渡BRT', 'SR北しなの', 'ET妙高はねうま', 'ET日本海ひすい', 'あいの風とやま', 'IRいしかわ', '道南いさりび', 'ハピラインふくい'}
FULL = {'北海道旅客鉄道': HOK, '東日本旅客鉄道': EAST, '東海旅客鉄道': CEN, '西日本旅客鉄道': WEST, '四国旅客鉄道': SHI, '九州旅客鉄道': KYU}

def n02(path):
    """会社ごとに、線路をたどって隣り合う駅の距離を出す"""
    with zipfile.ZipFile(path) as z: st, ra = (json.loads(z.read(f'UTF-8/N02-24_{n}.geojson')) for n in ('Station', 'RailroadSection'))
    P = lambda c: (round(c[0], 5), round(c[1], 5)); adj = collections.defaultdict(lambda: collections.defaultdict(dict)); at = collections.defaultdict(dict)
    for d in (ra, st):
        for f in d['features']:
            p = f['properties']; o = nfkc(p['N02_004']); c = [P(x) for x in f['geometry']['coordinates']]
            for a, b in zip(c, c[1:]):
                if a != b: k = dist(a, b); adj[o][a][b] = min(k, adj[o][a].get(b, 9e9)); adj[o][b][a] = adj[o][a][b]
            if d is st: at[o].setdefault((clean(p['N02_005']), p['N02_003']), c)
    out = {}
    for o, names in at.items():
        g = adj[o]; mid = {}; near = collections.defaultdict(set)
        for (n, l), c in names.items(): m = c[len(c) // 2]; mid[(n, l)] = m; near[m].add((n, l))
        # 同じ名前で500m以内の駅は1つにまとめる(乗り換え駅)
        node = []; idx = {}
        for (n, l), m in sorted(mid.items()):
            for i, (nn, mm, ls) in enumerate(node):
                if nn == n and dist(m, mm) < .5: ls.add(l); idx[(n, l)] = i; break
            else: idx[(n, l)] = len(node); node.append((n, m, {l}))
        spots = {m: {idx[k] for k in ks} for m, ks in near.items()}; edges = {}
        for (n, l), m in mid.items():
            i = idx[(n, l)]; seen = {m: 0}; q = [(0, m)]
            while q:
                k, v = heapq.heappop(q)
                if k > seen.get(v, 9e9) or k > 60: continue
                hit = spots.get(v, set()) - {i}
                if hit:
                    for j in hit: a, b = min(i, j), max(i, j); edges[(a, b)] = min(k, edges.get((a, b), 9e9))
                    continue
                for w, x in g[v].items():
                    if k + x < seen.get(w, 9e9): seen[w] = k + x; heapq.heappush(q, (k + x, w))
        out[o] = (node, edges)
    return out

def mars(path, geo, chiho):
    """JR。駅の並びと営業キロ(0.1km単位)"""
    with zipfile.ZipFile(path) as z: rd = lambda n, e: z.read(f'MARSWin/{n}').decode(e, 'replace'); names = dict(re.findall(r'^\s*(\d+)\t([^\t\r\n]+)', nfk_keep(rd('lines.txt', 'cp932')), re.M)); rows = [r.split(',') for r in rd('mars_sd.csv', 'utf-8').splitlines()]
    by = collections.defaultdict(list)
    head = set()  # 路線名の見出しは、その路線の最初の1行だけ。函館線の函館のように、同じ名前の始発駅がそのあとに来る
    for r in rows:
        l = names.get(r[0]); n = r[2].strip() if len(r) > 2 else ''
        if l and n and l not in head and r[1] == '0' and nfkc(n).rstrip('123') == nfkc(l).rstrip('123'): head.add(l); continue
        if l and n and nfkc(l) not in {nfkc(x) for x in NOT_JR}: by[l].append((int(r[1]), clean(n)))
    # 位置は国のデータから。同じ名前が複数あるときは、隣の駅に近いものを選ぶ
    where = collections.defaultdict(list)
    for o, (node, _) in geo.items():
        for n, m, _ in node: where[n].append((m, o in FULL))
    node = []; idx = {}; edges = []; lost = set()
    for l, s in by.items():
        s = sorted(set(s)); pos = [None] * len(s)
        cand = [[m for m, j in where.get(n, []) if j] or [m for m, _ in where.get(n, [])] for _, n in s]
        for i, c in enumerate(cand):
            if len(c) == 1: pos[i] = c[0]
        for _ in range(3):
            for i, c in enumerate(cand):
                if pos[i] is None and c:
                    ref = [(abs(s[i][0] - s[j][0]), pos[j]) for j in range(len(s)) if pos[j]]
                    if ref: pos[i] = min(c, key=lambda m: dist(m, min(ref)[1]))
        # 国のデータより新しい駅は、両隣の駅のあいだに置く
        for i, (k, n) in enumerate(s):
            if pos[i] is None and 0 < i < len(s) - 1 and pos[i - 1] and pos[i + 1]:
                f = (k - s[i - 1][0]) / max(1, s[i + 1][0] - s[i - 1][0]); pos[i] = tuple(a + (b - a) * f for a, b in zip(pos[i - 1], pos[i + 1]))
        shin = l in SHINKAN; zone = ZONE.get(nfkc(l).rstrip('123')) if not shin else None; ks = {n: k for k, n in s}; zone = None if zone and not all(x in ks for x in zone) else zone; lo, hi = sorted(ks[x] for x in zone) if zone else ((-1, 99999) if zone == () else (1, 0)); rule = JR_OP.get(l, EAST); rule = [(None, rule)] if isinstance(rule, str) else rule; part = 0; prev = None
        for i, (k, n) in enumerate(s):
            if pos[i] is None: lost.add((l, n)); continue
            key = next((j for j in idx.get(n, []) if dist(node[j][1], pos[i]) < 1.2), None)
            if key is None: key = len(node); node.append([n, pos[i], '']); idx.setdefault(n, []).append(key)
            if prev is not None: edges.append((prev[1], key, k - prev[0], rule[part][1], int(re.sub(r'[０-９]', '', l) + '線' in chiho), int(shin), int(lo <= prev[0] and k <= hi)))
            if n == rule[part][0] and part + 1 < len(rule): part += 1
            prev = (k, key)
    print('位置がわからない駅', len(lost), sorted(lost)[:20]); return node, edges
nfk_keep = lambda s: s

def tables(root):
    """会社ごとの普通運賃(大人)。きっぷの額があればそれを使う"""
    out = {}
    def table(t, basis, zones):
        if not t: return None
        b = t.get('paper') or t.get('bands'); r = {}
        pair = [[*p[0], p[1]] if isinstance(p[0], list) else p for p in t.get('pairs') or []]
        if pair: r['p'] = [[clean(p[0]), clean(p[1]), p[2]] for p in pair if len(p) > 2 and isinstance(p[2], (int, float))]
        if b and basis in ('km', 'flat', 'pairs'): r['b'] = [[None if x[0] is None or basis == 'flat' else x[0], x[1]] for x in b if x[1]]
        if t.get('exceptions'): r['p'] = r.get('p', []) + [[clean(p[0]), clean(p[1]), p[2]] for p in t['exceptions']]
        if t.get('kind') == 'IC' and not t.get('paper'): r['ic'] = 1
        return r or None
    for f in sorted((root / 'fares/rail').glob('*.json')):
        d = json.loads(f.read_text(encoding='utf-8')); o = nfkc(d['operator']); l = []
        paper = {'bands': d['ticket_paper']['bands']} if isinstance(d.get('ticket_paper'), dict) and d['ticket_paper'].get('bands') else None
        t = table(paper or d.get('ticket'), d['basis'], d.get('zones'))
        if t: l.append({'l': [] if d['lines'] == ['*'] else d['lines'], **t})
        for x in d.get('other_tables') or []:
            y = table(x.get('ticket'), x.get('basis', 'km'), x.get('zones'))
            if y and x.get('basis') != 'zone': l.append({'l': x.get('lines') or [], **y})
        # 表の額の代わりに決められている、競合区間などの特定運賃
        deal = [[clean(e['between'][0]), clean(e['between'][1]), e['amount']] for e in d.get('extra') or [] if e.get('between') and e.get('amount') and '代えてこの額' in str(e.get('applies'))]
        if o == '南海電気鉄道': deal += [[a, b, 350] for a in ('難波', '今宮戎', '新今宮', '萩ノ茶屋') for b in ('三国ケ丘', '百舌鳥八幡', '中百舌鳥')]
        if deal and l: l[0]['p'] = l[0].get('p', []) + deal
        ex = []
        for e in d.get('extra') or []:
            if e.get('km_bands'): ex.append({'l': e['lines'], 'b': [[r[0], r[2]] for r in e['km_bands']]})
            elif e.get('between') and (e.get('ticket') or (e.get('amount') and '普通運賃に加算' in str(e.get('applies')))): ex.append({'s': [clean(x) for x in e['between']], 'y': e.get('ticket') or e['amount'], **({'l': [e['line']]} if e.get('line') else {})})
        if l: out[o] = {'t': sorted(l, key=lambda x: not x['l']), **({'x': ex} if ex else {})}
    return out

# 名鉄は、支線の距離に上乗せした運賃計算キロ程で額を決める(国土交通省の運賃改定の資料 https://www.mlit.go.jp/common/001625145.pdf)
MEITETSU_C = {'豊川線', '三河線', '広見線', '尾西線', '竹鼻線', '知多新線', '羽島線'}
def rate(o, l): return 1 if o != '名古屋鉄道' or l == '名古屋本線' else 1.25 if l in MEITETSU_C else 1.15

# まなびの運賃にないケーブルカー。箱根登山ケーブルカーは、公式の旅客運賃表(2022年10月1日改定)から。乗る駅の数で決まる
CABLE = {'小田急箱根': ('鋼索線', '強羅 公園下 公園上 中強羅 上強羅 早雲山'.split(), [90, 170, 250, 340, 430])}
def cables(tab):
    for o, (line, st, y) in CABLE.items():
        if o in tab: tab[o]['t'].append({'l': [line], 'p': [[a, b, y[j - i - 1]] for i, a in enumerate(st) for j, b in enumerate(st) if i < j]})

def main():
    geo = n02(sys.argv[1]); root = pathlib.Path(sys.argv[3]); chiho = set(json.loads((root / 'fares/jr_chiho_lines.json').read_text(encoding='utf-8')))
    node, edges = mars(sys.argv[2], geo, chiho); tab = tables(root); cables(tab); nodes = []; links = []; ops = ['JR']
    for n, m, _ in node: nodes.append([n, m, 0])
    links = [[a, b, k, c + ('s' if s else 'c' if l else 'z' if z else '')] for a, b, k, c, l, s, z in edges]; lines = {}
    for o, (nd, ed) in sorted(geo.items()):
        if o in FULL or o not in tab: continue
        base = len(nodes); ops.append(o); i = len(ops) - 1
        for n, m, ls in nd: nodes.append([n, m, i])
        for (a, b), k in sorted(ed.items()):
            both = nd[a][2] & nd[b][2]; l = sorted(both or nd[a][2] | nd[b][2], key=lambda x: (rate(o, x), x))[0]; links.append([base + a, base + b, max(1, round(k * rate(o, l) * 10)), lines.setdefault(l, len(lines))])
    names = sorted({n[0] for n in nodes}); at = {n: i for i, n in enumerate(names)}
    flat = lambda l: [x for r in l for x in r]
    for o in tab.values():
        for t in o['t']:
            if 'p' in t: t['p'] = flat([at[a], at[b], y] for a, b, y in t['p'] if a in at and b in at)
    city = json.loads(CITY.read_text(encoding='utf-8')) if CITY.exists() else {}; far = {}
    for c, (mid, l) in city.items():
        ok = {(n, x, y) for n, x, y in map(tuple, l)}; far[c] = [i for i, (n, m, o) in enumerate(nodes) if o == 0 and (n, round(m[0] * 1e3), round(m[1] * 1e3)) in ok]; far[c].insert(0, next(i for i in far[c] if nodes[i][0] == mid))
    out = {'c': far, 'n': names, 'o': ops, 'l': list(lines), 's': flat([at[n], round(m[0] * 1e3), round(m[1] * 1e3), o] for n, m, o in nodes), 'e': links, 't': {o: tab[o] for o in ops[1:]}}
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8'); print('会社', len(ops), '駅', len(nodes), '区間', len(links), OUT.stat().st_size // 1024, 'KB'); print('運賃表のない会社', sorted(set(geo) - set(tab) - set(FULL)))
main()
