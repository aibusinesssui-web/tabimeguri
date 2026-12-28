import { useEffect, useState } from 'react';
import { findAddress, likeAddress, type Address } from './address';
import { safeUrl } from './data';
import { distanceKm, type Bounds } from './geo';
import type { Shop, ShopKind } from './shops';
import type { LatLon } from './types';

/** 全国の飲食店と宿。Overture Maps から作った区切りごとのファイルを、見ている範囲だけ読む */
export type What = 'food' | 'inn';
export interface PlaceIndex { version: string; zoom: { f: number; i: number }; groups: [string, string][]; kinds: [string, string][]; count: [number, number]; tiles: string[] }
export interface RawTile { o: [number, number]; n: string[]; y: number[]; x: number[]; k: number[]; c: number[]; w: Record<string, string>; t: Record<string, string>; /** 営業時間と登録の年月 */ h?: Record<string, [string, string]>; /** 決済方法。営業時間がなければ登録の年月も */ p?: Record<string, string | [string, string]> }
export const INN_GROUPS = ['ryokan', 'hotel', 'minshuku', 'pension', 'camp'];
export const kindOf = (group: string): ShopKind => (INN_GROUPS.includes(group) ? 'inn' : group === 'cafe' || group === 'bread' ? 'cafe' : group === 'izakaya' ? 'bar' : 'food');

const osm = (h?: [string, string], p?: string | [string, string]): Pick<Shop, 'hours' | 'pay' | 'asOf'> => (h || p ? { ...(h ? { hours: h[0] } : {}), ...(p ? { pay: typeof p === 'string' ? p : p[0] } : {}), asOf: h?.[1] ?? p![1] } : {});
export function readTile(raw: RawTile, idx: PlaceIndex): Shop[] {
  const chain = new Set(raw.c);
  return raw.n.map((name, i) => {
    const [label, group] = idx.kinds[raw.k[i]!]!; const lat = (raw.o[0] + raw.y[i]!) / 1e5; const lon = (raw.o[1] + raw.x[i]!) / 1e5;
    return { id: `p:${name}@${lat.toFixed(4)},${lon.toFixed(4)}`, name, kind: kindOf(group), label, group, lat, lon, ...(chain.has(i) ? { chain: true } : {}), web: safeUrl(raw.w[i]), tel: raw.t[i], ...osm(raw.h?.[i], raw.p?.[i]) };
  });
}
const col = (lon: number, z: number) => Math.floor(((lon + 180) / 360) * 2 ** z);
const row = (lat: number, z: number) => Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z);
/** 範囲にかかる区切り。多すぎるとき(縮小しすぎ)は null */
export function tilesIn(b: Bounds, what: What, idx: PlaceIndex, max: number): string[] | null {
  const k = what === 'inn' ? 'i' : 'f'; const z = idx.zoom[k]; const [x0, x1, y0, y1] = [col(b.west, z), col(b.east, z), row(b.north, z), row(b.south, z)];
  if ((x1 - x0 + 1) * (y1 - y0 + 1) > max) return null;
  const have = known(idx); const out: string[] = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const t = `${k}-${x}-${y}`; if (have.has(t)) out.push(t); }
  return out;
}
const sets = new WeakMap<PlaceIndex, Set<string>>();
const known = (idx: PlaceIndex) => { let s = sets.get(idx); if (!s) { s = new Set(idx.tiles); sets.set(idx, s); } return s; };

const json = async <T,>(f: string) => { const r = await fetch(`${import.meta.env.BASE_URL}data/shops/${f}.json`); if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<T>; };
let index: Promise<PlaceIndex> | null = null;
export const loadIndex = () => (index ??= json<PlaceIndex>('index').catch((e: unknown) => { index = null; throw e; }));
const kept = new Map<string, Promise<Shop[]>>();
async function loadTile(t: string, idx: PlaceIndex): Promise<Shop[]> {
  let p = kept.get(t); kept.delete(t);
  p ??= json<RawTile>(t).then((r) => readTile(r, idx)).catch((e: unknown) => { kept.delete(t); throw e; });
  kept.set(t, p); if (kept.size > 40) kept.delete(kept.keys().next().value!); return p;
}
export const around = (p: LatLon, km: number): Bounds => { const y = km / 111; const x = y / Math.cos((p.lat * Math.PI) / 180); return { south: p.lat - y, north: p.lat + y, west: p.lon - x, east: p.lon + x }; };
const MAX = { food: 9, inn: 8 };
export async function placesIn(b: Bounds, what: What): Promise<Shop[] | null> {
  const idx = await loadIndex(); const t = tilesIn(b, what, idx, MAX[what]); if (!t) return null;
  return (await Promise.all(t.map((x) => loadTile(x, idx)))).flat().filter((s) => s.lat >= b.south && s.lat <= b.north && s.lon >= b.west && s.lon <= b.east);
}

