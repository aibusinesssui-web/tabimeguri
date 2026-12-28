import { byName, findKey } from './find';
import { distanceKm } from './geo';
import type { LatLon } from './types';

/** 住所から位置を調べる。まず町名と番号まで載った公開の住所データ(デジタル庁のアドレス・ベース・レジストリをGeoloniaが配信)で、
 *  建物の番号(号)までの位置を探す。載っていない町は、国土地理院の検索で番地までの位置を出す。
 *  住所データへ送るのは町名までで、番号は手元で照らし合わせる */
export interface Address extends LatLon { name: string; /** 建物の番号まで位置が分かったか */ exact?: boolean; /** どこまで細かく分かったか。4 建物、3 番地や街区、2 丁目、1 町名、0 市区町村 */ level?: Level; /** 名前で見つけた建物 */ building?: string }
export type Level = 0 | 1 | 2 | 3 | 4;
/** 国土地理院の答えの住所は、分かった所までで終わる。その終わり方で細かさが分かる */
export const levelOf = (title: string): Level => (/号$/.test(title) ? 4 : /番地?$/.test(title) ? 3 : /丁目$/.test(title) ? 2 : /[市区町村]$/.test(title) && /^(?:東京都|北海道|(?:大阪|京都)府|.{2,3}県)(?:.{1,8}郡)?[^市区町村]{1,8}[市区町村](?:[^市区町村]{1,6}区)?$/.test(title) ? 0 : 1);
/** 番号のあとに書かれた建物名。階や部屋の番号は除く */
export function buildingOf(s: string): string {
  const m = /^\d+(?:(?:番地?|号|の|-)\s*\d*)*[\s、,]*(.*)$/.exec(s.normalize('NFKC').replace(HYPHEN, (c, i: number, all: string) => (/\d/.test(all[i - 1] ?? '') ? '-' : c)).trim()); if (!m) return '';
  const b = m[1]!.replace(/[\s]*(?:[A-Z]?-?\d{1,4}(?:-\d+)?(?:号室?|階|F|室)?|\d+階.*)$/i, '').trim(); return findKey(b).length >= 3 ? b : '';
}
/** 一覧に添える、位置の細かさ */
export const placedAt = (h: Address): string => (h.building ? `建物「${h.building}」の位置` : !/[0-9０-９]/.test(h.name) ? '住所' : h.exact ? '住所、号まで' : h.level === 3 ? '住所、番地のあたり' : h.level === 2 ? '住所、丁目の真ん中' : '住所、町の真ん中');
const NEAR = [30, 6, 3, 0.8, 0.4]; // 建物を探す広さ(km)。住所がどこまで分かったかで変える
const lib = () => import('@geolonia/normalize-japanese-addresses').then((m) => { m.config.japaneseAddressesApi = `${location.origin}/api/addr/ja`; return m.normalize; });
const HYPHEN = /[‐‑‒–—―−ー－]/g;
/** 打った住所から、丁目より後の番号を取り出す。「5番34号」も「5-34」にそろえる。建物名や部屋の番号は除く */
export const numberOf = (s: string) => s.normalize('NFKC').replace(HYPHEN, '-').trim().match(/^\d+(?:(?:番地?|号|の|-)\s*\d+)*/)?.[0].replace(/番地?|号|の/g, '-').replace(/-+/g, '-').replace(/-$/, '') ?? '';

async function byTown(q: string) {
  const r = await (await lib())(q); if (r.level < 3 || !r.town) return null; const town = `${r.pref ?? ''}${r.city ?? ''}${r.town}`; const other = r.other ?? ''; const rest = r.addr || numberOf(other); const p = r.point;
  return { town, rest, building: buildingOf(r.addr ? `1 ${other}` : other), at: p ? { lat: p.lat, lon: p.lng, name: town + rest, level: (p.level === 8 && r.addr ? 4 : p.level === 3 ? (/丁目$/.test(town) ? 2 : 1) : 0) as Level } : null };
}
async function rough(q: string): Promise<Address[]> {
  const res = await fetch(`https://msearch.gsi.go.jp/address-search/AddressSearch?q=${encodeURIComponent(q)}`); if (!res.ok) throw new Error('address');
  const j = (await res.json()) as { geometry?: { coordinates?: [number, number] }; properties?: { title?: string } }[]; const out: Address[] = [];
  for (const x of j) { const [lon, lat] = x.geometry?.coordinates ?? []; const name = x.properties?.title; if (typeof lat === 'number' && typeof lon === 'number' && name && !out.some((o) => o.name === name)) out.push({ lat, lon, name, level: levelOf(name) }); if (out.length >= 4) break; } return out;
}
const mark = (a: Address): Address => ({ ...a, ...(a.level === 4 ? { exact: true } : {}) });
/** 建物の名前が、住所の近くに登録されていればその位置を使う。大きな敷地では、番号の位置より建物に合う */
async function building(name: string, at: Address): Promise<Address | null> {
  if (!name) return null; const k = findKey(name); const far = NEAR[at.level ?? 1]!;
  const l = (await byName([k]).catch(() => [])).filter((x) => { const n = findKey(x.name); return (n === k || (n.startsWith(k) && /^(?:本?館|棟|ビル|マンション|\d{1,2}号?[館棟]?|[A-Z][館棟]?)$/i.test(n.slice(k.length)))) && distanceKm(x, at) < far; });
  l.sort((a, b) => Number(findKey(b.name) === k) - Number(findKey(a.name) === k) || distanceKm(a, at) - distanceKm(b, at)); const x = l[0]; return x ? { lat: x.lat, lon: x.lon, name: at.name, level: 4, exact: true, building: x.name } : null;
}
export async function findAddress(q: string): Promise<Address[]> {
  const digits = /[0-9０-９〇一二三四五六七八九十]/.test(q) && q.length >= 5; const e = digits ? await byTown(q).catch(() => null) : null; let list: Address[];
  if (e?.at?.level === 4) list = [mark(e.at)];
  else {
    // 打ったままと、通り名などを除いてそろえた住所の両方で調べ、いちばん細かく分かったものを使う
    const [a, b] = await Promise.all([rough(q).catch((x: unknown) => { if (e?.at) return []; throw x; }), e?.rest ? rough(e.town + e.rest).catch(() => []) : []]);
    const tail = q.replace(/[\s\u3000]+$/, '').slice(-2); const l = a.filter((x) => /[0-9０-９]/.test(q) || x.name.includes(tail));
    if (!e?.rest) list = l.map(mark);
    else { const top = [...b.slice(0, 1), ...l.slice(0, 1), ...(e.at ? [e.at] : [])].filter((x) => !e.at || distanceKm(x, e.at) < 8).sort((x, y) => y.level! - x.level!)[0]; list = top ? [mark({ ...top, name: e.town + e.rest })] : l.map(mark); }
  }
  const b = e?.building && list[0] ? await building(e.building, list[0]) : null; return b ? [b, ...list.slice(0, 1)] : list;
}
/** 住所らしい言葉か。駅や店の名前まで問い合わせないため */
const TOWN = /(?:東京都|北海道|(?:大阪|京都)府|[一-龥]{2,3}県|[一-龥ぁ-んァ-ヶ]{1,7}[市区郡町村])(?![役民立営内])[一-龥ぁ-んァ-ヶ]/;
export const likeAddress = (q: string) => q.length >= 4 && (/丁目|番地|[0-9０-９]+[-‐ー−－][0-9０-９]+/.test(q) || (TOWN.test(q) && !/[\s\u3000]|駅|[寺社宮園院館校店]$/.test(q)));
