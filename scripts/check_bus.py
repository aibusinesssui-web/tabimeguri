"""変換したバスの時刻表を、元のGTFSと突き合わせる。前の版があれば、大きく減っていないかも見る。

使い方: python scripts/check_bus.py <作業フォルダー> [前の public/data/bus]
元のデータは build_bus.py とは別の読み方で数え、同じ思い違いをしないようにしている
"""
import csv, datetime as D, io, json, pathlib, random, sys, unicodedata, zipfile
csv.field_size_limit(10**9); work = pathlib.Path(sys.argv[1]); new = pathlib.Path('public/data/bus'); old = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else None
bad = []; meta = json.loads((new / 'feeds.json').read_text()); src = json.loads((work / 'feeds.json').read_text())
hid = pathlib.Path('functions/_closed/bus.js'); shut = json.loads(hid.read_text().split('export default ', 1)[1].rstrip(';\n')) if hid.exists() else {'feeds': {}, 'p': {}}  # 公開しない路線。番号は1000から
if hid.exists(): sys.path.insert(0, 'closed'); import seal; shut = seal.everything(shut)   # 暗号にして分けて置いたものを、全部開いて確かめる
def rows(z, name):
    """表を読む。フォルダーに入れて固めてある所もあるので、名前は最後の部分だけで探す"""
    p = next((n for n in z.namelist() if n.split('/')[-1] == name), None); return list(csv.DictReader(io.StringIO(z.read(p).decode('utf-8-sig')))) if p else []
def over(f):
    """これから先に運行日が1日もない版。アプリには入らないので、番号からも外す"""
    z = zipfile.ZipFile(work / f['file']); base = D.date.fromisoformat(src['date']) - D.timedelta(1); ex = {}
    for r in rows(z, 'calendar_dates.txt'): ex[r['service_id'], r['date']] = r['exception_type']
    days = [d for k in range(SPAN) if f.get('from', '') <= (d := base + D.timedelta(k)).isoformat() <= f.get('to', '2099-12-31')]
    if any(e == '1' and D.date(int(d[:4]), int(d[4:6]), int(d[6:])) in days for (s, d), e in ex.items()): return False
    return not any(c['start_date'] <= (k := d.strftime('%Y%m%d')) <= c['end_date'] and c[WEEK[d.weekday()]] == '1' and ex.get((c['service_id'], k)) != '2' for c in rows(z, 'calendar.txt') for d in days)
WEEK = 'monday tuesday wednesday thursday friday saturday sunday'.split(); SPAN = len(next(iter(json.loads(next(iter(sorted((new / 'p').glob('*.json')))).read_text())['p']))['s'][0])
if len(meta['feeds']) + len(shut['feeds']) != len(src['feeds']):
    gone = [f for f in src['feeds'] if over(f)]; print('走る日の終わった版', [f['name'] for f in gone]); src['feeds'] = [f for f in src['feeds'] if f not in gone]
wide = [f for f in src['feeds'] if not f.get('closed')]; kept = [f for f in src['feeds'] if f.get('closed')]; at = {f['file']: i for i, f in enumerate(wide)} | {f['file']: 1000 + i for i, f in enumerate(kept)}
if (len(meta['feeds']), len(shut['feeds'])) != (len(wide), len(kept)): bad.append(f"路線網の数が違う {len(meta['feeds'])}+{len(shut['feeds'])} / {len(wide)}+{len(kept)}")
for f in kept:  # 公開する側に混ざっていないか
    if any(x['n'] == f['name'] for x in meta['feeds']) or any(f['name'] == x['name'] for x in json.loads(pathlib.Path('scripts/rail_hand.json').read_text())['lines']): bad.append(f"公開しない路線が、公開する側に入っている {f['name']}")
