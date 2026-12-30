import { distanceKm } from './geo';
import { pass } from './keys';
import { ownHubs, ownRuns } from './lines';
import { getState } from './store';
import { minutes, unpack, type RailAsk, type RailLeg, type RailStop, type RailTrip } from './rail';
import type { LatLon } from './types';

/** 経路検索(Transitous)に入っていないバス。自分のサーバーに頼まれた区間の便だけを聞き、電車の便とつなぐ */
export interface BusWay { /** feeds の番号 */ i: number; r: string; g: string; h: string; c?: string; /** 予約がいる */ k?: number; /** バスでないとき */ w?: 'ferry' | 'train' | 'cable' | 'rope'; y: number | null; n: string[]; x: string; p: string; /** 乗る所までと、降りてからの歩き(分、m) */ wa: number; wb: number; ma: number; mb: number; /** のりばの番号 */ m?: string }
export interface BusAnswer { ways: BusWay[]; trips: [number, number, number[]][]; /** 2本の乗り継ぎ。[1本目, 出る時刻, 所要分, 2本目, 出る時刻, 所要分, 乗り換えの歩き(m), 歩く分が決まっているときはその分] */ joins?: [number, number, number[], number, number, number[], number, number?][]; feeds: { n: string; o: string; a: string; b?: string; /** 手で入れた時刻表の注意書き、公式ページ、ページが変わった印 */ h?: string; u?: string; x?: number }[] }
export interface Hub extends LatLon { name: string; n: number; ride: number; walk: number; /** ケーブルカーやロープウェイの乗り場なら、その路線 */ by?: string }
const MIN = 60_000; const HOUR = 60 * MIN; /** 乗り換えに見ておく時間 */ const CHANGE = 3; /** これより長く歩くなら、バスがないか調べる(分) */ const LONG = 12;

