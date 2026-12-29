"""rail_hand.py の、日付と時刻の決まりを確かめる。使い方: python scripts/test_rail_hand.py"""
import datetime as dt, json, pathlib, sys, tempfile, zipfile
import rail_hand as R
D = dt.date.fromisoformat; L = {l['id']: l for l in json.loads((R.HERE / 'rail_hand.json').read_text(encoding='utf-8'))['lines']}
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
assert got('kurama', '2027-07-01', 'down') is None and got('kurama', '2027-07-01')
assert got('kurobe', '2027-04-15') is None and got('kurobe', '2027-05-10')[0] == 11 and got('kurobe', '2027-05-11')[0] == 10 and got('kurobe', '2027-07-19')[0] == 11
R1 = lambda on, d, **k: R.matches({'on': on, **k}, D(d))
assert [d for d in range(1, 32) if R1('01-01~12-31', f'2027-01-{d:02}', days='2,4木')] == [14, 28] and not R1('01-01~12-31', '2027-09-23', days='2,4木')  # 第2・第4。祝日は当てはまらない
assert R1('12-31 2027-01-02~2027-01-03', '2027-01-03') and not R1('12-31 2027-01-02~2027-01-03', '2027-01-01')
assert got('kinosaki', '2026-12-31')[2] == '16:50' and got('kinosaki', '2027-01-14') is None and got('kinosaki', '2027-01-15')[0] == 23 and got('kinosaki', '2027-01-17')[0] == 24  # 12:30の便は日曜と祝日だけ
assert got('yahikoyama', '2027-01-05') is None and got('yahikoyama', '2026-12-31')[2] == '14:40' and got('komagatake', '2027-01-27') is None and got('komagatake', '2027-02-05') == (8, '9:05', '16:05') and got('komagatake', '2027-08-12') == (23, '6:00', '17:00')
def hak(day, side): l = L['hakone']; r = next(r for r in l['rules'] if R.matches(r, D(day))); return {(x[0][0], x[-1][0]) for x in R.runs(l, r, side)}
assert hak('2027-01-20', 'up') == {(0, 1)} and hak('2027-01-20', 'down') == {(1, 0)} and hak('2027-03-01', 'up') == {(0, 3), (0, 2), (0, 1)}  # 工事の間は大涌谷まで
def sea(day, side): l = L['matsudai']; r = next(r for r in l['rules'] if R.matches(r, D(day))); return [f'{x[0][1] // 60}:{x[0][1] % 60:02}' for x in R.runs(l, r, side)]
assert (len(sea('2027-01-08', 'up')), len(sea('2027-01-08', 'down')), len(sea('2027-01-01', 'up')), len(sea('2027-01-03', 'down'))) == (50, 50, 104, 69)
assert sea('2026-12-31', 'up')[-7:] == ['20:00', '20:35', '22:45', '23:00', '23:15', '23:30', '23:45'] and sea('2027-01-01', 'down')[0] == '0:00' and sea('2027-01-04', 'down')[-1] == '20:15'  # 大みそかは夜中も動く
with tempfile.TemporaryDirectory() as t:
    def read(id, name): p = pathlib.Path(t) / 'x.zip'; R.write(L[id], p); return zipfile.ZipFile(p).read(name).decode()
    assert '約1分おき' in read('hakone', 'routes.txt') and read('hakone', 'fare_attributes.txt').count(',2000,') == 12
    assert read('kankakei', 'routes.txt').count('寒霞渓') == 3 and {x.split(',')[1] for x in read('kankakei', 'fare_attributes.txt').split()[1:]} == {'1200', '1300', '1500'}
    assert not read('usuzan', 'fare_attributes.txt').split()[1:]  # 片道の券がない所は運賃を出さない
with tempfile.TemporaryDirectory() as t:
    p = pathlib.Path(t); l = L['oyama']; R.write(l, p / 'a.zip'); R.write(l, p / 'b.zip'); assert (p / 'a.zip').read_bytes() == (p / 'b.zip').read_bytes()
    R.write(l, p / 'c.zip', True); assert (p / 'a.zip').read_bytes() != (p / 'c.zip').read_bytes(); assert '1' in zipfile.ZipFile(p / 'a.zip').read('calendar_dates.txt').decode()
print('問題なし')
