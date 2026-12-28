"""駅ごとの、ふだん使われる番線の一覧(public/data/platforms.json)を作る。
もとは日本語版ウィキペディアの駅の記事にある「のりば」の表(CC BY-SA 4.0)。どの路線のどちら向きの電車が何番線に入るかだけを取り出し、
行き先の駅へ線路をたどって、向き(隣の駅)に直す。
使い方: python3 -I scripts/build_platforms.py 駅の記事.jsonl(1行に [題名, 本文])...  記事は scripts/fetch_platforms.py で取る"""
import collections, concurrent.futures as F, heapq, html, json, math, pathlib, re, sys, unicodedata
DATA = pathlib.Path(__file__).resolve().parent.parent / 'public/data'
nfkc = lambda s: unicodedata.normalize('NFKC', s)
plain = lambda s: re.sub(r'^\(.+?\)|\(.*?\)$', '', nfkc(s).replace(' ', '')).replace('ヶ', 'ケ').replace('ヵ', 'カ')
def dist(a, b): k = math.cos(math.radians((a[1] + b[1]) / 2)); return math.hypot((a[0] - b[0]) * k, a[1] - b[1]) * 111.195

# ───────── 線路のつながり(運賃の計算に使っているもの)
class Rail:
    def __init__(self):
        d = json.loads((DATA / 'fares.json').read_text(encoding='utf-8')); s = d['s']; self.name = [d['n'][s[i]] for i in range(0, len(s), 4)]; self.pos = [(s[i + 1] / 1e3, s[i + 2] / 1e3) for i in range(0, len(s), 4)]; self.op = [s[i + 3] for i in range(0, len(s), 4)]; self.ops = d['o']; self.lines = d['l']
        self.adj = collections.defaultdict(list); self.by = collections.defaultdict(list); self.has = collections.defaultdict(set)
        for i, n in enumerate(self.name): self.by[n].append(i)
        for a, b, km, k in d['e']:
            fast = isinstance(k, str) and k[1:2] == 's'
            for x, y in ((a, b), (b, a)): self.adj[x].append((y, km, fast)); self.has[x].add('新幹線' if fast else '在来線' if isinstance(k, str) else self.lines[k])
        self.jr = collections.defaultdict(set)
        ln = json.loads((DATA / 'lines.json').read_text(encoding='utf-8'))
        for o, l, st in ln['l']:
            if o == 'JR':
                for x in st: self.jr[plain(ln['s'][x])].add(l)
        self.hop = collections.defaultdict(list)  # 直通運転のため、同じ名前の隣の会社の駅へも渡れるようにする
        for l in self.by.values():
            for a in l:
                for b in l:
                    if a != b and dist(self.pos[a], self.pos[b]) < .6: self.hop[a].append(b)
    def steps(self, a, want, fast):
        """a から want の各駅へ、いちばん短い道の最初の隣の駅と距離"""
        best = {a: 0}; first = {}; q = [(0, a, None)]; got = {}; left = set(want)
        while q and left:
            d, v, f = heapq.heappop(q)
            if d > best[v]: continue
            if v in left: left.discard(v); got[v] = (f, d)
            for w, km, s in self.adj[v]:
                if s != fast: continue
                x = d + km
                if x < best.get(w, 9e9) and x < 16000: best[w] = x; heapq.heappush(q, (x, w, f if f is not None else w))
            if v != a or fast:
                for w in self.hop[v]:
                    x = d + 60
                    if x < best.get(w, 9e9) and f is not None: best[w] = x; heapq.heappush(q, (x, w, f))
        return got

