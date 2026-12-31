"""バスの時刻表(GTFS)を、経路をさがしやすい小さな形にまとめる。

使い方: python build_bus.py <作業フォルダー> [出力先]
作業フォルダーの feeds.json は fetch_bus.py が作る。出力は次の3種類。
- feeds.json  会社ごとの名前、許諾、取得日、有効な期間
- t/<緯度>_<経度>.json  約10km四方ごとのバス停と、そこを通る便のまとまりの番号
- p/<番号>.json  便のまとまり(同じ順に停まる便)の停留所、時刻、線、運賃
標準ライブラリーだけで動く。
"""
import csv, datetime as dt, io, json, math, os, pathlib, re, shutil, sys, unicodedata, zipfile
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor

HERE = pathlib.Path(__file__).resolve().parent; SPAN = 130; ROOM = 45_000
nfkc = lambda s: re.sub(r'\s+', ' ', unicodedata.normalize('NFKC', s or '')).strip()
day = lambda s: dt.date(int(s[:4]), int(s[4:6]), int(s[6:8]))
def minute(s):
    m = re.fullmatch(r'\s*(\d{1,2}):(\d\d)(?::\d\d)?\s*', s or ''); return int(m[1]) * 60 + int(m[2]) if m else None
def metres(a, b): return math.hypot((a[0] - b[0]) * 111_320 * math.cos(math.radians((a[1] + b[1]) / 2)), (a[1] - b[1]) * 110_950)
def pack(pts):
    """座標を折れ線の文字列にする。src/lib/rail.ts の pack と同じ形"""
    out = []; y = x = 0
    def put(n):
        v = -n * 2 - 1 if n < 0 else n * 2
        while v >= 32: out.append(chr(v % 32 + 32 + 63)); v //= 32
        out.append(chr(v + 63))
    for lon, lat in pts: b, a = round(lat * 1e5), round(lon * 1e5); put(b - y); put(a - x); y, x = b, a
    return ''.join(out)
def thin(p, keep, eps=0.00012):
    """見た目の変わらない点を間引く。keep の番号は必ず残す"""
    ok = set(keep) | {0, len(p) - 1}; mark = sorted(ok); todo = list(zip(mark, mark[1:]))
    while todo:
        a, b = todo.pop(); (ax, ay), (bx, by) = p[a], p[b]; dx, dy = bx - ax, by - ay; q = dx * dx + dy * dy; far = 0; at = 0
        for i in range(a + 1, b):
            x, y = p[i]; k = max(0, min(1, ((x - ax) * dx + (y - ay) * dy) / q)) if q else 0; d = math.hypot(x - ax - k * dx, y - ay - k * dy)
            if d > far: far, at = d, i
        if far > eps: ok.add(at); todo += [(a, at), (at, b)]
    return sorted(ok)

class Feed:
    def __init__(self, path):
        z = zipfile.ZipFile(path); self.f = {os.path.basename(n): (z, n) for n in z.namelist() if n.endswith('.txt')}
    def rows(self, name):
        if name not in self.f: return
        z, n = self.f[name]
        with z.open(n) as h:
            for r in csv.DictReader(io.TextIOWrapper(h, 'utf-8-sig', newline='')): yield {k: (v or '').strip() for k, v in r.items() if k and isinstance(v, (str, type(None)))}

WEEK = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
def calendars(feed, base, first, last):
    """運行する日を、base から SPAN 日ぶんの 0/1 の列にする。first〜last の外は運休とみる"""
    on = defaultdict(lambda: [0] * SPAN); lo = max(0, (first - base).days) if first else 0; hi = min(SPAN - 1, (last - base).days) if last else SPAN - 1
    for r in feed.rows('calendar.txt'):
        a, b = max(lo, (day(r['start_date']) - base).days), min(hi, (day(r['end_date']) - base).days); l = on[r['service_id']]
        for i in range(a, b + 1):
            if r.get(WEEK[(base + dt.timedelta(i)).weekday()]) == '1': l[i] = 1
    for r in feed.rows('calendar_dates.txt'):
        i = (day(r['date']) - base).days
        if lo <= i <= hi: on[r['service_id']][i] = 1 if r['exception_type'] == '1' else 0
    return {k: ''.join(map(str, v)) for k, v in on.items() if any(v)}

