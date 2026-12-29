// バスの便をさがす計算。scripts/build_bus.py が作った小さなファイルを、必要なぶんだけ読んで使う
const MIN = 60_000; const JST = 9 * 3_600_000; const DAY = 86_400_000;
/** 読みこむまとまりの上限。無料枠の計算時間に収めるため、歩く距離の短いものから使う */
const MOST = 60; /** ケーブルカーの駅まで歩く距離(m)の上限。バス停よりも遠くまで歩く */ const FOOT = 1800;

export const metres = (a, b) => Math.hypot((a.lon - b.lon) * 111_320 * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180)), (a.lat - b.lat) * 110_950);
export function unpack(s) {
  const out = []; let i = 0; let y = 0; let x = 0; const next = () => { let n = 0; let k = 1; let c; do { c = s.charCodeAt(i++) - 63; n += (c & 31) * k; k *= 32; } while (c >= 32); return n % 2 ? -(n + 1) / 2 : n / 2; };
  while (i < s.length) { y += next(); x += next(); if (!Number.isFinite(y + x)) break; out.push([x / 1e5, y / 1e5]); } return out;
}
export function pack(p) {
  let out = ''; let y = 0; let x = 0; const put = (n) => { let v = n < 0 ? -n * 2 - 1 : n * 2; while (v >= 32) { out += String.fromCharCode((v % 32) + 95); v = Math.floor(v / 32); } out += String.fromCharCode(v + 63); };
  for (const [lon, lat] of p) { const b = Math.round(lat * 1e5); const a = Math.round(lon * 1e5); put(b - y); put(a - x); y = b; x = a; } return out;
}
/** 道は直線より長い。1分あたりに歩く長さで割って、切り上げる */
const walkMin = (m, kmh) => Math.ceil((m * 1.3) / ((kmh * 1000) / 60));

/** かかる分が決まっている歩き(桟橋とロープウェイの駅など)。a と b がその両端の近くなら、公式の案内の分を返す */
const known = (meta, a, b, room = 5) => { const at = (s, lon, lat, r) => metres(s, { lon, lat }) < r; return meta.walks?.find(([x, y, z, w]) => (at(b, x, y, 5) && at(a, z, w, room)) || (at(b, z, w, 5) && at(a, x, y, room)))?.[4]; };
const paced = (min, kmh) => Math.ceil((min * 4.8) / kmh);
/** 出発地(目的地)から停留所 k までの歩く分 */
const footMin = (meta, spot, p, k, m, kmh) => { if (meta.walks && (p.w === 'ferry' || hill(p))) { const [lon, lat] = unpack(p.x)[k]; const w = known(meta, spot, { lon, lat }, 150); if (w) return paced(w, kmh); } return walkMin(m, kmh); };