# ───────── 記事の表
def strip(s):
    s = re.sub(r'<!--.*?-->', '', s, flags=re.S); s = re.sub(r'<ref[^>]*/>|<ref.*?</ref>', '', s, flags=re.S); s = re.sub(r'\[\[(?:File|ファイル|画像|Image):[^\[\]]*(?:\[\[[^\]]*\]\][^\[\]]*)*\]\]', '', s, flags=re.I)
    s = re.sub(r'\{\{(?:Color|color|Fontcolor|fontcolor|Font color)\|[^|{}]*\|([^{}]*)\}\}', r'\1', s); s = re.sub(r'\{\{(?:nowrap|Nowrap|small|Small|ruby|Ruby|読み仮名|smaller|Smaller|Nobold|nobold|big|Big|Smallsup|smallsup)\|([^{}|]*)(?:\|[^{}]*)?\}\}', r'\1', s)
    s = re.sub(r'\{\{駅\|([^{}|]*)(?:\|[^{}]*)?\}\}', r'\1', s); s = re.sub(r'\{\{JR[^{}|]*\|?[^{}]*\}\}', '', s)
    for _ in range(3): s = re.sub(r'\{\{[^{}]*\}\}', '', s)
    s = re.sub(r'\[\[(?:[^\[\]|]*\|)?([^\[\]|]*)\]\]', r'\1', s); s = re.sub(r'<br\s*/?>', '\n', s, flags=re.I); s = re.sub(r'<[^>]*>', '', s); return html.unescape(s).replace("'''", '').replace("''", '')
def table(t):
    """結合されたマスを広げて、行ごとのマスの並びにする"""
    t = re.sub(r'<!--.*?-->', '', t, flags=re.S); rows = []; hold = {}
    t = re.sub(r'\n\s*\|\}\s*$', '', t)
    for part in re.split(r'\n\|-[^\n]*', '\n' + t.split('\n', 1)[1] if '\n' in t else ''):
        cells = []; cur = None; deep = 0
        for ln in part.split('\n'):
            s = ln.strip()
            if deep <= 0 and s[:1] in '|!' and s[:1] and not s.startswith(('|}', '|+')):
                head = s[0] == '!'; body = s[1:]; bits = []; b = ''; k = 0; i = 0  # || と !! で区切る。[[ ]] と {{ }} の中は切らない
                while i < len(body):
                    two = body[i:i + 2]
                    if two in ('[[', '{{'): k += 1; b += two; i += 2; continue
                    if two in (']]', '}}'): k -= 1; b += two; i += 2; continue
                    if k <= 0 and (two == '||' or (head and two == '!!')): bits.append(b); b = ''; i += 2; continue
                    b += body[i]; i += 1
                bits.append(b); cells += [[head, x] for x in bits]; cur = cells[-1]
            elif cur is not None: cur[1] += '\n' + ln
            deep = sum(c[1].count('{{') - c[1].count('}}') for c in cells[-1:])
        if not cells: continue
        row = []; c = 0
        def fill():
            nonlocal c
            while hold.get(c, (0,))[0] > 0: n, v = hold[c]; hold[c] = (n - 1, v); row.append(v); c += 1
        for head, x in cells:
            fill(); at = ''; m = re.match(r'((?:[^\[\]{}|]|\{\{[^{}]*\}\})*?)\|(?!\|)(.*)$', x, re.S)
            if m and (re.search(r'(span|style|class|align|width|nowrap|scope|bgcolor|valign|height)\b', m[1], re.I) or not m[1].strip()): at, x = m[1], m[2]
            r = int((re.search(r'rowspan\s*=\s*"?\s*(\d+)', at) or [0, 1])[1]); w = int((re.search(r'colspan\s*=\s*"?\s*(\d+)', at) or [0, 1])[1]); v = (head, x.strip(), w)
            for _ in range(min(w, 12)):
                row.append(v)
                if r > 1: hold[c] = (r - 1, v)
                c += 1
        fill(); rows.append(row)
    return rows
