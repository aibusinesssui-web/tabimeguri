import { useEffect, useState } from 'react';
import { openAll } from './bus';
import { distanceKm } from './geo';
import { pass } from './keys';
import type { RailState, RailTrip } from './rail';
import type { LatLon } from './types';

/** まだ時刻表に入っていないバスの停留所。国のバス停データから scripts/build_nobus.py で作る。約28km四方の区画ごとに読む */
export interface NoBus { /** 会社や市町村 */ o: string[]; /** [会社, 系統] */ l: [number, string][]; /** [停留所, 経度×10000, 緯度×10000, 会社, 系統...] */ s: [string, number, number, number, number[]][] }
export interface Missing { op: string; /** 両端の近くを通る系統。分からないときは空 */ line: string; /** 乗る所 */ on?: string; /** 降りる所 */ off?: string; /** 登録するときに引き継ぐ、停留所の位置 */ at: { name: string; lat: number; lon: number }[]; /** 停留所までの近さ(m)。片方の停留所だけのとき */ far: number }
const STEP = 4; /** 停留所まで歩く目安(km)。両端を結ぶ系統が分かるときは、少し遠くてもよい */ const NEAR = 0.5; const REACH = 0.9;
/** まわりの区画の名前。端に近いときは隣も入れる */
export function cellsAt(p: LatLon): string[] {
  const d = 0.0105; const y = [Math.floor((p.lat - d) * STEP), Math.floor((p.lat + d) * STEP)]; const x = [Math.floor((p.lon - d) * STEP), Math.floor((p.lon + d) * STEP)]; return [...new Set(y.flatMap((a) => x.map((b) => `${a}_${b}`)))];
}
/** 観光の移動には使いにくい系統 */ const ODD = /深夜|夜行|高速|貸切|スクール|通学|休止|廃止/;
/** 「202号系統循環系統(均一区間)」を「202系統」のように短くする */
export function lineName(l: string): string { const n = /^(?:第?)([\dA-Z]{1,4}(?:-\d{1,2})?)(?:号?系統.*|番.*|号(?:線|車).*)?$/.exec(l.trim()); const s = l.replace(/\(.*?\)/g, '').trim() || l; return n ? `${n[1]}系統` : s.length > 18 ? `${s.slice(0, 17)}…` : s; }
interface Near { op: string; name: string; km: number; lat: number; lon: number; lines: string[] }
const around = (d: readonly NoBus[], p: LatLon): Near[] => d.flatMap((c) => c.s.flatMap(([name, x, y, o, l]) => { const km = distanceKm(p, { lon: x / 1e4, lat: y / 1e4 }); return km <= REACH ? [{ op: c.o[o]!, name, km, lat: y / 1e4, lon: x / 1e4, lines: l.map((i) => c.l[i]![1]).filter((x) => !ODD.test(x)) }] : []; })).sort((a, b) => a.km - b.km);

