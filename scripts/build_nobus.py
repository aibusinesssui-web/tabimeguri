"""まだ時刻表に入っていないバスの停留所(public/data/nobus/)を作る。経路の結果の上に「載っていないバスがありそう」と出すのに使う。
もとは国土数値情報「バス停留所」(P11-22、国土交通省、CC BY 4.0)。scripts/nobus_ops.json は、経路検索(Transitous)と自前の時刻表のどちらにも
停留所が見つからないことを、1社1か所ずつ照らして確かめた会社の一覧。時刻表を足したら作り直す(自前の停留所と同じ名前のものは自動で外れる)。
使い方: python3 -I scripts/build_nobus.py P11-22の都道府県別zipを置いたフォルダー"""
import collections, concurrent.futures as F, glob, json, pathlib, re, shutil, sys, unicodedata, zipfile
HERE = pathlib.Path(__file__).resolve().parent; DATA = HERE.parent / 'public/data'; OUT = DATA / 'nobus'; STEP = 4  # 1度を4つに分けた区画
nfkc = lambda s: unicodedata.normalize('NFKC', s)
key = lambda s: re.sub(r'[\s・\-−ー(].*$', '', nfkc(s)).replace('ヶ', 'ケ').replace('前', '')
def label(o):
    """会社の種類を外した呼び名"""
    s = re.sub(r'\((株|有|一社|特非|公財|一財|公社|社福|同|合)\)|株式会社|有限会社|合同会社|一般社団法人|特定非営利活動法人|NPO法人', '', o).strip(); return s if 'バス' in s else s + 'のバス'
def read(path):
    with zipfile.ZipFile(path) as z: x = z.read(next(n for n in z.namelist() if re.search(r'/P11-22_\d+\.xml$', n))).decode('utf-8', 'replace')
    pos = {m[1]: tuple(map(float, m[2].split())) for m in re.finditer(r'<gml:Point gml:id="([^"]+)">\s*<gml:pos>([^<]+)</', x)}; out = []
    for b in x.split('<ksj:BusStop ')[1:]:
        p = pos.get((re.search(r'xlink:href="#([^"]+)"', b) or ['', ''])[1]); n = re.search(r'<ksj:bsn>([^<]*)<', b)
        run = tuple(sorted({nfkc(l).strip() for l in re.findall(r'<ksj:brn>([^<]*)<', b)}))
        if p and n and n[1]: out += [(p[0], p[1], nfkc(n[1]).strip(), o, run) for o in sorted({nfkc(o) for o in re.findall(r'<ksj:boc>([^<]*)<', b)} & OPS)]
    return out
OPS = set(json.loads((HERE / 'nobus_ops.json').read_text(encoding='utf-8')))

def main():
    own = collections.defaultdict(list)
    for f in glob.glob(str(DATA / 'bus/t/*.json')):
        for n, lon, lat, _ in json.loads(pathlib.Path(f).read_text(encoding='utf-8')): own[int(lat * 200), int(lon * 200)].append((lat, lon, key(n)))
    def have(lat, lon, n):
        y, x = int(lat * 200), int(lon * 200)
        return any(abs(a - lat) < .002 and abs(b - lon) < .0025 and (m == n or abs(a - lat) < .0004 and abs(b - lon) < .0005) for i in (-1, 0, 1) for j in (-1, 0, 1) for a, b, m in own.get((y + i, x + j), ()))
    files = sorted(glob.glob(sys.argv[1] + '/*.zip')); assert len(files) == 47, f'都道府県の数が合わない: {len(files)}'
    with F.ProcessPoolExecutor(4) as ex: rows = {r for l in ex.map(read, files) for r in l}
    cell = collections.defaultdict(list)
    for lat, lon, n, o, run in sorted(rows):
        if not have(lat, lon, key(n)): cell[int(lat * STEP), int(lon * STEP)].append((lat, lon, n, o, run))
    if OUT.exists(): shutil.rmtree(OUT)
    OUT.mkdir(parents=True); size = 0
    for (y, x), l in cell.items():
        ops = sorted({r[3] for r in l}); lines = sorted({(ops.index(r[3]), x) for r in l for x in r[4]}); at = {x: i for i, x in enumerate(lines)}
        s = json.dumps({'o': [label(o) for o in ops], 'l': lines, 's': [[n, round(lon * 1e4), round(lat * 1e4), ops.index(o), [at[ops.index(o), x] for x in run]] for lat, lon, n, o, run in l]}, ensure_ascii=False, separators=(',', ':')); size = max(size, len(s.encode())); (OUT / f'{y}_{x}.json').write_text(s, encoding='utf-8')
    print('停留所', sum(map(len, cell.values())), '会社', len({r[3] for l in cell.values() for r in l}), 'ファイル', len(cell), '最大', size // 1024, 'KB')
if __name__ == '__main__': main()
