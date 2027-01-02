"""rail_hand.py の、日付と時刻の決まりを確かめる。使い方: python scripts/test_rail_hand.py"""
import datetime as dt, json, pathlib, sys, tempfile, zipfile
import rail_hand as R
D = dt.date.fromisoformat; L = {l['id']: l for l in R.known()}
def got(name, day, side='up'):
    l = L[name]; r = next((r for r in l['rules'] if R.matches(r, D(day))), {'off': 1}); x = R.runs(l, r, side); f = lambda m: f'{m // 60}:{m % 60:02}'; return (len(x), f(x[0][0][1]), f(x[-1][0][1])) if x else None
assert [str(D('2027-01-01') + dt.timedelta(i))[5:] for i in range(365) if R.holiday(D('2027-01-01') + dt.timedelta(i))] == '01-01 01-11 02-11 02-23 03-21 03-22 04-29 05-03 05-04 05-05 07-19 08-11 09-20 09-23 10-11 11-03 11-23'.split()
assert R.holiday(D('2026-09-22')) and R.holiday(D('2026-05-06'))  # はさまれた日と振り替え
assert R.times('9:20-10:00/20 12:00,30') == [560, 580, 600, 720, 750]
assert got('sakamoto', '2027-01-05') == (18, '8:30', '17:00') and got('sakamoto', '2027-03-06') == (20, '8:00', '17:30') and got('sakamoto', '2027-02-24') is None
assert got('oyama', '2027-01-06')[2] == '16:30' and got('oyama', '2027-01-09')[2] == '17:00' and got('oyama', '2027-01-11')[2] == '17:00'  # 平日、土曜、祝日の月曜
assert got('maya', '2027-04-27') is None and got('maya', '2027-05-04') and got('maya', '2027-05-06') is None and got('maya', '2027-05-13')[2] == '17:40'  # 火曜は休み、祝日なら次の平日
assert got('sarakura', '2027-01-05') is None and got('sarakura', '2027-01-06') == (27, '10:00', '19:20') and got('sarakura', '2027-05-04')[2] == '21:20'
assert got('yakuri', '2027-02-01')[1] == '5:00' and got('yakuri', '2027-02-02', 'down')[2] == '17:15'
assert [got('amabune', '2027-01-20', x)[0] for x in ('up', 'down')] == [14, 15] and [got('amabune', '2027-04-15', x)[0] for x in ('up', 'down')] == [16, 17] and got('amabune', '2027-01-02') == (7, '9:45', '15:30')  # 天橋立観光船。冬、春から、正月三が日(宮津発着だけ)
R1 = lambda on, d, **k: R.matches({'on': on, **k}, D(d))
assert [d for d in range(1, 32) if R1('01-01~12-31', f'2027-01-{d:02}', days='2,4木')] == [14, 28] and not R1('01-01~12-31', '2027-09-23', days='2,4木')  # 第2・第4。祝日は当てはまらない
assert R1('12-31 2027-01-02~2027-01-03', '2027-01-03') and not R1('12-31 2027-01-02~2027-01-03', '2027-01-01')
assert got('kinosaki', '2026-12-31')[2] == '16:50' and got('kinosaki', '2027-01-14') is None and got('kinosaki', '2027-01-15')[0] == 23 and got('kinosaki', '2027-01-17')[0] == 24  # 12:30の便は日曜と祝日だけ
assert got('komagatake', '2027-01-27') is None and got('komagatake', '2027-02-05') == (8, '9:05', '16:05') and got('komagatake', '2027-08-12') == (23, '6:00', '17:00')
def sea(day, side): l = L['matsudai']; r = next(r for r in l['rules'] if R.matches(r, D(day))); return [f'{x[0][1] // 60}:{x[0][1] % 60:02}' for x in R.runs(l, r, side)]
assert (len(sea('2027-01-08', 'up')), len(sea('2027-01-08', 'down')), len(sea('2027-01-01', 'up')), len(sea('2027-01-03', 'down'))) == (50, 50, 104, 69)
assert sea('2026-12-31', 'up')[-7:] == ['20:00', '20:35', '22:45', '23:00', '23:15', '23:30', '23:45'] and sea('2027-01-01', 'down')[0] == '0:00' and sea('2027-01-04', 'down')[-1] == '20:15'  # 大みそかは夜中も動く
X = {'id': 'x', 'name': '試し', 'org': '会社', 'kind': 'rope', 'at': '2027-01-01', 'to': '2027-01-02', 'url': '', 'stops': [['ふもと', 135, 35, 1], ['中', 135.01, 35], ['山頂', 135.02, 35]], 'min': [5, 6], 'yen': {'0-1': 100, '0-2': 200}, 'every': '約1分おき', 'rules': [{'on': '01-01~12-31', 'up': ['9:00-9:20/10', '16:10 @0-1'], 'down': ['9:00 9:10 -', '- 9:30 9:40']}]}
assert R.runs(X, X['rules'][0], 'up')[-1] == [(0, 970), (1, 975)] and R.runs(X, X['rules'][0], 'up')[0] == [(0, 540), (1, 545), (2, 551)] and [[k for k, _ in l] for l in R.runs(X, X['rules'][0], 'down')] == [[2, 1], [1, 0]]  # 途中の駅の間だけの便
with tempfile.TemporaryDirectory() as t:
    def read(id, name): p = pathlib.Path(t) / 'x.zip'; R.write(L[id], p); return zipfile.ZipFile(p).read(name).decode()
    assert read('kankakei', 'routes.txt').count('寒霞渓') == 3 and {x.split(',')[1] for x in read('kankakei', 'fare_attributes.txt').split()[1:]} == {'1200', '1300', '1500'}
    assert not read('usuzan', 'fare_attributes.txt').split()[1:]  # 片道の券がない所は運賃を出さない
