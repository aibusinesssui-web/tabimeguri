"""経路検索のもとになる Transitous に入っていないバスの時刻表を、GTFSデータリポジトリ(gtfs-data.jp)から集める。

使い方: python fetch_bus.py <作業フォルダー>
今使われている版と、これから切り替わる版の両方を取り、切り替わりの日で使い分けられるように feeds.json へ書く。
"""
import datetime as dt, json, pathlib, re, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor

UA = {'User-Agent': 'data-build/1.0'}; REPO = 'https://api.gtfs-data.jp/v2'
KNOWN = 'https://raw.githubusercontent.com/public-transport/transitous/main/feeds/jp.json'
# 複製や加工、配布が認められている許諾だけを使う
FREE = {'CC0 1.0': 'https://creativecommons.org/publicdomain/zero/1.0/deed.ja', 'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/deed.ja', 'CC BY 2.1 JP': 'https://creativecommons.org/licenses/by/2.1/jp/'}

def get(url):
    for n in range(4):
        try: return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60).read()
        except urllib.error.HTTPError as e:
            if e.code < 500 or n == 3: raise
        except OSError:
            if n == 3: raise
        time.sleep(2 ** n)

def main():
    work = pathlib.Path(sys.argv[1]); work.mkdir(parents=True, exist_ok=True); today = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=9)).date().isoformat()
    known = {s.get('mdb-id', '') for s in json.loads(get(KNOWN))['sources']}; feeds = json.loads(get(f'{REPO}/feeds'))['body']
    if len(known) < 300 or len(feeds) < 300: raise SystemExit(f'一覧が短すぎます {len(known)} {len(feeds)}')
    miss = [f for f in feeds if f"jbda-{f['organization_id']}-{f['feed_id']}" not in known and not f['feed_is_discontinued'] and f['feed_license'] in FREE and (f['latest_feed_end_date'] or '') >= today]
    def one(f):
        o, n = f['organization_id'], f['feed_id']; d = json.loads(get(f'{REPO}/organizations/{o}/feeds/{n}'))['body']
        l = sorted((x for x in d['gtfs_files'] if (x['rid'] == 'current' or x['rid'].startswith('next')) and x['to_date'] >= today), key=lambda x: (x['from_date'], x['rid'])); out = []
        for i, x in enumerate(l):
            end = x['to_date']
            if i + 1 < len(l): end = min(end, (dt.date.fromisoformat(l[i + 1]['from_date']) - dt.timedelta(1)).isoformat())
            if end < max(today, x['from_date']): continue
            name = re.sub(r'[^\w\-]', '_', f'{o}__{n}__{x["rid"]}') + '.zip'; (work / name).write_bytes(get(x['gtfs_url']))
            out.append({'file': name, 'name': f['feed_name'], 'org': f['organization_name'], 'license': f['feed_license'], 'url': u if re.match('https?://', u := f.get('organization_web_url') or '') else 'https://gtfs-data.jp/', 'at': today, 'from': x['from_date'], 'to': end, **({'book': 1} if 'デマンド' in f['feed_name'] else {})})
        return out
    with ThreadPoolExecutor(3) as e: got = [x for l in e.map(one, miss) for x in l]
    (work / 'feeds.json').write_text(json.dumps({'date': today, 'feeds': got}, ensure_ascii=False, indent=1), encoding='utf-8'); print(f'リポジトリ {len(feeds)} Transitousにない {len(miss)} 取得 {len(got)}')
if __name__ == '__main__': main()
