import { isKnown } from './filter';
import { distanceKm } from './geo';
import { spotStop, type Mark, type Signal, type SignalKind } from './store';
import { normalize } from './text';
import { relink, roughMinutes, schedule, uid, walkMinutes, type Day, type Stop } from './trip';
import type { Genre, GroupId, LatLon, Spot } from './types';

/* ---------- 好み ---------- */
const WEIGHT: Record<SignalKind, number> = { view: 0.4, site: 1.2, want: 3, been: 2, unwant: -2, hide: -4 };
const HALF_LIFE = 120 * 86_400_000;
export interface Taste { genre: Record<string, number>; group: Record<string, number>; score: (genre: string, group: string) => number }

/** 見た・保存した記録から、ジャンルごとの好みを -1〜1 で出す。古い記録ほど弱く、同じ場所の見直しは3回までしか数えない */
export function learnTaste(signals: readonly Signal[], genreOf: ReadonlyMap<string, Genre>, now = Date.now()): Taste {
  const g: Record<string, number> = {}; const big: Record<string, number> = {}; const seen = new Map<string, number>();
  for (let i = signals.length - 1; i >= 0; i--) {
    const s = signals[i]!; const key = `${s.k}${s.id}`; const n = (seen.get(key) ?? 0) + 1; seen.set(key, n);
    if (n > (s.k === 'view' ? 3 : 1)) continue;
    const group = genreOf.get(s.g)?.group; if (!group) continue;
    const w = WEIGHT[s.k] * 0.5 ** (Math.max(0, now - s.t) / HALF_LIFE);
    g[s.g] = (g[s.g] ?? 0) + w; big[group] = (big[group] ?? 0) + w;
  }
  const genre = Object.fromEntries(Object.entries(g).map(([k, v]) => [k, Math.tanh(v / 5)]));
  const group = Object.fromEntries(Object.entries(big).map(([k, v]) => [k, Math.tanh(v / 9)]));
  return { genre, group, score: (a, b) => 0.6 * (genre[a] ?? 0) + 0.4 * (group[b] ?? 0) };
}

/* ---------- 提案 ---------- */
export type Depth = 'known' | 'mix' | 'deep';
export type Ride = 'walk' | 'transit' | 'car';
export interface Ask { origin: LatLon; originName: string; start: number; minutes: number; mode: Ride; groups: GroupId[]; depth: Depth; back: boolean; lunch: boolean }
export interface Known { spots: readonly Spot[]; genreOf: ReadonlyMap<string, Genre>; marks: Record<string, Mark>; taste: Taste; kmh: number; /** その日に開かれている、まだ見ていない催し */ showing?: ReadonlyMap<string, string> }
export type Style = 'best' | 'near' | 'deep' | 'far';
export interface Proposal { style: Style; ask: Ask; picks: Spot[]; reasons: Record<string, string> }

const legMin = (mode: Ride, km: number, kmh: number) => (mode === 'walk' || (mode === 'transit' ? km <= 1.5 : km <= 0.4) ? walkMinutes(km, kmh) : roughMinutes(mode, km, kmh));
/** 決めた分数で行ける、直線距離の上限 */
export function reachKm(mode: Ride, min: number, kmh: number): number {
  let lo = 0; let hi = 300; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (legMin(mode, m, kmh) <= min) lo = m; else hi = m; } return lo;
}
export const lunchFits = (start: number, minutes: number) => start <= 12 * 60 + 15 && start + minutes >= 13 * 60 + 30 && minutes >= 240;

