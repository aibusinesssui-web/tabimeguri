"""公開データのない鉄道や船の時刻表(rail_hand.json)を、バスと同じ GTFS の形にして作業フォルダーへ足す。

使い方: python scripts/rail_hand.py <作業フォルダー> [check]   (fetch_bus.py が feeds.json を作った最後に呼ぶ)
rail_hand.json の書き方:
- stops  [駅名, 経度, 緯度, 1なら「ほかの交通で来る駅」]。上り(up)はこの順、下り(down)は逆の順。min は駅の間の分、back は逆向きが違うとき
- yen    大人の片道。数字なら一律、{"0-1": 円} なら stops の番号の組(逆向きがなければ同じ額)。往復券だけの所は書かない
         日によって違うときは [{"on": …, "yen": …}, …]。rules と同じく、はじめに合ったものを使う
- walk   離れていても歩いて乗り継ぐ所。[["宮島桟橋", "紅葉谷", 26]] は、公式の案内で26分。2つめはほかの路線の駅でもよく、船でしか行けない駅とみる
- every  時刻表がなく、次々に出る所。"約1分おき" のように書くと、路線の名前に付ける。時刻は10分ごとなどの目安を入れておく
- rules  上から順に見て、はじめに日付と曜日が合ったものを使う。off は運休、both は両方向が同じ時刻
  on     "03-01~11-30"(毎年)、"2027-02-24~2027-03-05"、"2027-01-01"、"*-01"(毎月1日)。空白で区切って、いくつも並べられる
  days   使う曜日。祝日は、days を書いた決まりには当てはまらない。any を付けると、祝日も曜日だけで見る。"休火" は「火曜。祝日のときは次の平日」。"2,4木" は「第2・第4木曜。祝日は当てはまらない」
  時刻   "9:00-17:00/20"(20分ごと)、"12:00,30"。駅ごとに違うときは ["9:00 9:24 9:57", …]("-" は通らない駅)
         並びの中には "9:00-16:00/10" や、途中の駅の間だけの "16:10 @0-1" も書ける
- see    公式ページの本文かリンクにあるはずの文字。毎週見て、消えていたら時刻が変わったとみて、画面で知らせる
- at     公式ページで確かめた日。to はこの内容を信じてよい最後の日(書かなければ LAST)
"""
import csv, datetime as dt, html, io, json, pathlib, re, sys, unicodedata, urllib.parse, urllib.request, zipfile
from concurrent.futures import ThreadPoolExecutor

HERE = pathlib.Path(__file__).resolve().parent; LAST = '2027-12-28'  # 次の年末年始の特別な時刻は、まだ決まっていない
KIND = {'bus': '3', 'train': '2', 'rope': '6', 'cable': '7', 'ferry': '4'}; WEEK = '月火水木金土日'; LICENSE = '公式サイトで確かめて入力'