NUM = re.compile(r'^(番線|のりば|乗り?場|ホーム|番のりば|番ホーム|乗車ホーム|号線|番線のりば|のりば番号|番号|ホーム番号)')
def columns(row):
    col = {}
    for i, (_, x, _) in enumerate(row):
        k = re.sub(r'\s', '', strip(x))
        if NUM.match(k): col.setdefault('p', i)
        elif re.match(r'(路線|線名|線区|運行路線|系統)', k): col.setdefault('l', i)
        elif re.match(r'(会社|事業者|運行事業者|鉄道会社)', k): col['o'] = i
        elif re.match(r'(方向|方角|上下)', k): col.setdefault('d', i)
        elif re.match(r'(行き?先|方面|主な行き?先|停車方面|目的地)', k): col.setdefault('t', []).append(i)
        elif re.match(r'(種別|列車|発車種別|運行種別)', k): col['k'] = i
        elif re.match(r'(備考|注|付記)', k): col['n'] = i
    return col if 't' in col and ('p' in col or 'l' in col) else None
def guess(row):
    """見出しのない表。はじめが番号、次が路線、その先に「○○方面」があるもの"""
    x = [strip(c[1]) for c in row]; t = [i for i in range(1, len(x)) if re.search(r'方面|行き', x[i])]
    return {'p': 0, 'l': 1, 't': t[:1]} if len(x) > 2 and t and t[0] > 1 and re.search(r'線|ライン', x[1]) and numbers(row[0][1]) else None
def numbers(s):
    """「1・2」「11〜14番のりば」を番号の並びに"""
    s = nfkc(strip(s)).strip(); s = re.sub(r'[(].*?[)]', '', s, flags=re.S).strip(); s = re.sub(r'(?<=[\dA-Z番線])\s*\n\s*(?=[\dA-Z])|(?<=\d) +(?=\d)', '・', s); s = re.sub(r'(番線|番のりば|番ホーム|番乗り場|番|のりば|号線|ホーム|\s)', '', s).replace('~', '-').replace('〜', '-').replace('ー', '-').replace('–', '-').replace('‐', '-').replace('−', '-').replace('―', '-').replace('—', '-')
    out = []
    for x in re.split(r'[・,、/･.&と]', s):
        if m := re.fullmatch(r'(\d{1,3})-(\d{1,3})', x):
            a, b = int(m[1]), int(m[2])
            if not a < b <= a + 14: return None
            out += [str(i) for i in range(a, b + 1)]
        elif re.fullmatch(r'\d{1,3}|[A-Z]\d?|\d{1,2}[A-Z]', x): out.append(x)
        else: return None
    return out or None
TAB = re.compile(r'\{\|(?:(?!\n\s*\|\}).)*?\n\s*\|\}', re.S)
def tables(c):
    """見出しつきで、のりばの表を順に返す"""
    heads = [(m.start(), len(m[1]), strip(m[2]).strip()) for m in re.finditer(r'^(={2,6})\s*(.*?)\s*={2,6}\s*$', c, re.M)]
    for m in TAB.finditer(c):
        path = []
        for p, d, h in heads:
            if p > m.start(): break
            path = [x for x in path if x[0] < d] + [(d, h)]
        if any(re.search('かつて|過去|旧|廃止|以前|歴史|変遷|当時|計画|予定|将来|仮駅|バス|タクシー|周辺|利用状況|メロディ', h) for _, h in path): continue
        before = c[max(0, m.start() - 400):m.start()]
        if re.search(r'(当時|廃止時|移設前|高架化前|改正前|以前)の(のりば|番線|ホーム)[^\n]*\s*$', strip(before)): continue
        yield ' '.join(h for _, h in path), table(m[0])