// 名前だけでは見どころかどうか判断しにくい種類は、知られていないときの点を下げる
const PLAIN: Record<string, number> = { monument: -0.9, sekibutsu: -0.3, dam: -1, oldbridge: -2, view: -0.2, coast: -0.1, onsen: -0.3, inari: -0.4, shrine: -0.2, temple: -0.1, kofun: 0.3, house: 0.5, castle: 0.4, waterfall: 0.5, gorge: 0.6, garden: 0.5, tree: -0.3, cave: 0.4, history: 0.3, industry: 0.3, town: 0.4 };
/** 名前から見て、わざわざ訪ねる先としては勧めにくいもの */
const WEAK = /保存樹|保護樹|第?\d+号|誇りの木|町の木|市の木|区の木|^(?:.{0,2}(?:しだれ|枝垂)れ?桜|桜並木|大銀杏|御神木|見晴らし台)$|水飲み場|街道 |モニュメント|案内|[。、!！?？]|[A-Za-z]{3,}$/;
const old = (n: string) => normalize(n).replace(/[條稻國澤嚴寳寶龍瀧廣]/g, (c) => '条稲国沢厳宝宝竜滝広'['條稻國澤嚴寳寶龍瀧廣'.indexOf(c)]!);
/** 厳選スポットの名前を含む別登録(写しや構成要素)。本体があるので勧めない */
const famous = new WeakMap<readonly Spot[], RegExp>(); const copies = new WeakMap<Spot, boolean>();
function isCopy(s: Spot, spots: readonly Spot[]): boolean {
  if (s.pop) return false;
  let c = copies.get(s); if (c !== undefined) return c;
  let rx = famous.get(spots);
  if (!rx) { rx = new RegExp([...new Set(spots.filter((x) => x.pop >= 2).map((x) => old(x.name)).filter((n) => n.length >= 3))].join('|') || '$^'); famous.set(spots, rx); }
  c = rx.test(old(s.name)); copies.set(s, c); return c;
}
function worth(s: Spot, depth: Depth, k: Known): number {
  const like = k.taste.score(s.genre, s.group); const m = k.marks[s.id]; const plain = PLAIN[s.genre] ?? 0;
  const sure = s.pop ? 0.7 : (s.conf === 2 ? 0.5 : -0.5) + (s.web ? 0.5 : 0) - (WEAK.test(s.name) ? 2 : 0) - (s.local ? 2.5 : 0);
  const fame = depth === 'known' ? s.pop * 2 + s.fame * 0.3 + (isKnown(s) ? 0 : -1.2)
    : depth === 'mix' ? s.pop * 1.35 + s.fame * 0.22 + (s.pop ? 0 : 0.2)
    : isKnown(s) ? s.pop * 0.3 - (s.pop > 1 ? 1.5 : 0) : 1.6 + Math.min(s.fame, 2) * 0.35;
  return fame + sure + (s.pop ? 0 : plain) + like * (s.pop ? 3 : 4.2) + (m?.want ? 4 : 0) + (k.showing?.has(s.id) ? 2.2 : 0);
}
const akin = (a: Spot, b: Spot) => { const x = normalize(a.name); const y = normalize(b.name); return (x.includes(y) || y.includes(x)) && distanceKm(a, b) < 1.5; };

interface Tour { ask: Ask; k: Known; limit: number }
const hop = (t: Tour, a: LatLon, b: LatLon) => legMin(t.ask.mode, distanceKm(a, b), t.k.kmh);
function tourMin(t: Tour, r: readonly Spot[]): number {
  let n = 0; let p: LatLon = t.ask.origin; for (const s of r) { n += hop(t, p, s) + s.stay; p = s; }
  return n + (t.ask.back && r.length ? hop(t, p, t.ask.origin) : 0);
}
/** 順番を入れ替え、これ以上短くならないところまで縮める */
function shorten(t: Tour, r: Spot[]): Spot[] {
  let best = r; let cost = tourMin(t, r);
  for (let again = true; again;) {
    again = false;
    for (const next of neighbours(best)) { const c = tourMin(t, next); if (c < cost) { best = next; cost = c; again = true; break; } }
  }
  return best;
}
/** 区間の反転と、1つを別の位置へ移す並べ替え */
function* neighbours<T>(r: readonly T[]): Generator<T[]> {
  for (let i = 0; i < r.length - 1; i++) for (let j = i + 1; j < r.length; j++) yield [...r.slice(0, i), ...r.slice(i, j + 1).reverse(), ...r.slice(j + 1)];
  for (let i = 0; i < r.length; i++) for (let j = 0; j < r.length; j++) if (i !== j) { const x = [...r]; const [m] = x.splice(i, 1); x.splice(j, 0, m!); yield x; }
}

/** 使える時間に収まるように、価値が高く寄りやすい場所から順に入れていく */
function fill(t: Tour, seed: Spot[], pool: readonly { s: Spot; v: number }[], max: number): Spot[] {
  let r = [...seed];
  while (r.length < max) {
    const base = tourMin(t, r); let best: { r: Spot[]; q: number } | null = null;
    for (const { s, v } of pool) {
      if (r.some((x) => x.id === s.id || akin(x, s))) continue;
      const same = r.filter((x) => x.genre === s.genre).length; const kin = r.filter((x) => x.group === s.group).length;
      const w = v * 0.78 ** same * (t.ask.groups.length === 1 ? 1 : 0.92 ** kin); if (w <= 0.7) continue;
      let add = Infinity; let at = 0;
      for (let i = 0; i <= r.length; i++) {
        const a = i ? r[i - 1]! : t.ask.origin; const b = r[i] ?? (t.ask.back && r.length ? t.ask.origin : null);
        const c = r.length ? hop(t, a, s) + (b ? hop(t, s, b) - hop(t, a, b) : 0) : hop(t, a, s) * (t.ask.back ? 2 : 1);
        if (c < add) { add = c; at = i; }
      }
      if (base + add + s.stay > t.limit) continue;
      const q = w ** 1.6 / (add + s.stay * 0.45 + 14);
      if (!best || q > best.q) best = { r: [...r.slice(0, at), s, ...r.slice(at)], q };
    }
    if (!best) break;
    r = shorten(t, best.r);
  }
  return r;
}

