"""経路検索のもとになる Transitous に入っていないバスと船の時刻表を集める。

使い方: python fetch_bus.py <作業フォルダー> [控えのフォルダー]
もとは3つ。
- GTFSデータリポジトリ(gtfs-data.jp)  Transitous の一覧にないものをすべて
- 会社や都道府県がそれぞれのページで公開しているもの  scripts/bus_sources.json に書いた分。ファイルの場所は Transitland の一覧の最新版を使う
- 公開データのないケーブルカーなど  scripts/rail_hand.json に手で入れた時刻表。rail_hand.py が同じ形にする
今使われている版と、これから切り替わる版の両方を取り、切り替わりの日で使い分けられるように feeds.json へ書く。
控えのフォルダーを渡すと、取れなかった配布元の分は前に取ったファイルを使う
"""
import csv, datetime as dt, io, json, pathlib, re, ssl, subprocess, sys, time, urllib.error, urllib.parse, urllib.request, zipfile
import feed_guard, rail_hand
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

UA = {'User-Agent': 'data-build/1.0', 'Accept': '*/*'}; REPO = 'https://api.gtfs-data.jp/v2'; HERE = pathlib.Path(__file__).resolve().parent
KNOWN = 'https://raw.githubusercontent.com/public-transport/transitous/main/feeds/jp.json'
ATLAS = [f'https://raw.githubusercontent.com/transitland/transitland-atlas/main/feeds/{n}.dmfr.json' for n in ('tshimada291.github.com', 'odpt-gtfs')]
# 複製や加工、配布が認められている許諾だけを使う
FREE = {'CC0 1.0': 'https://creativecommons.org/publicdomain/zero/1.0/deed.ja', 'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/deed.ja', 'CC BY 2.1 JP': 'https://creativecommons.org/licenses/by/2.1/jp/', 'CC BY-SA 2.1 JP': 'https://creativecommons.org/licenses/by-sa/2.1/jp/'}

def get(url, tries=4, wait=60):
    for n in range(tries):
        try: return urllib.request.urlopen(urllib.request.Request(urllib.parse.quote(url, safe=':/?&=%#~+,;@()'), headers=UA), timeout=wait).read()
        except urllib.error.HTTPError as e:
            if e.code < 500 or n == tries - 1: raise
        except OSError as e:
            if isinstance(getattr(e, 'reason', e), ssl.SSLError) and 'CERTIFICATE' not in str(e):  # 古い暗号しか話せない配布元。証明書は curl でも確かめる
                r = subprocess.run(['curl', '-fsSL', '-m', str(wait), '-A', UA['User-Agent'], '--', url], capture_output=True)
                if r.returncode == 0: return r.stdout
            if n == tries - 1: raise
        time.sleep(2 ** n)

def mend(b):
    """決まりから外れているために経路検索に読まれていないデータを整える。中の表が .csv になっているものと、
    運行日の表の終わりが前の年度のままのもの(新しい年度の祝日などが書いてあり、続けて使うつもりだと分かるときだけ)"""
    z = zipfile.ZipFile(io.BytesIO(b)); t = {re.sub(r'\.csv$', '.txt', n.split('/')[-1]): z.read(n) for n in z.namelist() if not n.endswith('/')}
    if 'stop_times.txt' in t: t['stop_times.txt'] = re.sub(rb'(\d:\d\d)::(\d\d)', rb'\1:\2', t['stop_times.txt'])   # 「8:50::00」のような書き損じ(野沢温泉ライナー)
    rows = lambda n: list(csv.DictReader(io.StringIO(t[n].decode('utf-8-sig')))) if n in t else []
    info = (rows('feed_info.txt') or [{}])[0]; a, e = info.get('feed_start_date') or '', info.get('feed_end_date') or ''; cal = rows('calendar.txt')
    if a and e and cal and all(r['end_date'] < a for r in cal) and any(a <= r['date'] <= e for r in rows('calendar_dates.txt')):
        for r in cal: r['end_date'] = e
        f = io.StringIO(); w = csv.DictWriter(f, cal[0], lineterminator='\n'); w.writeheader(); w.writerows(cal); t['calendar.txt'] = f.getvalue().encode()
    f = io.BytesIO()
    with zipfile.ZipFile(f, 'w', zipfile.ZIP_DEFLATED) as o:
        for n in sorted(t): o.writestr(zipfile.ZipInfo(n, (2020, 1, 1, 0, 0, 0)), t[n], zipfile.ZIP_DEFLATED)
    return f.getvalue()