pats = [(p, json.loads(p.read_text())) for p in sorted((new / 'p').glob('*.json'), key=lambda x: int(x.stem))] + [(hid, d) for d in shut['p'].values()]
def fare(p, i, j):
    f = p.get('f'); n = len(p['n'])
    if f is None: return None
    if not isinstance(f, list): return f
    c = ord(f[1][i * (2 * n - i - 1) // 2 + j - i - 1]); return None if c == 32 else f[0][c - 36 if c > 92 else c - 35]
by = {}; near = {}; trips = 0
for path, d in pats:
    base = D.date.fromisoformat(d['d'])
    for p in d['p']:
        trips += len(p['t']); n = len(p['n'])
        if any(len(o) != n for o in p['o']) or any(len(s) < 60 for s in p['s']): bad.append(f'{path.name} 長さが合わない {p["r"]}')
        for s, o, v in p['t']: k = (p['i'], tuple(p['n']), tuple(s + m for m in p['o'][o])); by.setdefault(k, []).append((p, p['s'][v], base)); near.setdefault((p['i'], n, k[2][0]), []).append((k[2], (p, p['s'][v], base)))
rnd = random.Random(7); seen = same = priced = 0
table = rows
def mins(t): h, m, _ = t.split(':'); return int(h) * 60 + int(m)
for i, f in ((at[f['file']], f) for f in src['feeds']):
    z = zipfile.ZipFile(work / f['file']); stops = {r['stop_id']: r for r in table(z, 'stops.txt')}; tr = {r['trip_id']: r for r in table(z, 'trips.txt')}
    if not tr: bad.append(f"{f['name']} の便の表が読めない")
    pick = set(rnd.sample(sorted(tr), min(25, len(tr)))); st = {}
    for r in table(z, 'stop_times.txt'):
        if r['trip_id'] in pick: st.setdefault(r['trip_id'], []).append(r)
    cal = {r['service_id']: r for r in table(z, 'calendar.txt')}; ex = {(r['service_id'], r['date']): r['exception_type'] for r in table(z, 'calendar_dates.txt')}
    rules = {}; price = {r['fare_id']: float(r['price']) for r in table(z, 'fare_attributes.txt') if r['price'].strip().replace('.', '', 1).isdigit()}  # 「不可」と書かれた行がある
    for r in table(z, 'fare_rules.txt'): rules.setdefault((r.get('route_id') or '', r.get('origin_id') or '', r.get('destination_id') or ''), []).append(price.get(r['fare_id']))
    for t in sorted(pick):
        l = sorted(st.get(t, []), key=lambda r: int(r['stop_sequence']))
        if len(l) < 2 or any(not (r['departure_time'] or r['arrival_time']) for r in l): continue
        def on(d):
            k = d.strftime('%Y%m%d'); e = ex.get((tr[t]['service_id'], k)); c = cal.get(tr[t]['service_id'])
            if e: return e == '1'
            return bool(c) and c['start_date'] <= k <= c['end_date'] and c[('monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday')[d.weekday()]] == '1'
        lo, hi = D.date.fromisoformat(f.get('from', '2000-01-01')), D.date.fromisoformat(f.get('to', '2099-12-31')); today = D.date.fromisoformat(meta['at']); days = [today + D.timedelta(k) for k in range(90)]; run = [d for d in days if lo <= d <= hi and on(d)]
        if not run: continue
        seen += 1; names = tuple(stops[r['stop_id']]['stop_name'].strip() for r in l); times = tuple(mins(r['departure_time'] or r['arrival_time']) for r in l[:-1]) + (mins(l[-1]['arrival_time'] or l[-1]['departure_time']),)
        hit = [x for tm, x in near.get((i, len(names), times[0]), []) if all(abs(a - b) <= 1 for a, b in zip(tm, times))] if (i, names, times) not in by else by[(i, names, times)]
        # 同じ時刻に出る別の路線と取り違えないよう、停留所の名前がいちばん合う便だけを残す(アプリの名前は「9番のりば」などを省いている)
        like = lambda x: sum(unicodedata.normalize('NFKC', q).startswith(z) for z, q in zip(x[0]['n'], names)); hit = [x for x in hit if like(x) == max(map(like, hit))]
        ok = [x for x in hit if all(x[1][(d - x[2]).days:(d - x[2]).days + 1] == '1' for d in run)]
        if not ok: bad.append(f"{f['name']} の便 {t} が見つからない {names[0]} {times[0]}分 {'日が違う' if hit else ''}"); continue
        same += 1; a, b = sorted(rnd.sample(range(len(l)), 2)); A, B = stops[l[a]['stop_id']].get('zone_id') or '', stops[l[b]['stop_id']].get('zone_id') or ''; want = rules.get((tr[t]['route_id'], A, B)) or rules.get(('', A, B)) or rules.get((tr[t]['route_id'], '', ''))
        got = fare(ok[0][0], a, b)
        if want and got is not None:
            priced += 1
            if got not in want: bad.append(f"{f['name']} {names[a]}→{names[b]} の運賃 {got} / 元 {want}")
print(f'元の便 {seen} のうち {same} が一致、運賃 {priced} 件を確認、全部で {trips} 便')
if old and (old / 'feeds.json').exists():
    n0 = sum(len(p['t']) for x in (old / 'p').glob('*.json') for p in json.loads(x.read_text())['p']); print(f'前の版 {n0} 便')
    if trips < n0 * 0.7: bad.append(f'便が大きく減った {n0} → {trips}')
print('\n'.join(bad[:25]) or '問題なし'); sys.exit(bool(bad))
