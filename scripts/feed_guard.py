"""集めた時刻表のうち、配布元の運行日の書き間違いを直す。fetch_bus.py の最後に呼ぶ。
1. bus_fix.json にある期間だけ、運行日を止める・代わりに走らせる・全便休みにする。会社の案内で確かめたものだけを書く。期間を過ぎれば何もしない
   {file: ファイル名, days: "2027-12-31~2028-01-03", stop: 止める運行日(正規表現), run: 代わりに走らせる運行日(正規表現), off: true なら stop に当てはまる便を全部休みにする, why: 案内のURL}
2. 前の版にあった曜日の便が急に消えたとき(日曜だけ全部ない、など)は、その日だけ前の版を使う。35日続いたら、本当の変更とみて新しい版に従う
前の版は、控えのフォルダーの good/ と、このフォルダーの kept/ にある"""
import csv, datetime as dt, io, json, pathlib, re, sys, zipfile
from concurrent.futures import ProcessPoolExecutor
HERE = pathlib.Path(__file__).resolve().parent; KEPT = HERE / 'kept'; WEEK = ('monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'); LONG = 35
def tables(b): z = zipfile.ZipFile(io.BytesIO(b)); return {n.split('/')[-1]: z.read(n) for n in z.namelist() if not n.endswith('/')}
def rows(t, n): return list(csv.DictReader(io.StringIO(t[n].decode('utf-8-sig')))) if n in t else []
def table(l):
    f = io.StringIO(); w = csv.DictWriter(f, list(dict.fromkeys(k for r in l for k in r if k)), lineterminator='\n', extrasaction='ignore', restval=''); w.writeheader(); w.writerows(l); return f.getvalue().encode()
def packed(t):
    f = io.BytesIO()
    with zipfile.ZipFile(f, 'w', zipfile.ZIP_DEFLATED) as o:
        for n in sorted(t): o.writestr(zipfile.ZipInfo(n, (2020, 1, 1, 0, 0, 0)), t[n], zipfile.ZIP_DEFLATED)
    return f.getvalue()
def span(a, b): a, b = dt.date.fromisoformat(a), dt.date.fromisoformat(b); return [(a + dt.timedelta(i)) for i in range((b - a).days + 1)]
def key(d): return d.strftime('%Y%m%d')
def running(t, days):
    """{日: その日に走る運行日の集まり}"""
    out = {key(d): set() for d in days}
    for c in rows(t, 'calendar.txt'):
        for d in days:
            if c['start_date'] <= key(d) <= c['end_date'] and c[WEEK[d.weekday()]] == '1': out[key(d)].add(c['service_id'])
    for r in rows(t, 'calendar_dates.txt'):
        if r['date'] in out: (out[r['date']].add if r['exception_type'] == '1' else out[r['date']].discard)(r['service_id'])
    return out
def trips(t):
    n = {}
    for r in rows(t, 'trips.txt'): n[r['service_id']] = n.get(r['service_id'], 0) + 1
    return n
def halt(b, days, stop, run=None, off=False):
    """days の間、名前が stop に当てはまる運行日を止め、run に当てはまるものを走らせる。ほかに走る便がない日は、off でなければ触らない"""
    t = tables(b); n = trips(t); ex = {(r['service_id'], r['date']): r['exception_type'] for r in rows(t, 'calendar_dates.txt')}; done = 0
    for k, on in running(t, days).items():
        come = {s for s in n if run and re.search(run, s)}; out = {s for s in on if re.search(stop, s) and n.get(s)} - come
        if run and not come: raise ValueError(f'走らせる運行日がない {run}')
        if out and (off or any(n.get(s) for s in (on | come) - out)): ex.update({(s, k): '2' for s in out}); ex.update({(s, k): '1' for s in come - on}); done += sum(n[s] for s in out)
    if done: t['calendar_dates.txt'] = table([{'service_id': s, 'date': k, 'exception_type': v} for (s, k), v in sorted(ex.items())])
    return (packed(t) if done else b), done
def quiet(d): return (d.month, d.day) >= (12, 29) or (d.month, d.day) <= (1, 3) or (8, 11) <= (d.month, d.day) <= (8, 16)  # 特別な時刻になる時期は、便が減っていてもおかしくない
def lost(new, old, days):
    """前の版にあって、新しい版で急に消えた日。便が全体に減っただけのときは空"""
    a, b = tables(new), tables(old); na, nb = trips(a), trips(b); ca = {k: sum(na.get(s, 0) for s in v) for k, v in running(a, days).items()}; cb = {k: sum(nb.get(s, 0) for s in v) for k, v in running(b, days).items()}
    gone = [k for d in days if not quiet(d) and cb[k := key(d)] >= 20 and ca[k] < cb[k] * .8]
    return gone if len(gone) > 1 and max(ca.values()) >= max(cb.values()) * .9 else []
def piled(b, days):
    """これから2週間のうち、その後の4週間のどの日よりも便がずっと多い日。年末年始の便を足して、通常の便を止め忘れているとこうなる"""
    t = tables(b); n = trips(t); c = [(k, sum(n.get(s, 0) for s in v)) for k, v in running(t, days[:42]).items()]; top = max((x for _, x in c[14:]), default=0)
    return [k for k, x in c[:14] if top and x > top * 1.03 + 20]
