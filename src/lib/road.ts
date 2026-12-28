import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';
import { distanceKm } from './geo';
import type { LatLon } from './types';

/** 地図のデータ(OpenStreetMap)に入っている道から、端末の中で経路を求める */
export type Move = 'walk' | 'car';
export interface Tile { z: number; x: number; y: number }
export interface Path { line: [number, number][]; km: number; min: number; stairs: number; toll: boolean; /** 道から目的地まで離れている長さ(m) */ gap?: number; /** 曲がる所。出発からの長さ(km)と、右が正の角度 */ turns?: [number, number][] }

const EXT = 4096;
const R = 40_075_016.686;
const world = (p: LatLon, z: number) => {
  const n = 2 ** z * EXT; const s = Math.sin((p.lat * Math.PI) / 180);
  return { x: ((p.lon + 180) / 360) * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n };
};
const lonLat = (x: number, y: number, z: number): [number, number] => {
  const n = 2 ** z * EXT;
  return [(x / n) * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI];
};
export const tileKey = (t: Tile) => `${t.z}/${t.x}/${t.y}`;

/** 2点を結ぶ線から margin km 以内にかかるタイル */
export function corridor(a: LatLon, b: LatLon, z: number, margin: number): Tile[] {
  const p = world(a, z); const q = world(b, z); const unit = (R * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180)) / 2 ** z; // 1枚の幅(m)
  const m = (margin * 1000) / unit; const ax = p.x / EXT; const ay = p.y / EXT; const bx = q.x / EXT; const by = q.y / EXT; const out: Tile[] = [];
  const dx = bx - ax; const dy = by - ay; const l2 = dx * dx + dy * dy;
  for (let x = Math.floor(Math.min(ax, bx) - m); x <= Math.floor(Math.max(ax, bx) + m); x++) for (let y = Math.floor(Math.min(ay, by) - m); y <= Math.floor(Math.max(ay, by) + m); y++) {
    // 線分とタイルの近さは、タイルの中を細かく見なくても、線分上の最寄り点を寄せていけば分かる
    let t = 0.5; let d = Infinity;
    for (let k = 0; k < 8; k++) { const sx = ax + dx * t; const sy = ay + dy * t; const cx = Math.min(x + 1, Math.max(x, sx)); const cy = Math.min(y + 1, Math.max(y, sy)); d = Math.hypot(sx - cx, sy - cy); t = l2 ? Math.min(1, Math.max(0, ((cx - ax) * dx + (cy - ay) * dy) / l2)) : 0; }
    if (d <= m) out.push({ z, x, y });
  }
  return out;
}

type Props = Record<string, string | number | boolean | undefined>;
/** 速さ(km/h)。0 は通れない。back は逆向き */
function speeds(p: Props, mode: Move, kmh: number, free: boolean, open: number): { go: number; back: number; stairs: boolean } | null {
  const c = String(p.class); const sub = p.subclass;
  if (/construction|rail|transit|ferry|aerialway|raceway|busway/.test(c) || sub === 'platform' || sub === 'bus_guideway') return null;
  const shut = p.access === 'no' || p.access === 'private';
  if (mode === 'walk') {
    if (c === 'motorway' || p.expressway === 1 || (p.ramp === 1 && c === 'trunk') || p.foot === 'no' || (shut && !p.foot)) return null;
    // 階段は遅く、車の多い道は少しだけ避ける
    const v = sub === 'steps' ? kmh * 0.55 : c === 'trunk' ? kmh * 0.93 : c === 'track' ? kmh * 0.85 : kmh;
    return { go: v, back: v, stairs: sub === 'steps' };
  }
  if (c === 'path' || c === 'track' || shut || (free && p.toll === 1)) return null;
  // 信号や混雑を含めた平均。同じ国道でも、街なかと郊外では倍ほど違う
  const fast = c === 'motorway' || p.expressway === 1;
  const v = fast ? (p.ramp === 1 ? 35 : c === 'motorway' ? 78 : 55) : (({ trunk: 19, primary: 17, secondary: 16, tertiary: 14, minor: 8.5, service: 6 } as Record<string, number>)[c] ?? 0) * (1 + 1.65 * open);
  if (!v) return null;
  return { go: p.oneway === -1 ? 0 : v, back: p.oneway === 1 ? 0 : v, stairs: false };
}