def tune(b, s, today):
    """公式の案内と食い違う所を直す(bus_sources.json の holiday / off / drop)。
    holiday: 祝日に走らせない運行日と、代わりに走らせる運行日({"平日": "日祝"}。名前の一部で探し、"" は全部、null は代わりなし)
    off: 全部の便が休む期間("12-29~01-03")。drop: 路線か便の名前に当てはまる便を外す(正規表現)"""
    z = zipfile.ZipFile(io.BytesIO(b)); t = {n.split('/')[-1]: z.read(n) for n in z.namelist() if not n.endswith('/')}
    rows = lambda n: list(csv.DictReader(io.StringIO(t[n].decode('utf-8-sig')))) if n in t else []
    trips = rows('trips.txt'); keep = [r for r in trips if not s.get('drop') or not re.search(s['drop'], f"{r['route_id']} {r['trip_id']}")]; use = sorted({r['service_id'] for r in keep})
    if not keep: raise ValueError(f"{s['name']} の便がなくなる")
    ex = {(r['service_id'], r['date']): r['exception_type'] for r in rows('calendar_dates.txt')}; a, e = (s.get('off') or '~').split('~')
    for i in range(-1, 400):
        d = dt.date.fromisoformat(today) + dt.timedelta(i); k = d.strftime('%Y%m%d'); md = f'{d:%m-%d}'
        for out, put in (s.get('holiday') or {}).items() if rail_hand.holiday(d) else ():
            went = [x for x in use if out in x]; come = [x for x in use if put and put in x]
            if not went or put and not come: raise ValueError(f"{s['name']} の運行日の名前が変わった {use}")
            ex.update({(x, k): '2' for x in went}); ex.update({(x, k): '1' for x in come})
        if a and (md >= a or md <= e if a > e else a <= md <= e): ex.update({(x, k): '2' for x in use})
    def table(l):
        f = io.StringIO(); w = csv.DictWriter(f, l[0], lineterminator='\n', extrasaction='ignore'); w.writeheader(); w.writerows(l); return f.getvalue().encode()
    t['trips.txt'] = table(keep); t['calendar_dates.txt'] = table([{'service_id': x, 'date': k, 'exception_type': v} for (x, k), v in sorted(ex.items())]) if ex else b'service_id,date,exception_type\n'
    f = io.BytesIO()
    with zipfile.ZipFile(f, 'w', zipfile.ZIP_DEFLATED) as o:
        for n in sorted(t): o.writestr(zipfile.ZipInfo(n, (2020, 1, 1, 0, 0, 0)), t[n], zipfile.ZIP_DEFLATED)
    return f.getvalue()

