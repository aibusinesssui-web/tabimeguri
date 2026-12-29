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
with tempfile.TemporaryDirectory() as t:
    p = pathlib.Path(t); l = L['oyama']; R.write(l, p / 'a.zip'); R.write(l, p / 'b.zip'); assert (p / 'a.zip').read_bytes() == (p / 'b.zip').read_bytes()
    R.write(l, p / 'c.zip', True); assert (p / 'a.zip').read_bytes() != (p / 'c.zip').read_bytes(); assert '1' in zipfile.ZipFile(p / 'a.zip').read('calendar_dates.txt').decode()
print('問題なし')
