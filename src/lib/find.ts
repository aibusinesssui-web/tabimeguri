import { safeUrl } from './data';
import { distanceKm } from './geo';
import { kindOf } from './places';
import type { Shop, ShopKind } from './shops';
import type { LatLon } from './types';

/** 全国の場所を名前や種類で探す。データは scripts/build_places.py が作る。言葉は外のサービスに送らない */
export interface FindIndex { version: string; count: number; /** 名前、区分(@が付くものは ShopKind)、目立ちやすさ */ kinds: [string, string, number?][]; muni: string[]; tiles: string[]; cuts: string[]; many: string[] }
export interface RawFamous { kinds: string[]; n: string[]; a: Record<string, string[]>; r: string[]; y: number[]; x: number[]; s: number[]; k: number[]; m: number[]; i: (number | string)[] }
export interface Found extends Shop { /** 知名度 0〜1 */ fame: number; /** 別の呼び名 */ also?: string[]; read?: string; /** 探すときの見出し。1度作ったら使い回す */ keys?: string[]; /** 見どころの番号(spots.json の順)か、厳選スポットのID */ spot?: number | string }

/** 一覧のほかは、版の番号を付けて読む。データを作り直したとき、古い控えと混ざらないようにするため */
const path = (f: string, v = '') => `${import.meta.env.BASE_URL}data/find/${f}${v && `?v=${v}`}`;
const json = async <T,>(f: string, v = '') => { const r = await fetch(path(f, v)); if (!r.ok || !/json/.test(r.headers.get('content-type') ?? 'json')) throw new Error(f); return r.json() as Promise<T>; };
const once = <T,>(get: () => Promise<T>) => { let p: Promise<T> | null = null; return () => (p ??= get().catch((e: unknown) => { p = null; throw e; })); };
export const loadFind = once(() => json<FindIndex>('index.json'));

const OLD = [...'圓國瀧眞寶實顯廣應觀藥淨靈櫻澤濱齋萬壽鐵嚴禪榮會學縣惠豐鹽彌燈邊與傳佛來德黑髙﨑稻證龜龍樂莊總淵渕嶽嶋']; const NEW = [...'円国滝真宝実顕広応観薬浄霊桜沢浜斎万寿鉄厳禅栄会学県恵豊塩弥灯辺与伝仏来徳黒高崎稲証亀竜楽荘総渕渕岳島']; const MODERN = new Map(OLD.map((c, i) => [c, NEW[i]!])); const OLDS = new RegExp(`[${OLD.join('')}]`, 'g');
/** 探すときの見出し。scripts/names.py の fold と同じ規則にする */
export const findKey = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\s・·,、。「」『』()[\]【】〈〉《》\-‐～~'’.&!！/]/g, '').replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 96)).replace(OLDS, (c) => MODERN.get(c)!).replaceAll('ヶ', 'ケ');
/** 読みを比べるとき、濁点と小さい字の違いは気にしない(きよみずてら、きよみずでら) */
export const readKey = (s: string) => findKey(s).normalize('NFD').replace(/[\u3099\u309a]/g, '').normalize('NFC').replace(/[ァィゥェォッャュョヮ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 1)).replaceAll('ヲ', 'オ');

const kindAt = (idx: FindIndex, i: number): { label: string; kind: ShopKind; group?: string; w: number } => { const [label, g, w] = idx.kinds[i] ?? ['施設', '@etc', 1]; return g.startsWith('@') ? { label, kind: g.slice(1) as ShopKind, w: w ?? 1 } : { label, kind: kindOf(g), group: g, w: 1 }; };
const idOf = (name: string, lat: number, lon: number) => `p:${name}@${lat.toFixed(4)},${lon.toFixed(4)}`;

/** 空港の地点は敷地の真ん中(滑走路のそば)にあることが多い。駅のある空港は、旅客ターミナルの駅の位置にする(stations.json と同じ座標) */
const TERMINAL: Record<string, [number, number]> = { 関西国際空港: [34.43579, 135.24354], 新千歳空港: [42.78781, 141.68088], 福岡空港: [33.59732, 130.44819], 那覇空港: [26.20649, 127.65221], 大阪国際空港: [34.79138, 135.44201], 神戸空港: [34.63727, 135.2291], 宮崎空港: [31.87246, 131.44016], 仙台空港: [38.13716, 140.92901], 仙台国際空港: [38.13716, 140.92901] };
const seat = (name: string, label: string, lat: number, lon: number) => { const t = label === '空港' ? TERMINAL[name] : undefined; return t && distanceKm({ lat, lon }, { lat: t[0], lon: t[1] }) < 4 ? { lat: t[0], lon: t[1] } : { lat, lon }; };