/** 「(株)」や「〜市のバス」の付き方をそろえた会社の名前 */ const plain = (o: string) => o.normalize('NFKC').replace(/\((?:株|有)\)/g, '').replace(/のバス$/, '');
const spot = (n: Near) => ({ name: n.name, lat: n.lat, lon: n.lon });
/** 出発地と目的地の両方の近くを通る系統があれば、それ。なければ、いまの結果が物足りないときだけ、目的地か出発地の近くの停留所 */
export function missingBus(a: readonly NoBus[], b: readonly NoBus[], from: LatLon, to: LatLon, trips: readonly RailTrip[], /** 時刻表をすべて載せてある会社。停留所のデータに古い系統が残っていても、案内しない。「会社|系統のはじめの文字」なら、その系統だけ */ full: readonly string[] = []): Missing | null {
  const km = distanceKm(from, to); if (km < 0.8 || trips.some((t) => t.legs?.some((l) => l.mine))) return null; const walk = Math.min(Infinity, ...trips.map((t) => t.walk));
  const all = new Set(full.map(plain)); const part = full.filter((x) => x.includes('|')).map((x) => { const i = x.indexOf('|'); return [plain(x.slice(0, i)), x.slice(i + 1)] as const; });
  const rest = (l: Near[]) => l.flatMap((n) => { const o = plain(n.op); if (all.has(o)) return []; const head = part.filter((x) => x[0] === o).map((x) => x[1]); const lines = head.length ? n.lines.filter((x) => !head.some((h) => x.startsWith(h))) : n.lines; return n.lines.length && !lines.length ? [] : [{ ...n, lines }]; });
  const s = rest(around(a, from)); const g = rest(around(b, to));
  // 見つかった便がもう通っている停留所なら、載っていないのではなく、もともと少し歩く場所
  const used = (n: LatLon) => trips.some((t) => t.legs?.some((l) => !l.walk && [l.from, l.to].some((p) => distanceKm(p, n) < 0.2))); const rides = (p: LatLon, q: LatLon) => trips.some((t) => t.legs?.some((l) => !l.walk && distanceKm(l.from, p) < 0.2 && distanceKm(l.to, q) < 0.2));
  if (!trips.some((t) => !t.changes && t.walk <= 12)) {
    const had = new Set(s.flatMap((p) => g.flatMap((q) => (p.op === q.op && rides(p, q) ? p.lines.filter((l) => q.lines.includes(l)).map((l) => `${p.op} ${l}`) : [])))); let best: (Missing & { sum: number }) | null = null;
    for (const p of s) for (const q of g) if (p.op === q.op && p.name !== q.name && p.km + q.km < (best?.sum ?? Infinity)) { const line = p.lines.find((l) => q.lines.includes(l)); if (line !== undefined && !had.has(`${p.op} ${line}`)) best = { op: p.op, line: lineName(line), on: p.name, off: q.name, at: [spot(p), spot(q)], far: 0, sum: p.km + q.km }; }
    if (best) { const { sum: _, ...m } = best; return m; }
  }
  if (walk < 12) return null;
  const by = g[0] && g[0].km <= NEAR ? g[0] : null; const m = by ?? (s[0] && s[0].km <= NEAR ? s[0] : null); if (m && used(m)) return null;
  return m ? { op: m.op, line: '', ...(by ? { off: m.name } : { on: m.name }), at: [spot(m)], far: Math.max(10, Math.round(m.km * 100) * 10) } : null;
}

const got = new Map<string, Promise<NoBus | null>>();
/** 停留所のない区画はファイルがない。通信できなかったときだけ、次にもう一度読む */
const cell = (k: string) => { let p = got.get(k); if (!p) { p = fetch(`/data/nobus/${k}.json`).then((r) => (r.ok && /json/.test(r.headers.get('content-type') ?? '') ? (r.json() as Promise<NoBus>) : null)).catch(() => { got.delete(k); return null; }); got.set(k, p); } return p; };
const cells = async (p: LatLon) => (await Promise.all(cellsAt(p).map(cell))).filter((x) => x !== null);
/** 合言葉で開いた路線の名前。案内を出しそうなときにだけ、1回聞く */
let opened: [string, Promise<string[]>] | undefined;
const openNames = (): Promise<string[]> => { const w = pass.get(); if (!w) return Promise.resolve([]); if (opened?.[0] !== w) opened = [w, openAll(w).then((l) => (l ? [...l.lines, ...l.full] : [])).catch(() => { opened = undefined; return []; })]; return opened[1]; };
export function useMissing(from: LatLon | null, to: LatLon | null, answer: RailState['answer']): Missing | null {
  const [m, set] = useState<Missing | null>(null); const key = from && to ? [from.lat, from.lon, to.lat, to.lon].join() : '';
  useEffect(() => { let on = true; set(null); if (!from || !to || !answer || answer === 'net' || answer === 'busy') return; void (async () => { const [a, b] = await Promise.all([cells(from), cells(to)]); const find = (full?: string[]) => missingBus(a, b, from, to, typeof answer === 'object' ? answer.trips : [], full); const x = find() && find(await openNames()); if (on) set(x); })(); return () => { on = false; }; }, [key, answer]);
  return m;
}
/** 名前で停留所を探す。まわり約40kmまで。同じ名前が近くに並ぶものは1つにする */
export async function stopsNamed(text: string, near: LatLon): Promise<{ name: string; lat: number; lon: number; op: string }[]> {
  const w = text.normalize('NFKC').trim(); if (!w) return []; const y = Math.floor(near.lat * STEP); const x = Math.floor(near.lon * STEP); const got = await Promise.all([-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => cell(`${y + i}_${x + j}`))));
  const l = got.flatMap((c) => (c ? c.s.filter((s) => s[0].includes(w)).map((s) => ({ name: s[0], lat: s[2] / 1e4, lon: s[1] / 1e4, op: c.o[s[3]]! })) : [])).map((s) => ({ s, k: distanceKm(near, s) - (s.name === w ? 100 : s.name.startsWith(w) ? 5 : 0) })).sort((a, b) => a.k - b.k).map((x) => x.s);
  return l.filter((s, i) => !l.slice(0, i).some((p) => p.name === s.name && distanceKm(p, s) < 0.4)).slice(0, 8);
}