with tempfile.TemporaryDirectory() as t:
    p = pathlib.Path(t); l = L['oyama']; R.write(l, p / 'a.zip'); R.write(l, p / 'b.zip'); assert (p / 'a.zip').read_bytes() == (p / 'b.zip').read_bytes()
    R.write(l, p / 'c.zip', True); assert (p / 'a.zip').read_bytes() != (p / 'c.zip').read_bytes(); assert '1' in zipfile.ZipFile(p / 'a.zip').read('calendar_dates.txt').decode()
# 決まりから外れたデータを整える。.csv は .txt に、前の年度のままの運行日は、新しい年度の日が書いてあるときだけ延ばす
import io, fetch_bus as F
def pack(**t):
    b = io.BytesIO()
    with zipfile.ZipFile(b, 'w') as z: [z.writestr(k.replace('__', '.'), v) for k, v in t.items()]
    return {n: zipfile.ZipFile(io.BytesIO(x)).read(n).decode() for x in [F.mend(b.getvalue())] for n in zipfile.ZipFile(io.BytesIO(x)).namelist()}
info = 'feed_start_date,feed_end_date\n20260401,20270331\n'; cal = 'service_id,start_date,end_date\na,20250401,20260331\n'; day = 'service_id,date,exception_type\na,{},2\n'
assert pack(stops__csv='x', feed_info__txt=info).keys() == {'stops.txt', 'feed_info.txt'}
assert '20270331' in pack(feed_info__txt=info, calendar__txt=cal, calendar_dates__txt=day.format('20260503'))['calendar.txt'] and pack(feed_info__txt=info, calendar__txt=cal, calendar_dates__txt=day.format('20250503'))['calendar.txt'] == cal
# 公式の案内と食い違う公開データの直し(fetch_bus.tune)。祝日は日祝の便、年始は運休、外すと決めた便は消える
import csv, fetch_bus as B, io
def pack(**t):
    f = io.BytesIO()
    with zipfile.ZipFile(f, 'w') as o: [o.writestr(k + '.txt', v) for k, v in t.items()]
    return f.getvalue()
Z = pack(trips='route_id,service_id,trip_id\nA,1_平日,a\nA,1_日祝,b\nB,1_平日,c\n', calendar_dates='service_id,date,exception_type\n1_平日,20261231,2\n')
def ex(s): z = zipfile.ZipFile(io.BytesIO(B.tune(Z, {'name': '試し', **s}, '2026-12-30'))); return {(r['service_id'], r['date']): r['exception_type'] for r in csv.DictReader(io.StringIO(z.read('calendar_dates.txt').decode()))}, z.read('trips.txt').decode()
e, t = ex({'holiday': {'平日': '日祝'}, 'off': '12-31~01-02', 'drop': '^B '})
assert e['1_平日', '20270111'] == '2' and e['1_日祝', '20270111'] == '1' and e['1_日祝', '20270101'] == '2' and ('1_日祝', '20270103') not in e and e['1_日祝', '20261231'] == '2' and t.count('\n') == 3 and ',c' not in t
for bad in ({'holiday': {'平日': '休日'}}, {'holiday': {'土曜': None}}, {'drop': '.'}):
    try: ex(bad); raise SystemExit('気づけない直しがある')
    except ValueError: pass
