// バスの便をさがす計算。scripts/build_bus.py が作った小さなファイルを、必要なぶんだけ読んで使う
const MIN = 60_000; const JST = 9 * 3_600_000; const DAY = 86_400_000;
/** 読みこむまとまりの上限。無料枠の計算時間に収めるため、歩く距離の短いものから使う */
const MOST = 60;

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

/** 近くのバス停を通る便のまとまり。番号ごとに [何番目の停留所, 直線の距離] の一覧 */
async function near(load, p, reach, cells) {
  const dy = reach / 110_950; const dx = reach / (111_320 * Math.cos((p.lat * Math.PI) / 180)); const want = [];
  for (let y = Math.floor((p.lat - dy) * 10); y <= Math.floor((p.lat + dy) * 10); y++) for (let x = Math.floor((p.lon - dx) * 10); x <= Math.floor((p.lon + dx) * 10); x++) if (cells.has(`${y}_${x}`)) want.push(`${y}_${x}`);
  const out = new Map(); for (const l of await Promise.all(want.map((c) => load(`t/${c}.json`)))) for (const [, lon, lat, refs] of l ?? []) { const m = metres(p, { lon, lat }); if (m > reach) continue; for (let i = 0; i < refs.length; i += 2) { const a = out.get(refs[i]); if (a) a.push([refs[i + 1], m]); else out.set(refs[i], [[refs[i + 1], m]]); } }
  return out;
}
async function patterns(load, ids) {
  const files = [...new Set(ids.map((i) => Math.floor(i / 1000)))]; const got = new Map(await Promise.all(files.map(async (f) => [f, await load(`p/${f}.json`)]))); const out = new Map();
  for (const i of ids) { const f = got.get(Math.floor(i / 1000)); const p = f?.p[i % 1000]; if (p) out.set(i, { ...p, d: f.d }); } return out;
}
const canRide = (p, i) => !p.b || p.b[i] !== '1'; const canLeave = (p, i) => !p.b || p.b[i] !== '2';
/** 乗る停留所と降りる停留所を、歩く長さの合計が短いように選ぶ */
function pair(p, a, b) { let best = null; for (const [i, x] of a) if (canRide(p, i)) for (const [j, y] of b) if (j > i && canLeave(p, j)) { const w = x + y + (j - i) * 5; if (!best || w < best.w) best = { i, j, a: x, b: y, w }; } return best; }
export function yen(p, i, j) {
  if (p.f === undefined) return null; if (typeof p.f === 'number') return p.f; const n = p.n.length; const k = (i * (2 * n - i - 1)) / 2 + (j - i - 1); const c = p.f[1].charCodeAt(k); return c === 32 || Number.isNaN(c) ? null : p.f[0][c > 92 ? c - 36 : c - 35] ?? null;
}
/** 停留所 k を t0〜t1 に出る(着く)便の、始発の時刻と所要時間の形。夜中をまたぐ便は前の日のぶんも見る */
function* runs(p, k, t0, t1) {
  const base = Date.parse(`${p.d}T00:00:00Z`) - JST; for (let d = Math.floor((t0 - base) / DAY) - 1; d <= Math.floor((t1 - base) / DAY); d++) { if (d < 0) continue; const zero = base + d * DAY; for (const [s, o, v] of p.t) { if (p.s[v][d] !== '1') continue; const t = zero + (s + p.o[o][k]) * MIN; if (t >= t0 && t <= t1) yield { zero: zero + s * MIN, o: p.o[o] }; } }
}
/** 乗り換えなしで行けるバス。t0 より前に出ず、t1 より後に着かない(by が dep のときは t1 までに出る) */
export async function direct(load, { from, to, t0, t1, by = 'dep', kmh = 4.8, reach = 1000, most = 60 }) {
  const meta = await load('feeds.json'); if (!meta) return { ways: [], trips: [] }; const cells = new Set(meta.cells); const [a, b] = await Promise.all([near(load, from, reach, cells), near(load, to, reach, cells)]);
  const low = (l) => Math.min(...l.map((x) => x[1])); const both = [...a.keys()].filter((k) => b.has(k)).map((k) => [k, low(a.get(k)) + low(b.get(k))]).sort((x, y) => x[1] - y[1]).slice(0, MOST).map((x) => x[0]); const got = await patterns(load, both); const ways = []; let trips = [];
  for (const [id, p] of got) {
    const g = pair(p, a.get(id), b.get(id)); if (!g) continue; const wa = walkMin(g.a, kmh); const wb = walkMin(g.b, kmh); const w = ways.length; let used = false;
    // 歩いても5分ほどしか変わらない区間は出さない
    if (wa + wb + p.o[0][g.j] - p.o[0][g.i] + 5 >= walkMin(metres(from, to), kmh)) continue;
    for (const r of by === 'dep' ? runs(p, g.i, t0 + wa * MIN, t1 + wa * MIN) : runs(p, g.j, t0 - wb * MIN, t1 - wb * MIN)) { used = true; const l = r.o.slice(g.i, g.j + 1).map((m) => r.zero + m * MIN); trips.push({ w, l, dep: l[0] - wa * MIN, arr: l.at(-1) + wb * MIN, walk: wa + wb }); }
    if (!used) continue; const pos = unpack(p.x); const line = p.l ? unpack(p.l).slice(p.j[g.i], p.j[g.j] + 1) : pos.slice(g.i, g.j + 1);
    ways.push({ i: p.i, r: p.r, g: p.g, h: p.h, ...(p.c ? { c: p.c } : {}), ...(p.k || (p.b && (p.b[g.i] === '3' || p.b[g.j] === '3')) ? { k: 1 } : {}), y: yen(p, g.i, g.j), n: p.n.slice(g.i, g.j + 1), x: pack(pos.slice(g.i, g.j + 1)), p: pack(line), wa, wb, ma: Math.round(g.a * 1.3), mb: Math.round(g.b * 1.3), ...(p.m?.[g.i] ? { m: p.m[g.i] } : {}) });
  }
  // あとから出て先に着き、歩く長さも変わらない便があるものは外す
  trips = trips.filter((x) => !trips.some((y) => y !== x && y.dep >= x.dep && y.arr <= x.arr && y.walk <= x.walk + 2 && (y.dep > x.dep || y.arr < x.arr || y.walk < x.walk || trips.indexOf(y) < trips.indexOf(x)))).sort((x, y) => x.dep - y.dep); trips = by === 'dep' ? trips.slice(0, most) : trips.slice(-most);
  const keep = [...new Set(trips.map((t) => t.w))]; const feeds = [...new Set(keep.map((w) => ways[w].i))];
  return { ways: keep.map((w) => ({ ...ways[w], i: feeds.indexOf(ways[w].i) })), trips: trips.map((t) => [keep.indexOf(t.w), t.l[0], t.l.map((m) => Math.round((m - t.l[0]) / MIN))]), feeds: feeds.map((i) => { const f = meta.feeds[i]; return { n: f.n, o: f.o, a: f.a }; }) };
}
/** その場所へ(その場所から)バス1本で行き来できる駅。便の多い順 */
export async function hubs(load, { at, side, t0, t1, kmh = 4.8, reach = 1000 }) {
  const meta = await load('feeds.json'); if (!meta) return []; const l = await near(load, at, reach, new Set(meta.cells)); const low = (x) => Math.min(...x.map((y) => y[1])); const ids = [...l.entries()].map(([k, x]) => [k, low(x)]).sort((x, y) => x[1] - y[1]).slice(0, MOST).map((x) => x[0]); const out = new Map();
  for (const [id, p] of await patterns(load, ids)) {
    if (!p.q) continue; const ks = l.get(id).filter(([k]) => (side === 'to' ? canLeave(p, k) : canRide(p, k))); if (!ks.length) continue; const [k, m] = ks.reduce((x, y) => (y[1] < x[1] ? y : x)); let n = 0; for (const _ of runs(p, k, t0, t1)) n++; if (!n) continue;
    for (const [i, name, lon, lat] of p.q) { if (side === 'to' ? i >= k || !canRide(p, i) : i <= k || !canLeave(p, i)) continue; const ride = Math.abs(p.o[0][k] - p.o[0][i]); const key = `${name}${lat.toFixed(1)}`; const h = out.get(key); if (h) { h.n += n; h.ride = Math.min(h.ride, ride); } else out.set(key, { name, lat, lon, n, ride, walk: walkMin(m, kmh) }); }
  }
  return [...out.values()].sort((x, y) => y.n - x.n || x.ride - y.ride).slice(0, 6);
}