def shared(work, today):
    """GTFSデータリポジトリにあって、Transitous にないもの"""
    known = {s.get('mdb-id', '') for s in json.loads(get(KNOWN))['sources']}; feeds = json.loads(get(f'{REPO}/feeds'))['body']
    if len(known) < 300 or len(feeds) < 300: raise SystemExit(f'一覧が短すぎます {len(known)} {len(feeds)}')
    gaps = set(json.loads((HERE / 'transitous_gaps.json').read_text(encoding='utf-8')))  # 一覧にはあるのに、経路検索に停留所が1つも入っていないもの
    miss = [f for f in feeds if (f"jbda-{f['organization_id']}-{f['feed_id']}" not in known or f"{f['organization_id']}~{f['feed_id']}" in gaps) and not f['feed_is_discontinued'] and f['feed_license'] in FREE and (f['latest_feed_end_date'] or '') >= today]
    def one(f):
        o, n = f['organization_id'], f['feed_id']; d = json.loads(get(f'{REPO}/organizations/{o}/feeds/{n}'))['body']
        l = sorted((x for x in d['gtfs_files'] if (x['rid'] == 'current' or x['rid'].startswith('next')) and x['to_date'] >= today), key=lambda x: (x['from_date'], x['rid'])); out = []
        for i, x in enumerate(l):
            end = x['to_date']
            if i + 1 < len(l): end = min(end, (dt.date.fromisoformat(l[i + 1]['from_date']) - dt.timedelta(1)).isoformat())
            if end < max(today, x['from_date']): continue
            name = re.sub(r'[^\w\-]', '_', f'{o}__{n}__{x["rid"]}') + '.zip'; b = get(x['gtfs_url']); (work / name).write_bytes(mend(b) if f'{o}~{n}' in gaps else b)
            out.append({'file': name, 'name': f['feed_name'], 'org': f['organization_name'], 'license': f['feed_license'], 'url': u if re.match('https?://', u := f.get('organization_web_url') or '') else 'https://gtfs-data.jp/', 'at': today, 'from': x['from_date'], 'to': end, **({'book': 1} if 'デマンド' in f['feed_name'] else {})})
        return out
    with ThreadPoolExecutor(3) as e: got = [x for l in e.map(one, miss) for x in l]
    print(f'リポジトリ {len(feeds)} Transitousにない {len(miss)} 取得 {len(got)}'); return got