# 配布元の運行日の書き間違い。止め忘れた通常の便を止め、急に消えた日曜の便は前の版で補う
import feed_guard as G
def feed(*l): return G.packed({k.replace('__', '.'): v.encode() for k, v in {'trips__txt': 'route_id,service_id,trip_id\n' + ''.join(f'A,{s},{s}{i}\n' for s, n, _ in l for i in range(n)), 'stop_times__txt': 'trip_id,departure_time,stop_id,stop_sequence\n' + ''.join(f'{s}{i},09:00:00,x,1\n' for s, n, _ in l for i in range(n)), 'calendar__txt': 'service_id,' + ','.join(G.WEEK) + ',start_date,end_date\n' + ''.join(f"{s},{','.join(w)},{(a or ['20261201', '20270630'])[0]},{(a or ['20261201', '20270630'])[1]}\n" for s, _, (w, a) in l), 'routes__txt': 'route_id,route_long_name\nA,試し\n', 'stops__txt': 'stop_id,stop_name\nx,駅\n'}.items()})
def count(b, d): t = G.tables(b); n = G.trips(t); return sum(n[s] for s in G.running(t, [D(d)])[d.replace('-', '')])
W, H, Y = ('平日', 60, ('1111110', None)), ('日祝', 40, ('0000001', None)), ('年末年始', 25, ('1111111', ('20261231', '20270103'))); days = G.span('2026-12-31', '2027-02-11')
assert G.piled(feed(W, H, Y), days) == ['20261231', '20270101', '20270102']; b, n = G.halt(feed(W, H, Y), days[:4], '^(平日|日祝)$'); assert n == 220 and [count(b, d) for d in ('2026-12-31', '2027-01-03', '2027-01-04', '2027-01-10')] == [25, 25, 60, 40] and not G.piled(b, days)
assert G.halt(feed(W, H), days[:4], '^(平日|日祝)$')[1] == 0  # ほかに走る便がなければ止めない
b, n = G.halt(feed(W, H), days[:4], '.', '^日祝$'); assert [count(b, d) for d in ('2026-12-31', '2027-01-03', '2027-01-04')] == [40, 40, 60]; assert count(G.halt(feed(W, H), days[:2], '.', off=True)[0], '2027-01-01') == 0  # 日祝の便で走る、全便運休
gone = G.lost(feed(W, Y), feed(W, H), days); assert gone == ['20270110', '20270117', '20270124', '20270131', '20270207']; c = G.splice(feed(W, Y), feed(W, H), gone); assert [count(c, d) for d in ('2027-01-03', '2027-01-04', '2027-01-10', '2027-02-14')] == [25, 60, 40, 0] and len(G.rows(G.tables(c), 'stop_times.txt')) == 125
assert not G.lost(feed(W, H), feed(W, H), days) and not G.lost(feed(('平日', 30, ('1111110', None))), feed(W, H), days)  # 変わりがないときと、全体に減ったときは、新しい版のまま
# 版ごとの期間。年末だけの版が終わったら元の版に戻し、次の版が始まったら切り替える
V = lambda r, a, b: {'rid': r, 'from_date': a, 'to_date': b, 'stop_url': 's', 'gtfs_url': 'g'}; span = lambda l, d: [(x['rid'], a, e) for x, a, e in F.spans(l, d)]
Y = [V('current', '2026-06-12', '2027-03-31'), V('next_1', '2026-12-12', '2026-12-30')]
assert span(Y, '2026-12-20') == [('next_1', '2026-12-20', '2026-12-30'), ('current', '2026-12-31', '2027-03-31')] and span(Y, '2027-01-02') == [('current', '2027-01-02', '2027-03-31')] and span(Y, '2027-04-01') == []
assert span([V('current', '2026-04-01', '2027-03-31'), V('next_1', '2027-02-01', '2028-01-01')], '2027-01-02') == [('current', '2027-01-02', '2027-01-31'), ('next_1', '2027-02-01', '2028-01-01')]
# 経路検索に便が出てこないデータの見分け。自分のファイルに便がある週に、そのデータの便が出てこないときだけ足す
import json
Q = pack(calendar='service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\na,1,1,1,1,1,0,0,20260401,20270331\n', trips='route_id,service_id,trip_id\nA,a,t\n', stop_times='trip_id,stop_id,stop_sequence\nt,x,1\n', stops='stop_id,stop_lat,stop_lon\nx,35,139\ny,36,139\n')
assert F.runs(Q, '2027-01-04', '2027-01-04') == {'x': (1, '35', '139')} and F.runs(Q, '2027-01-02', '2027-01-03') == {}
def gone(days, name='ためしバス', z=Q):
    keep = F.get, F.time.sleep; F.time.sleep = lambda n: None
    F.get = lambda u, *a: z if u == 'g' else json.dumps({'features': [{'geometry': {'coordinates': [139, 35]}}] * 3} if u == 's' else {'stopTimes': [{'tripId': f'x_jp-{name}_1', 'place': {'departure': d}} for d in days]}).encode()
    try: return F.absent({}, 'ためしバス', Y, '2027-01-02')
    finally: F.get, F.time.sleep = keep
assert not gone(['2027-01-04T00:00:00Z']) and gone([]) and gone(['2027-03-13T20:00:00Z']) and gone(['2027-01-04T00:00:00Z'], 'よそのバス') and not gone([], z=pack(trips='route_id,service_id,trip_id\n', stop_times='trip_id,stop_id\n', stops='stop_id,stop_lat,stop_lon\n'))
print('問題なし')