function reason(s: Spot, k: Known): string {
  const label = k.genreOf.get(s.genre)?.label ?? '見どころ';
  const show = k.showing?.get(s.id); if (show) return `${k.marks[s.id]?.been?.length ? '前に行った場所で、いまは' : ''}${show}`;
  if (k.marks[s.id]?.want) return '「行きたい」に入れた場所';
  if (k.taste.score(s.genre, s.group) >= 0.3) return isKnown(s) ? `${label}をよく見ているので` : `${label}が好みで、あまり知られていない場所`;
  if (s.pop >= 3) return 'よく知られた見どころ';
  if (s.pop || isKnown(s)) return '地元でよく名前の挙がる場所';
  return `あまり知られていない${label}`;
}

const STYLE: Record<Style, { share: number; depth?: Depth; max: number }> = {
  best: { share: 0.15, max: 10 }, near: { share: 0.06, max: 7 }, deep: { share: 0.12, depth: 'deep', max: 9 }, far: { share: 0.21, max: 8 },
};
function build(style: Style, ask: Ask, k: Known, avoid: ReadonlySet<string>, banned: ReadonlySet<string>, seed: Spot[] = []): Proposal {
  const o = STYLE[style]; const depth = o.depth ?? ask.depth; const limit = ask.minutes - (ask.lunch && lunchFits(ask.start, ask.minutes) ? 60 : 0);
  const km = Math.max({ walk: 1, transit: 2, car: 4 }[ask.mode] * (style === 'near' ? 1 : 1.6), reachKm(ask.mode, ask.minutes * o.share * (ask.mode === 'walk' ? 1.6 : 1), k.kmh)); const groups = new Set(ask.groups);
  const dLat = km / 110; const dLon = dLat / Math.cos((ask.origin.lat * Math.PI) / 180);
  const pool: { s: Spot; v: number; r: number }[] = [];
  for (const s of k.spots) {
    if (Math.abs(s.lat - ask.origin.lat) > dLat || Math.abs(s.lon - ask.origin.lon) > dLon || !s.conf) continue;
    if (groups.size && !groups.has(s.group)) continue;
    const m = k.marks[s.id]; if ((m?.been?.length && !k.showing?.has(s.id)) || m?.hide || banned.has(s.id) || isCopy(s, k.spots)) continue;
    const d = distanceKm(ask.origin, s); if (d > km) continue;
    let v = worth(s, depth, k); if (avoid.has(s.id) && v > 0) v *= 0.3;
    if (style === 'far') v *= 0.45 + 0.75 * (d / km);
    pool.push({ s, v, r: v - (d / km) * 0.8 });
  }
  pool.sort((a, b) => b.r - a.r);
  const max = Math.min(o.max, Math.max(1, Math.floor(ask.minutes / (style === 'near' ? 60 : 45))));
  const picks = fill({ ask, k, limit }, seed, pool.slice(0, 160), max);
  return { style, ask, picks, reasons: Object.fromEntries(picks.map((s) => [s.id, reason(s, k)])) };
}

/** 性格の違う案を最大3つ出す。前に見せた場所(shown)は出にくくする */
export function propose(ask: Ask, k: Known, shown: ReadonlySet<string> = new Set()): Proposal[] {
  const styles: Style[] = ask.depth === 'deep' ? ['best', 'near', 'far'] : ['best', 'near', 'deep'];
  const avoid = new Set(shown); const out: Proposal[] = [];
  for (const st of styles) {
    const p = build(st, ask, k, avoid, new Set()); if (!p.picks.length) continue;
    const ids = new Set(out.flatMap((x) => x.picks.map((s) => s.id)));
    if (p.picks.every((s) => ids.has(s.id))) continue;
    out.push(p); for (const s of p.picks) if (!k.marks[s.id]?.want) avoid.add(s.id);
  }
  return out;
}
/** 1か所だけ別の場所に替える。空いた時間に入る場所がなければ、外すだけになる */
export function replacePick(p: Proposal, id: string, k: Known, banned: ReadonlySet<string>): Proposal {
  const rest = p.picks.filter((s) => s.id !== id); const n = build(p.style, p.ask, k, new Set(), new Set([...banned, id]), rest);
  const picks = n.picks.length > rest.length + 1 ? (() => { const add = n.picks.filter((s) => !rest.includes(s)); const keep = new Set([...rest, add[0]!]); return n.picks.filter((s) => keep.has(s)); })() : n.picks;
  return { ...n, picks };
}

