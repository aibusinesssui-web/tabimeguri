"""番線の一覧のもとになる駅の記事を、日本語版ウィキペディアの一括配布(CC BY-SA 4.0)から取り出す。
全体は約4GBあるので、保存はせず読みながら駅の記事だけを残す。先方の決まりに合わせ、同時に開くのは3本まで。30分ほどかかる。
使い方: python3 -I scripts/fetch_platforms.py 20261201 出力フォルダー  そのあと python3 -I scripts/build_platforms.py 出力フォルダー/*.jsonl"""
import bz2, concurrent.futures as F, html, json, pathlib, re, sys, time, urllib.request as R
SITE = 'https://dumps.wikimedia.org'; UA = {'User-Agent': 'data-build/1.0'}
def get(u, method='GET', **h): return R.urlopen(R.Request(u, method=method, headers=UA | h), timeout=60)

def stations(part):
    """<page>…</page> の並びから、駅の情報の表がある記事の [題名, 本文] を出す"""
    for p in part.split(b'<page>')[1:]:
        if b'<ns>0</ns>' not in p or '駅情報'.encode() not in p: continue
        t = re.search(rb'<title>([^<]*)</title>', p); x = re.search(rb'<text[^>]*>(.*?)</text>', p, re.S)
        if t and x: yield [html.unescape(t[1].decode()), html.unescape(x[1].decode())]

def fetch(url, out):
    """途中で切れたら、続きから読む。全部読めたときだけ、できあがりの名前にする"""
    with get(url, 'HEAD') as r: size = int(r.headers['Content-Length'])
    dec = bz2.BZ2Decompressor(); pos = n = fail = 0; buf = b''; tmp = out.with_suffix('.part')
    with tmp.open('w', encoding='utf-8') as f:
        while pos < size:
            try:
                with get(url, Range=f'bytes={pos}-') as r:
                    while c := r.read(1 << 20):
                        pos += len(c); fail = 0
                        while c:
                            buf += dec.decompress(c); c = b''
                            if dec.eof: c = dec.unused_data; dec = bz2.BZ2Decompressor()
                        k = buf.rfind(b'</page>')
                        if k < 0: continue
                        part, buf = buf[:k + 7], buf[k + 7:]
                        for a in stations(part): f.write(json.dumps(a, ensure_ascii=False) + '\n'); n += 1
            except OSError as e:
                fail += 1; print('つなぎ直し', out.name, str(e)[:80], flush=True)
                if fail > 8: raise
                time.sleep(5 * fail)
    tmp.replace(out); print(out.name, n, '記事', flush=True)

def main():
    day, to = sys.argv[1], pathlib.Path(sys.argv[2]); to.mkdir(parents=True, exist_ok=True)
    with get(f'{SITE}/jawiki/{day}/dumpstatus.json') as r: files = json.load(r)['jobs']['articlesmultistreamdump']['files']
    l = [(SITE + x['url'], to / (re.sub(r'.*multistream|\.bz2$', '', n) + '.jsonl')) for n, x in files.items() if 'index' not in n]
    if len(l) > 1: l = [x for x in l if re.search(r'\d', x[1].name)]  # 全部入りの1本と、分けたものの両方があるとき
    todo = [x for x in l if not x[1].exists()]; print(len(l), '本のうち', len(todo), '本を読む', flush=True)
    with F.ThreadPoolExecutor(3) as ex: list(ex.map(lambda x: fetch(*x), todo))
if __name__ == '__main__': main()
