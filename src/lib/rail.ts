import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { distanceKm } from './geo';
import { busJoined, busOnly, merged, span } from './bus';
import { loadFares, type Fare, type FareRide } from './fare';
import { getState, useStore } from './store';
import { addDays, type Leg } from './trip';
import type { LatLon } from './types';

/** 電車・バスの時刻つきの経路。Transitous(公開の時刻表を集めた無料の経路検索)に聞く。時刻はすべてミリ秒で持ち、日本時間で出す */
export interface RailStop extends LatLon { name: string; t: number }
export interface RailLeg {
  walk: boolean; from: RailStop; to: RailStop; line: string; /** 種別や列車名 */ sub: string; head: string; color: string; icon: 'train' | 'bus' | 'ferry' | 'cable' | 'rope' | 'walk';
  /** 特急料金など、乗車券のほかにお金がかかる */ paid: boolean; agency: string; /** 新幹線 */ fast: boolean; mid: RailStop[]; path: [number, number][]; metres: number;
  /** 時刻表に書かれた運賃。分からなければ null */ yen?: number | null; /** 時刻表の出どころ */ src?: string; /** 公式ページを見て手で入れた時刻表 */ hand?: { name: string; at: string; url: string; note: string; /** 公式ページの内容が変わったらしい */ changed?: boolean }; /** 自分で登録した路線の番号 */ mine?: string; /** 前もって予約がいる */ book?: boolean; /** 歩く道を調べていない。両端を結んだだけの線 */ rough?: boolean;
}
export interface RailTrip { id: string; dep: number; arr: number; changes: number; walk: number; paid: boolean; legs: RailLeg[] }
export interface RailAsk { from: LatLon; to: LatLon; at: number; by: 'dep' | 'arr'; /** 新幹線・特急を使わない */ local: boolean; kmh: number; /** 自宅などの場所は、番地までは送らない */ blur?: { from?: boolean; to?: boolean }; /** ケーブルカーなどの乗り場へつなぐ側。長く歩く案に押されて、すぐ近くまで行く便が隠れないよう、まず15分までで探す */ near?: 'from' | 'to' }
export type RailFail = 'net' | 'none' | 'out' | /** 問い合わせが多すぎて断られた */ 'busy';
export interface RailAnswer { trips: RailTrip[]; prev?: string; next?: string; /** つながらず、前に調べた結果を出している */ old?: boolean; /** 特急を使わない便がなかった */ onlyPaid?: boolean; /** 近くに駅がなく、歩く範囲を何段階広げて探したか */ wide?: number }