WORDS = re.compile(r'新快速|特別快速|区間快速|快速|特急|急行|普通|各駅停車|新幹線')
MINOR = re.compile(r'臨時|不定期|団体|予備|ごく一部')
OLD = []
def rows(c):
    """今ののりばの行。同じ見出しの下に同じ路線の表がもう1つあれば、あとのものは昔の番線なので使わない"""
    done = collections.defaultdict(set)
    for head, t in tables(c):
        col = None; got = []; deck = ''  # 番号の列がなく、「新幹線ホーム(11-14番線)」のような区切りの行に番号がある表もある
        for r in t:
            if (n := columns(r)): col = n; continue
            if not col and r is t[0]: col = guess(r)
            if r and r[0][2] >= max(3, len(r) - 1) and all(x is r[0] for x in r): deck = strip(r[0][1]); continue
            if not col: continue
            get = lambda i: r[i][1] if i is not None and i < len(r) else ''
            p = numbers(get(col['p'])) if 'p' in col else (lambda m: numbers(m[1]) if m else None)(re.search(r'\(([^()]*番線)\)', nfkc(deck)))
            if not p: continue
            to = '\n'.join(dict.fromkeys(get(i) for i in col['t'])); line = ' '.join(filter(None, (strip(get(col.get('o'))), strip(get(col.get('l')))))); note = strip(get(col.get('n'))); kind = strip(get(col.get('k')))
            if re.search(r'降車|通過|回送|使用停止|欠番|休止|貨物', strip(to)) and '方面' not in to: continue
            got.append({'p': p, 'line': re.sub(r'[■●◆○□\s]+', ' ', line).strip(), 'to': to, 'dir': strip(get(col.get('d'))).strip(), 'note': note.strip(), 'kind': kind.strip(), 'head': f'{head} {deck}' if 'p' not in col else head})
        key = {(x['line'], n) for x in got for n in names(x['to'])[:1]}
        if key & done[head]: OLD.append(head); continue
        done[head] |= key; yield from got

# ───────── 駅と行き先をあてる
PREFS = ' 北海道 青森県 岩手県 宮城県 秋田県 山形県 福島県 茨城県 栃木県 群馬県 埼玉県 千葉県 東京都 神奈川県 新潟県 富山県 石川県 福井県 山梨県 長野県 岐阜県 静岡県 愛知県 三重県 滋賀県 京都府 大阪府 兵庫県 奈良県 和歌山県 鳥取県 島根県 岡山県 広島県 山口県 徳島県 香川県 愛媛県 高知県 福岡県 佐賀県 長崎県 熊本県 大分県 宮崎県 鹿児島県 沖縄県'.split(' ')
R = None; PREF = {}
def coord(c):
    m = re.search(r'\{\{(?:Coord|coord|ウィキ座標2段度分秒|ウィキ座標度分秒)\|(\d+)\|(\d+)\|([\d.]+)\|N\|(\d+)\|(\d+)\|([\d.]+)\|E', c)
    if m: a = [float(x) for x in m.groups()]; return a[3] + a[4] / 60 + a[5] / 3600, a[0] + a[1] / 60 + a[2] / 3600
    m = re.search(r'\{\{(?:Coord|coord)\|([\d.]+)\|N?\|?([\d.]+)\|', c)
    if m and 20 < float(m[1]) < 46 and 122 < float(m[2]) < 154: return float(m[2]), float(m[1])
ALIAS = {'難波駅 (Osaka Metro)': '難波'}
def base(title): return ALIAS.get(title) or plain(re.sub(r'(駅|停留場|停留所|電停|停車場|信号場)( ?\(.*\))?$', '', nfkc(title)))
def around(title, c):
    """記事の駅。同じ名前の駅が各地にあれば、記事の座標か都道府県で選ぶ"""
    l = R.by.get(base(title), []); far = any(dist(R.pos[a], R.pos[b]) > 3 for a in l for b in l); p = coord(c)
    if p: return [i for i in l if dist(R.pos[i], p) < 1.6]
    if not far: return l
    m = re.search(r'(北海道|東京都|京都府|大阪府|[一-龥]{2,3}県)', c[:6000]); return [i for i in l if m and PREF.get((R.name[i], R.pos[i])) == m[1]]