interface Seg { a: number; b: number; go: number; back: number; stairs: boolean; toll: boolean; level: number; line: number; cuts: { t: number; n: number }[] | null }
interface Aim { ahead?: LatLon; behind?: LatLon; reach?: number }
class Heap {
  private k: number[] = []; private v: number[] = [];
  get size() { return this.k.length; }
  push(key: number, val: number) {
    let i = this.k.length; this.k.push(key); this.v.push(val);
    while (i) { const p = (i - 1) >> 1; if (this.k[p]! <= key) break; this.k[i] = this.k[p]!; this.v[i] = this.v[p]!; i = p; }
    this.k[i] = key; this.v[i] = val;
  }
  pop(): number {
    const top = this.v[0]!; const key = this.k.pop()!; const val = this.v.pop()!; const n = this.k.length;
    if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && this.k[c + 1]! < this.k[c]!) c++; if (this.k[c]! >= key) break; this.k[i] = this.k[c]!; this.v[i] = this.v[c]!; i = c; } this.k[i] = key; this.v[i] = val; }
    return top;
  }
}

export class Roads {
  private xs: number[] = []; private ys: number[] = []; private segs: Seg[] = [];
  private ids = new Map<number, number>(); private uses: number[] = []; private lines = 0;
  private x0 = NaN; private y0 = NaN; private grid = new Map<number, number[]>(); private out: { to: number; s: Seg; v: number }[][] = [];
  constructor(readonly z: number, readonly mode: Move, readonly kmh: number, readonly free = false) {}

  private node(x: number, y: number): number {
    const k = (Math.round(x) - this.x0) * 2 ** 24 + (Math.round(y) - this.y0); let n = this.ids.get(k);
    if (n === undefined) { n = this.xs.length; this.ids.set(k, n); this.xs.push(Math.round(x)); this.ys.push(Math.round(y)); this.uses.push(0); }
    return n;
  }