const API = 'https://api.transitous.org/api/v5/plan'; const JST = 9 * 3_600_000; const MIN = 60_000;
/** 10:04。日本時間 */
export const hm = (t: number) => { const d = new Date(t + JST); return `${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };
export const minutes = (a: number, b: number) => Math.max(0, Math.round((b - a) / MIN));
/** 日時の入力欄とのやりとり。端末の時間帯によらず日本時間 */
export const toField = (t: number) => new Date(t + JST).toISOString().slice(0, 16);
export const fromField = (s: string): number | null => { const t = Date.parse(`${s}:00Z`); return /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(s) && Number.isFinite(t) ? t - JST : null; };
export const dayOf = (t: number) => new Date(t + JST).toISOString().slice(0, 10);
/** 日付と、その日の0時からの分 */
export const atMinute = (date: string, min: number) => Date.parse(`${date}T00:00:00Z`) - JST + min * MIN;
/** 夜中の3時までは前の日の続きとみて、始発と終電の基準の時刻を返す */
export function edgeOf(t: number, edge: 'first' | 'last'): { at: number; by: 'dep' | 'arr' } {
  const day = dayOf(t - 3 * 3_600_000); return edge === 'last' ? { at: atMinute(addDays(day, 1), 170), by: 'arr' } : { at: atMinute(day, 210), by: 'dep' };
}

const bare = (s: string) => s.normalize('NFKC').replace(/\s*\([^)]*\)$/, '').trim();
/** 路線の色が明るいと白い文字が読めないので、文字の色も決める */
export const inkOn = (hex: string) => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 150 ? '#1b1b1d' : '#ffffff'; };

/** 折れ線の文字列を座標に戻す */
export function unpack(s: string, precision = 6): [number, number][] {
  const out: [number, number][] = []; let i = 0; let y = 0; let x = 0; const f = 10 ** precision;
  const next = () => { let n = 0; let k = 1; let c = 0; do { c = s.charCodeAt(i++) - 63; n += (c & 31) * k; k *= 32; } while (c >= 32); return n % 2 ? -(n + 1) / 2 : n / 2; };
  while (i < s.length) { y += next(); x += next(); if (!Number.isFinite(y + x)) break; out.push([Math.round((x / f) * 1e5) / 1e5, Math.round((y / f) * 1e5) / 1e5]); }
  return out;
}
/** 座標を折れ線の文字列にする(約1m単位)。旅程に線を残すときに使う */
export function pack(p: [number, number][]): string {
  let out = ''; let y = 0; let x = 0; const put = (n: number) => { let v = n < 0 ? -n * 2 - 1 : n * 2; while (v >= 32) { out += String.fromCharCode((v % 32) + 32 + 63); v = Math.floor(v / 32); } out += String.fromCharCode(v + 63); };
  for (const [lon, lat] of p) { const b = Math.round(lat * 1e5); const a = Math.round(lon * 1e5); put(b - y); put(a - x); y = b; x = a; } return out;
}
/** 見た目の変わらない点を間引く(約15m) */
export function thin(p: [number, number][], eps = 0.00014): [number, number][] {
  if (p.length < 3) return p; const keep = new Uint8Array(p.length); keep[0] = keep[p.length - 1] = 1; const todo: [number, number][] = [[0, p.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop()!; const [ax, ay] = p[a]!; const [bx, by] = p[b]!; const dx = bx - ax; const dy = by - ay; const q = dx * dx + dy * dy; let far = 0; let at = 0;
    for (let i = a + 1; i < b; i++) { const [x, y] = p[i]!; const k = q ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / q)) : 0; const d = Math.hypot(x - ax - k * dx, y - ay - k * dy); if (d > far) { far = d; at = i; } }
    if (far > eps) { keep[at] = 1; todo.push([a, at], [at, b]); }
  }
  return p.filter((_, i) => keep[i]);
}

/** 国の鉄道データから作った、路線ごとの駅名。時刻表に路線名がない便へ名前を付ける */
export interface Lines { s: string[]; l: [string, string, number[]][] }
type Finder = (names: string[], jr: boolean) => { op: string; line: string } | null;
export function lineFinder(d: Lines): Finder {
  const at = new Map<string, number[]>(); d.l.forEach(([, line, s], i) => { if (!line.includes('新幹線')) for (const n of s) { const k = bare(d.s[n]!); at.set(k, [...(at.get(k) ?? []), i]); } });
  return (names, jr) => {
    const score = new Map<number, number>(); names.forEach((n, i) => { for (const l of new Set(at.get(bare(n)))) if ((d.l[l]![0] === 'JR') === jr) score.set(l, (score.get(l) ?? 0) + (i === 0 || i === names.length - 1 ? 1.5 : 1)); });
    let best = -1; let top = 0; for (const [l, n] of score) if (n > top || (n === top && d.l[l]![2].length < d.l[best]![2].length)) { best = l; top = n; }
    // 乗る駅から降りる駅までの半分も重ならなければ、名前を決めない
    return best < 0 || top < 3 || top < (names.length + 1) / 2 ? null : { op: d.l[best]![0], line: d.l[best]![1] };
  };
}
/** 駅の案内で使われている呼び名。路線、呼び名、区間の範囲(西, 南, 東, 北) */
const NICK: [string, string, number, number, number, number][] = [
  ['東海道線', 'JR京都線', 135.49, 34.69, 135.765, 35], ['東海道線', 'JR神戸線', 135.17, 34.6, 135.5, 34.75], ['山陽線', 'JR神戸線', 134.68, 34.6, 135.19, 34.85], ['東海道線', 'JR琵琶湖線', 135.75, 34.9, 136.3, 35.33], ['北陸線', 'JR琵琶湖線', 136.2, 35.3, 136.35, 35.4],
  ['山陰線', 'JR嵯峨野線', 135.465, 34.97, 135.765, 35.12], ['福知山線', 'JR宝塚線', 135.17, 34.7, 135.5, 35.07], ['片町線', 'JR学研都市線', 135.5, 34.6, 135.8, 34.85], ['関西線', 'JR大和路線', 135.49, 34.55, 135.88, 34.76], ['桜井線', 'JR万葉まほろば線', 135.74, 34.5, 135.86, 34.69], ['札沼線', 'JR学園都市線', 141, 43, 141.6, 43.5],
];
function nick(line: string, from: LatLon, to: LatLon): string | undefined {
  return NICK.find(([l, , w, s, e, n]) => l === line && [from, to].every((p) => p.lon >= w && p.lon <= e && p.lat >= s && p.lat <= n))?.[1];
}

/** 「（京都―綾部）はしだて7号」のように、途中で変わる列車名から、乗る駅のぶんを選ぶ */
export function trainName(raw: string, from: string): string {
  const parts = raw.split(/%0a|\n/i).map((p) => ({ name: p.replace(/[（(][^（(]*[―—–][^）)]*[）)]/g, '').normalize('NFKC').replace(/\s+/g, ' ').trim(), start: bare(/[（(]([^―—–（(]+)[―—–]/.exec(p)?.[1] ?? '') }));
  const named = parts.filter((p) => p.name); const name = (parts.length > 1 && named.find((p) => p.start === bare(from))) || named[0];
  return (name?.name ?? '').replace(/^[A-Z](?=\S*快速)/, '').replace(/^\((\S*快速)\)/, '$1').replace(/(快速)\d+号$/, '$1');
}

interface RawStop { name?: string; lat: number; lon: number; departure?: string; arrival?: string }
export interface RawLeg { mode: string; from: RawStop; to: RawStop; startTime: string; endTime: string; distance?: number; headsign?: string; routeColor?: string; routeType?: number; agencyName?: string; routeShortName?: string; routeLongName?: string; intermediateStops?: RawStop[]; legGeometry?: { points?: string; precision?: number } }
export interface RawPlan { itineraries?: { legs?: RawLeg[]; startTime: string; endTime: string }[]; previousPageCursor?: string; nextPageCursor?: string; error?: string }

/** 乗車券のほかに料金がいる列車か。時刻表に「有料」とあるもの、新幹線、寝台、JRと近鉄の特急、名前のついた座席指定の列車 */
function needsExtra(type: number, agency: string, kind: string, name: string): boolean {
  if (kind.startsWith('有料') || type === 101 || type === 105 || type === 107) return true;
  if (/^Fライナー|アクセス特急|快特|サザン|安芸路/.test(name)) return false;
  return type === 103 ? /^JR|近畿日本/.test(agency) || (!!name && /小田急|東武|西武|京成|南海|富士/.test(agency)) : /京王ライナー|拝島ライナー|[HJ]ライナー|S-TRAIN|(モーニング|イブニング)ライナー|^SL/.test(name);
}
const safeColor = (c?: string) => (c && /^[0-9a-f]{6}$/i.test(c) && !/^f{6}$/i.test(c) ? `#${c.toLowerCase()}` : '#51657a');

/** 富山の市内電車。元のデータではバスという種類になっている */
const toyamaTram = (agency: string, line = '') => agency.startsWith('富山地方鉄道') && /^市内軌道線|^富山港線|^環状線$/.test(line);
function toLeg(l: RawLeg, find: Finder | null): RailLeg {
  const stop = (s: RawStop, t: string): RailStop => ({ name: bare(s.name ?? ''), lat: s.lat, lon: s.lon, t: Date.parse(t) });
  const from = stop(l.from, l.startTime); const to = stop(l.to, l.endTime); const walk = l.mode === 'WALK'; const drawn = l.legGeometry?.points ? thin(unpack(l.legGeometry.points, l.legGeometry.precision)) : [];
  const path: [number, number][] = drawn.length > 1 ? drawn : [[from.lon, from.lat], [to.lon, to.lat]]; const base = { walk, from, to, path, metres: Math.round(l.distance ?? 0) };
  if (walk) return { ...base, line: '', sub: '', head: '', color: '', icon: 'walk', paid: false, agency: '', fast: false, mid: [] };
  const mid = (l.intermediateStops ?? []).map((s) => stop(s, s.departure ?? s.arrival ?? l.startTime));
  const sign = (l.headsign ?? '').normalize('NFKC'); const kind = /^【(.+?)】/.exec(sign)?.[1] ?? ''; const head = sign.replace(/【[^】]*】|\([^()]*\)/g, '').replace(/\s+/g, ' ').trim(); const agency = (l.agencyName ?? '').replace(/株式会社|有限会社/g, '').trim(); const type = l.routeType ?? 0;
  const short = (l.routeShortName ?? '').trim(); const name = /^\d{4,}$/.test(short) || l.routeLongName ? '' : trainName(short, l.from.name ?? ''); const icon = /BUS|COACH/.test(l.mode) && type !== 900 && !/電車/.test(agency) && !toyamaTram(agency, l.routeLongName) ? 'bus' : l.mode === 'FERRY' ? 'ferry' : 'train';
  let line = (l.routeLongName ?? '').trim(); let sub = kind.replace(/^有料/, '');
  if (icon !== 'train') { line = [agency, name].filter(Boolean).join(' ') || (icon === 'bus' ? 'バス' : '船'); }
  else if (!line) {
    const hit = type === 101 ? null : find?.([from.name, ...mid.map((s) => s.name), to.name], /^JR/.test(agency)) ?? null;
    const where = hit ? (hit.op === 'JR' && nick(hit.line, from, to)) || (hit.line.startsWith(hit.op) || hit.line.length > 8 ? hit.line : `${hit.op}${/鉄道$|電車$|電軌$/.test(hit.op) ? ' ' : ''}${hit.line}`) : agency;
    // 列車名があれば、それを主に出す(のぞみ23号)。快速の名前は路線の横に添える
    if (name && !/快速/.test(name)) { line = name; sub = type === 101 ? '新幹線' : type === 103 ? '特急' : hit ? where : ''; } else { line = where || '電車'; sub = name || (type === 103 ? '特急' : ''); }
  }
  return { ...base, line, sub, head, color: safeColor(l.routeColor), icon, paid: needsExtra(type, agency, kind, name), agency, fast: type === 101, mid };
}

const rides = (t: RailTrip) => t.legs.filter((l) => !l.walk);
/** 2つの時刻表に同じ便が載っているので1つにする。あとから出て、乗り換えの手間を足しても先に着き、歩きも短い便があるものは外す */
export function tidy(trips: RailTrip[]): RailTrip[] {
  const by = new Map<string, RailTrip>();
  for (const t of trips) { const r = rides(t); if (!r.length) continue; const k = r.map((l) => `${l.from.t / MIN}${l.from.name}>${l.to.name}`).join('|'); if (!by.has(k)) by.set(k, t); }
  const l = [...by.values()];
  return l.filter((a) => !l.some((b) => b !== a && b.dep >= a.dep && b.arr + Math.max(0, b.changes - a.changes) * 5 * MIN <= a.arr && b.walk <= a.walk + 3 && Number(b.paid) <= Number(a.paid) && (b.dep > a.dep || b.arr < a.arr || b.changes < a.changes || b.walk < a.walk))).sort((a, b) => a.dep - b.dep || a.arr - b.arr);
}
export function readPlan(d: RawPlan, find: Finder | null): RailTrip[] {
  return tidy((d.itineraries ?? []).flatMap((i) => {
    if (!Array.isArray(i.legs) || !i.legs.length) return []; const legs = i.legs.map((l) => toLeg(l, find)); const r = legs.filter((l) => !l.walk); const dep = Date.parse(i.startTime); const arr = Date.parse(i.endTime);
    if (!r.length || !Number.isFinite(dep + arr)) return [];
    return [{ id: r.map((l) => `${l.from.t}${l.from.name}${l.to.name}`).join('|'), dep, arr, changes: r.length - 1, walk: legs.reduce((n, l) => n + (l.walk ? minutes(l.from.t, l.to.t) : 0), 0), paid: r.some((l) => l.paid), legs }];
  }));
}
/** 前の便や次の便を足しても、はじめに選んだ便が変わらないよう、頼まれた時刻に合う便だけにする */
export function inTime(all: readonly RailTrip[], by: 'dep' | 'arr', at?: number): readonly RailTrip[] {
  const fit = at === undefined ? [] : all.filter((t) => (by === 'dep' ? t.dep >= at - MIN : t.arr <= at + MIN)); return fit.length ? fit : all;
}
/** はじめに開いておく便。着く早さに、乗り換えと歩く長さの負担を足して選ぶ */
export function bestOf(all: readonly RailTrip[], by: 'dep' | 'arr', at?: number): RailTrip | undefined {
  const trips = inTime(all, by, at);
  const cost = (t: RailTrip) => (by === 'dep' ? t.arr / MIN : -t.dep / MIN) + t.changes * 4 + t.walk * 0.6 + (t.paid ? 8 : 0); return [...trips].sort((a, b) => cost(a) - cost(b))[0];
}
/** 比べやすいように、いちばんの便へ付ける短い言葉 */
export function tagsOf(trips: readonly RailTrip[]): Map<string, string> {
  const out = new Map<string, string>(); if (trips.length < 2) return out; const only = (f: (t: RailTrip) => number, label: string) => { const m = Math.min(...trips.map(f)); const l = trips.filter((t) => f(t) === m); if (l.length <= Math.min(2, trips.length - 1) && !l.some((t) => out.has(t.id))) out.set(l[0]!.id, label); };
  only((t) => minutes(t.dep, t.arr), 'いちばん短い'); only((t) => t.changes, '乗り換えが少ない'); only((t) => t.walk, '歩くのが少ない'); return out;
}
export type RailSort = 'dep' | 'fast' | 'cheap' | 'few' | 'walk';
/** 運賃の分からない乗り物や別料金がある便は、分かっている便のあとに並べる */
const priceOf = (t: RailTrip, fares: ReadonlyMap<string, Fare>) => { const f = fares.get(t.id); return (f?.yen ?? 0) + (!f || (!f.yen && f.miss) ? 2e6 : f.miss ? 1e6 : 0) + (t.paid ? 1e5 : 0); };
export function sortTrips(trips: readonly RailTrip[], by: RailSort, fares: ReadonlyMap<string, Fare>): RailTrip[] {
  const long = (t: RailTrip) => minutes(t.dep, t.arr); const key: Record<RailSort, (t: RailTrip) => number[]> = { dep: (t) => [t.dep], fast: (t) => [long(t), t.changes], cheap: (t) => [priceOf(t, fares), long(t)], few: (t) => [t.changes, long(t)], walk: (t) => [t.walk, long(t)] };
  return [...trips].sort((a, b) => { const x = key[by](a); const y = key[by](b); return x[0]! - y[0]! || (x[1] ?? 0) - (y[1] ?? 0) || a.dep - b.dep; });
}
const rideOf = (l: RailLeg): FareRide => ({ stops: [l.from, ...l.mid, l.to], agency: l.agency, shinkansen: l.fast, train: l.icon === 'train', ...(typeof l.yen === 'number' ? { yen: l.yen } : {}) });
const fares = new Map<string, Fare>(); const NONE: RailTrip[] = [];
/** 便ごとの運賃。表を読み込めないうちは空 */
export function useFares(trips: readonly RailTrip[] = NONE): ReadonlyMap<string, Fare> {
  const [got, set] = useState<ReadonlyMap<string, Fare>>(() => new Map(trips.flatMap((t) => { const f = fares.get(t.id); return f ? [[t.id, f] as const] : []; }))); const key = trips.map((t) => t.id).join();
  useEffect(() => {
    if (!key) return; let on = true;
    void loadFares().then((book) => { if (!on || !book) return; for (const t of trips) if (!fares.has(t.id)) fares.set(t.id, book.fare(rides(t).map(rideOf))); set(new Map(trips.map((t) => [t.id, fares.get(t.id)!]))); });
    return () => { on = false; };
  }, [key]); return got;
}
/** 時刻の順で、ひとつ前か次の便 */
export function beside(trips: readonly RailTrip[], id: string | undefined, dir: 'prev' | 'next'): RailTrip | undefined {
  const i = trips.findIndex((t) => t.id === id); return i < 0 ? undefined : trips[i + (dir === 'next' ? 1 : -1)];
}
/** 旅程の移動に入れる形 */
export function toMove(t: RailTrip, date: string, fare?: Fare): Leg {
  const zero = atMinute(date, 0); const m = (x: number) => Math.round((x - zero) / MIN); const r = rides(t); const first = t.legs[0]!; const last = t.legs.at(-1)!;
  return { mode: 'transit', rides: r.map((l) => ({ line: [l.line, l.sub].filter(Boolean).join(' '), from: l.from.name, to: l.to.name, dep: m(l.from.t), arr: m(l.to.t) })), access: first.walk ? minutes(first.from.t, first.to.t) : 0, egress: last.walk ? minutes(last.from.t, last.to.t) : 0, ...(fare?.yen ? { fare: fare.yen } : {}),
    way: t.legs.map((l) => ({ c: l.walk ? '' : l.color, p: pack(thin(l.path, l.walk ? 0.0002 : l.metres > 60_000 ? 0.0012 : 0.0005)) })) };
}

/** 近場では、新幹線や特急をはじめから外しておく */
export const localFirst = (a: LatLon, b: LatLon) => distanceKm(a, b) < 50;
const GROUND = 'TRAM,SUBWAY,FERRY,BUS,COACH,REGIONAL_RAIL,REGIONAL_FAST_RAIL,SUBURBAN,LONG_DISTANCE,FUNICULAR,AERIAL_LIFT,OTHER';
const spot = (p: LatLon, blur?: boolean) => `${p.lat.toFixed(blur ? 3 : 4)},${p.lon.toFixed(blur ? 3 : 4)}`;
/** 駅やバス停まで歩く上限(秒)。広げるほど、乗り換えを減らす代わりに長く歩く案が前に出るので、まず25分までで探し、なければ広げる */
const REACH = [1500, 2700]; const NEAR = 900;
export function railUrl(a: RailAsk, page?: string, reach = REACH[0]!): string {
  const q = new URLSearchParams({ fromPlace: spot(a.from, a.blur?.from), toPlace: spot(a.to, a.blur?.to), time: new Date(a.at).toISOString().slice(0, 19) + 'Z', numItineraries: '8', language: 'ja', pedestrianSpeed: (a.kmh / 3.6).toFixed(2), maxPreTransitTime: String(a.near === 'from' && reach === REACH[0] ? NEAR : reach), maxPostTransitTime: String(a.near === 'to' && reach === REACH[0] ? NEAR : reach) });
  if (a.by === 'arr') q.set('arriveBy', 'true'); if (a.local) q.set('transitModes', GROUND); if (page) q.set('pageCursor', page); return `${API}?${q}`;
}

// ───────── 取ってきて、覚えておく
const KEY = 'tabimeguri:rail'; const ROOM = 350_000; const place = (a: RailAsk) => `${spot(a.from)}|${spot(a.to)}`;
/** 登録した路線を直したら、調べ直す */ const mark = () => (getState().lines ?? []).map((l) => `|${l.id}${l.t}`).join('');
const keyOf = (a: RailAsk) => `${place(a)}|${Math.floor(a.at / MIN)}|${a.by}|${a.local ? 1 : 0}|${a.kmh}${mark()}`;
type Known = RailAnswer | RailFail; const known = new Map<string, Known>(); const busy = new Set<string>();
let version = 0; const subs = new Set<() => void>(); const emit = () => { version++; subs.forEach((f) => f()); }; const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
type Saved = [string, RailTrip[]]; const good = (t: RailTrip) => Array.isArray(t?.legs) && t.legs.every((l) => Array.isArray(l.path) && Array.isArray(l.mid) && l.mid.every((m) => Number.isFinite(m?.lat)) && typeof l.agency === 'string' && Number.isFinite(l.from?.t)) && Number.isFinite(t.dep + t.arr);
function saved(): Saved[] { try { const j: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(j) ? j.filter((x): x is Saved => typeof x?.[0] === 'string' && Array.isArray(x[1]) && x[1].length > 0 && x[1].every(good)) : []; } catch { return []; } }
/** 地下や山あいでも見返せるよう、最近の結果を端末に残す */
function keep(a: RailAsk, trips: RailTrip[]) {
  const k = place(a); const out: string[] = []; let n = 0; for (const e of [[k, trips] as Saved, ...saved().filter((x) => x[0] !== k)]) { const t = JSON.stringify(e); n += t.length; if (n > ROOM || out.length > 5) break; out.push(t); }
  try { localStorage.setItem(KEY, `[${out.join(',')}]`); } catch { try { localStorage.removeItem(KEY); } catch { /* 保存できない環境 */ } }
}
let finder: Promise<Finder | null> | null = null;
/** 歩いて1時間半までの近さなのに、歩く3倍を超える時間がかかる便(遠くまで行って戻ってくるもの)は外す */
export function noDetour(trips: RailTrip[], a: Pick<RailAsk, 'from' | 'to' | 'kmh'>): RailTrip[] {
  const foot = ((distanceKm(a.from, a.to) * 1.3) / a.kmh) * 60 * MIN; return foot > 90 * MIN ? trips : trips.filter((t) => t.arr - t.dep <= Math.max(60 * MIN, foot * 3));
}
const loadFinder = () => (finder ??= fetch('/data/lines.json').then((r) => { if (!r.ok) throw new Error(); return r.json() as Promise<Lines>; }).then(lineFinder).catch(() => { finder = null; return null; }));
type Got = { plan: RawPlan; trips: RailTrip[]; wide: number } | RailFail;
async function call(a: RailAsk, page?: string, wide = 0): Promise<Got> {
  try {
    const find = loadFinder(); const r = await fetch(railUrl(a, page, REACH[wide]), { signal: AbortSignal.timeout(25_000), credentials: 'omit' }); if (r.status === 429 || r.status === 503) return 'busy'; const plan = (await r.json()) as RawPlan;
    if (!r.ok) return /outside of loaded timetable/.test(plan.error ?? '') ? 'out' : 'net'; const trips = noDetour(readPlan(plan, await find), a); return trips.length || page || wide === REACH.length - 1 ? { plan, trips, wide } : await call(a, undefined, wide + 1);
  } catch { return 'net'; }
}
function settle(a: RailAsk, k: string, got: Got, dir?: 'prev' | 'next') {
  const was = known.get(k); const old = typeof was === 'object' ? was : null;
  if (typeof got === 'string') { if (!old) { const past = got === 'net' || got === 'busy' ? saved().find((x) => x[0] === place(a))?.[1] : undefined; known.set(k, past ? { trips: past, old: true } : got); } }
  else {
    const free = a.local ? got.trips.filter((t) => !t.paid) : got.trips; const onlyPaid = a.local && !free.length && got.trips.length > 0 && !old; const trips = tidyMore(old?.trips ?? [], onlyPaid ? got.trips : free);
    if (!trips.length) known.set(k, 'none'); else { known.set(k, { trips, wide: got.wide, onlyPaid: onlyPaid || old?.onlyPaid || undefined, prev: dir === 'next' ? old?.prev : got.plan.previousPageCursor, next: dir === 'prev' ? old?.next : got.plan.nextPageCursor }); if (!dir) keep(a, trips); }
  }
  if (known.size > 40) known.delete(known.keys().next().value!);
}
/** 続きを足すときは、もう見えている便を消さない */
const tidyMore = (a: RailTrip[], b: RailTrip[]) => { const ids = new Set(a.map((t) => t.id)); return [...a, ...b.filter((t) => !ids.has(t.id))].sort((x, y) => x.dep - y.dep || x.arr - y.arr); };
async function look(a: RailAsk, dir?: 'prev' | 'next') {
  const k = keyOf(a); if (busy.has(k)) return; const was = known.get(k); const page = dir && typeof was === 'object' ? was[dir] : undefined; if (dir && !page) return;
  busy.add(k); emit(); const [t0, t1] = span(a); const [rail, own] = await Promise.all([call(a, page, typeof was === 'object' ? was.wide : undefined), dir ? [] : busOnly(a, t0, t1)]); const got = await addBus(a, rail, own, !!dir); busy.delete(k); settle(a, k, got, dir); emit();
}
/** 時刻表に入っていないバスの便を足す。先の時刻を調べたときは、その時間のぶんだけ */
async function addBus(a: RailAsk, got: Got, own: RailTrip[], page: boolean): Promise<Got> {
  if (typeof got === 'string') return got === 'out' && own.length ? { plan: {}, trips: tidy(own), wide: 0 } : got; const { trips } = got;
  if (page) { if (!trips.length) return got; own = await busOnly({ ...a, by: 'dep' }, trips[0]!.dep, trips.at(-1)!.dep); }
  const more = await busJoined(a, trips, page ? null : async (x) => { const r = await call(x); return typeof r === 'string' ? [] : r.trips; }).catch(() => []); if (!trips.length && !own.length && !more.length && !page) own = await busOnly(a, ...span(a), true); return own.length || more.length ? { ...got, trips: tidy(merged(trips, [...own, ...more])) } : got;
}
export interface RailState { answer: RailAnswer | RailFail | undefined; busy: boolean; more: (dir: 'prev' | 'next') => void; again: () => void }
/** 同じ区間を少しあとの時刻で開き直したときは、もう調べてある便で足りれば、それを使う */
function reuse(a: RailAsk): boolean {
  if (a.by !== 'dep') return false; const head = `${place(a)}|`; const tail = `|dep|${a.local ? 1 : 0}|${a.kmh}${mark()}`;
  for (const [k, v] of known) {
    if (typeof v !== 'object' || v.old || !k.startsWith(head) || !k.endsWith(tail)) continue; const from = Number(k.slice(head.length, -tail.length)) * MIN; if (!(from <= a.at && a.at - from < 3 * 3_600_000)) continue;
    if (v.trips.filter((t) => t.dep >= a.at).length >= 4) { known.set(keyOf(a), v); return true; }
  }
  return false;
}
export function useRail(ask: RailAsk | null): RailState {
  useSyncExternalStore(subscribe, () => version); useStore(); const k = ask ? keyOf(ask) : '';
  useEffect(() => { if (ask && !known.has(k)) { if (reuse(ask)) emit(); else void look(ask); } }, [k]);
  const more = useCallback((dir: 'prev' | 'next') => { if (ask) void look(ask, dir); }, [k]); const again = useCallback(() => { if (ask) { known.delete(k); void look(ask); } }, [k]);
  return { answer: k ? known.get(k) : undefined, busy: busy.has(k), more, again };
}
/** 30秒ごとの今。もう出た便を薄くするのに使う */
export function useNow(): number { const [n, set] = useState(() => Date.now()); useEffect(() => { const t = setInterval(() => set(Date.now()), 30_000); return () => clearInterval(t); }, []); return n; }

/** 新幹線や特急を使わない便も調べてあれば、いっしょに並べる */
function joined(a: RailState, b: RailState): RailState {
  const x = a.answer; const y = b.answer; return typeof x !== 'object' || typeof y !== 'object' ? { ...a, busy: a.busy || b.busy } : { ...a, busy: a.busy || b.busy, answer: { ...x, trips: tidyMore(x.trips, y.trips) } };
}
/** 最安を選んだときだけ、新幹線や特急を使わない便も調べて比べる */
export function useRailSorted(ask: RailAsk | null, sort: RailSort): RailState {
  const main = useRail(ask); const both = sort === 'cheap' && !!ask && !ask.local; const slow = useRail(both ? { ...ask, local: true } : null); return useMemo(() => (both ? joined(main, slow) : main), [main.answer, main.busy, main.more, slow.answer, slow.busy, both]);
}

// ───────── 駅の発車案内
export interface Board { key: string; line: string; sub: string; head: string; color: string; agency: string; times: number[] }
interface RawTime { place?: RawStop; mode?: string; headsign?: string; tripTo?: RawStop; agencyName?: string; routeType?: number; routeShortName?: string; routeLongName?: string; routeColor?: string; cancelled?: boolean }
const TRAINS = 'HIGHSPEED_RAIL,LONG_DISTANCE,NIGHT_RAIL,REGIONAL_RAIL,REGIONAL_FAST_RAIL,SUBURBAN,SUBWAY,TRAM,FUNICULAR,AERIAL_LIFT,FERRY';
/** 同じ路線、同じ行き先の便をまとめ、早く出る順に並べる */
export function readBoard(d: { stopTimes?: RawTime[] }, find: Finder | null): Board[] {
  const by = new Map<string, Board>();
  for (const s of d.stopTimes ?? []) {
    const at = s.place?.departure; if (!at || !s.place || !s.tripTo || s.cancelled || bare(s.tripTo.name ?? '') === bare(s.place.name ?? '')) continue; const t = Date.parse(at); if (!Number.isFinite(t)) continue;
    const l = toLeg({ mode: s.mode ?? '', from: s.place, to: s.tripTo, startTime: at, endTime: at, headsign: s.headsign, routeColor: s.routeColor, routeType: s.routeType, agencyName: s.agencyName, routeShortName: s.routeShortName, routeLongName: s.routeLongName }, find); if (l.icon === 'bus') continue;
    const named = /\d+号$/.test(l.line); const line = named ? l.line.replace(/\s*\d+号$/, '') : l.line; const head = l.head || l.to.name; const key = `${line}|${l.sub}|${head}`; const old = by.get(key);
    if (old) { if (!old.times.includes(t)) old.times.push(t); } else by.set(key, { key, line, sub: l.sub, head, color: l.color, agency: l.agency, times: [t] });
  }
  return [...by.values()].map((b) => ({ ...b, times: b.times.sort((x, y) => x - y) })).sort((a, b) => a.times[0]! - b.times[0]!);
}
const boards = new Map<string, { at: number; list: Board[] }>();
/** この駅からこれから出る電車。2分以内に調べたものは使い回す */
export async function board(p: LatLon): Promise<Board[]> {
  const k = spot(p); const old = boards.get(k); if (old && Date.now() - old.at < 2 * MIN) return old.list;
  const toyama = Math.abs(p.lat - 36.71) < 0.06 && Math.abs(p.lon - 137.22) < 0.05;  // 市内電車がバスという種類で入っている
  const q = new URLSearchParams({ center: spot(p), radius: '260', time: new Date().toISOString().slice(0, 16) + ':00Z', n: toyama ? '150' : '60', language: 'ja', mode: toyama ? `${TRAINS},BUS` : TRAINS });
  const r = await fetch(`https://api.transitous.org/api/v5/stoptimes?${q}`, { signal: AbortSignal.timeout(20_000), credentials: 'omit' }); if (!r.ok) throw new Error(String(r.status));
  const list = readBoard((await r.json()) as { stopTimes?: RawTime[] }, await loadFinder()); boards.set(k, { at: Date.now(), list }); return list;
}
/** その名前の駅を通る路線 */
export async function linesAt(name: string): Promise<string[]> {
  const d = await fetch('/data/lines.json').then((r) => (r.ok ? (r.json() as Promise<Lines>) : null)).catch(() => null); if (!d) return []; const k = bare(name).replace(/駅$/, '');
  return [...new Set(d.l.filter(([, , s]) => s.some((n) => bare(d.s[n]!) === k)).map(([op, line]) => (op === 'JR' ? `JR${line}` : line.startsWith(op) ? line : `${op} ${line}`)))];
}