SHORT = {'近畿日本鉄道': '近鉄', '阪急電鉄': '阪急', '京阪電気鉄道': '京阪', '阪神電気鉄道': '阪神', '南海電気鉄道': '南海', '名古屋鉄道': '名鉄', '西日本鉄道': '西鉄', '東京地下鉄': '東京メトロ', '大阪市高速電気軌道': 'Osaka Metro', '東武鉄道': '東武', '西武鉄道': '西武', '京成電鉄': '京成', '京王電鉄': '京王', '小田急電鉄': '小田急', '東急電鉄': '東急', '京浜急行電鉄': '京急', '相模鉄道': '相鉄', '東京都': '都営', '高松琴平電気鉄道': 'ことでん', '伊予鉄道': '伊予鉄', '首都圏新都市鉄道': 'つくばエクスプレス', '小田急箱根': '箱根登山'}
def score(i, row):
    """この行が、駅 i の会社のものらしいか"""
    op = R.ops[R.op[i]]; text = nfkc(row['line'] + ' ' + row['head']); n = 0
    if op == 'JR': n += 3 * bool(re.search(r'JR|旅客鉄道|新幹線|湘南新宿ライン|上野東京ライン|成田エクスプレス|埼京線|京浜東北線|宇都宮線|中央・総武', text))
    else: n += 3 * any(x and x in text for x in (op, SHORT.get(op), re.sub(r'(電気鉄道|電鉄|鉄道|交通局|市)$', '', op) if len(op) > 4 else None))
    ln = nfkc(row['line']).replace('本線', '線'); on = lambda l: re.search(r'(^|[^一-龥ァ-ヶー])' + re.escape(l) + r'($|[^一-龥ァ-ヶー]|線)', ln)
    n += 4 * any(l and (l in ln if len(l) > 3 else on(l)) for l in (re.sub(r'^\d+号線|本?線$', '', x) + ('線' if x.endswith('線') else '') for x in (R.jr[R.name[i]] if op == 'JR' else R.has[i]) if x not in ('在来線', '新幹線'))); return n
def names(to):
    s = nfkc(strip(to)); s = re.sub(r'[「『【].*?[」』】]', ' ', s); s = re.sub(r'\([^)]*(方面|経由|線|直通|行き|方向)[^)]*\)', ' ', s); out = []
    for x in re.split(r'[・、,/\n\s()→⇒＜＞<>]|および|または|から|経由|方面|ゆき|行き|及び|方向|など|各駅', s):
        x = plain(re.sub(r'(駅|行)$', '', x.strip()))
        if 0 < len(x) < 16: out.append('難波' if x == 'なんば' else x)
    return list(dict.fromkeys(out))
def work(job):
    title, c = job; sts = around(title, c)
    if not sts: return title, None
    out = []; seen = {}
    for row in rows(c):
        fast = '新幹線' in row['line'] or ('新幹線' in row['head'] and '在来線' not in row['head'] and not re.search('線|ライン', row['line'])); best = sorted(((score(i, row), i) for i in sts if not fast or '新幹線' in R.has[i]), reverse=True)
        if not best: continue
        to = names(row['to']); top = [i for n, i in best if n == best[0][0]]
        if len({R.op[i] for i in top}) > 1:  # 会社が書かれていなければ、行き先の駅をいちばん多く持つ会社とみる
            k = {i: sum(any(R.op[j] == R.op[i] for j in R.by.get(n, [])) for n in to) for i in top}; m = max(k.values()); top = [i for i in top if k[i] == m]
            if not m or len({R.op[i] for i in top}) > 1: continue
        i = top[0]; want = {}
        for n in to:
            if n == R.name[i]: continue
            l = R.by.get(n) or R.by.get(re.sub(r'^JR', '', n)) or []
            if l: want[n] = min(l, key=lambda j: dist(R.pos[i], R.pos[j]) + (0 if R.op[j] == R.op[i] else 3))
        got = R.steps(i, want.values(), fast) if want else {}; l = sorted(((got[j][1], n, got[j][0]) for n, j in want.items() if j in got and got[j][0] is not None))
        if not l and not row['dir']: continue
        note = row['note']; kinds = set(WORDS.findall(nfkc(row['kind'] + ' ' + row['line'] + ' ' + ' '.join(re.findall(r'\([^)]*\)', nfkc(strip(row['to'])))))))
        cars = dict.fromkeys(re.sub(r'\(.*?\)|\s|\d+号', '', nfkc(x)) for x in re.findall(r'「([^」]{2,14})」', '\n'.join((row['line'], strip(row['to']), note))))
        out.append({'t': ' '.join(cars), 'i': i, 'p': row['p'], 'l': nfkc(row['line']).replace('\n', ' ')[:40], 'f': fast, 'to': [n for _, n, _ in l], 's': [s for _, _, s in l], 'd': nfkc(row['dir']), 'k': sorted(kinds - {'新幹線'}), 'm': bool(MINOR.search(nfkc(note + row['kind'] + strip(row['to'])))), 'note': note[:80]})
    return title, out