  add(t: Tile, data: ArrayBuffer | Uint8Array) {
    const layer = new VectorTile(new Pbf(data)).layers.transportation; if (!layer) return;
    if (Number.isNaN(this.x0)) { this.x0 = (t.x - 512) * EXT; this.y0 = (t.y - 512) * EXT; }
    const k = EXT / layer.extent; const open = this.mode === 'car' ? this.openness(layer, t) : 0;
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i); if (f.type !== 2) continue;
      const p = f.properties as Props; const s = speeds(p, this.mode, this.kmh, this.free, open); if (!s) continue;
      const level = (Number(p.layer) || 0) * 4 + (p.brunnel === 'bridge' ? 1 : p.brunnel === 'tunnel' ? 2 : 0);
      for (const ring of f.loadGeometry()) {
        let prev = -1; const line = this.lines++;
        for (let j = 1; j < ring.length; j++) {
          // 隣のタイルと重なる縁を切り落とす。切り口が隣とそろい、二重の道にもならない
          const c = clip(ring[j - 1]!.x * k, ring[j - 1]!.y * k, ring[j]!.x * k, ring[j]!.y * k); if (!c) { prev = -1; continue; }
          const a = this.node(t.x * EXT + c[0], t.y * EXT + c[1]); const b = this.node(t.x * EXT + c[2], t.y * EXT + c[3]);
          if (a === b) continue;
          if (prev !== a) this.uses[a]!++; this.uses[b]!++; if (prev === a) this.uses[a]!++;
          prev = b; this.segs.push({ a, b, go: s.go, back: s.back, stairs: s.stairs, toll: p.toll === 1, level, line, cuts: null });
        }
      }
    }
  }

  /** 街なかは 0、郊外は 1。幹線道路の混み具合(1平方kmあたりの長さ)で決める */
  private openness(layer: VectorTile['layers'][string], t: Tile): number {
    const m = this.unit((t.y + 0.5) * EXT) * (EXT / layer.extent); let len = 0;
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i); if (f.type !== 2 || !/^(trunk|primary|secondary|tertiary)$/.test(String(f.properties.class))) continue;
      for (const g of f.loadGeometry()) for (let j = 1; j < g.length; j++) len += Math.hypot(g[j]!.x - g[j - 1]!.x, g[j]!.y - g[j - 1]!.y) * m;
    }
    const side = (m * layer.extent) / 1000; this.density = len / 1000 / (side * side);
    return Math.min(1, Math.max(0, (7 - this.density) / 5));
  }
  density = 0;

  private cells(s: Seg, pad: number, f: (k: number) => void) {
    const C = 128; const X = (v: number) => Math.floor((v - this.x0) / C); const Y = (v: number) => Math.floor((v - this.y0) / C);
    const ax = this.xs[s.a]!; const ay = this.ys[s.a]!; const bx = this.xs[s.b]!; const by = this.ys[s.b]!;
    for (let x = X(Math.min(ax, bx) - pad); x <= X(Math.max(ax, bx) + pad); x++) for (let y = Y(Math.min(ay, by) - pad); y <= Y(Math.max(ay, by) + pad); y++) f(x * 2 ** 20 + y);
  }
  private near(x: number, y: number, r: number): number[] {
    const C = 128; const got = new Set<number>();
    for (let i = Math.floor((x - r - this.x0) / C); i <= Math.floor((x + r - this.x0) / C); i++) for (let j = Math.floor((y - r - this.y0) / C); j <= Math.floor((y + r - this.y0) / C); j++) for (const s of this.grid.get(i * 2 ** 20 + j) ?? []) got.add(s);
    return [...got];
  }
  private foot(s: Seg, x: number, y: number) {
    const ax = this.xs[s.a]!; const ay = this.ys[s.a]!; const dx = this.xs[s.b]! - ax; const dy = this.ys[s.b]! - ay;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))); const px = ax + dx * t; const py = ay + dy * t;
    return { t, x: px, y: py, d: Math.hypot(px - x, py - y) };
  }

  /** 道どうしをつなぐ。縮尺に合わせて点が間引かれているので、交差点の点が片方の道にしか残っていないことがある */
  link() {
    this.segs.forEach((s, i) => this.cells(s, 0, (k) => { const g = this.grid.get(k); if (g) g.push(i); else this.grid.set(k, [i]); }));
    const cut = (s: Seg, t: number, n: number) => { if (n !== s.a && n !== s.b && !s.cuts?.some((c) => c.n === n)) (s.cuts ??= []).push({ t, n }); };
    for (const g of this.grid.values()) for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
      const s = this.segs[g[i]!]!; const o = this.segs[g[j]!]!;
      if (s.level !== o.level || s.a === o.a || s.a === o.b || s.b === o.a || s.b === o.b) continue;
      const ax = this.xs[s.a]!; const ay = this.ys[s.a]!; const bx = this.xs[s.b]! - ax; const by = this.ys[s.b]! - ay; const cx = this.xs[o.a]!; const cy = this.ys[o.a]!; const dx = this.xs[o.b]! - cx; const dy = this.ys[o.b]! - cy;
      const det = bx * dy - by * dx; if (!det) continue;
      const t = ((cx - ax) * dy - (cy - ay) * dx) / det; const u = ((cx - ax) * by - (cy - ay) * bx) / det;
      if (t > 0 && t < 1 && u > 0 && u < 1) { const n = this.node(ax + bx * t, ay + by * t); cut(s, t, n); cut(o, u, n); }
    }
    const tol = this.z >= 14 ? 5 : 2.5; const ends = this.uses.length;
    for (const s of [...this.segs]) for (const n of [s.a, s.b]) {
      if (n >= ends || this.uses[n] !== 1) continue; // 行き止まりだけを調べる
      let best: { s: Seg; t: number; d: number } | null = null; const x = this.xs[n]!; const y = this.ys[n]!;
      for (const i of this.near(x, y, tol)) { const o = this.segs[i]!; if (o === s || o.a === n || o.b === n || (o.line === s.line)) continue; const f = this.foot(o, x, y); if (f.d <= tol && (!best || f.d < best.d)) best = { s: o, t: f.t, d: f.d }; }
      if (best) cut(best.s, Math.min(0.999999, Math.max(0.000001, best.t)), n);
    }
    this.out = this.xs.map(() => []); this.arms = new Uint8Array(this.xs.length);
    for (const s of this.segs) {
      const chain = [s.a, ...(s.cuts ?? []).sort((p, q) => p.t - q.t).map((c) => c.n), s.b];
      for (let i = 1; i < chain.length; i++) { const a = chain[i - 1]!; const b = chain[i]!; this.arms[a]!++; this.arms[b]!++; if (s.go) this.out[a]!.push({ to: b, s, v: s.go }); if (s.back) this.out[b]!.push({ to: a, s, v: s.back }); }
    }
  }

  private arms = new Uint8Array(0); // その点から出る道の数
  /** 分かれ道で向きが変わる所だけを拾う。1本道のカーブは数えない */
  private bends(nodes: number[], m: number): [number, number][] {
    const at = [0]; for (let i = 1; i < nodes.length; i++) at.push(at[i - 1]! + Math.hypot(this.xs[nodes[i]!]! - this.xs[nodes[i - 1]!]!, this.ys[nodes[i]!]! - this.ys[nodes[i - 1]!]!) * m);
    const spot = (d: number) => { let i = 1; while (i < at.length - 1 && at[i]! < d) i++; const f = Math.min(1, Math.max(0, (d - at[i - 1]!) / (at[i]! - at[i - 1]! || 1))); const a = nodes[i - 1]!; const b = nodes[i]!; return [this.xs[a]! + (this.xs[b]! - this.xs[a]!) * f, this.ys[a]! + (this.ys[b]! - this.ys[a]!) * f] as const; };
    const out: [number, number][] = []; const reach = this.z >= 14 ? 18 : 60;
    for (let i = 1; i < nodes.length - 1; i++) {
      if (this.arms[nodes[i]!]! < 3) continue; const x = this.xs[nodes[i]!]!; const y = this.ys[nodes[i]!]!; const p = spot(Math.max(0, at[i]! - reach)); const q = spot(Math.min(at.at(-1)!, at[i]! + reach));
      let a = ((Math.atan2(q[1] - y, q[0] - x) - Math.atan2(y - p[1], x - p[0])) * 180) / Math.PI; a = ((a + 540) % 360) - 180; if (Math.abs(a) < 40) continue;
      const o = out.at(-1); if (o && at[i]! - o[0] * 1000 < reach * 1.7 && o[1] * a > 0) { if (Math.abs(a) > Math.abs(o[1])) { o[0] = at[i]! / 1000; o[1] = Math.round(a); } } else out.push([at[i]! / 1000, Math.round(a)]);
    }
    return out;
  }
  /** 座標1単位の長さ(m) */
  private unit(y: number) { const [, lat] = lonLat(0, y, this.z); return (R * Math.cos((lat * Math.PI) / 180)) / (2 ** this.z * EXT); }

  /** 出発地と目的地のそばの道。孤立した通路に当たっても困らないよう、近い順にいくつか返す */
  private doors(p: LatLon, towards: LatLon | null, max: number, loose: boolean) {
    const w = world(p, this.z); const m = this.unit(w.y); const h = towards ? world(towards, this.z) : null; const found = new Map<number, { n: number; d: number }>();
    for (const r of [60, 200, 600, max]) {
      if (r > max) break;
      for (const i of this.near(w.x, w.y, r / m)) {
        const s = this.segs[i]!; const f = this.foot(s, w.x, w.y); let d = f.d * m; if (d > r) continue;
        const dx = this.xs[s.b]! - this.xs[s.a]!; const dy = this.ys[s.b]! - this.ys[s.a]!;
        // 上下線が分かれた道では、進む向きに合う側を選ぶ
        if (h) { const along = dx * (h.x - w.x) + dy * (h.y - w.y); if ((along > 0 && !s.go) || (along < 0 && !s.back)) d += 60; }
        const chain = [s.a, ...(s.cuts ?? []).map((c) => c.n), s.b];
        for (const n of chain) { const e = d + Math.hypot(this.xs[n]! - f.x, this.ys[n]! - f.y) * m; const o = found.get(n); if (!o || e < o.d) found.set(n, { n, d: e }); }
      }
      if (found.size >= 60) break;
    }
    const all = [...found.values()].sort((a, b) => a.d - b.d); const near = (all[0]?.d ?? 0) * 1.4 + 40;
    return loose ? all.slice(0, 200) : all.filter((x) => x.d <= near).slice(0, 60);
  }

  /** まず最寄りの道どうしを結ぶ。離れた道まで許すと、谷や川を直線で近道してしまうので、つながらないときだけ広げる */
  find(from: LatLon, to: LatLon, o: Aim = {}): Path | null { return this.search(from, to, o, false) ?? this.search(from, to, o, true); }

  private search(from: LatLon, to: LatLon, o: Aim, loose: boolean): Path | null {
    const s = this.doors(from, o.ahead ?? null, o.reach ?? 1500, loose); const e = this.doors(to, o.behind ? { lat: 2 * to.lat - o.behind.lat, lon: 2 * to.lon - o.behind.lon } : null, o.reach ?? 1500, loose); if (!s.length || !e.length) return null;
    const off = this.kmh / 3.6; const m = this.unit(world(from, this.z).y); const goal = world(to, this.z); const top = (this.mode === 'car' ? 78 : this.kmh) / 3.6;
    const N = this.xs.length; const cost = new Float64Array(N).fill(Infinity); const prev = new Int32Array(N).fill(-1); const via: (Seg | undefined)[] = new Array(N); const done = new Uint8Array(N); const heap = new Heap();
    const guess = (n: number) => (Math.hypot(this.xs[n]! - goal.x, this.ys[n]! - goal.y) * m * 0.995) / top;
    // 道から外れた所の移動は、少し遠回りでも道を選ぶように重くする
    const lead = (d: number) => (d * (this.mode === 'car' ? 2.5 : 1.8)) / off;
    const tail = new Map(e.map((x) => [x.n, lead(x.d)])); let end = -1; let low = Infinity;
    for (const x of s) { const c = lead(x.d); if (c < cost[x.n]!) { cost[x.n] = c; heap.push(c + guess(x.n), x.n); } }
    while (heap.size) {
      const n = heap.pop(); if (done[n]) continue; done[n] = 1; const c = cost[n]!;
      if (c + guess(n) >= low) break;
      const x = tail.get(n); if (x !== undefined && c + x < low) { low = c + x; end = n; }
      for (const g of this.out[n]!) { if (done[g.to]) continue; const d = Math.hypot(this.xs[g.to]! - this.xs[n]!, this.ys[g.to]! - this.ys[n]!) * m; const k = c + d / (g.v / 3.6); if (k < cost[g.to]!) { cost[g.to] = k; prev[g.to] = n; via[g.to] = g.s; heap.push(k + guess(g.to), g.to); } }
    }
    if (end < 0) return null;
    const nodes: number[] = []; let len = 0; let sec = 0; let stairs = 0; let toll = false;
    for (let n = end; n >= 0; n = prev[n]!) { nodes.push(n); const p = prev[n]!; if (p >= 0) { const d = Math.hypot(this.xs[p]! - this.xs[n]!, this.ys[p]! - this.ys[n]!) * m; const g = via[n]!; len += d; if (g.stairs) stairs += d; toll ||= g.toll; sec += cost[n]! - cost[p]!; } }
    nodes.reverse();
    return { line: nodes.map((n) => lonLat(this.xs[n]!, this.ys[n]!, this.z)), km: len / 1000, min: sec / 60, stairs: Math.round(stairs), toll, turns: this.bends(nodes, m) };
  }
}