def cut(b, days):
    """days に走る便だけを残す。控えを小さくするため"""
    t = tables(b); on = running(t, days); use = set().union(*on.values()); tr = [r for r in rows(t, 'trips.txt') if r['service_id'] in use]; ids = {r['trip_id'] for r in tr}; have = {r['service_id'] for r in tr}
    t['trips.txt'] = table(tr); t['stop_times.txt'] = table([r for r in rows(t, 'stop_times.txt') if r['trip_id'] in ids]); t['calendar_dates.txt'] = table([{'service_id': s, 'date': k, 'exception_type': '1'} for k, v in sorted(on.items()) for s in sorted(v & have)])
    for n in ('calendar.txt', 'shapes.txt', 'translations.txt', 'frequencies.txt'): t.pop(n, None)
    return packed(t)
def splice(new, old, gone):
    """gone の日だけ、old の便に入れ替える"""
    a = tables(new); b = tables(cut(old, [dt.datetime.strptime(k, '%Y%m%d').date() for k in gone])); P = '前の版:'; on = running(a, [dt.datetime.strptime(k, '%Y%m%d').date() for k in gone])
    ex = {(r['service_id'], r['date']): r['exception_type'] for r in rows(a, 'calendar_dates.txt')}; ex.update({(s, k): '2' for k, v in on.items() for s in v}); ex.update({(P + r['service_id'], r['date']): '1' for r in rows(b, 'calendar_dates.txt')})
    tag = lambda n, *c: rows(a, n) + [{**r, **{k: P + r[k] for k in c}} for r in rows(b, n)]; a['trips.txt'] = table([{k: v for k, v in r.items() if k != 'shape_id'} for r in tag('trips.txt', 'trip_id', 'service_id')]); a['stop_times.txt'] = table(tag('stop_times.txt', 'trip_id'))
    a['calendar_dates.txt'] = table([{'service_id': s, 'date': k, 'exception_type': v} for (s, k), v in sorted(ex.items())]); a.pop('shapes.txt', None)
    for n, c in (('stops.txt', 'stop_id'), ('routes.txt', 'route_id'), ('agency.txt', 'agency_id'), ('fare_attributes.txt', 'fare_id')):
        l = rows(a, n); have = {r.get(c) for r in l}; more = [r for r in rows(b, n) if r.get(c) not in have]
        if more: a[n] = table(l + more)
    l = rows(a, 'fare_rules.txt'); have = {tuple(sorted(r.items())) for r in l}; more = [r for r in rows(b, 'fare_rules.txt') if tuple(sorted(r.items())) not in have]
    if more: a['fare_rules.txt'] = table(l + more)
    return packed(a)
def one(job):
    p, name, days, stops, old = job; b = raw = p.read_bytes(); said = []
    for f in stops:
        try: b, n = halt(b, span(*f['days'].split('~')), f['stop'], f.get('run'), f.get('off'))
        except Exception as e: said.append(f'  運行日を直せない {name} {str(e)[:80]}'); continue
        if n: said.append(f"  運行日を直した {name} {f['days']} 止めた便{n}")
    gone = []
    if old and (o := old.read_bytes()) != raw:
        try:
            gone = lost(b, o, days)
            if gone: b = splice(b, o, gone); said.append(f'::warning::配布元の版で便が消えた日があるので前の版を使う {name} {gone[0]}〜{gone[-1]}の{len(gone)}日')
        except Exception as e: said.append(f'  前の版と比べられない {name} {str(e)[:80]}')
    try:
        if len(days) >= 42 and (many := piled(b, days)): said.append(f'::warning::便が重なっている疑い {name} {many[0]}〜{many[-1]}の{len(many)}日')
    except Exception: pass
    if b != raw: p.write_bytes(b)
    return p.name, raw, bool(gone), said
def guard(work, feeds, today, keep=None):
    fix = json.loads((HERE / 'bus_fix.json').read_text(encoding='utf-8')); good = keep / 'good' if keep else None; seed = json.loads((KEPT / 'dates.json').read_text()) if (KEPT / 'dates.json').exists() else {}
    if good: good.mkdir(parents=True, exist_ok=True)
    note = json.loads((good / 'dates.json').read_text()) if good and (good / 'dates.json').exists() else {}; t0 = dt.date.fromisoformat(today); jobs = []
    for f in feeds:
        n = f['file']; end = min(f.get('to') or '9999', (t0 + dt.timedelta(90)).isoformat()); begin = max(f.get('from') or '', today); old = next((p for p, at in ((good and good / n, note.get(n)), (KEPT / n, seed.get(n))) if p and at and p.exists() and (t0 - dt.date.fromisoformat(at)).days <= LONG), None)
        jobs.append((work / n, f['name'], span(begin, end) if begin <= end else [], [x for x in fix if re.search(x['file'], n) and x['days'][11:] >= today], old if begin <= end else None))
    with ProcessPoolExecutor() as e:
        for n, raw, bad, said in e.map(one, jobs, chunksize=8):
            for s in said: print(s)
            if good and not bad: (good / n).write_bytes(raw); note[n] = today
    if good: (good / 'dates.json').write_text(json.dumps(note, ensure_ascii=False), encoding='utf-8')
