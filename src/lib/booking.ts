import { safeUrl } from './data';
import type { RakutenKey } from './keys';
import { kindOf } from './places';
import type { Shop } from './shops';
import type { LatLon } from './types';

/** ホットペッパーグルメと楽天トラベル。取った内容は規約に合わせ、画面を開いている間だけ覚えておく */
export class BadKey extends Error {}
const LIFE = 6 * 3600_000; const memo = new Map<string, { t: number; v: Promise<Shop[]> }>();
function once(key: string, get: () => Promise<Shop[]>): Promise<Shop[]> {
  const old = memo.get(key); if (old && Date.now() - old.t < LIFE) return old.v;
  const v = get().catch((e: unknown) => { memo.delete(key); throw e; }); memo.set(key, { t: Date.now(), v }); if (memo.size > 60) memo.delete(memo.keys().next().value!); return v;
}
type Raw = Record<string, unknown>;
const obj = (x: unknown): Raw => (typeof x === 'object' && x !== null && !Array.isArray(x) ? (x as Raw) : {});
const str = (x: unknown) => (typeof x === 'string' ? x.trim() : typeof x === 'number' ? String(x) : '');
const num = (x: unknown) => { const n = typeof x === 'string' && x.trim() ? Number(x) : typeof x === 'number' ? x : NaN; return Number.isFinite(n) && n > 0 ? n : undefined; };
const pic = (x: unknown) => safeUrl(str(x).replace(/^http:/, 'https:'));

export interface HpAsk { open?: boolean; lunch?: boolean }
/** 「3001～4000円」の上限。「30001円～」のように上限がなければ Infinity */
export function budgetTop(name: string): number | undefined {
  const t = name.normalize('NFKC').replace(/,/g, ''); const n = t.match(/\d+/g)?.map(Number); if (!n) return undefined; return /[~〜-]\s*$/.test(t) ? Infinity : Math.max(...n);
}
const HP_GROUP: [RegExp, string][] = [[/居酒屋|バー|バル|カクテル/, 'izakaya'], [/焼肉|ホルモン/, 'meat'], [/ラーメン/, 'ramen'], [/中華|韓国|アジア|エスニック/, 'asia'], [/洋食|イタリアン|フレンチ/, 'western'], [/カフェ|スイーツ/, 'cafe'], [/和食|お好み焼き/, 'washoku']];
export function readHp(body: unknown): Shop[] {
  const r = obj(obj(body).results); if (Array.isArray(r.error)) throw obj(r.error[0]).code === 2000 || str(obj(r.error[0]).code) === '2000' ? new BadKey() : new Error('hotpepper');
  return (Array.isArray(r.shop) ? r.shop : []).map(obj).flatMap((s): Shop[] => {
    const lat = num(s.lat); const lon = num(s.lng); const name = str(s.name); const url = safeUrl(str(obj(s.urls).pc)); if (!lat || !lon || !name || !url) return [];
    const genre = str(obj(s.genre).name); if (/カラオケ/.test(genre)) return []; const group = HP_GROUP.find(([p]) => p.test(genre))?.[1] ?? 'other'; const b = obj(s.budget); const yes = (v: unknown) => /^(あり|利用可|可|営業している|お子様連れ歓迎|お子様連れOK)/.test(str(v));
    const facts = [[s.lunch, '昼も営業'], [s.private_room, '個室あり'], [s.tatami, '座敷あり'], [s.card, 'カード可'], [s.parking, '駐車場あり'], [s.child, '子ども連れ可']].flatMap(([v, t]) => (yes(v) ? [t as string] : [])); const smoke = str(s.non_smoking); if (/全面禁煙/.test(smoke)) facts.push('全席禁煙');
    return [{ id: `p:${name}@${lat.toFixed(4)},${lon.toFixed(4)}`, name, lat, lon, label: genre || '飲食店', group, kind: kindOf(group), hp: { id: str(s.id), genre, catch: str(s.catch), budget: str(b.average) || str(b.name), upto: budgetTop(str(b.name)), open: str(s.open), close: str(s.close), access: str(s.access), photo: pic(obj(obj(s.photo).pc).l), url, facts } }];
  });
}
const RANGE = [0.3, 0.5, 1, 2, 3];
export function searchHp(key: string, at: LatLon, km: number, ask: HpAsk = {}): Promise<Shop[]> {
  const i = RANGE.findIndex((r) => km <= r); const q = new URLSearchParams({ lat: at.lat.toFixed(4), lng: at.lon.toFixed(4), range: String(i < 0 ? 5 : i + 1), count: '100', ...(ask.open ? { is_open_time: 'now' } : {}), ...(ask.lunch ? { lunch: '1' } : {})});
  return once(`h${ask.open ? Math.floor(Date.now() / 900_000) : ''}${q}${key}`, async () => { const r = await fetch(`/api/hotpepper?${q}`, { headers: { 'x-hotpepper-key': key } }); if (!r.ok) throw new Error(String(r.status)); return readHp(await r.json()); });
}