/** 全角と半角、記号の違いをならす */
/** 店のふだんの呼び名。店の名前はこちらの書き方で登録されている */
const NICK: Record<string, string> = { スタバ: 'スターバックス', マック: 'マクドナルド', マクド: 'マクドナルド', ケンタ: 'ケンタッキー', ミスド: 'ミスタードーナツ', サイゼ: 'サイゼリヤ', ロイホ: 'ロイヤルホスト', 吉牛: '吉野家', モス: 'モスバーガー', バーキン: 'バーガーキング', ココイチ: 'coco壱番屋', びくドン: 'びっくりドンキー' };
export const fullName = (word: string) => NICK[word] ?? word;
export const plainName = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\s・·,、。「」『』()[\]【】〈〉《》\-‐～~'’.&!！]/g, '').replaceAll('ヶ', 'ケ');
const pairs = (s: string) => new Set(Array.from({ length: Math.max(1, s.length - 1) }, (_, i) => s.slice(i, i + 2)));
export function sameName(a: string, b: string): boolean {
  const x = plainName(a); const y = plainName(b); if (!x || !y) return false; if (x === y) return true;
  const [s, l] = x.length < y.length ? [x, y] : [y, x]; if (s.length >= 2 && l.includes(s)) return true;
  const p = pairs(x); const q = pairs(y); let n = 0; for (const g of p) if (q.has(g)) n++;
  return (2 * n) / (p.size + q.size) >= 0.6;
}
const digits = (t?: string) => t?.replace(/\D/g, '');
export const samePlace = (a: Shop, b: Shop, km = 0.15) => distanceKm(a, b) < km && (sameName(a.name, b.name) || (!!a.tel && digits(a.tel) === digits(b.tel)));
/** 予約サイトの掲載店を、手元の一覧の同じ店に重ねる。見つからなければ新しい店として足す */
export function merge(base: Shop[], extra: Shop[], km = 0.15): Shop[] {
  if (!extra.length) return base; const out = [...base]; const used = new Set<number>(); const cell = new Map<string, number[]>();
  const at = (p: LatLon, dy = 0, dx = 0) => `${Math.floor(p.lat * 200) + dy},${Math.floor(p.lon * 160) + dx}`;
  base.forEach((s, i) => { const k = at(s); const c = cell.get(k); if (c) c.push(i); else cell.set(k, [i]); });
  for (const e of extra) {
    const near = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].flatMap((dx) => cell.get(at(e, dy, dx)) ?? [])).filter((i) => !used.has(i) && samePlace(base[i]!, e, km)).sort((a, b) => Number(plainName(base[b]!.name) === plainName(e.name)) - Number(plainName(base[a]!.name) === plainName(e.name)) || distanceKm(base[a]!, e) - distanceKm(base[b]!, e));
    const i = near[0]; if (i === undefined) { out.push(e); continue; }
    used.add(i); const b = base[i]!; const vague = b.label === '和食' || b.label === '飲食店' || b.label === '宿';
    out[i] = { ...b, tel: b.tel ?? e.tel, web: b.web ?? e.web, hp: e.hp ?? b.hp, rk: e.rk ?? b.rk, ...(e.asOf && !b.asOf ? { hours: e.hours, pay: e.pay, asOf: e.asOf } : {}), ...(vague && e.label && e.group ? { label: e.label, group: e.group, kind: e.kind } : {}) };
  }
  return out;
}

export type Loaded<T> = { state: 'loading' | 'error' | 'ok'; data?: T };
/** key が変わるたびに読み直す。前の結果は、新しい結果が来るまで残す */
export function useLoad<T>(key: string | null, get: () => Promise<T>, wait = 0): Loaded<T> & { retry: () => void } {
  const [r, set] = useState<Loaded<T> & { key: string | null }>({ state: 'loading', key: null }); const [n, again] = useState(0);
  useEffect(() => {
    if (key === null) { set({ state: 'loading', key: null }); return; } let on = true; set((x) => ({ ...x, state: 'loading' }));
    const t = setTimeout(() => { get().then((data) => { if (on) set({ state: 'ok', data, key }); }).catch(() => { if (on) set((x) => ({ ...x, state: 'error' })); }); }, wait);
    return () => { on = false; clearTimeout(t); };
  }, [key, n]);
  return { state: r.state, data: key === null ? undefined : r.data, retry: () => again((x) => x + 1) };
}

/** 住所の位置を調べる。住所らしい言葉のときだけ問い合わせる */
const NONE: Address[] = [];
export function useAddress(text: string, /** 住所だけを入れる欄では、言葉の形を確かめない */ sure = false): Address[] {
  const q = text.trim(); const r = useLoad((sure ? q.length >= 3 : likeAddress(q)) ? q : null, () => findAddress(q), 500); return r.data ?? NONE;
}