def _equinox(y, a): return int(a + 0.242194 * (y - 1980) - (y - 1980) // 4)
def _own(d):
    """祝日法で決まっている日。src/lib/hours.ts と同じ決め方"""
    y, m, n = d.year, d.month, d.day; nth = (n - 1) // 7 + 1 if d.weekday() == 0 else 0
    return (m, n) in {(1, 1), (2, 11), (2, 23), (4, 29), (5, 3), (5, 4), (5, 5), (8, 11), (11, 3), (11, 23)} or (m, nth) in {(1, 2), (7, 3), (9, 3), (10, 2)} or (m, n) in {(3, _equinox(y, 20.8431)), (9, _equinox(y, 23.2488))}
def holiday(d):
    one = dt.timedelta(1)
    if _own(d): return True
    if _own(d - one) and _own(d + one): return True
    p = d - one
    while _own(p):
        if p.weekday() == 6: return True
        p -= one
    return False

def matches(rule, d):
    md = d.strftime('%m-%d'); iso = d.isoformat()
    def within(on):
        if on.startswith('*-'): return md[3:] == on[2:]
        a, _, b = on.partition('~'); b = b or a; x = iso if len(a) > 5 else md; return a <= x <= b if a <= b else x >= a or x <= b
    hit = any(within(on) for on in rule['on'].split()); days = rule.get('days')
    if not hit or not days: return hit
    if rule.get('any'): return WEEK[d.weekday()] in days
    if m := re.fullmatch(r'([1-5,]+)(.)', days): return WEEK[d.weekday()] == m[2] and str((d.day + 6) // 7) in m[1].split(',') and not holiday(d)
    if days[0] == '休':  # 祝日と重なったら次の平日に休む
        if holiday(d): return False
        p = d
        while WEEK[p.weekday()] != days[1]:
            p -= dt.timedelta(1)
            if not holiday(p): return False
        return True
    return WEEK[d.weekday()] in days and not holiday(d)

def mins(t): h, m = t.split(':'); return int(h) * 60 + int(m)
def times(spec):
    out = []
    for w in spec.split():
        if m := re.fullmatch(r'(\d+:\d\d)-(\d+:\d\d)/(\d+)', w):
            a, b, s = mins(m[1]), mins(m[2]), int(m[3])
            if (b - a) % s: raise ValueError(f'{w} は終わりの時刻に合わない')
            out += range(a, b + 1, s)
        elif re.fullmatch(r'\d+:\d\d(,\d\d)*', w): h, l = w.split(':'); out += [int(h) * 60 + int(x) for x in l.split(',')]
        else: raise ValueError(f'読めない時刻 {w}')
    if out != sorted(set(out)): raise ValueError(f'順番がおかしい {spec}')
    return out
def runs(line, rule, side):
    """片方向の便。(駅の番号, 時刻) の並びの一覧"""
    spec = rule.get(side, rule.get('both')); n = len(line['stops']); order = list(range(n)) if side == 'up' else list(range(n))[::-1]
    if not spec or rule.get('off'): return []
    step = line.get('min', []) if side == 'up' else line.get('back', line.get('min', [])[::-1]); at = [0]
    for m in step: at.append(at[-1] + m)
    if isinstance(spec, list):
        out = []
        for row in spec:
            if '/' in row or '@' in row:
                row, _, part = row.partition(' @'); ends = [int(x) for x in part.split('-')] if part else [0, n - 1]; use = [(k, x) for k, x in zip(order, at) if ends[0] <= k <= ends[1]]
                out += [[(k, t + x - use[0][1]) for k, x in use] for t in times(row)]; continue
            l = [(k, mins(t)) for k, t in zip(order, row.split()) if t != '-']
            if len(l) < 2 or any(b[1] <= a[1] for a, b in zip(l, l[1:])): raise ValueError(f'{line["id"]} {row}')
            out.append(l)
        return out
    return [[(k, t + x) for k, x in zip(order, at)] for t in times(spec)]
def fares(line, y):
    n = len(line['stops']); out = {}
    for a in range(n):
        for b in range(n):
            if a != b: out[(a, b)] = y if y is None or isinstance(y, int) else y.get(f'{a}-{b}', y.get(f'{b}-{a}'))
    return out

def write(line, path, changed=False, paths={}):
    """1つの路線を GTFS にする。中身が同じなら、いつ作っても同じファイルになる"""
    a, b = dt.date.fromisoformat(line['at']), dt.date.fromisoformat(line.get('to', LAST)); used = {}; yens = line.get('yen'); yens = yens if isinstance(yens, list) else [{'on': '01-01~12-31', 'yen': yens}]
    for i in range((b - a).days + 1):
        d = a + dt.timedelta(i); k = next((k for k, r in enumerate(line['rules']) if matches(r, d)), None)
        if k is not None and not line['rules'][k].get('off'): used.setdefault((k, next(i for i, y in enumerate(yens) if matches(y, d))), []).append(d.strftime('%Y%m%d'))
    sid = lambda u: '-'.join(map(str, u)) if len(yens) > 1 else str(u[0]); name = line['name'] + (f'({line["every"]})' if line.get('every') else '')
    t = {'agency.txt': [['agency_id', 'agency_name', 'agency_url', 'agency_timezone'], ['1', line['org'], line['url'], 'Asia/Tokyo']], 'routes.txt': [['route_id', 'agency_id', 'route_short_name', 'route_long_name', 'route_type'], *[[i + 1, '1', '', name, KIND[line['kind']]] for i in range(len(yens))]],
         'stops.txt': [['stop_id', 'stop_name', 'stop_lat', 'stop_lon', 'zone_id']] + [[k, s[0], s[2], s[1], k] for k, s in enumerate(line['stops'])], 'trips.txt': [['route_id', 'service_id', 'trip_id', 'trip_headsign', 'direction_id', 'shape_id']], 'stop_times.txt': [['trip_id', 'arrival_time', 'departure_time', 'stop_id', 'stop_sequence']],
         'calendar_dates.txt': [['service_id', 'date', 'exception_type']] + [[sid(u), d, 1] for u, l in sorted(used.items()) for d in l], 'fare_attributes.txt': [['fare_id', 'price', 'currency_type', 'payment_method', 'transfers']], 'fare_rules.txt': [['fare_id', 'route_id', 'origin_id', 'destination_id']],
         'feed_info.txt': [['feed_publisher_name', 'feed_publisher_url', 'feed_lang', 'feed_end_date', 'feed_version'], [line['org'], line['url'], 'ja', b.strftime('%Y%m%d'), f'{line["at"]}{" changed" if changed else ""}']]}
    for i, w in enumerate(yens):
        for (x, y), yen in fares(line, w['yen']).items():
            if yen: f = f'{x}-{y}' + (f'-{i + 1}' if i else ''); t['fare_attributes.txt'].append([f, yen, 'JPY', 1, 0]); t['fare_rules.txt'].append([f, i + 1, x, y])
    way = paths.get(line['id'])
    if way: t['shapes.txt'] = [['shape_id', 'shape_pt_lat', 'shape_pt_lon', 'shape_pt_sequence']] + [[s, p[1], p[0], i] for s, l in ((0, way), (1, way[::-1])) for i, p in enumerate(l)]
    for u in sorted(used):
        k = u[0]
        for d, side in enumerate(('up', 'down')):
            for n, l in enumerate(runs(line, line['rules'][k], side)):
                tid = f'{sid(u)}-{side}-{n}'; t['trips.txt'].append([u[1] + 1, sid(u), tid, line['stops'][l[-1][0]][0], d, d if way else '']); t['stop_times.txt'] += [[tid, *[f'{m // 60}:{m % 60:02}:00'] * 2, s, q] for q, (s, m) in enumerate(l)]
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
        for name, rows in sorted(t.items()):
            f = io.StringIO(); csv.writer(f, lineterminator='\n').writerows(rows); z.writestr(zipfile.ZipInfo(name, (2020, 1, 1, 0, 0, 0)), f.getvalue(), zipfile.ZIP_DEFLATED)

plain = lambda s: re.sub(r'\s+', '', unicodedata.normalize('NFKC', urllib.parse.unquote(html.unescape(s))))
def missing(line):
    """公式ページから消えた文字。ページが開けないときは分からないので None"""
    try: r = urllib.request.Request(line['url'], headers={'User-Agent': 'Mozilla/5.0 (compatible; data-build/1.0)'}); raw = urllib.request.urlopen(r, timeout=25).read().decode('utf-8', 'replace')
    except Exception as e: print('  公式ページが開けない', line['name'], str(e)[:60]); return None
    t = plain(raw) + plain(re.sub(r'<[^>]*>', '', raw)); return [s for s in line['see'] if plain(s) not in t]
def known():
    """手入力の路線。転載を断っている所の分は、公開していない closed/ にだけあり、なければ飛ばす"""
    out = []
    for p, closed in ((HERE / 'rail_hand.json', False), (HERE.parent / 'closed/rail_hand.json', True)):
        if p.exists(): out += [{**l, 'closed': 1} if closed else l for l in json.loads(p.read_text(encoding='utf-8'))['lines']]
    return out
def add(work, today, look=True):
    """作業フォルダーへ書き、feeds.json に足す行を返す"""
    work = pathlib.Path(work); lines = known(); p = HERE / 'rail_hand_paths.json'; paths = json.loads(p.read_text(encoding='utf-8')) if p.exists() else {}; out = []
    pages = {l['url']: l for l in lines}
    with ThreadPoolExecutor(6) as e: gone = dict(zip(pages, e.map(missing, pages.values()))) if look else {}
    for l in lines:
        if l.get('to', LAST) < today: print('::warning::期限切れの手入力の時刻表', l['name'], l.get('to', LAST)); continue
        g = gone.get(l['url']) or []
        if g: print('::warning::公式ページが変わったようです', l['name'], g, l['url'])
        name = f'zhand__{l["id"]}.zip'; write(l, work / name, bool(g), paths)
        out.append({'file': name, 'name': l['name'], 'org': l['org'], 'license': LICENSE, 'url': l['url'], 'at': l['at'], 'to': l.get('to', LAST), 'hand': (f'時刻表はなく、{l["every"]}に出ます。出ている時刻は目安です。' if l.get('every', '').endswith('おき') else '時刻表はなく、動いている間はいつでも乗れます。出ている時刻は目安です。' if l.get('every') else '') + l.get('note', ''), **({'walk': l['walk']} if 'walk' in l else {}), **({'closed': 1} if l.get('closed') else {}), **({} if l['kind'] in ('bus', 'ferry') else {'gate': [s[0] for s in l['stops'] if len(s) > 3]}), **({'changed': 1} if g else {})})
    more = HERE.parent / 'closed/feeds.py'  # 公開していない側に、ほかの時刻表があれば足す
    if more.exists(): sys.path.insert(0, str(more.parent)); out += __import__('feeds').add(work, today, look)
    print(f'手入力の時刻表 {len(out)}'); return out
if __name__ == '__main__':
    w = pathlib.Path(sys.argv[1]); f = w / 'feeds.json'; d = json.loads(f.read_text(encoding='utf-8')); d['feeds'] = [x for x in d['feeds'] if 'hand' not in x] + add(w, d['date'], 'check' in sys.argv[2:]); f.write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding='utf-8')