/** タイルの範囲 0〜4096 に切り詰める */
function clip(ax: number, ay: number, bx: number, by: number): [number, number, number, number] | null {
  let t0 = 0; let t1 = 1; const dx = bx - ax; const dy = by - ay;
  for (const [p, q] of [[-dx, ax], [dx, EXT - ax], [-dy, ay], [dy, EXT - ay]] as const) { if (p === 0) { if (q < 0) return null; } else { const r = q / p; if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; } } }
  return t1 <= t0 ? null : [ax + dx * t0, ay + dy * t0, ax + dx * t1, ay + dy * t1];
}

const PARK = 3; // 車に乗って出るまでと、着いて停めるまで(分)
const LIMIT: Record<Move, number> = { walk: 15, car: 90 };
export type Reason = 'far' | 'none' | 'net';
export class NoRoute extends Error { constructor(readonly reason: Reason) { super(reason); } }

/** 必要なタイルを読み、経路を求める。車で遠いときは、途中は引いた縮尺の道で、両端は細かい道で計算してつなぐ */
export async function route(from: LatLon, to: LatLon, mode: Move, kmh: number, free: boolean, get: (t: Tile[]) => Promise<(ArrayBuffer | Uint8Array | null)[]>): Promise<Path> {
  const km = distanceKm(from, to); if (km > LIMIT[mode]) throw new NoRoute('far');
  const roads = async (z: number, tiles: Tile[]) => { const g = new Roads(z, mode, kmh, free); (await get(tiles)).forEach((d, i) => { if (d) g.add(tiles[i]!, d); }); g.link(); return g; };
  const wrap = (p: Path): Path => ({ ...p, turns: p.turns?.map(([d, a]) => [Number(d.toFixed(3)), a]), line: slim(p.line), gap: Math.round(distanceKm(ll(p.line.at(-1)!), to) * 1000), min: p.min + (mode === 'car' ? PARK : 0) });
  const far = mode === 'car' && km > 9; const z = far ? 12 : 14;
  // まっすぐ行けない地形もあるので、見つからないか遠回りすぎるときは、見る範囲を広げてもう一度探す
  let main: Path | null = null;
  for (const wide of [1, 2.6]) {
    const next = (await roads(z, corridor(from, to, z, (far ? Math.min(9, 3 + km * 0.08) : 0.5 + km * 0.12) * wide))).find(from, to);
    if (next && (!main || next.min < main.min)) main = next;
    if (main && main.km < km * 2 + 0.6) break;
  }
  if (!main) throw new NoRoute('none');
  if (!far) return wrap(main);
  const ends = async (at: LatLon, line: [number, number][], start: boolean): Promise<{ path: Path; cut: number } | null> => {
    const pts = start ? line : [...line].reverse(); let len = 0; let i = 1;
    for (; i < pts.length - 1 && len < 1.2; i++) len += distanceKm(ll(pts[i - 1]!), ll(pts[i]!));
    const p = ll(pts[i - 1]!); const q = ll(pts[Math.min(pts.length - 1, i)]!); const g = await roads(14, corridor(at, p, 14, 0.5));
    const path = start ? g.find(at, p, { behind: { lat: 2 * p.lat - q.lat, lon: 2 * p.lon - q.lon }, reach: 600 }) : g.find(p, at, { ahead: { lat: 2 * p.lat - q.lat, lon: 2 * p.lon - q.lon }, reach: 600 });
    return path && path.km < distanceKm(at, p) * 3 + 1 ? { path, cut: i - 1 } : null;
  };
  const [head, tail] = [await ends(from, main.line, true), await ends(to, main.line, false)];
  const mid = main.line.slice(head?.cut ?? 0, tail ? main.line.length - tail.cut : undefined); const keep = lengthOf(mid) / Math.max(0.001, lengthOf(main.line));
  const skip = lengthOf(main.line.slice(0, (head?.cut ?? 0) + 1)); const mk = lengthOf(mid); const hk = head?.path.km ?? 0;
  const turns: [number, number][] = [...(head?.path.turns ?? []), ...(main.turns ?? []).filter((t) => t[0] > skip && t[0] < skip + mk).map(([d, g]): [number, number] => [d - skip + hk, g]), ...(tail?.path.turns ?? []).map(([d, g]): [number, number] => [d + hk + mk, g])];
  return wrap({ turns, line: [...(head?.path.line ?? []), ...mid, ...(tail?.path.line ?? [])], km: main.km * keep + (head?.path.km ?? 0) + (tail?.path.km ?? 0), min: main.min * keep + (head?.path.min ?? 0) + (tail?.path.min ?? 0), stairs: 0, toll: main.toll });
}
const ll = (p: [number, number]): LatLon => ({ lat: p[1], lon: p[0] });
const lengthOf = (l: [number, number][]) => l.reduce((n, p, i) => (i ? n + distanceKm(ll(l[i - 1]!), ll(p)) : 0), 0);
/** ほぼまっすぐな途中の点を省き、小数5桁(約1m)に丸める */
export function slim(l: [number, number][]): [number, number][] {
  const keep = new Uint8Array(l.length); keep[0] = keep[l.length - 1] = 1; const todo: [number, number][] = [[0, l.length - 1]]; const c = Math.cos(((l[0]?.[1] ?? 0) * Math.PI) / 180);
  while (todo.length) {
    const [a, b] = todo.pop()!; let far = 0; let at = -1; const [ax, ay] = l[a]!; const dx = (l[b]![0] - ax) * c; const dy = l[b]![1] - ay; const n = Math.hypot(dx, dy);
    for (let i = a + 1; i < b; i++) { const x = (l[i]![0] - ax) * c; const y = l[i]![1] - ay; const d = n ? Math.abs(x * dy - y * dx) / n : Math.hypot(x, y); if (d > far) { far = d; at = i; } }
    if (far > 0.00002 && at > 0) { keep[at] = 1; todo.push([a, at], [at, b]); }
  }
  return l.filter((_, i) => keep[i]).map(([x, y]) => [Number(x.toFixed(5)), Number(y.toFixed(5))]);
}