/** 一覧の1行。名前、位置(36進)、種類、市区町村、当てはまった別の呼び名 */
export function readLine(l: string, idx: FindIndex): Found | null {
  const [name, at, k, m, alias] = l.split('\t'); if (!name || !at || !k) return null;
  const lat = 20 + parseInt(at.slice(0, 5), 36) / 1e5; const lon = 120 + parseInt(at.slice(5), 36) / 1e5; const d = kindAt(idx, parseInt(k, 36)); if (!(lat > 20 && lon > 120)) return null;
  return { id: idOf(name, lat, lon), name, ...seat(name, d.label, lat, lon), kind: d.kind, label: d.label, ...(d.group ? { group: d.group } : {}), area: idx.muni[parseInt(m ?? '', 36)] ?? '', fame: d.w * 0.06, ...(alias ? { also: [alias] } : {}) };
}
/** 見出しで始まる場所が入っているファイル */
export function chunksFor(key: string, idx: Pick<FindIndex, 'cuts' | 'many'>): string[] {
  const { cuts } = idx; const upto = (k: string) => { let a = 0; let b = cuts.length; while (a < b) { const c = (a + b) >> 1; if (cuts[c]! < k) a = c + 1; else b = c; } return a; };
  if (!key || !cuts.length) return []; const hi = Math.max(0, upto(`${key}\uffff`) - 1); const lo = Math.max(0, upto(key) - 1);
  if (hi - lo <= 2) return Array.from({ length: hi - lo + 1 }, (_, i) => `n-${lo + i}`);
  return idx.many.includes(key) ? [`s-${key.codePointAt(0)! % 64}`] : [`n-${lo}`, `n-${lo + 1}`, `n-${lo + 2}`];
}
const kept = new Map<string, Promise<unknown>>();
const keep = <T,>(k: string, get: () => Promise<T>): Promise<T> => { let p = kept.get(k) as Promise<T> | undefined; kept.delete(k); p ??= get().catch((e: unknown) => { kept.delete(k); throw e; }); kept.set(k, p); if (kept.size > 60) kept.delete(kept.keys().next().value!); return p; };
const linesOf = (f: string, key: string, v: string): Promise<string[]> => f.startsWith('s-') ? keep(f, () => json<Record<string, string[]>>(`${f}.json`, v)).then((j) => j[key] ?? [])
  : keep(f, async () => { const r = await fetch(path(`${f}.txt`, v)); if (!r.ok || !/plain/.test(r.headers.get('content-type') ?? 'plain')) throw new Error(f); return (await r.text()).split('\n'); });
/** 全国から、名前か別の呼び名が合うもの。つなげた言葉と、長い言葉2つの見出しで読み、すべての言葉に合うものだけを残す */
export async function byName(words: string[]): Promise<Found[]> {
  const idx = await loadFind(); const keys = [...new Set([words.join(''), ...[...words].sort((a, b) => b.length - a.length).slice(0, 2)])].filter((k) => k.length > 1); const out = new Map<string, Found>();
  await Promise.all(keys.map(async (key) => { for (const f of chunksFor(key.slice(0, 24), idx)) for (const l of await linesOf(f, key.slice(0, 24), idx.version)) {
    if (!findKey(l).includes(key)) continue; const x = readLine(l, idx); if (x && matches(x, words) && (!out.has(x.id) || x.also)) out.set(x.id, x);
  } }));
  return [...out.values()];
}