def start():
    global R; R = Rail(); st = json.loads((DATA / 'stations.json').read_text(encoding='utf-8')); near = collections.defaultdict(list)
    for n, y, x, p in zip(st['n'], st['y'], st['x'], st['p']): near[plain(n)].append(((x / 1e5, y / 1e5), PREFS[p]))
    for i, n in enumerate(R.name):
        l = near.get(n)
        if l: PREF[(n, R.pos[i])] = min(l, key=lambda v: dist(v[0], R.pos[i]))[1]
def load(paths):
    for f in paths:
        for ln in open(f, encoding='utf-8'):
            t, c = json.loads(ln)
            if ('番線' in c or 'のりば' in c or '乗り場' in c or 'ホーム' in c) and '{|' in c: yield t, c
def show(p):
    """1 2 3 → 1〜3、7 8 → 7・8"""
    out = []; i = 0
    while i < len(p):
        j = i
        while j + 1 < len(p) and p[j].isdigit() and p[j + 1].isdigit() and int(p[j + 1]) == int(p[j]) + 1: j += 1
        out += [f'{p[i]}〜{p[j]}'] if j - i >= 2 else p[i:j + 1]; i = j + 1
    return '・'.join(out)
if __name__ == '__main__':
    start(); jobs = [j for j in load(sys.argv[1:]) if base(j[0]) in R.by]
    with F.ProcessPoolExecutor(initializer=start) as e: res = list(e.map(work, jobs, chunksize=40))
    ok = [r for _, r in res if r]; print('記事', len(jobs), '駅が決まらない', sum(r is None for _, r in res), '表が読めた', len(ok), '行', sum(map(len, ok)), '向きの分かる行', sum(bool(x['s']) for r in ok for x in r))
    by = collections.defaultdict(list)
    for r in ok:
        for x in r:
            if x['s']: by[x['i']].append(x)
    out = {}; n = 0
    for i, l in sorted(by.items()):
        got = {}
        for x in l:
            # 環状の線では、遠い行き先ほど反対まわりが近くなる。同じ線の別の番線がすぐ先にしている向きは譲る
            near = x['s'][0]; other = {y['s'][0] for y in l if y is not x and re.sub(r'\(.*?\)', '', y['l']).strip() == re.sub(r'\(.*?\)', '', x['l']).strip() and y['p'] != x['p'] and y['s'][0] != near}
            side = [near, *dict.fromkeys(s for s in x['s'][1:] if s != near and s not in other)]
            k = (show(x['p']), x['l'], ' '.join(R.name[s] for s in side), ' '.join(x['to'][:7]), ' '.join(x['k']), (1 if x['f'] else 0) + (2 if x['m'] else 0), *([x['t']] if x['t'] else [])); got[k] = 1
        lon, lat = R.pos[i]; out.setdefault(R.name[i], []).append([round(lon * 1e3), round(lat * 1e3), R.op[i], [list(k) for k in got]]); n += len(got)
    (DATA / 'platforms.json').write_text(json.dumps({'o': R.ops, 's': out}, ensure_ascii=False, separators=(',', ':')), encoding='utf-8'); print('駅', len(by), '/', len(R.name), '行', n, (DATA / 'platforms.json').stat().st_size // 1024, 'KB')