/** 公開していない路線(c)を、ふだんの時刻表に重ねて読む。番号は build_bus.py の FEED0、BOOK0 から始まるので、ぶつからない */
export function overlay(load, c) {
  let all; const list = async () => {
    const m = await load('feeds.json'); if (!m) return null; const late = Math.round((Date.parse(m.d) - Date.parse(c.d)) / DAY); const days = [...m.days]; const feeds = [...m.feeds]; // 作った日が違うときは、日の数え始めをそろえる
    for (const [k, [a, b]] of Object.entries(c.days)) days[k] = [a - late, b - late]; for (const [k, f] of Object.entries(c.feeds)) feeds[k] = f;
    return { ...m, days, feeds, hill: [...(m.hill ?? []), ...c.hill], rise: [...(m.rise ?? []), ...c.rise], walks: [...(m.walks ?? []), ...c.walks], cells: [...new Set([...m.cells, ...Object.keys(c.t)])] };
  };
  const read = new Map(); const open = (kind, k) => { const v = c[kind][k]; if (typeof v !== 'string') return v; const at = kind + k; if (!read.has(at)) read.set(at, JSON.parse(v)); return read.get(at); }; // 中身は文字のまま持っていて、要る区画だけを開く
  return async (path) => { if (path === 'feeds.json') return (all ??= list()); const [, kind, k] = /^(\w)\/(.+)\.json$/.exec(path); if (kind === 'p') return open('p', k) ?? load(path); const own = open('t', k); const l = await load(path); return own ? [...(l ?? []), ...own] : l; };
}
/** 近くのバス停を通る便のまとまり。番号ごとに [何番目の停留所, 直線の距離] の一覧 */
async function near(load, p, reach, meta, t0, t1) {
  const cells = new Set(meta.cells); const base = Date.parse(`${meta.d}T00:00:00Z`) - JST; const lo = Math.floor((t0 - base) / DAY) - 1; const hi = Math.floor((t1 - base) / DAY); const live = (id) => { const w = meta.days[Math.floor(id / 1000)]; return w && w[0] <= hi && w[1] >= lo; };
  const dy = reach / 110_950; const dx = reach / (111_320 * Math.cos((p.lat * Math.PI) / 180)); const want = [];
  for (let y = Math.floor((p.lat - dy) * 10); y <= Math.floor((p.lat + dy) * 10); y++) for (let x = Math.floor((p.lon - dx) * 10); x <= Math.floor((p.lon + dx) * 10); x++) if (cells.has(`${y}_${x}`)) want.push(`${y}_${x}`);
  const out = new Map(); for (const l of await Promise.all(want.map((c) => load(`t/${c}.json`)))) for (const [, lon, lat, refs] of l ?? []) { const m = metres(p, { lon, lat }); if (m > reach) continue; for (let i = 0; i < refs.length; i += 2) { if (!live(refs[i])) continue; const a = out.get(refs[i]); if (a) a.push([refs[i + 1], m]); else out.set(refs[i], [[refs[i + 1], m]]); } }
  for (const [id, k, lon, lat] of meta.hill ?? []) { const m = metres(p, { lon, lat }); if (m > reach && m <= FOOT && live(id)) out.set(id, [...(out.get(id) ?? []), [k, m]]); }
  return out;
}
async function patterns(load, ids) {
  const files = [...new Set(ids.map((i) => Math.floor(i / 1000)))]; const got = new Map(await Promise.all(files.map(async (f) => [f, await load(`p/${f}.json`)]))); const out = new Map();
  for (const i of ids) { const f = got.get(Math.floor(i / 1000)); const p = f?.p[i % 1000]; if (p) out.set(i, { ...p, d: f.d }); } return out;
}
const canRide = (p, i) => !p.b || p.b[i] !== '1'; const canLeave = (p, i) => !p.b || p.b[i] !== '2';
/** ケーブルカーとロープウェイ。まわりは急な山道なので、平地と同じ速さでは歩けない */
const hill = (p) => p.w === 'cable' || p.w === 'rope' || p.u === 1; const CLIMB = 600;
/** 山の途中の駅からは、遠くまで歩かせない。ほかの交通で来る駅(q)はふつうに歩ける */
const onFoot = (p, k, m) => !hill(p) || m <= CLIMB || !!p.q?.some((x) => x[0] === k);
/** 乗る停留所と降りる停留所を、歩く長さの合計が短いように選ぶ */
function pair(p, a, b) { let best = null; for (const [i, x] of a) if (canRide(p, i) && onFoot(p, i, x)) for (const [j, y] of b) if (j > i && canLeave(p, j) && onFoot(p, j, y)) { const w = x + y + (j - i) * 5; if (!best || w < best.w) best = { i, j, a: x, b: y, w }; } return best; }
export function yen(p, i, j) {
  if (p.f === undefined) return null; if (typeof p.f === 'number') return p.f; const n = p.n.length; const k = (i * (2 * n - i - 1)) / 2 + (j - i - 1); const c = p.f[1].charCodeAt(k); return c === 32 || Number.isNaN(c) ? null : p.f[0][c > 92 ? c - 36 : c - 35] ?? null;
}
/** 停留所 k を t0〜t1 に出る(着く)便の、始発の時刻と所要時間の形。夜中をまたぐ便は前の日のぶんも見る */
function* runs(p, k, t0, t1) {
  const base = Date.parse(`${p.d}T00:00:00Z`) - JST; for (let d = Math.floor((t0 - base) / DAY) - 1; d <= Math.floor((t1 - base) / DAY); d++) { if (d < 0) continue; const zero = base + d * DAY; for (const [s, o, v] of p.t) { if (p.s[v][d] !== '1') continue; const t = zero + (s + p.o[o][k]) * MIN; if (t >= t0 && t <= t1) yield { zero: zero + s * MIN, o: p.o[o] }; } }
}
/** 乗る所から降りる所までを切り出す */
function wayOf(p, i, j, walk) {
  const pos = unpack(p.x); const line = p.l ? unpack(p.l).slice(p.j[i], p.j[j] + 1) : pos.slice(i, j + 1);
  return { i: p.i, r: p.r, g: p.g, h: p.h, ...(p.c ? { c: p.c } : {}), ...(p.w ? { w: p.w } : {}), ...(p.k || (p.b && (p.b[i] === '3' || p.b[j] === '3')) ? { k: 1 } : {}), y: yen(p, i, j), n: p.n.slice(i, j + 1), x: pack(pos.slice(i, j + 1)), p: pack(line), ...walk, ...(p.m?.[i] ? { m: p.m[i] } : {}) };
}
/** 出どころ。手で入れた時刻表には、注意書き(h)と公式ページ(u)、ページが変わった印(x)を付ける */
const credit = (f) => ({ n: f.n, o: f.o, a: f.a, ...(f.b ? { b: f.b } : {}), ...(f.h === undefined ? {} : { h: f.h, u: f.u, ...(f.x ? { x: 1 } : {}) }) });
/** 乗り換えなしで行けるバス。t0 より前に出ず、t1 より後に着かない(by が dep のときは t1 までに出る) */
export async function direct(load, { from, to, t0, t1, by = 'dep', kmh = 4.8, reach = 1000, most = 60 }) {
  const meta = await load('feeds.json'); if (!meta) return { ways: [], trips: [] }; const [a, b] = await Promise.all([near(load, from, reach, meta, t0, t1), near(load, to, reach, meta, t0, t1)]);
  const low = (l) => Math.min(...l.map((x) => x[1])); const both = [...a.keys()].filter((k) => b.has(k)).map((k) => [k, low(a.get(k)) + low(b.get(k))]).sort((x, y) => x[1] - y[1]).slice(0, MOST).map((x) => x[0]); const got = await patterns(load, both); const ways = []; let trips = [];
  for (const [id, p] of got) {
    const g = pair(p, a.get(id), b.get(id)); if (!g) continue; const wa = footMin(meta, from, p, g.i, g.a, kmh); const wb = footMin(meta, to, p, g.j, g.b, kmh); const w = ways.length; let used = false;
    // 歩いても5分ほどしか変わらない区間は出さない。山では、歩く長さが減るなら出す
    if (hill(p) ? g.a + g.b >= metres(from, to) : wa + wb + p.o[0][g.j] - p.o[0][g.i] + 5 >= walkMin(metres(from, to), kmh)) continue;
    for (const r of by === 'dep' ? runs(p, g.i, t0 + wa * MIN, t1 + wa * MIN) : runs(p, g.j, t0 - wb * MIN, t1 - wb * MIN)) { used = true; const l = r.o.slice(g.i, g.j + 1).map((m) => r.zero + m * MIN); trips.push({ w, l, dep: l[0] - wa * MIN, arr: l.at(-1) + wb * MIN, walk: wa + wb }); }
    if (!used) continue; ways.push(wayOf(p, g.i, g.j, { wa, wb, ma: Math.round(g.a * 1.3), mb: Math.round(g.b * 1.3) }));
  }
  // あとから出て先に着き、歩く長さも変わらない便があるものは外す
  trips = trips.filter((x) => !trips.some((y) => y !== x && y.dep >= x.dep && y.arr <= x.arr && y.walk <= x.walk + 2 && (y.dep > x.dep || y.arr < x.arr || y.walk < x.walk || trips.indexOf(y) < trips.indexOf(x)))).sort((x, y) => x.dep - y.dep); trips = by === 'dep' ? trips.slice(0, most) : trips.slice(-most);
  const keep = [...new Set(trips.map((t) => t.w))]; const feeds = [...new Set(keep.map((w) => ways[w].i))];
  return { ways: keep.map((w) => ({ ...ways[w], i: feeds.indexOf(ways[w].i) })), trips: trips.map((t) => [keep.indexOf(t.w), t.l[0], t.l.map((m) => Math.round((m - t.l[0]) / MIN))]), feeds: feeds.map((i) => credit(meta.feeds[i])) };
}
/** 乗り継ぎに見ておく時間と、いちばん長く待つ時間(分)、乗り換えで歩く距離(m)、開く時刻表のファイルの数の上限 */
const CHANGE = 3; const WAIT = 60; const HOP = 200; /** ふもとの駅とバス停のあいだは、少し長く歩く */ const RISE = 300; const BOOKS = 14;
const gy = (lat) => Math.round(lat / 0.002); const gx = (lon) => Math.round(lon / 0.0025);
/** 出発地と目的地のあいだの区画。遠いときは、まっすぐ結んだ線に近い順に12個まで */
function strip(cells, a, b) {
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(a.lat - b.lat), Math.abs(a.lon - b.lon)) / 0.05)); const out = new Map();
  for (let i = 0; i <= n; i++) for (let y = -1; y < 2; y++) for (let x = -1; x < 2; x++) { const lat = a.lat + ((b.lat - a.lat) * i) / n + y * 0.05; const lon = a.lon + ((b.lon - a.lon) * i) / n + x * 0.05; const k = `${Math.floor(lat * 10)}_${Math.floor(lon * 10)}`; if (cells.has(k)) out.set(k, Math.min(out.get(k) ?? 9, Math.abs(y) + Math.abs(x) + Math.min(i, n - i) / n)); }
  return [...out].sort((x, y) => x[1] - y[1]).slice(0, 12).map((x) => x[0]);
}
/** 停留所 k で乗り換えるときに使う、いちばん近い乗り場(降り場) */
const pick = (l, ok) => { let g = null; for (const o of l) if ((!g || o[1] < g[1]) && ok(o[0], o[1])) g = o; return g; };
/** バス2本を乗り継いで行ける便。バス停の一覧だけで乗り換えられる所を見つけ、役に立つ時刻表だけを開く */
export async function linked(load, { from, to, t0, t1, by = 'dep', kmh = 4.8, reach = 1000, most = 24 }) {
  const none = { ways: [], joins: [], feeds: [] }; const meta = await load('feeds.json'); if (!meta) return none; const cells = new Set(meta.cells); const [a, b] = await Promise.all([near(load, from, reach, meta, t0, t1), near(load, to, reach, meta, t0, t1)]); if (!a.size || !b.size) return none;
  const first = new Map([...a].map(([k, l]) => [k, Math.min(...l.map((x) => x[0]))])); const last = new Map([...b].map(([k, l]) => [k, Math.max(...l.map((x) => x[0]))]));
  // 出発地を通ったバスがそのあと停まる所(A)と、目的地へ行くバスがその前に停まる所(B)
  const A = []; const B = new Map(); for (const l of await Promise.all(strip(cells, from, to).map((c) => load(`t/${c}.json`)))) for (const [, lon, lat, refs] of l ?? []) {
    let u = null; let v = null; for (let i = 0; i < refs.length; i += 2) { const id = refs[i]; const k = refs[i + 1]; const f = first.get(id); if (f !== undefined && k > f) (u ??= []).push(id, k, k - f); const e = last.get(id); if (e !== undefined && k < e) (v ??= []).push(id, k, e - k); }
    if (u) A.push({ lon, lat, refs: u, busy: refs.length, to: [] }); if (v) { const s = { lon, lat, refs: v }; const k = `${gy(lat)}_${gx(lon)}`; const g = B.get(k); if (g) g.push(s); else B.set(k, [s]); }
  }
  const rise = new Set(meta.rise ?? []); const climbs = (s) => s.refs.some((id, i) => i % 3 === 0 && rise.has(id));
  const books = (s) => { if (s.f) return s.f; s.f = new Map(); for (let i = 0; i < s.refs.length; i += 3) { const f = Math.floor(s.refs[i] / 1000); if (s.refs[i + 2] < (s.f.get(f) ?? 1e9)) s.f.set(f, s.refs[i + 2]); } return s.f; }; const pairs = new Map();
  const tie = (s, e, m, fixed) => { s.to.push([e, m, fixed]); for (const [f, n] of books(s)) for (const [g, o] of books(e)) { const k = f * 10_000 + g; const w = n + o + m / 60; if (w < (pairs.get(k) ?? 1e9)) pairs.set(k, w); } };
  for (const s of A) for (let y = -1; y < 2; y++) for (let x = -1; x < 2; x++) for (const e of B.get(`${gy(s.lat) + y}_${gx(s.lon) + x}`) ?? []) { const m = metres(s, e); if (m > HOP && !(m <= RISE && (climbs(s) || climbs(e)))) continue; tie(s, e, m); }
  if (meta.walks) for (const s of A) for (const l of B.values()) for (const e of l) { const w = known(meta, s, e); if (w) tie(s, e, metres(s, e), w); }
  if (!pairs.size) return none; const open = new Set(); for (const [k] of [...pairs].sort((x, y) => x[1] - y[1])) { const f = Math.floor(k / 10_000); const g = k % 10_000; if (open.size + Number(!open.has(f)) + Number(f !== g && !open.has(g)) > BOOKS) continue; open.add(f); open.add(g); }
  const P = await patterns(load, [...new Set([...a.keys(), ...b.keys()])].filter((id) => open.has(Math.floor(id / 1000)))); const far = 4 * 60 * MIN; const dep = by === 'dep'; const kept = new Map();
  const list = (id, p) => { let l = kept.get(id); if (!l) { l = [...runs(p, 0, t0 - far, t1 + far)]; kept.set(id, l); } return l; };
  // 停留所ごとに、そこで乗る(降りる)便を時刻の順に並べる。着く時刻で調べるときは、時間の向きを逆にして同じ計算をする
  const sign = dep ? 1 : -1; const board = new Map(); const trips = new Map();
  const visit = (s, side, each) => { for (let i = 0; i < s.refs.length; i += 3) { const id = s.refs[i]; const k = s.refs[i + 1]; const p = P.get(id); if (!p || (side === 'A' ? !canLeave(p, k) : !canRide(p, k))) continue; const g = side === 'A' ? pick(a.get(id), (n, m) => n < k && canRide(p, n) && onFoot(p, n, m)) : pick(b.get(id), (n, m) => n > k && canLeave(p, n) && onFoot(p, n, m)); if (g) for (const r of list(id, p)) each(id, p, k, g, r); } };
  const entry = (side, id, p, k, g, r) => { const w = footMin(meta, side === 'A' ? from : to, p, g[0], g[1], kmh); const end = r.zero + (r.o[g[0]] + (side === 'A' ? -w : w)) * MIN; return { t: sign * (r.zero + r.o[k] * MIN), goal: sign * end, id, p, k, g, r, w }; };
  const second = (s, side) => { let l = board.get(s); if (l) return l; l = []; visit(s, side, (...x) => l.push(entry(side, ...x))); l.sort((x, y) => x.t - y.t); for (let i = l.length - 2; i >= 0; i--) { const n = l[i + 1].best ?? l[i + 1]; l[i].best = l[i].goal < n.goal || (l[i].goal === n.goal && l[i].t >= n.t) ? l[i] : n; } board.set(s, l); return l; };
  const meet = (s, e, m, fixed) => { const [one, oneSide, two, twoSide] = dep ? [s, 'A', e, 'B'] : [e, 'B', s, 'A']; const l = second(two, twoSide); if (!l.length) return; const hop = fixed ? paced(fixed, kmh) : walkMin(m, kmh); const gap = (hop + CHANGE) * MIN;
    visit(one, oneSide, (...x) => {
      const u = entry(oneSide, ...x); const start = sign * u.goal; if (start < t0 || start > t1) return; const after = (wait) => { let lo = 0; let hi = l.length; while (lo < hi) { const c = (lo + hi) >> 1; if (l[c].t < u.t + wait) lo = c + 1; else hi = c; } return l[lo]?.best ?? l[lo]; };
      // 同じ会社のケーブルカーどうしは、2分で乗り継げるように組まれている(皿倉山など)
      const close = hill(u.p) && m < 60 ? after(2 * MIN) : undefined; const v = close && hill(close.p) && close.p.g === u.p.g ? close : after(gap); if (!v) return; if (v.t - u.t > WAIT * MIN + gap || v.id === u.id) return;
      const [e1, e2] = dep ? [u, v] : [v, u]; if (hill(e1.p) && e1.p.r === e2.p.r && e1.p.n.includes(e2.p.n[e2.g[0]])) return; // 上がってすぐ下りるだけの便は出さない
      const rank = v.goal / MIN + (hop + u.w + v.w) / 10 - Math.min(s.busy, 60) / 1000; const name = `${u.id}|${u.r.zero}`; const g = trips.get(name); if (!g || rank < g.rank) trips.set(name, { rank, u, v, m, hop, fixed });
    }); };
  for (const s of A) for (const [e, m, w] of s.to) meet(s, e, m, w);
  const all = walkMin(metres(from, to), kmh); let got = [...trips.values()].map(({ u, v, m, hop, fixed }) => { const [x, y] = dep ? [u, v] : [v, u]; return { x, y, m, hop: fixed && hop, dep: 0, arr: 0, walk: x.w + y.w + hop }; });
  for (const g of got) { g.dep = g.x.r.zero + (g.x.r.o[g.x.g[0]] - g.x.w) * MIN; g.arr = g.y.r.zero + (g.y.r.o[g.y.g[0]] + g.y.w) * MIN; } got = got.filter((g) => hill(g.x.p) || hill(g.y.p) || g.arr - g.dep < all * MIN);
  got.sort((x, y) => y.dep - x.dep || x.arr - y.arr || x.walk - y.walk); const fine = []; for (const g of got) if (!fine.some((y) => y.arr <= g.arr && y.walk <= g.walk + 5)) fine.push(g); fine.reverse(); got = dep ? fine.slice(0, most) : fine.slice(-most);
  const ways = []; const index = new Map(); const put = (id, p, i, j, walk) => { const k = `${id}|${i}|${j}|${walk.wa}|${walk.wb}`; let n = index.get(k); if (n === undefined) { n = ways.length; index.set(k, n); ways.push(wayOf(p, i, j, walk)); } return n; }; const cut = (r, i, j) => [r.zero + r.o[i] * MIN, r.o.slice(i, j + 1).map((m) => m - r.o[i])];
  const joins = got.map(({ x, y, m, hop }) => [put(x.id, x.p, x.g[0], x.k, { wa: x.w, wb: 0, ma: Math.round(x.g[1] * 1.3), mb: 0 }), ...cut(x.r, x.g[0], x.k), put(y.id, y.p, y.k, y.g[0], { wa: 0, wb: y.w, ma: 0, mb: Math.round(y.g[1] * 1.3) }), ...cut(y.r, y.k, y.g[0]), Math.round(m * 1.3), ...(hop ? [hop] : [])]);
  const feeds = [...new Set(ways.map((w) => w.i))]; return { ways: ways.map((w) => ({ ...w, i: feeds.indexOf(w.i) })), joins, feeds: feeds.map((i) => credit(meta.feeds[i])) };
}
/** その場所へ(その場所から)バスで行き来できる駅。便の多い順で、バスを乗り継ぐ駅は後ろにする */
export async function hubs(load, { at, side, t0, t1, kmh = 4.8, reach = 1000 }) {
  const meta = await load('feeds.json'); if (!meta) return []; const l = await near(load, at, reach, meta, t0, t1); const low = (x) => Math.min(...x.map((y) => y[1])); const ids = [...l.entries()].map(([k, x]) => [k, low(x)]).sort((x, y) => x[1] - y[1]).slice(0, MOST).map((x) => x[0]); const out = new Map(); const tips = new Map();
  for (const [id, p] of await patterns(load, ids)) {
    const ks = l.get(id).filter(([k, m]) => (side === 'to' ? canLeave(p, k) : canRide(p, k)) && onFoot(p, k, m)); if (!ks.length) continue; const [k, m] = ks.reduce((x, y) => (y[1] < x[1] ? y : x)); let n = 0; for (const _ of runs(p, k, t0, t1)) n++; if (!n) continue;
    const z = side === 'to' ? 0 : p.n.length - 1; if (z !== k) { const [lon, lat] = unpack(p.x)[z]; const h = tips.get(p.n[z]); if (h) h.n += n; else tips.set(p.n[z], { name: p.n[z], lat, lon, n, ride: Math.abs(p.o[0][k] - p.o[0][z]), walk: walkMin(m, kmh) }); }
    for (const [e, i, name, lon, lat, ride] of p.v ?? []) if (e === (side === 'to' ? 0 : 1) && (side === 'to' ? i < k : i > k)) { const key = `${name}${lat.toFixed(1)}`; if (!out.has(key)) out.set(key, { name, lat, lon, n: n / 4, ride: ride + Math.abs(p.o[0][k] - p.o[0][i]) + 10, walk: walkMin(m, kmh) }); }
    for (const [i, name, lon, lat] of p.q ?? []) { if (meta.walks?.some(([, , x, y]) => x === lon && y === lat)) continue; /* 船で渡った先の駅へは、電車では来られない */ if (side === 'to' ? i >= k || !canRide(p, i) : i <= k || !canLeave(p, i)) continue; const ride = Math.abs(p.o[0][k] - p.o[0][i]); const key = `${name}${lat.toFixed(1)}`; const h = out.get(key); if (h) { h.n += n; h.ride = Math.min(h.ride, ride); if (hill(p)) h.by ??= p.r; } else out.set(key, { name, lat, lon, n, ride, walk: walkMin(m, kmh), ...(hill(p) ? { by: p.r } : {}) }); }
  }
  // 港や山の上のように駅とつながらないときは、反対側の端の停留所や港を代わりにする
  return [...(out.size ? out : tips).values()].sort((x, y) => y.n - x.n || x.ride - y.ride).slice(0, 6);
}