export interface Stay { date: string; out: string; adults: number }
export function readRakuten(body: unknown): Shop[] {
  const hotels = obj(body).hotels; if (!Array.isArray(hotels)) return [];
  return hotels.flatMap((h): Shop[] => {
    const parts = (Array.isArray(h) ? h : Array.isArray(obj(h).hotel) ? (obj(h).hotel as unknown[]) : [h]).map(obj); const b = parts.map((p) => obj(p.hotelBasicInfo)).find((x) => x.hotelName); if (!b) return [];
    const lat = num(b.latitude); const lon = num(b.longitude); const name = str(b.hotelName); const url = safeUrl(str(b.hotelInformationUrl)); if (!lat || !lon || !name || !url) return [];
    const costs = parts.flatMap((p) => (Array.isArray(p.roomInfo) ? p.roomInfo : [])).map((r) => obj(obj(r).dailyCharge)).flatMap((d) => { const n = num(d.total) ?? num(d.rakutenCharge); return n ? [n] : []; });
    const [label, group] = /旅館|温泉|荘$|閣$|亭$|湯/.test(name) ? ['旅館', 'ryokan'] : /民宿|ゲストハウス|ホステル/.test(name) ? ['民宿・ゲストハウス', 'minshuku'] : /ペンション|コテージ|ロッジ|ヴィラ/.test(name) ? ['ペンション・貸別荘', 'pension'] : ['ホテル', 'hotel'];
    return [{ id: `p:${name}@${lat.toFixed(4)},${lon.toFixed(4)}`, name, lat, lon, label: label!, group, kind: 'inn', tel: str(b.telephoneNo).replace(/\D/g, '') || undefined, rk: { id: num(b.hotelNo) ?? 0, min: num(b.hotelMinCharge), price: costs.length ? Math.min(...costs) : undefined, star: num(b.reviewAverage), reviews: num(b.reviewCount), photo: pic(b.hotelImageUrl), url, access: str(b.access), about: str(b.hotelSpecial) } }];
  });
}
/** 日付があれば空いている宿だけ、なければ掲載されている宿を探す。半径は3kmまで */
export function searchRakuten(key: RakutenKey, at: LatLon, km: number, stay?: Stay): Promise<Shop[]> {
  const q = new URLSearchParams({ format: 'json', datumType: '1', hits: '30', latitude: at.lat.toFixed(4), longitude: at.lon.toFixed(4), searchRadius: Math.min(3, Math.max(0.3, km)).toFixed(1), ...(stay ? { checkinDate: stay.date, checkoutDate: stay.out, adultNum: String(stay.adults) } : {}) });
  return once(`r${q}${key.access}`, async () => {
    q.set('applicationId', key.app); q.set('accessKey', key.access); const r = await fetch(`https://openapi.rakuten.co.jp/engine/api/Travel/${stay ? 'VacantHotelSearch/20170426' : 'SimpleHotelSearch/20260731'}?${q}`);
    if (r.status === 404) return []; if (r.status === 401 || r.status === 403) throw new BadKey(); if (!r.ok) throw new Error(String(r.status)); return readRakuten(await r.json());
  });
}
