import { boundsAround, distanceKm, inBounds, type Bounds } from './geo';
import { normalize, searchTerms } from './text';
import type { GroupId, LatLon, Spot, Station } from './types';

export type Renown = 'all' | 'known' | 'hidden';
export interface Filter {
  text: string;
  groups: GroupId[];
  genres: string[];
  radiusKm: number | null;
  origin: 'me' | 'center';
  renown: Renown;
  hideBeen: boolean;
}
export const EMPTY_FILTER: Filter = { text: '', groups: [], genres: [], radiusKm: null, origin: 'me', renown: 'all', hideBeen: false };
export const RADII = [1, 3, 10, 30, 100] as const;

/** 詳細条件(検索語と大分類チップを除く)がいくつ効いているか */
export const activeCount = (f: Filter) =>
  Number(f.radiusKm !== null) + Number(f.genres.length > 0) + Number(f.renown !== 'all') + Number(f.hideBeen);

const textCache = new WeakMap<Spot, string>();
function haystack(s: Spot): string {
  let t = textCache.get(s);
  if (t === undefined) {
    t = normalize([s.name, ...(s.alias ?? [])].join('|')) + '|' + normalize(s.area);
    textCache.set(s, t);
  }
  return t;
}

export interface FilterContext { origin: LatLon | null; been: (id: string) => boolean; hidden: (id: string) => boolean }

/** 有名どころか。穴場はその逆 */
export const isKnown = (s: Spot) => s.pop > 0 || s.fame >= 3;

export function filterSpots(spots: readonly Spot[], f: Filter, ctx: FilterContext): Spot[] {
  const terms = searchTerms(f.text);
  const groups = new Set(f.groups);
  const genres = new Set(f.genres);
  // 細かいジャンルを選んだ大分類はその中だけに絞り、選んでいない大分類は全体を対象にする
  const narrowed = new Set<GroupId>();
  if (genres.size && groups.size) for (const s of spots) if (genres.has(s.genre)) narrowed.add(s.group);
  const o = f.radiusKm !== null ? ctx.origin : null;
  const box = o && f.radiusKm !== null ? boundsAround(o, f.radiusKm) : null;
  return spots.filter((s) => {
    if ((genres.size || groups.size) && !genres.has(s.genre) && (!groups.has(s.group) || narrowed.has(s.group))) return false;
    if (box && (!inBounds(s, box) || distanceKm(o!, s) > f.radiusKm!)) return false;
    if (f.renown === 'known' && !isKnown(s)) return false;
    if (f.renown === 'hidden' && isKnown(s)) return false;
    if (terms.length) {
      const h = haystack(s);
      if (!terms.every((t) => h.includes(t))) return false;
    }
    if (ctx.hidden(s.id)) return false;
    if (f.hideBeen && ctx.been(s.id)) return false;
    return true;
  });
}

export type SortKey = 'renown' | 'near';
/** 並べ替えて先頭の limit 件を返す。10万件でも引っかからないよう、全件は並べ替えない */
export function sortSpots(spots: readonly Spot[], key: SortKey, origin: LatLon | null, text = '', limit = Infinity): Spot[] {
  // 「清水寺 京都」のように地名を足しても、名前と一致した語で評価する
  const qs = [...new Set([normalize(text), ...searchTerms(text)])].filter(Boolean);
  const score = (s: Spot) => {
    const n = qs.length ? normalize(s.name) : '';
    const hit = Math.max(0, ...qs.map((q) => (n === q ? 12 : n.startsWith(q) ? 8 : n.includes(q) ? 6 : 0)));
    return (s.local ? hit * 0.2 - 6 : hit) + s.pop * 10 + s.fame + s.conf * 0.5 + (s.web ? 0.6 : 0);
  };
  const by = key === 'near' && origin
    ? (s: Spot) => distanceKm(origin, s)
    : (s: Spot) => -score(s) + (origin ? Math.min(distanceKm(origin, s), 2000) / 4000 : 0);
  let list = spots.map((s) => [by(s), s] as const);
  if (list.length > limit) {
    const cut = Float64Array.from(list, (e) => e[0]).sort()[limit - 1]!;
    list = list.filter((e) => e[0] <= cut);
  }
  return list.sort((a, b) => a[0] - b[0]).slice(0, limit).map((e) => e[1]);
}

export const withinView = (spots: readonly Spot[], b: Bounds) => spots.filter((s) => inBounds(s, b));

export function searchStations(stations: readonly Station[], text: string, near: LatLon | null, limit = 4): Station[] {
  const q = normalize(text).replace(/駅$/, '');
  if (!q) return [];
  return stations
    .map((s) => {
      const n = normalize(s.name);
      const rank = n === q ? 0 : n.startsWith(q) ? 1 : 9;
      return { s, rank, d: near ? distanceKm(near, s) : 0 };
    })
    .filter((e) => e.rank < 9)
    .sort((a, b) => a.rank - b.rank || a.d - b.d)
    .slice(0, limit)
    .map((e) => e.s);
}

export function nearestStation(stations: readonly Station[], p: LatLon): { station: Station; km: number } | null {
  let best: { station: Station; km: number } | null = null;
  for (const s of stations) {
    if (s.ferry) continue;
    const km = distanceKm(p, s);
    if (!best || km < best.km) best = { station: s, km };
  }
  return best;
}