const lonOf = (x: number, z: number) => (x / 2 ** z) * 360 - 180; const latOf = (y: number, z: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;
/** 中心から km 以内にかかる区切り。近い順 */
export function tilesNear(p: LatLon, km: number, tiles: readonly string[]): string[] {
  const dy = km / 111; const dx = dy / Math.cos((p.lat * Math.PI) / 180); const out: [number, string][] = [];
  for (const t of tiles) {
    const [z, x, y] = t.split('-').map(Number) as [number, number, number]; const w = lonOf(x, z); const e = lonOf(x + 1, z); if (w > p.lon + dx || e < p.lon - dx) continue;
    const n = latOf(y, z); const s = latOf(y + 1, z); if (s > p.lat + dy || n < p.lat - dy) continue;
    out.push([distanceKm(p, { lat: Math.max(s, Math.min(n, p.lat)), lon: Math.max(w, Math.min(e, p.lon)) }), t]);
  }
  return out.sort((a, b) => a[0] - b[0]).map((o) => o[1]);
}
interface RawPlaces { o: [number, number]; n: string[]; y: number[]; x: number[]; k: number[]; w: Record<string, string>; t: Record<string, string> }
const tile = (t: string, idx: FindIndex) => keep(`t-${t}`, async () => { const j = await json<RawPlaces>(`t-${t}.json`, idx.version); return j.n.map((name, i): Found => { const lat = (j.o[0] + j.y[i]!) / 1e5; const lon = (j.o[1] + j.x[i]!) / 1e5; const d = kindAt(idx, j.k[i]!); return { id: idOf(name, lat, lon), name, ...seat(name, d.label, lat, lon), kind: d.kind, label: d.label, web: safeUrl(j.w[i]), tel: j.t[i], fame: d.w * 0.06 }; }); });
/** まわりの場所(飲食店と宿を除く)。混んだ所では、読む量が増えすぎない範囲までにする */
export async function placesNear(p: LatLon, km: number, max = 9): Promise<Found[]> { const idx = await loadFind(); return (await Promise.all(tilesNear(p, km, idx.tiles).slice(0, max).map((t) => tile(t, idx)))).flat(); }

export const loadFamous = once(async () => {
  const idx = await loadFind(); const j = await json<RawFamous>('famous.json', idx.version); const kind = new Map(idx.kinds.map((_, i) => { const d = kindAt(idx, i); return [d.label, d] as const; }));
  return j.n.map((name, i): Found => { const lat = j.y[i]! / 1e5; const lon = j.x[i]! / 1e5; const label = j.kinds[j.k[i]!]!; const d = kind.get(label); const sp = j.i[i]!;
    return { id: idOf(name, lat, lon), name, ...seat(name, label, lat, lon), kind: d?.kind ?? 'etc', label, ...(d?.group ? { group: d.group } : {}), area: idx.muni[j.m[i]!] ?? '', fame: 0.15 + (j.s[i]! / 99) * 0.85, also: j.a[i], ...(j.r[i] ? { read: j.r[i] } : {}), ...(sp !== -1 ? { spot: sp } : {}) }; });
});

/** 種類の言葉。ふだんの言い方も受ける */
const SORTS: [string, string][] = [
  ['コンビニ コンビニエンスストア', 'コンビニ'], ['スーパー スーパーマーケット', 'スーパー'], ['病院', '病院'], ['医者', 'クリニック 病院'], ['クリニック 診療所 医院 内科', 'クリニック'], ['歯医者 歯科 歯科医院', '歯科'], ['眼科 目医者', '眼科'], ['小児科', '小児科'], ['薬局 ドラッグストア 薬屋 くすり', '薬局 ドラッグストア'], ['整骨院 接骨院 整体 鍼灸', '整骨・鍼灸'], ['動物病院', '動物病院'],
  ['駐車場 パーキング コインパーキング', '駐車場'], ['ガソリンスタンド ガソスタ ガソリン 給油所 給油', 'ガソリンスタンド'], ['充電スタンド 充電 ev充電 急速充電', '充電スタンド'], ['レンタカー', 'レンタカー'], ['駐輪場', '駐輪場'], ['シェアサイクル レンタサイクル レンタル自転車', 'シェアサイクル'], ['洗車 洗車場', '洗車場'], ['バス停 バス停留所 バス乗り場', 'バス停 バスターミナル'], ['空港', '空港'], ['サービスエリア sa', 'サービスエリア'], ['パーキングエリア pa', 'パーキングエリア'], ['インター インターチェンジ ic', 'インターチェンジ'], ['道の駅', '道の駅'],
  ['銀行', '銀行'], ['atm', 'ATM 銀行'], ['郵便局', '郵便局'], ['トイレ お手洗い 公衆トイレ', 'トイレ'], ['交番 警察 警察署', '警察署・交番'], ['消防署', '消防署'], ['市役所 区役所 役所 役場 町役場 村役場 県庁', '役所'], ['図書館', '図書館'], ['公園', '公園'], ['公民館', '公民館'],
  ['ショッピングモール モール ショッピングセンター', 'ショッピングモール'], ['アウトレット', 'アウトレット'], ['デパート 百貨店', '百貨店'], ['本屋 書店', '書店'], ['服屋 洋服', '衣料品店'], ['電気屋 家電 家電量販店 電器店', '家電量販店'], ['ホームセンター', 'ホームセンター'], ['100均 百均 百円ショップ 100円ショップ', 'ディスカウントストア'], ['花屋', '花店'], ['酒屋', '酒店'], ['お土産 おみやげ 土産物屋', 'みやげ・贈り物'], ['眼鏡屋 メガネ屋', '眼鏡店'], ['自転車屋', '自転車店'],
  ['映画館', '映画館'], ['カラオケ', 'カラオケ'], ['ゲーセン ゲームセンター', 'ゲームセンター'], ['銭湯 スーパー銭湯 日帰り温泉 サウナ', '温浴施設'], ['ジム スポーツジム', 'ジム'], ['プール', 'プール'], ['美容院 美容室 床屋 理容室', '美容室・サロン'], ['コインランドリー クリーニング クリーニング屋', 'クリーニング・コインランドリー'], ['ネカフェ ネットカフェ 漫画喫茶 まんが喫茶', 'ネットカフェ'], ['ゴルフ場', 'ゴルフ場'], ['スキー場', 'スキー場'], ['大学', '大学'], ['高校', '高校'], ['中学校', '中学校'], ['小学校', '小学校'], ['保育園 幼稚園', '幼稚園・保育園'], ['教会', '教会'],
];
const SORT = new Map(SORTS.flatMap(([w, l]) => w.split(' ').map((x) => [findKey(x), l.split(' ')] as const)));
/** 「近くのコンビニ」のような前置きを外す */
export const bareWord = (t: string) => t.trim().replace(/^(?:近く|ちかく|最寄り|もより|付近|周辺|この辺り?|この近く)の?[\s\u3000]*/, '') || t.trim();
export const sortOf = (t: string): string[] | null => SORT.get(findKey(t)) ?? null;
/** 種類で探しているときに当てはまるか。コインランドリーのように、大きな種類の中を言葉でさらに分けるもの */
const HALL: Record<string, RegExp> = { 市役所: /市役所$/, 区役所: /区役所$/, 役所: /役所$|役場$/, 役場: /役場$/, 町役場: /町役場$/, 村役場: /村役場$/, 県庁: /[県府都道]庁/ };
export const isSort = (x: Shop, word: string, labels: string[]) => labels.includes(x.label) && (HALL[findKey(word)]?.test(findKey(x.name)) ?? true) && (!/^(コインランドリー|100キン|百均|サウナ)$/.test(findKey(word)) || findKey(x.name).includes(findKey(word)) || (/キン/.test(findKey(word)) && /ダイソー|セリア|キャンドゥ|ワッツ/.test(findKey(x.name))));

export const keysOf = (x: Pick<Found, 'name' | 'also' | 'keys'>) => (x.keys ??= [findKey(x.name), ...(x.also ?? []).map(findKey)]);
/** 打った言葉との合い方 0〜1。複数の言葉は、名前か地域か種類にすべて含まれていること */
export function match(x: Pick<Found, 'name' | 'also' | 'read' | 'area' | 'label' | 'keys'>, words: string[]): number {
  if (!words.length) return 0; const names = keysOf(x); const n = names[0]!; const all = words.join('');
  // 「イオン」で「ライオンズ」を拾わないよう、カタカナの途中から始まるものは弱くする
  const one = (k: string, a: string) => { if (a === k || a === `${k}駅`.replace('駅駅', '駅')) return 1; const i = a.indexOf(k); return i < 0 ? 0 : i === 0 ? 0.72 : /[ァ-ヶー]/.test(k[0]!) && /[ァ-ヶー]/.test(a[i - 1]!) ? 0.2 : 0.5; };
  const other = (k: string, a: string) => { const s = one(k, a); return s === 1 ? 0.92 : s * 0.4; }; // 別の呼び名は、途中まで合っても当てにならない
  let best = Math.max(one(all, n), ...names.slice(1).map((a) => other(all, a)));
  if (!best && x.read && /^[ァ-ヶー]{2,}$/.test(all)) { const k = readKey(all); const r = readKey(x.read); best = r === k ? 0.95 : r.startsWith(k) ? 0.66 : k.length > 2 && r.includes(k) ? 0.42 : 0; }
  if (best || words.length < 2) return best;
  const rest = findKey(`${x.area ?? ''}${x.label ?? ''}`); const got = words.map((w) => Math.max(one(w, n), ...names.slice(1).map((a) => other(w, a)))); if (words.some((w, i) => !got[i] && !rest.includes(w))) return 0;
  return Math.max(...got) * 0.95;
}
export const matches = (x: Found, words: string[]) => match(x, words) > 0;
/** 並べる順。有名な場所を先に、次に近さ。名前がそっくり同じでも、知られていない遠くの場所は先に出さない */
export function rank(m: number, fame: number, km: number | null, /** 店。遠くの有名な支店より、近くの店を先にする */ shop = false): number {
  const near = km === null ? 0 : 1.1 / (1 + km / 6);
  return m * 2.2 + fame * 5 * Math.min(1, 0.3 + m * 1.4) * (shop && (km ?? 0) > 25 ? 0.4 : 1) + near * (0.4 + m * 0.6);
}