class Fares:
    """区間ごとの大人の運賃。路線が決まっている額を先に、なければ区間だけの額を使う"""
    def __init__(self, feed):
        price = {}
        for r in feed.rows('fare_attributes.txt'):
            try: price[r['fare_id']] = round(float(r['price']))
            except ValueError: pass
        self.od = {}; self.flat = {}; used = False
        for r in feed.rows('fare_rules.txt'):
            y = price.get(r['fare_id']); used = True
            if y is None: continue
            ro, a, b = r.get('route_id', ''), r.get('origin_id', ''), r.get('destination_id', '')
            if a and b: self.od[(ro, a, b)] = max(y, self.od.get((ro, a, b), 0))
            elif not a and not b and not r.get('contains_id'): self.flat[ro] = max(y, self.flat.get(ro, 0))
        if not used and len(set(price.values())) == 1: self.flat[''] = next(iter(price.values()))
    def of(self, route, a, b):
        for ro in (route, ''):
            y = self.od.get((ro, a, b))
            if y is not None: return y
        return self.flat.get(route, self.flat.get(''))
    def table(self, route, zones):
        """1つの額ならその数。違うときは、額の一覧と、乗る所・降りる所の組を順に並べた文字列"""
        # 一部の区間だけ0円なのは、書きもれとみて「分からない」にする
        l = [self.of(route, zones[i], zones[j]) for i in range(len(zones)) for j in range(i + 1, len(zones))]; v = sorted({x for x in l if x}); l = [x or None for x in l] if v else l; v = v or sorted({x for x in l if x is not None})
        if not v: return None
        if len(v) == 1 and None not in l: return v[0]
        if len(v) > 5000: return None
        n = {x: chr(35 + i if 35 + i < 92 else 36 + i) for i, x in enumerate(v)}; n[None] = ' '; return [v, ''.join(n[x] for x in l)]

def clean_stop(s): return re.sub(r'\s*[((]?(\d+番)?(のりば|乗り場|乗場)[))]?$|[①-⑳]$', '', unicodedata.normalize('NFKC', re.sub('[①-⑳]', '', s))).strip()
def line_name(r, agency):
    short, long = nfkc(r.get('route_short_name')), nfkc(r.get('route_long_name')); name = short or long
    if short and long and short not in long and re.fullmatch(r'[\w\-・]{1,6}', short): return f'{short} {long}' if len(long) < 14 else short if len(short) > 2 else f'{agency} {short}'
    return f'{agency} {name}'.strip() if len(name) < 5 else name

def shape_of(shapes, sid, pos):
    """停留所を線の上に順に置く。線がないとき、停留所から離れているときは、停留所どうしを結ぶ"""
    p = shapes.get(sid)
    if p and len(p) > 1:
        at = []; i = 0; ok = True
        for n, s in enumerate(pos):
            best = min(range(i, len(p)), key=lambda k: metres(p[k], s) + (k - i) * .5) if i < len(p) else len(p) - 1
            if metres(p[best], s) > 250: ok = False; break
            at.append(best); i = best
        if ok and at[-1] > at[0]:
            q = p[at[0]:at[-1] + 1]; k = thin(q, [a - at[0] for a in at]); where = {a: i for i, a in enumerate(k)}
            return pack([q[i] for i in k]), [where[a - at[0]] for a in at]
    return None

