import type { Dataset } from './data';
import { EMPTY_FILTER, filterSpots, sortSpots } from './filter';
import { findKey, isSort, keysOf, match, rank, sortOf, bareWord, type Found } from './find';
import { distanceKm } from './geo';
import { fullName, plainName } from './places';
import type { Shop } from './shops';
import type { LatLon, Spot, Station } from './types';

/** 検索の候補。見どころは詳しい画面で、ほかの場所と駅は場所の画面で開く */
export interface Hit { key: string; score: number; km: number | null; /** 目立つ所に出すか。残りは「ほかの場所」として控えめに出す */ main: boolean; name: string; lat: number; lon: number; spot?: Spot; place?: Shop; /** 別の呼び名で見つかったとき、その呼び名 */ via?: string }
export interface Ask { /** 種類(コンビニなど)で探しているときの、当てはまる種類の名前 */ sort: string[] | null; word: string; words: string[]; /** 「京都駅 カフェ」の「京都駅」 */ at: { name: string; lat: number; lon: number } | null; /** 種類で、近い順に探すか */ near: boolean }

export const stationPlace = (s: Station): Found => { const name = s.ferry ? s.name : `${s.name}駅`; return { id: `p:${name}@${s.lat.toFixed(4)},${s.lon.toFixed(4)}`, name, kind: 'bus', label: s.ferry ? 'のりば' : '駅', lat: s.lat, lon: s.lon, area: s.pref, fame: 0.12 }; };
const FOOD = new Set(['カフェ', '喫茶店', 'ラーメン', 'うどん', 'そば', '寿司', '焼肉', '居酒屋', 'パン', '食堂', '和食', '洋食', '中華料理', 'カレー', 'ホテル', '旅館', '民宿', 'ランチ', 'ご飯', '食事', 'レストラン', 'スイーツ', 'ケーキ', 'バー', 'とんかつ', 'うなぎ', '天ぷら', 'お好み焼き', '焼鳥'].map(findKey));

/** 打った言葉を読み解く。「場所 種類」のように書かれていたら、その場所のまわりで探す */
export function readAsk(text: string, famous: readonly Found[], stations: readonly Station[]): Ask {
  const t = bareWord(text); const parts = t.split(/[\s\u3000]+/).filter(Boolean); const whole = sortOf(t); const word = fullName(t); const plain = { sort: whole, word, words: (whole ? [word] : parts.map(fullName)).map(findKey).filter(Boolean), at: null, near: !!whole };
  if (whole || parts.length < 2) return plain;
  const placed = (w: string) => { const k = findKey(w); const f = famous.find((x) => { const n = keysOf(x); return n[0] === `${k}駅` || n.includes(k); }); if (f) return f; const s = stations[stationKeys(stations).indexOf(k.replace(/駅$/, ''))]; return s ? stationPlace(s) : null; };
  for (const i of [parts.length - 1, 0]) {
    const w = parts[i]!; const sort = sortOf(w); const rest = parts.filter((_, j) => j !== i).join(''); if (!sort && !FOOD.has(findKey(w))) continue;
    const at = placed(rest); if (at) return { sort, word: fullName(w), words: [findKey(fullName(w))], at: { name: at.name, lat: at.lat, lon: at.lon }, near: true };
  }
  // 「スタバ 京都駅」「ヨドバシ 梅田」のように、駅や地名を添えたもの
  for (const i of [parts.length - 1, 0]) { const w = parts[i]!; const s = placed(w); const rest = parts.filter((_, j) => j !== i).map((x) => findKey(fullName(x))); if (s && (/駅$/.test(s.name) || s.label === '地名') && rest.join('').length > 1) return { ...plain, words: rest, at: { name: s.name, lat: s.lat, lon: s.lon } }; }
  return plain;
}