const spot = (p: LatLon, blur?: boolean) => `${p.lat.toFixed(blur ? 3 : 5)},${p.lon.toFixed(blur ? 3 : 5)}`;
async function ask<T>(q: Record<string, string | number>): Promise<T | null> {
  try { const r = await fetch(`/api/bus?${new URLSearchParams(Object.entries(q).map(([k, v]) => [k, String(v)]))}`, { signal: AbortSignal.timeout(9000), credentials: 'omit', ...(pass.get() ? { headers: { 'x-pass': pass.get()! } } : {}) }); return r.ok && /json/.test(r.headers.get('content-type') ?? '') ? ((await r.json()) as T) : null; } catch { return null; }
}
/** 合言葉が合っているかを確かめ、見られるようになる路線の名前と、時刻表をすべて載せてある会社を返す。違うときは null */
export async function openAll(p: string): Promise<{ lines: string[]; full: string[] } | null> {
  const r = await fetch('/api/bus?open=1', { headers: { 'x-pass': p }, signal: AbortSignal.timeout(9000), credentials: 'omit' }); if (r.status === 403) return null; const d = r.ok ? ((await r.json()) as { lines?: string[]; full?: string[] }) : {}; if (!d.lines) throw new Error('net'); return { lines: d.lines, full: d.full ?? [] };
}
export const openLines = async (p: string): Promise<string[] | null> => (await openAll(p))?.lines ?? null;
const walkLeg = (from: RailStop, to: RailStop, metres: number): RailLeg => ({ walk: true, from, to, line: '', sub: '', head: '', color: '', icon: 'walk', paid: false, agency: '', fast: false, mid: [], path: [[from.lon, from.lat], [to.lon, to.lat]], metres, rough: true });
/** 前後の歩きが付いた、バス1本か2本の便 */
export interface BusRun { dep: number; arr: number; legs: RailLeg[] }
function rideOf(d: BusAnswer, w: number, t0: number, o: number[]): RailLeg | null {
  const b = d.ways[w]; if (!b) return null; const pos = unpack(b.x, 5); const stops: RailStop[] = b.n.flatMap((name, i) => { const p = pos[i]; const m = o[i]; return p && m !== undefined ? [{ name, lon: p[0], lat: p[1], t: t0 + m * MIN }] : []; }); if (stops.length < 2 || stops.length !== b.n.length) return null;
  const line = unpack(b.p, 5); const f = d.feeds[b.i];
  return { walk: false, from: stops[0]!, to: stops.at(-1)!, line: b.r.startsWith(`${b.g} `) && b.r.length > b.g.length + 3 && !/ [\dA-Z-]+$/.test(b.r) ? b.r.slice(b.g.length + 1) : b.r, sub: b.m ? `${b.m}${/のりば|乗り場|ホーム/.test(b.m) ? '' : 'のりば'}` : '', head: b.h, color: b.c ? `#${b.c}` : '#51657a', icon: b.w ?? 'bus', paid: false, agency: b.g, fast: false, mid: stops.slice(1, -1), path: line.length > 1 ? line : pos, metres: 0, yen: b.y, ...(b.k ? { book: true } : {}), ...(f ? { src: `${f.o}(${f.b ? `${f.b}、` : ''}${f.a.slice(5).replace('-', '/').replace(/\b0/g, '')}取得)`, ...(f.h === undefined ? {} : { hand: { name: f.n, at: f.a, url: f.u ?? '', note: f.h, ...(f.x ? { changed: true } : {}) } }) } : {}) };
}
export function runsOf(d: BusAnswer, from: RailStop | (LatLon & { name: string }), to: LatLon & { name: string }): BusRun[] {
  const wrap = (rides: RailLeg[], a: BusWay, z: BusWay): BusRun => { const s = rides[0]!.from; const e = rides.at(-1)!.to; const dep = s.t - a.wa * MIN; const arr = e.t + z.wb * MIN; return { dep, arr, legs: [walkLeg({ ...from, t: dep }, { ...s }, a.ma), ...rides, walkLeg({ ...e }, { ...to, t: arr }, z.mb)] }; };
  const one = d.trips.flatMap(([w, t, o]) => { const l = rideOf(d, w, t, o); return l ? [wrap([l], d.ways[w]!, d.ways[w]!)] : []; });
  const two = (d.joins ?? []).flatMap(([w, t, o, v, u, q, m, hop]) => {
    const a = rideOf(d, w, t, o); const b = rideOf(d, v, u, q); if (!a || !b) return [];
    // 同じ停留所で乗り換えるときは、歩きを書かない
    return [wrap(m < 30 ? [a, b] : [a, walkLeg({ ...a.to }, { ...b.from, t: Math.min(b.from.t, a.to.t + Math.max(1, hop ?? Math.ceil(m / 80)) * MIN) }, m), b], d.ways[w]!, d.ways[v]!)];
  }); return [...one, ...two];
}
/** 途中の長さのない歩きを除き、乗り換え回数などを数え直す */
export function tripOf(legs: RailLeg[]): RailTrip {
  const r = legs.filter((l) => !l.walk); return { id: r.map((l) => `${l.from.t}${l.from.name}${l.to.name}${l.mine ? `=${l.yen ?? ''}` : ''}`).join('|'), dep: legs[0]!.from.t, arr: legs.at(-1)!.to.t, changes: r.length - 1, walk: legs.reduce((n, l) => n + (l.walk ? minutes(l.from.t, l.to.t) : 0), 0), paid: r.some((l) => l.paid), legs };
}
const firstRide = (t: RailTrip) => t.legs.findIndex((l) => !l.walk); const lastRide = (t: RailTrip) => t.legs.findLastIndex((l) => !l.walk);
/** 最後に長く歩く便の、駅から先をバスに替える */
export function withEgress(t: RailTrip, runs: BusRun[]): RailTrip | null {
  const k = lastRide(t); const s = t.legs[k]!.to; const b = runs.filter((r) => r.dep >= s.t + CHANGE * MIN).reduce<BusRun | null>((x, r) => (!x || r.arr < x.arr || (r.arr === x.arr && r.dep > x.dep) ? r : x), null); if (!b || b.arr > t.arr + 40 * MIN) return null;
  const [w, ...rest] = b.legs as [RailLeg, ...RailLeg[]]; return tripOf([...t.legs.slice(0, k + 1), { ...w, from: { ...s, t: s.t }, to: { ...w.to, t: s.t + (w.to.t - w.from.t) } }, ...rest]);
}
/** はじめに長く歩く便の、駅までをバスに替える */
export function withAccess(t: RailTrip, runs: BusRun[]): RailTrip | null {
  const k = firstRide(t); const s = t.legs[k]!.from; const b = runs.filter((r) => r.arr <= s.t - CHANGE * MIN).reduce<BusRun | null>((x, r) => (!x || r.dep > x.dep ? r : x), null); if (!b || b.dep < t.dep - 60 * MIN) return null;
  return tripOf([...b.legs, ...t.legs.slice(k)]);
}
/** 駅から乗り場まで歩いて着いた便に、そこから先の便をつなぐ(from のときは逆) */
export function onward(t: RailTrip, runs: BusRun[], side: 'from' | 'to'): RailTrip | null {
  const bare = (l: RailLeg[]) => l.filter((x) => !x.walk || x.metres >= 30);
  if (side === 'to') { const w = t.legs.at(-1)!; const b = runs.filter((r) => r.dep >= w.to.t + 2 * MIN).reduce<BusRun | null>((x, r) => (!x || r.arr < x.arr || (r.arr === x.arr && r.dep > x.dep) ? r : x), null); if (!b || b.dep > w.to.t + HOUR) return null; const l = bare(b.legs); return tripOf([...t.legs.slice(0, -1), { ...w, to: { ...l[0]!.from, t: w.to.t } }, ...l]); }
  const w = t.legs[0]!; const b = runs.filter((r) => r.arr <= w.from.t - 2 * MIN).reduce<BusRun | null>((x, r) => (!x || r.dep > x.dep ? r : x), null); if (!b || b.arr < w.from.t - HOUR) return null; const l = bare(b.legs); return tripOf([...l, { ...w, from: { ...l.at(-1)!.to, t: w.from.t } }, ...t.legs.slice(1)]);
}
/** 同じ駅で乗り降りする便をまとめる。多い順に3つまで */
function groups(trips: RailTrip[], end: 'from' | 'to'): { s: RailStop; l: RailTrip[] }[] {
  const by = new Map<string, { s: RailStop; l: RailTrip[] }>();
  for (const t of trips) { const w = end === 'to' ? t.legs.at(-1)! : t.legs[0]!; if (!w.walk || minutes(w.from.t, w.to.t) < LONG) continue; const s = end === 'to' ? t.legs[lastRide(t)]!.to : t.legs[firstRide(t)]!.from; const k = spot(s, true); const g = by.get(k); if (g) g.l.push(t); else by.set(k, { s, l: [t] }); }
  return [...by.values()].sort((a, b) => b.l.length - a.l.length).slice(0, 3);
}
const DAY = 26 * HOUR; const START = { name: 'START' }; const END = { name: 'END' };
async function between(a: RailAsk, from: LatLon & { name: string }, to: LatLon & { name: string }, t0: number, t1: number, by: 'dep' | 'arr', blur: { from?: boolean; to?: boolean } = {}, far = true, via = true): Promise<BusRun[]> {
  if (t1 - t0 > DAY) [t0, t1] = by === 'dep' ? [t0, t0 + DAY] : [t1 - DAY, t1]; // サーバーが受け付ける幅まで
  const d = await ask<BusAnswer>({ from: spot(from, blur.from), to: spot(to, blur.to), t0, t1, by, kmh: a.kmh, ...(far ? { far: 1 } : {}), ...(via ? { via: 1 } : {}) }); return [...(d ? runsOf(d, from, to) : []), ...ownRuns(getState().lines ?? [], from, to, t0, t1, by, a.kmh)];
}
async function join(a: RailAsk, trips: RailTrip[], end: 'from' | 'to'): Promise<RailTrip[]> {
  const out = await Promise.all(groups(trips, end).map(async ({ s, l }) => {
    const via = distanceKm(s, end === 'to' ? a.to : a.from) > 1.5; // 近ければ、バスを乗り継いでまでは乗らない
    if (end === 'to') { const r = await between(a, s, { ...a.to, ...END }, Math.min(...l.map((t) => t.legs[lastRide(t)]!.to.t)), Math.max(...l.map((t) => t.legs[lastRide(t)]!.to.t)) + 90 * MIN, 'dep', { to: a.blur?.to }, true, via); return l.flatMap((t) => withEgress(t, r) ?? []); }
    const r = await between(a, { ...a.from, ...START }, s, Math.min(...l.map((t) => t.legs[firstRide(t)]!.from.t)) - 90 * MIN, Math.max(...l.map((t) => t.legs[firstRide(t)]!.from.t)), 'arr', { from: a.blur?.from }, true, via); return l.flatMap((t) => withAccess(t, r) ?? []);
  })); return out.flat();
}
/** 同じバスか。同じころに同じ所を2か所以上通っていれば、そうみなす */
const stopsOf = (l: RailLeg) => [l.from, ...l.mid, l.to];
export function sameBus(a: RailLeg, b: RailLeg): boolean {
  if (a.icon !== b.icon || a.walk || a.to.t < b.from.t - MIN || b.to.t < a.from.t - MIN) return false; const l = stopsOf(b); let n = 0;
  for (const s of stopsOf(a)) if (l.some((x) => Math.abs(x.t - s.t) <= MIN && distanceKm(x, s) < 0.25) && ++n > 1) return true; return false;
}
/** 同じ停留所か。「宮古」と「宮古駅前」のように、名前の書き方だけが違うこともある */
const sameStop = (a: RailStop, b: RailStop) => a.name === b.name || (Math.abs(a.t - b.t) <= MIN && distanceKm(a, b) < 0.25);
/** 両方の時刻表にある便は1つにする。もとの便を残し、路線名と運賃を足りないぶんだけ補う */
export function merged(trips: RailTrip[], own: RailTrip[]): RailTrip[] {
  const mine = own.flatMap((t) => t.legs.filter((l) => l.src || l.mine)); const twin = new Set<RailLeg>();
  const out = trips.map((t) => { let hit = false; const legs = t.legs.map((l) => { const m = l.src ? undefined : mine.find((x) => sameBus(x, l)); if (!m) return l; hit = true; for (const x of mine) if (sameBus(x, l)) twin.add(x); const whole = sameStop(m.from, l.from) && sameStop(m.to, l.to); return { ...l, line: m.line, head: l.head || m.head, color: m.color, ...(m.src ? { src: m.src } : {}), ...(m.hand ? { hand: m.hand } : {}), ...(m.book ? { book: true } : {}), ...(whole && typeof m.yen === 'number' ? { yen: m.yen } : {}) }; }); return hit ? { ...t, legs } : t; });
  return [...out, ...own.filter((t) => !t.legs.every((l) => !(l.src || l.mine) || twin.has(l)))];
}
/** バスだけで行ける便。2本の乗り継ぎまで */
export const busOnly = (a: RailAsk, t0: number, t1: number, /** ほかに便がないとき、少し遠い停留所まで歩く */ far = false) => between(a, { ...a.from, ...START }, { ...a.to, ...END }, t0, t1, a.by, a.blur, far).then((l) => l.map((r) => tripOf(r.legs)));
/** その場所へ上がる(その場所から下りる)ケーブルカーやロープウェイの、ふもとの乗り場 */
export async function hillGate(p: LatLon, side: 'from' | 'to', t0: number, t1: number, kmh: number, blur?: boolean): Promise<Hub | null> { return (await ask<{ hubs: Hub[] }>({ at: spot(p, blur), side, t0, t1, kmh, far: 1 }))?.hubs.find((h) => h.by) ?? null; }
/** 頼まれた時刻から見て、バスを調べておく時間の幅 */
export const span = (a: RailAsk): [number, number] => (a.by === 'dep' ? [a.at, a.at + 5 * HOUR] : [a.at - 5 * HOUR, a.at]);
/** 電車の便の前後をバスにつなぎ替えた便。近くに駅がないときは、バスで行ける駅を通る便も1回だけ調べる */
export async function busJoined(a: RailAsk, trips: RailTrip[], plan: ((x: RailAsk) => Promise<RailTrip[]>) | null): Promise<RailTrip[]> {
  const first = (await Promise.all([join(a, trips, 'to'), join(a, trips, 'from')])).flat(); if (!plan) return first;
  const long = (end: 'from' | 'to') => !trips.length || trips.every((t) => { const w = end === 'to' ? t.legs.at(-1)! : t.legs[0]!; return w.walk && minutes(w.from.t, w.to.t) >= LONG; });
  const inTime = (t: RailTrip) => (a.by === 'dep' ? t.dep >= a.at - MIN : t.arr <= a.at + MIN); // 頼まれた時刻より前に出る便、あとに着く便は入れない
  for (const side of ['to', 'from'] as const) {
    if (!long(side)) continue; const here = side === 'to' ? a.to : a.from; const there = side === 'to' ? a.from : a.to; const [t0, t1] = span(a); const d = await ask<{ hubs: Hub[] }>({ at: spot(here, a.blur?.[side]), side, t0, t1, kmh: a.kmh, far: 1 });
    const used = trips.map((t) => (side === 'to' ? t.legs[lastRide(t)]!.to : t.legs[firstRide(t)]!.from)); const h = [...ownHubs(getState().lines ?? [], here, side, t0, t1, a.kmh), ...(d?.hubs ?? [])].find((x) => distanceKm(x, there) > 1.2 && distanceKm(x, there) < distanceKm(here, there) * 1.6 + 5 && !used.some((s) => distanceKm(s, x) < 0.8)); if (!h) continue;
    // 駅からのバスに間に合うよう、乗っている時間のぶんだけ基準の時刻をずらす
    const shift = (h.ride + h.walk + 8) * MIN; const at = side === 'to' ? (a.by === 'arr' ? a.at - shift : a.at) : a.by === 'dep' ? a.at + shift : a.at; const all = await plan({ ...a, at, [side]: { lat: h.lat, lon: h.lon }, blur: { ...a.blur, [side]: false }, ...(h.by ? { near: side } : {}) }); const off = (t: RailTrip) => distanceKm(side === 'to' ? t.legs[lastRide(t)]!.to : t.legs[firstRide(t)]!.from, h); const l = all.filter((t) => off(t) < 1);
    // 駅から乗り場までが遠いときは、その歩きも入れてつなぐ
    const apart = all.filter((t) => off(t) >= 1 && off(t) < 3 && (side === 'to' ? t.legs.at(-1)! : t.legs[0]!).walk); const hub = { ...START, lat: h.lat, lon: h.lon }; const wide = (ts: number[], room: number, p: LatLon & { name: string }) => (side === 'to' ? between(a, p, { ...a.to, ...END }, Math.min(...ts), Math.max(...ts) + room * MIN, 'dep', { to: a.blur?.to }) : between(a, { ...a.from, ...START }, p, Math.min(...ts) - room * MIN, Math.max(...ts), 'arr', { from: a.blur?.from }));
    const s: (LatLon & { name: string }) | undefined = l[0] && (side === 'to' ? l[0].legs[lastRide(l[0])]!.to : l[0].legs[firstRide(l[0])]!.from); const ts = l.map((t) => (side === 'to' ? t.legs[lastRide(t)]!.to.t : t.legs[firstRide(t)]!.from.t));
    const [r, q] = await Promise.all([s ? wide(ts, 90, s) : [], apart.length ? wide(apart.map((t) => (side === 'to' ? t.arr : t.dep)), 60, hub) : []]);
    const pad = (t: RailTrip): RailTrip => ({ ...t, dep: t.dep - (side === 'from' ? HOUR : 0), arr: t.arr + (side === 'to' ? HOUR : 0) }); const got = [...l.flatMap((t) => (side === 'to' ? withEgress(pad(t), r) : withAccess(pad(t), r)) ?? []), ...apart.flatMap((t) => onward(t, q, side) ?? [])].filter(inTime); if (got.length) return [...first, ...got];
  }
  return first;
}