def setup(work, date):
    """別の処理で動かすときの準備。駅の一覧は1回だけ読む"""
    global WORK, BASE, NEAR
    WORK, BASE, NEAR = pathlib.Path(work), dt.date.fromisoformat(date), defaultdict(list)
    for n, lon, lat in rail_stations(): NEAR[(int(lat * 100), int(lon * 100))].append((n, lon, lat))
def station(p, name):
    """すぐそばの駅。「長崎駅前」のように駅の名前が入っているバス停は、少し離れていてもその駅とみる"""
    la, lo = int(p[1] * 100), int(p[0] * 100); l = [(metres(p, (s[1], s[2])), s) for a in (-1, 0, 1) for b in (-1, 0, 1) for s in NEAR.get((la + a, lo + b), [])]; l = [x for x in l if x[0] <= (600 if x[1][0] + '駅' in name else 220)]
    return min(l, key=lambda x: x[0] - (1000 if x[1][0] + '駅' in name else 0))[1] if l else None

def convert(m):
    """1つの時刻表を、便のまとまりの一覧にする"""
    base = BASE; fd = Feed(WORK / m['file']); cal = calendars(fd, base, *(dt.date.fromisoformat(m[k]) if m.get(k) else None for k in ('from', 'to')))
    if not cal: return None
    agency = {r.get('agency_id', ''): re.sub(r'(株式|有限|合同)会社|一般社団法人|NPO法人', '', nfkc(r['agency_name'])).strip() for r in fd.rows('agency.txt')}; one = next(iter(agency.values()))
    stops = {r['stop_id']: r for r in fd.rows('stops.txt')}; routes = {r['route_id']: r for r in fd.rows('routes.txt')}; fares = Fares(fd); shapes = defaultdict(list)
    for r in fd.rows('shapes.txt'): shapes[r['shape_id']].append((int(r['shape_pt_sequence']), (float(r['shape_pt_lon']), float(r['shape_pt_lat']))))
    shapes = {k: [x for _, x in sorted(v)] for k, v in shapes.items()}; times = defaultdict(list)
    for r in fd.rows('stop_times.txt'):
        t = minute(r.get('departure_time') or r.get('arrival_time')); a = minute(r.get('arrival_time') or r.get('departure_time'))
        if t is None or r['stop_id'] not in stops: continue
        times[r['trip_id']].append((int(r['stop_sequence']), r['stop_id'], a, t, r.get('pickup_type', '0') or '0', r.get('drop_off_type', '0') or '0', nfkc(r.get('stop_headsign'))))
    freq = defaultdict(list)
    for r in fd.rows('frequencies.txt'): freq[r['trip_id']].append((minute(r['start_time']), minute(r['end_time']), max(60, int(r['headway_secs']))))
    groups = {}
    for t in fd.rows('trips.txt'):
        if t['service_id'] not in cal or t['route_id'] not in routes or len(times.get(t['trip_id'], [])) < 2: continue
        l = sorted(times[t['trip_id']]); head = nfkc(t.get('trip_headsign')) or l[0][6] or clean_stop(stops[l[-1][1]]['stop_name'])
        # 0=乗り降りできる 1=降りるだけ 2=乗るだけ 3=予約がいる
        flag = ''.join('3' if '2' in (x[4], x[5]) or '3' == x[4] else '1' if x[4] == '1' and i < len(l) - 1 else '2' if x[5] == '1' and i else '0' for i, x in enumerate(l))
        key = (t['route_id'], head, t.get('shape_id', ''), tuple(x[1] for x in l), flag); g = groups.setdefault(key, []); s0 = l[0][3]
        prof = tuple(x[3] - s0 for x in l[:-1]) + (l[-1][2] - s0,)
        if any(b < a for a, b in zip(prof, prof[1:])): continue
        for s in [s0] if t['trip_id'] not in freq else [x // 60 for a, b, h in freq[t['trip_id']] for x in range(a * 60, b * 60, h)]: g.append((s, prof, t['service_id']))
    out = []
    for (rid, head, sid, ids, flag), trips in sorted(groups.items(), key=lambda x: str(x[0])):
        if not trips: continue
        r = routes[rid]; ag = agency.get(r.get('agency_id', ''), one); pos = [(round(float(stops[s]['stop_lon']), 5), round(float(stops[s]['stop_lat']), 5)) for s in ids]
        profs = sorted({t[1] for t in trips}); svcs = sorted({cal[t[2]] for t in trips}); names = [clean_stop(stops[s]['stop_name']) for s in ids]; pole = [nfkc(stops[s].get('platform_code')) for s in ids]
        color = r.get('route_color', '').lower(); g = shape_of(shapes, sid, pos); ft = fares.table(rid, [stops[s].get('zone_id') or s for s in ids]); q = []
        for k, p in enumerate(pos):
            # 手入力の路線は、ほかの交通で来る駅が決まっている。山の上の駅を「電車で行ける駅」にしない
            s = ((names[k], *p) if stops[ids[k]]['stop_name'] in m['gate'] else None) if 'gate' in m else station(p, names[k])
            if s and (not q or q[-1][1] != s[0]): q.append([k, s[0], s[1], s[2]])
        o = {'i': 0, 'r': line_name(r, ag), 'g': ag, 'h': clean_stop(head), 'n': names, 'x': pack(pos), 'o': [list(p) for p in profs], 's': svcs, 't': sorted([t[0], profs.index(t[1]), svcs.index(cal[t[2]])] for t in trips)}
        if (w := {'4': 'ferry', '1000': 'ferry', '1200': 'ferry', '0': 'train', '1': 'train', '2': 'train', '5': 'cable', '7': 'cable', '1400': 'cable', '6': 'rope', '1300': 'rope'}.get(r.get('route_type'))): o['w'] = w
        if r.get('route_type') == '714': o['u'] = 1   # ロープウェイなどの代わりに走るバス。山を上がるので、歩ける近さでも出す
        if re.fullmatch('[0-9a-f]{6}', color) and color not in ('ffffff', '000000'): o['c'] = color
        if set(flag) != {'0'}: o['b'] = flag
        if m.get('book'): o['k'] = 1
        if any(pole): o['m'] = pole
        if g: o['l'], o['j'] = g
        if ft is not None and (ft or '無料' in o['r']): o['f'] = ft
        if q: o['q'] = q
        out.append((o, pos, len(json.dumps(o, ensure_ascii=False).encode()), len(trips)))
    return max((base + dt.timedelta(len(v.rstrip('0')) - 1)).isoformat() for v in cal.values()), out

FEED0, BOOK0 = 1000, 5000  # 公開しない路線の、会社と時刻表のファイルの番号の始まり(functions/_lib/bus.js の overlay が重ねる)
def gather(metas, made, feed0=0, book0=0):
    """時刻表を、小さなファイルに分けるまとまりにする"""
    feeds = []; tiles = defaultdict(dict); books = [[]]; places = []; size = 0; trips = 0
    def flush():
        nonlocal size
        if books[-1]: books.append([]); size = 0
    for m in metas:
        if not made[m['file']]: print('  期間外', m['name'], m['file']); continue
        end, l = made[m['file']]
        if feeds and feeds[-1]['n'] == nfkc(m['name']): flush()  # 期間の違う版は、同じファイルに混ぜない
        i = len(feeds); feeds.append({'n': nfkc(m['name']), 'o': nfkc(m['org']), 'l': m['license'], 'u': m['url'], 'a': m['at'], **({'b': m['by']} if m.get('by') else {}), **({'h': m['hand']} if 'hand' in m else {}), **({'x': 1} if m.get('changed') else {}), **({'f': m['full']} if m.get('full') else {}), 'e': end})
        for o, pos, s, n in l:
            o['i'] = feed0 + i; size and size + s > ROOM and flush(); pid = (book0 + len(books) - 1) * 1000 + len(books[-1]); books[-1].append(o); size += s; trips += n; places.append((o, pos))
            for k, (p, name) in enumerate(zip(pos, o['n'])): tiles[(math.floor(p[1] * 10), math.floor(p[0] * 10))].setdefault((name, *p), []).extend((pid, k))
    return feeds, [b for b in books if b], places, tiles, trips
def extras(feeds, books, places, feed0=0, book0=0):
    """一覧に書いておくもの。ほかの交通で来る駅、ロープウェイなどの番号、時刻表ごとの動く日の幅"""
    ids = [(book0 + k) * 1000 + i for k, b in enumerate(books) for i in range(len(b))]; hand = [(pid, o, pos) for pid, (o, pos) in zip(ids, places) if 'h' in feeds[o['i'] - feed0]]
    # ケーブルカーなどの、ほかの交通で来る駅。少し遠くても歩いて使えるよう、バス停の区画とは別に書いておく
    hill = [[pid, x[0], x[2], x[3]] for pid, o, _ in hand if o.get('w') in ('cable', 'rope') for x in o.get('q', [])]
    # 船で渡った先の桟橋も、遠くまで歩いて使う
    hill += [[pid, k, *p] for pid, o, pos in hand if o.get('w') == 'ferry' for k, p in enumerate(pos) if k not in [x[0] for x in o.get('q', [])]]
    rise = [pid for pid, (o, _) in zip(ids, places) if o.get('w') in ('cable', 'rope') or o.get('u')]
    return hill, rise, [[min(x.find('1') for x in v), max(x.rfind('1') for x in v)] for v in ([x for o in b for x in o['s'] if '1' in x] for b in books)]
def on_foot(metas, spot):
    """桟橋からロープウェイの駅までのように、離れていても歩いて乗り継ぐ所。[lon, lat, lon, lat, 分]"""
    return [[*p, *q, w] for m in metas for a, b, w in m.get('walk', []) for n, p in spot if n == clean_stop(a) for k, q in spot if k == clean_stop(b)]
def build(work, out):
    work = pathlib.Path(work); out = pathlib.Path(out); meta = json.loads((work / 'feeds.json').read_text(encoding='utf-8')); base = dt.date.fromisoformat(meta['date']) - dt.timedelta(1)
    if out.exists(): shutil.rmtree(out)
    (out / 't').mkdir(parents=True); (out / 'p').mkdir(); dump = lambda x: json.dumps(x, ensure_ascii=False, separators=(',', ':')); stops = lambda tiles: {f'{y}_{x}': [[n, a, b, v] for (n, a, b), v in sorted(l.items())] for (y, x), l in tiles.items()}
    big = sorted(meta['feeds'], key=lambda m: -(work / m['file']).stat().st_size)  # 大きいものから始めると、終わりがそろう
    with ProcessPoolExecutor(initializer=setup, initargs=(str(work), base.isoformat())) as e: made = {m['file']: e.submit(convert, m) for m in big}; made = {k: v.result() for k, v in made.items()}
    open_ = [m for m in meta['feeds'] if not m.get('closed')]; shut = [m for m in meta['feeds'] if m.get('closed')]
    feeds, books, places, tiles, trips = gather(open_, made); hidden = gather(shut, made, FEED0, BOOK0)
    named = lambda fs, ps, f0: {(n, p) for o, pos in ps if 'h' in fs[o['i'] - f0] for n, p in zip(o['n'], pos)}; spot = named(feeds, places, 0); every = spot | named(hidden[0], hidden[2], FEED0)
    walks = on_foot(open_, sorted(spot)); far = link(places, walks)
    for k, b in enumerate(books): (out / f'p/{k}.json').write_text(dump({'d': base.isoformat(), 'p': b}), encoding='utf-8')
    for k, l in stops(tiles).items(): (out / f't/{k}.json').write_text(dump(l), encoding='utf-8')
    hill, rise, days = extras(feeds, books, places); hills(out, [x for x in places if 'h' in feeds[x[0]['i']]] + hidden[2])
    (out / 'feeds.json').write_text(dump({'at': meta['date'], 'd': base.isoformat(), 'hill': hill, 'rise': rise, **({'walks': walks} if walks else {}), 'days': days, 'cells': sorted(f'{y}_{x}' for y, x in tiles), 'feeds': feeds}), encoding='utf-8')
    if shut:
        fs, bs, ps, ts, n = hidden; foot = on_foot(shut, sorted(every)); link(places + ps, walks + foot, {id(o) for o, _ in ps}); hill, rise, days = extras(fs, bs, ps, FEED0, BOOK0)
        box = {'d': base.isoformat(), 'hill': hill, 'rise': rise, 'walks': foot, 'days': {BOOK0 + k: v for k, v in enumerate(days)}, 'feeds': {FEED0 + k: v for k, v in enumerate(fs)}, 'cells': sorted(stops(ts))}  # 目次。区画と便は、暗号にして別に分けて置く
        sys.path.insert(0, str(HERE.parent / 'closed')); import seal; many, size = seal.put(stops(ts), {BOOK0 + k: {'d': base.isoformat(), 'p': b} for k, b in enumerate(bs)})
        s = dump(box); (HERE.parent / 'functions/_closed/bus.js').write_text('// scripts/build_bus.py が closed/ から作る目次。公開用のリポジトリには入れない\nexport default ' + s + ';\n', encoding='utf-8'); print(f'公開しない路線 {len(fs)} 便 {n} 目次 {len(s.encode()) // 1024}KB 暗号にしたファイル {many} 合計 {size // 1024}KB')
    n = sum(f.stat().st_size for f in out.rglob('*.json')); print(f'バスを1回乗り継いで駅と行き来できるまとまり {far}'); print(f'会社や路線網 {len(feeds)} 便 {trips} まとまり {len(places)} バス停 {sum(map(len, tiles.values()))} 区画 {len(tiles)} 便のファイル {len(books)} 合計 {n // 1024}KB 最大の区画 {max(f.stat().st_size for f in (out / "t").iterdir()) // 1024}KB')

def link(places, walks=(), only=None):
    """バス1本では駅と行き来できない停留所のために、ほかのバスを1本はさむと行き来できる駅を書いておく。v = [向き(0=駅から来る 1=駅へ行く), 乗り換える停留所, 駅名, lon, lat, 駅との所要分]"""
    legs = defaultdict(list)
    for a, b, c, d, w in walks: legs[(a, b)].append(((c, d), w)); legs[(c, d)].append(((a, b), w))
    grid = defaultdict(list); key = lambda p: (round(p[1] / .002), round(p[0] / .0025)); count = 0; near = set(); days = {}
    def flags(o): return o.get('b') or '0' * len(o['n'])
    def meet(a, b):
        k = (a, b)
        if k not in days: days[k] = any(u == v == '1' for i in a for j in b for u, v in zip(i, j))
        return days[k]
    for o, pos in places:
        b = flags(o); hs = [x[0] for x in o.get('q', [])]
        for h in hs: near |= {(0, pos[h], o['n'][h]), (1, pos[h], o['n'][h])}
        if not hs: continue
        rec = (o['q'], b, o['o'][0], tuple(o['s']), len(o['t']), o)
        for k, p in enumerate(pos):
            grid[key(p)].append((rec, k, p))
            if b[k] != '2' and any(h < k and b[h] != '1' for h in hs): near.add((0, p, o['n'][k]))
            if b[k] != '1' and any(h > k and b[h] != '2' for h in hs): near.add((1, p, o['n'][k]))
    for o, pos in places:
        if only is not None and id(o) not in only: continue
        b = flags(o); sv = tuple(o['s']); last = len(pos) - 1; hill = o.get('w') in ('cable', 'rope')  # ケーブルカーなどは、ふもとの駅へ歩いて行けるときも、バスで行く方法を書いておく。バス停からは300mまで歩く(bus.js の RISE と同じ)
        for side in (0, 1):
            lone = [k for k, p in enumerate(pos) if (hill or (side, p, o['n'][k]) not in near) and b[k] != ('2' if side == 0 else '1')]
            if not lone: continue
            # 0: 駅から来てここで乗り継ぎ、先へ行く 1: ここまで来て乗り継ぎ、駅へ行く
            best = {}
            for k in (range(0, max(lone)) if side == 0 else range(min(lone) + 1, last + 1)):
                if b[k] == ('1' if side == 0 else '2'): continue
                reach = sum(d > k if side == 0 else d < k for d in lone); by = [(c, 0) for y, x in [key(pos[k])] for i in (-1, 0, 1) for j in (-1, 0, 1) for c in grid.get((y + i, x + j), ())] + [(c, w) for t, w in legs.get(tuple(pos[k]), ()) for c in grid.get(key(t), ()) if c[2] == t]
                for c, foot in by:
                    (q, cb, co, cs, ct, co_), m, s = c
                    if co_ is o or hill and co_['r'] == o['r'] or cb[m] == ('2' if side == 0 else '1') or not foot and metres(pos[k], s) > (300 if hill else 200) or not meet(sv, cs): continue
                    for h, name, lon, lat in q:
                        if (h >= m or cb[h] == '1') if side == 0 else (h <= m or cb[h] == '2'): continue
                        ride = abs(co[m] - co[h]) + foot; e = best.setdefault(name, [(0, 0), None, 0]); e[2] += ct
                        if (reach, -ride) > e[0] or not e[1]: e[0] = (reach, -ride); e[1] = [side, k, name, lon, lat, ride]
            l = sorted(best.values(), key=lambda e: (-e[0][0], -e[2]))[:3]
            if l: o.setdefault('v', []).extend(e[1] for e in l)
        count += 'v' in o
    return count

COMMON = {'山麓', '山頂', '中腹', '温泉', '府中', '公園前', '久遠寺', '奥之院', '宮脇', '東雲口'}
def hills(out, places):
    """手入力のケーブルカーなどの駅を、検索で出せるように書いておく(形は stations.json と同じ)。同じ名前の駅が近くにあるものは入れない"""
    d = json.loads((HERE.parent / 'public/data/stations.json').read_text(encoding='utf-8')); all = [(n, x / 1e5, y / 1e5, p, k) for n, y, x, p, k in zip(d['n'], d['y'], d['x'], d['p'], d['k'])]; got = {}
    for o, pos in places:
        if o.get('w') not in ('train', 'cable', 'rope'): continue
        line = re.sub(r'\(.*?\)$', '', o['r'])
        for n, p in zip(o['n'], pos):
            bare = re.sub('駅$', '', n); name = f'{line} {bare}' if bare in COMMON else bare
            if name in got or any(re.sub('駅$', '', s[0]) == bare and not s[4] and metres(p, s[1:3]) < 1500 for s in all): continue
            got[name] = (*p, min(all, key=lambda s: metres(p, s[1:3]))[3])
    l = sorted(got.items()); (out / 'hills.json').write_text(json.dumps({'n': [n for n, _ in l], 'y': [round(v[1] * 1e5) for _, v in l], 'x': [round(v[0] * 1e5) for _, v in l], 'p': [v[2] for _, v in l], 'k': [0] * len(l)}, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')

def rail_stations():
    d = json.loads((HERE.parent / 'public/data/stations.json').read_text(encoding='utf-8'))
    return [(n, x / 1e5, y / 1e5) for n, y, x, ship in zip(d['n'], d['y'], d['x'], d['k']) if not ship and not re.search('のりば|港|ターミナル|=', n)]
if __name__ == '__main__': build(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else HERE.parent / 'public/data/bus')