/** 案を旅程の1日の形にする */
export function toDay(p: Proposal, kmh: number): Day {
  const leg = { mode: p.ask.mode === 'transit' ? 'auto' : p.ask.mode } as const; const home = (stay = 0): Stop => ({ id: uid(), name: p.ask.originName, lat: p.ask.origin.lat, lon: p.ask.origin.lon, stay, leg: { ...leg } });
  const near = (a: LatLon, b: LatLon) => p.ask.mode === 'car' && distanceKm(a, b) <= 0.4;
  let stops: Stop[] = [home(), ...p.picks.map((s, i) => ({ ...spotStop(s), leg: near(i ? p.picks[i - 1]! : p.ask.origin, s) ? { mode: 'walk' as const } : { ...leg } }))];
  if (p.ask.back) stops.push(home());
  const day: Day = { id: uid(), start: p.ask.start, stops };
  if (p.ask.lunch && lunchFits(p.ask.start, p.ask.minutes)) {
    const slots = schedule(day, kmh).slots.slice(0, p.picks.length + 1);
    const i = slots.reduce((b, s, j) => (j && Math.abs(s.leave - 720) < Math.abs(slots[b]!.leave - 720) ? j : b), Math.min(1, slots.length - 1));
    const by = stops[i]!; stops = [...stops.slice(0, i + 1), { id: uid(), name: '昼食(店は未定)', lat: by.lat, lon: by.lon, stay: 60, leg: { mode: 'walk', min: 0 } }, ...stops.slice(i + 1)];
  }
  return { ...day, stops };
}

/* ---------- 今ある1日の順番を整える ---------- */
export interface Better { stops: Stop[]; saved: number; late: boolean }
/** 最初の場所と、最後の駅や宿は動かさない。決めた開始時刻に遅れない並びを優先する。よくならなければ null */
export function bestOrder(day: Day, kmh: number): Better | null {
  const blocks: Stop[][] = []; // 位置のない予定は、直前の場所にくっつけて動かす
  for (const s of day.stops) { if (blocks.length && (s.lat === undefined || s.lon === undefined)) blocks.at(-1)!.push(s); else blocks.push([s]); }
  const tail = blocks.length > 2 && !blocks.at(-1)![0]!.spot ? blocks.slice(-1) : []; const head = blocks.slice(0, 1); const mid = blocks.slice(1, blocks.length - tail.length);
  if (mid.length < 2) return null;
  const make = (m: Stop[][]) => relink(day.stops, [...head, ...m, ...tail].flat());
  // 位置のない予定は直前の場所にいるものとして数える。そうしないと、その先の移動が0分になり得な並びに見えてしまう
  const placed = (st: Stop[]) => { let at: Stop | undefined; return st.map((s) => { if (s.lat !== undefined && s.lon !== undefined) { at = s; return s; } return at ? { ...s, lat: at.lat, lon: at.lon } : s; }); };
  const cost = (st: Stop[]) => { const p = schedule({ ...day, stops: placed(st) }, kmh); return p.end + p.slots.reduce((n, s) => n + s.late * 20 + (s.move?.spare && s.move.spare < 0 ? -s.move.spare * 20 : 0), 0); };
  const now = cost(day.stops); let best = day.stops; let low = now;
  const test = (m: Stop[][]) => { const st = make(m); const c = cost(st); if (c < low) { best = st; low = c; return true; } return false; };
  if (mid.length <= 7) { const go = (left: Stop[][], done: Stop[][]) => { if (!left.length) { test(done); return; } left.forEach((b, i) => go([...left.slice(0, i), ...left.slice(i + 1)], [...done, b])); }; go(mid, []); }
  else { let cur = mid; for (let again = true; again;) { again = false; for (const n of neighbours(cur)) if (test(n)) { cur = n; again = true; break; } } }
  if (low >= now) return null;
  const a = schedule({ ...day, stops: placed(day.stops) }, kmh); const b = schedule({ ...day, stops: placed(best) }, kmh);
  return { stops: best, saved: a.end - b.end, late: a.slots.some((s) => s.late) && !b.slots.some((s) => s.late) };
}