def scattered(work, today, keep):
    """会社や都道府県のページで公開されているもの。同じ配布元へは1つずつ順に取りに行く"""
    want = json.loads((HERE / 'bus_sources.json').read_text(encoding='utf-8')); live = {}
    mine = HERE.parent / 'closed/gtfs.json'  # 使ってよい範囲がはっきり書かれていないもの。公開しない側にだけある
    if mine.exists(): want += [{**s, 'closed': 1} for s in json.loads(mine.read_text(encoding='utf-8'))]
    for a in ATLAS:
        for f in json.loads(get(a))['feeds']: live[f['id']] = (f.get('urls') or {}).get('static_current')
    hosts = defaultdict(list); note = {}
    if keep:
        keep.mkdir(parents=True, exist_ok=True)
        if (keep / 'dates.json').exists(): note = json.loads((keep / 'dates.json').read_text(encoding='utf-8'))
    # 改正のたびにファイル名の変わる所は、ページから最新のものを見つける(dated は、置き場所の年月で新しさを比べる所)
    pages = {u: '' for u in {s['page'] for s in want if s.get('page')}}
    for u in pages:
        try: pages[u] = get(u, 2, 40).decode('utf-8', 'replace').replace('&amp;', '&')
        except Exception as e: print('  ページが開けない', u, str(e)[:60])
    for s in want:
        if s.get('page') and (l := sorted({urllib.parse.urljoin(s['page'], x) for x in re.findall(s['match'], pages[s['page']])}, key=lambda x: [int(n) for n in re.findall(r'\d+', x if s.get('dated') else x.split('/')[-1])])): live[s['id']] = l[-1]
    for s in want: s['at_url'] = live.get(s['id']) or s['file']; hosts[urllib.parse.urlparse(s['at_url']).netloc].append(s)
    def read(z, n):
        m = [x for x in z.namelist() if x.split('/')[-1] == n]; return list(csv.DictReader(io.StringIO(z.read(m[0]).decode('utf-8-sig')))) if m else []
    def one(host):
        out = []; down = 0  # 続けて2回だめなら、その配布元は休みとみて控えだけを使う
        for s in hosts[host]:
            name = 'web__' + re.sub(r'[^\w\-~]', '_', s['id']) + '.zip'; at = today; why = '場所が分からない'
            for u in [] if down > 1 else filter(None, dict.fromkeys((s['at_url'], s['file']))):
                try:
                    b = get(u, 2, 30); z = zipfile.ZipFile(io.BytesIO(b)); info = (read(z, 'feed_info.txt') or [{}])[0]; read(z, 'stops.txt')[0]; why = ''; down = 0; break
                except Exception as e: why = str(e)[:60]
            if why:
                down += 'timed out' in why or 'refused' in why or 'reset' in why
                had = next((p for p in (keep and keep / name, feed_guard.KEPT / name) if p and p.exists()), None)  # kept/ は、自動の更新では開けない配布元の分
                if not had: print('  取れない', s['name'], why); continue
                if had.parent == feed_guard.KEPT: note.setdefault(name, json.loads((had.parent / 'dates.json').read_text())[name])
                b = had.read_bytes(); info = (read(zipfile.ZipFile(io.BytesIO(b)), 'feed_info.txt') or [{}])[0]; at = note.get(name, today); print('  控えを使う', s['name'], at, why)
            elif keep: (keep / name).write_bytes(b); note[name] = today
            if any(n.endswith('.csv') for n in zipfile.ZipFile(io.BytesIO(b)).namelist()): b = mend(b)
            if s.keys() & {'holiday', 'off', 'drop'}:
                try: b = tune(b, s, today)
                except Exception as e: print('  直しが当てはまらないので載せない', s['name'], str(e)[:120]); continue
            iso = lambda v: f'{v[:4]}-{v[4:6]}-{v[6:8]}' if re.fullmatch(r'20\d{6}', v := (v or '').strip()) else None
            row = {'name': s['name'], 'org': s['org'], 'license': s['license'], 'url': s['url'], 'at': at, **({'by': s['by']} if s.get('by') else {}), **({'closed': 1} if s.get('closed') else {})}; end = iso(info.get('feed_version' if info.get('feed_start_date') == 'ja' else 'feed_end_date')); later = []  # 見出しから言語の列が抜け、1つずつずれている所がある
            # 公共交通オープンデータセンターは、次に切り替わる版を date=next で配っている。始まる日からはそちらを使う
            # 年末年始のように次の版が短いときは、その翌日から始まる版(date=20270104 など)も続けて取る
            if s['at_url'].endswith('date=current') and at == today and not why:
                day = 'next'
                try:
                    for n in range(4):
                        c = get(s['at_url'][:-7] + day, 1, 30); f = (read(zipfile.ZipFile(io.BytesIO(c)), 'feed_info.txt') or [{}])[0]; a, e = iso(f.get('feed_start_date')), iso(f.get('feed_end_date'))
                        if not a or a <= (later[-1]['from'] if later else today) or c == b: break
                        x = {'file': f"{name[:-4]}__next{n + 1 if n else ''}.zip", **row, 'from': a, **({'to': e} if e else {})}; (work / x['file']).write_bytes(c); before = (dt.date.fromisoformat(a) - dt.timedelta(1)).isoformat()
                        if later: later[-1]['to'] = min(later[-1].get('to', before), before)
                        else: end = min(end or a, before)
                        later.append(x)
                        if not e or e > (dt.date.fromisoformat(today) + dt.timedelta(60)).isoformat(): break
                        day = (dt.date.fromisoformat(e) + dt.timedelta(1)).strftime('%Y%m%d'); time.sleep(.2)
                except Exception: pass  # 次の版はないことの方が多い
            if end and end < today: print('  期限切れ', s['name'], end)
            else: (work / name).write_bytes(b); out.append({'file': name, **row, **({'to': end} if end else {})})
            out += later
            time.sleep(.2)
        return out
    with ThreadPoolExecutor(12) as e: got = {x['file']: x for l in e.map(one, sorted(hosts, key=lambda h: -len(hosts[h]))) for x in l}
    if keep: (keep / 'dates.json').write_text(json.dumps(note, ensure_ascii=False), encoding='utf-8')
    print(f'各社のページ {len(want)} 取得 {len(got)}'); return [got[k] for k in sorted(got)]

def main():
    work = pathlib.Path(sys.argv[1]); work.mkdir(parents=True, exist_ok=True); today = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=9)).date().isoformat()
    with ThreadPoolExecutor(2) as e: a = e.submit(shared, work, today); b = e.submit(scattered, work, today, pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else None); got = a.result() + b.result()
    feed_guard.guard(work, got, today, pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else None)
    got += rail_hand.add(work, today)
    (work / 'feeds.json').write_text(json.dumps({'date': today, 'feeds': got}, ensure_ascii=False, indent=1), encoding='utf-8')
if __name__ == '__main__': main()