const keyed = new WeakMap<readonly Station[], string[]>();
const stationKeys = (l: readonly Station[]) => { let k = keyed.get(l); if (!k) keyed.set(l, k = l.map((s) => findKey(s.name))); return k; };
const names = new WeakMap<Dataset, Map<string, Spot[]>>();
/** 見どころを名前で引く表。月ごとの更新で並びが変わっても、同じ場所につながるようにする */
const byNameOf = (ds: Dataset) => { let m = names.get(ds); if (!m) { m = new Map(); for (const s of ds.spots) { const l = m.get(s.name); if (l) l.push(s); else m.set(s.name, [s]); } names.set(ds, m); } return m; };
const localFame = (s: Spot) => (s.local ? 0 : s.pop ? 0.45 + s.pop * 0.12 : 0.03 + (s.fame / 9) * 0.3);
const near = (a: LatLon, b: LatLon, km: number) => Math.abs(a.lat - b.lat) < km / 100 && distanceKm(a, b) < km;
/** 見どころ、よく知られた場所、駅、近くの場所、全国の場所を1つの並びにまとめる */
export function mergeHits(a: Ask, src: { ds: Dataset; famous: readonly Found[]; stations: readonly Station[]; around: readonly Shop[]; wide: readonly Found[] }, from: LatLon | null, limit = 120): Hit[] {
  const { words, sort } = a; const c = a.at ?? from; if (!words.length) return []; const km = (p: LatLon) => (c ? distanceKm(c, p) : null);
  if (a.near) { // 種類で探すときは、近い順
    const w = words[0]!; const food = plainName(a.word); const any = ['ランチ', 'ゴ飯', '食事', 'レストラン'].includes(w);
    const l = [...src.around.filter((x) => (sort ? isSort(x, a.word, sort) : any ? x.kind === 'food' : plainName(x.label) === food || findKey(x.name).includes(w))), ...(sort ? src.famous.filter((x) => x.spot === undefined && isSort(x, a.word, sort)) : [])];
    const out: Hit[] = []; const seen = new Map<string, LatLon[]>();
    for (const [d, x] of l.map((x) => [km(x) ?? 0, x] as const).sort((p, q) => p[0] - q[0])) { const k = findKey(x.name); const s = seen.get(k); if (s?.some((p) => near(p, x, 0.25))) continue; if (s) s.push(x); else seen.set(k, [x]); out.push({ key: x.id, score: 0, km: d, main: true, name: x.name, lat: x.lat, lon: x.lon, place: x }); if (out.length >= limit) break; }
    return out;
  }
  const all: Hit[] = []; const SHOPPY = new Set(['buy', 'food', 'cafe', 'bar']); const base = src.ds.curatedCount;
  const alias = (n: string, also?: readonly string[]) => (match({ name: n, label: '' }, words) ? undefined : also?.find((a) => match({ name: a, label: '' }, words) && !/^[ぁ-ゖァ-ヶー\s]+$/.test(a)));
  const put = (x: { id: string; name: string; lat: number; lon: number }, m: number, fame: number, to: { spot?: Spot; place?: Shop; via?: string }) => { if (m) { const d = km(x); all.push({ key: x.id, score: rank(m, fame, d, !!to.place && SHOPPY.has(to.place.kind)), km: d, main: fame >= 0.3 || (d !== null && d < 3 && m >= 0.7), name: x.name, lat: x.lat, lon: x.lon, ...to }); } };
  const byId = new Map(src.ds.spots.slice(0, base).map((s) => [s.id, s])); const named = byNameOf(src.ds);
  for (const x of src.famous) {
    const m = match(x, words); if (!m) continue; const s = x.spot === undefined ? undefined : typeof x.spot === 'string' ? byId.get(x.spot) : named.get(x.name)?.find((y) => near(x, y, 0.5)); const via = alias(x.name, x.also);
    if (s) put(s, m, Math.max(s.pop ? localFame(s) : 0, x.fame), { spot: s, via }); else put(x, m, x.fame, { place: x, via });
  }
  const spots = filterSpots(src.ds.spots, { ...EMPTY_FILTER, text: a.words.join(' ') }, { origin: null, been: () => false, hidden: () => false });
  for (const s of sortSpots(spots, 'renown', c, a.word, 80)) put(s, match({ name: s.name, also: s.alias, area: s.area, label: '' }, words) || 0.3, localFame(s), { spot: s, via: alias(s.name, s.alias) });
  const sk = stationKeys(src.stations);
  for (const [i, s] of src.stations.entries()) { const k = sk[i]!; const w = words[0]!.replace(/駅$/, ''); if (words.length > 1 ? false : w && k.startsWith(w)) { const p = stationPlace(s); put(p, k === w ? 1 : 0.6, 0.12, { place: p }); } }
  for (const x of src.around) put(x, match({ ...x, label: x.label }, words), 0.05, { place: x });
  for (const x of src.wide) put(x, match(x, words), Math.min(0.2, x.fame), { place: x, via: alias(x.name, x.also) });
  // 同じ場所が別の一覧からも出てきたら、くわしいほう(見どころ、知られた場所、近くの場所の順)だけを残す
  all.sort((p, q) => Number(!!q.spot) - Number(!!p.spot) || q.score - p.score); const seen = new Map<string, Hit[]>(); const aka = new Map<string, Hit[]>(); const out: Hit[] = [];
  for (const h of all) { const k = findKey(h.name).replace(/駅$/, ''); const s = seen.get(k); const r = h.place?.label === '駅' ? 1.2 : 0.4; const o = s?.find((x) => x.key === h.key || near(x, h, r)) ?? (h.spot?.pop || (h.place as Found | undefined)?.spot !== undefined ? undefined : aka.get(k)?.find((x) => near(x, h, 0.8))); if (o) { o.via ??= o.name === h.name ? h.via : undefined; o.score = Math.max(o.score, h.score); o.main ||= h.main; continue; } if (s) s.push(h); else seen.set(k, [h]); out.push(h);
    for (const n of [...(h.spot ? h.spot.alias ?? [] : []), ...((h.place as Found | undefined)?.also ?? []), ...(h.via ? [h.via] : [])]) { const q = findKey(n); const l = aka.get(q); if (l) l.push(h); else aka.set(q, [h]); } }
  // 場所を添えたときは、そのまわりにあるものだけにする
  if (a.at) { const l = out.filter((h) => (h.km ?? 0) < (/駅$/.test(a.at!.name) ? 12 : 60)); if (l.length) out.splice(0, out.length, ...l); }
  // 近くのよく知られた見どころは、遠くにある同じ名前のものより先にする(桜井で「長谷寺」と打ったら、鎌倉ではなく桜井の長谷寺)
  for (const h of out) if (h.spot?.pop && h.km !== null && h.km < 40) { const k = findKey(h.name); for (const o of out) if (o !== h && (o.km ?? 0) > 80 && o.score >= h.score && findKey(o.name) === k) h.score = o.score + 0.01; }
  out.sort((p, q) => q.score - p.score); const l = out.slice(0, limit); let n = 0;
  return l.map((h, i) => { const main = (h.main || i < 2) && n < 8; if (main) n++; return { ...h, main }; });
}
