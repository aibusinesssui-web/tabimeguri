import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error 配信元で動くので、型のない JavaScript のまま置く
import { onRequestGet } from '../../functions/api/hotpepper.js';
import { choose } from '../ui/useEat';
import { startEat } from '../ui/EatPanel';
import { BadKey, budgetTop, readHp, readRakuten } from './booking';
import { readHpKey, readRakutenKey } from './keys';
import { gaps } from './meals';
import { around, merge, readTile, sameName, tilesIn, type PlaceIndex, type RawTile } from './places';
import type { Shop } from './shops';
import { parseState, shopCopy, spotStop } from './store';
import { newDay, schedule, type Stop } from './trip';

const read = <T,>(f: string) => JSON.parse(readFileSync(`public/data/shops/${f}.json`, 'utf8')) as T; const idx = read<PlaceIndex>('index');
const shop = (name: string, lat = 35, lon = 135, o: Partial<Shop> = {}): Shop => ({ id: name, name, lat, lon, kind: 'food', label: '和食', group: 'washoku', ...o });
afterEach(() => vi.unstubAllGlobals());

describe('全国の店と宿のデータ', () => {
  it('高千穂の店が、正しい場所と種類で読める', () => {
    const t = tilesIn(around({ lat: 32.7115, lon: 131.3078 }, 1), 'food', idx, 9)!; const all = t.flatMap((x) => readTile(read<RawTile>(x), idx));
    const s = all.find((x) => x.name === 'そば処天庵')!; expect(s.label).toBe('そば'); expect(s.group).toBe('noodle'); expect(Math.abs(s.lat - 32.71)).toBeLessThan(0.03); expect(all.find((x) => x.name === 'ほっともっと')!.chain).toBe(true);
  });
  it('宿は別の区切りに入り、範囲が広すぎるときは読まない', () => {
    const t = tilesIn(around({ lat: 32.7115, lon: 131.3078 }, 5), 'inn', idx, 8)!; const all = t.flatMap((x) => readTile(read<RawTile>(x), idx)); expect(all.every((s) => s.kind === 'inn')).toBe(true); expect(all.some((s) => s.name === '旅館大和屋')).toBe(true);
    expect(tilesIn(around({ lat: 35.6, lon: 139.7 }, 100), 'food', idx, 9)).toBeNull();
  });
});
describe('同じ店の見分け', () => {
  it('表記のゆれは同じ、別の店は別とみなす', () => { expect(sameName('そば処 天庵', 'そば処天庵')).toBe(true); expect(sameName('居酒屋 神平', '神平')).toBe(true); expect(sameName('竹寿司', '正鮨')).toBe(false); expect(sameName('ラーメン一番', 'ラーメン十八番')).toBe(false); });
  it('重ねても数は増えず、近くにない同名の店は別に足す', () => {
    const hp = { id: 'J1', genre: '居酒屋', catch: '', budget: '', open: '17:00', close: '', access: '', url: 'https://x.jp', facts: [] };
    const r = merge([shop('神平'), shop('さくら')], [shop('居酒屋 神平', 35.0003, 135, { hp, label: '居酒屋', group: 'izakaya', kind: 'bar' }), shop('さくら', 35.01, 135, { hp })]);
    expect(r).toHaveLength(3); expect(r[0]!.hp!.open).toBe('17:00'); expect(r[0]!.label).toBe('居酒屋'); expect(r[1]!.hp).toBeUndefined();
  });
});
describe('予約サイトの応答', () => {
  it('ホットペッパー: 店を読み、キーの誤りは区別する', () => {
    const [s] = readHp({ results: { shop: [{ id: 'J1', name: '天庵', lat: '32.71', lng: '131.31', genre: { name: '和食' }, budget: { name: '3001～4000円', average: '3500円' }, open: '月～金: 11:30～14:00', close: '日', urls: { pc: 'https://www.hotpepper.jp/strJ1/' }, photo: { pc: { l: 'http://imgfp.hotp.jp/a.jpg' } }, lunch: 'あり', card: '利用不可', parking: 'なし' }] } });
    expect(s!.hp).toMatchObject({ upto: 4000, facts: ['昼も営業'], photo: 'https://imgfp.hotp.jp/a.jpg' }); expect(() => readHp({ results: { error: [{ code: 2000, message: 'x' }] } })).toThrow(BadKey); expect(readHp({ results: {} })).toEqual([]);
    expect(readHp({ results: { shop: [{ name: 'x', lat: '32', lng: '131', urls: { pc: 'javascript:alert(1)' } }] } })).toEqual([]); expect([budgetTop('～500円'), budgetTop('30001円～'), budgetTop('')]).toEqual([500, Infinity, undefined]);
  });
  it('楽天: 2通りの形のどちらでも読み、空室は最安を取る', () => {
    const basic = { hotelBasicInfo: { hotelNo: 1, hotelName: '旅館大和屋', latitude: 32.7, longitude: 131.3, hotelInformationUrl: 'https://travel.rakuten.co.jp/HOTEL/1/', hotelMinCharge: 8800, reviewAverage: 4.5, reviewCount: 20 } }; const room = (n: number) => ({ roomInfo: [{ roomBasicInfo: {} }, { dailyCharge: { rakutenCharge: n / 2, total: n } }] });
    for (const h of [{ hotel: [basic, room(24000), room(19000)] }, [basic, room(24000), room(19000)]]) expect(readRakuten({ hotels: [h] })[0]!.rk).toMatchObject({ price: 19000, min: 8800, star: 4.5 });
    expect(readRakuten({ error: 'not_found' })).toEqual([]);
  });
  it('条件: チェーン店・予算・種類・名前', () => {
    const all = [shop('遠い店', 35.01), shop('近い店', 35.001), shop('チェーン', 35, 135, { chain: true }), shop('安い店', 35.002, 135, { hp: { upto: 2000 } as Shop['hp'] })]; const e = startEat('food', '2027-01-16'); const from = { lat: 35, lon: 135 };
    expect(choose(all, { ...e, noChain: true }, from).map((s) => s.name)).toEqual(['近い店', '安い店', '遠い店']); expect(choose(all, { ...e, budget: 3000 }, from).map((s) => s.name)).toEqual(['安い店']); expect(choose(all, { ...e, text: '近い' }, from)).toHaveLength(1); expect(choose(all, { ...e, groups: ['sushi'] }, from)).toEqual([]);
  });
});
describe('取り次ぎ', () => {
  const call = (q: string, h: Record<string, string> = {}) => onRequestGet({ request: new Request(`https://x.jp/api/hotpepper?${q}`, { headers: h }) }) as Promise<Response>; const ok = { 'x-hotpepper-key': 'abcdef0123456789' };
  it('決めた項目だけを、決めた相手にだけ渡す', async () => {
    const f = vi.fn(async (_: string) => new Response('{"results":{}}')); vi.stubGlobal('fetch', f); expect((await call('lat=35.0&lng=135.7&range=2&start=5&url=http://evil', ok)).status).toBe(200);
    const u = new URL(f.mock.calls[0]![0]); expect(u.origin).toBe('https://webservice.recruit.co.jp'); expect([...u.searchParams.keys()].sort()).toEqual(['format', 'key', 'lat', 'lng', 'range']);
  });
  it('キーなし、変な値、ほかのサイトからの呼び出しは断る', async () => {
    const f = vi.fn(); vi.stubGlobal('fetch', f); expect((await call('lat=35.0&lng=135.7')).status).toBe(400); expect((await call('lat=abc&lng=135.7', ok)).status).toBe(400); expect((await call('lat=35.0&lng=135.7', { ...ok, 'sec-fetch-site': 'cross-site' })).status).toBe(403); expect(f).not.toHaveBeenCalled();
  });
});
describe('旅程と記録', () => {
  const stop = (id: string, stay: number, group?: 'food' | 'inn'): Stop => ({ ...(group ? spotStop(shopCopy(shop(id, 35, 135, { kind: group }))) : { name: id, lat: 35, lon: 135, stay, leg: { mode: 'auto' as const, min: 10 } }), id, stay, leg: { mode: 'auto', min: 10 } }); const plan = (...s: Stop[]) => schedule({ ...newDay(), stops: s }, 4);
  it('昼と夜に店がなければ勧め、入っていれば勧めない', () => {
    expect(gaps(plan(stop('a', 170), stop('b', 200), stop('c', 200)), true)).toEqual([{ after: 'a', what: 'food', label: '昼食' }, { after: 'c', what: 'food', label: '夕食' }, { after: 'c', what: 'inn', label: '宿' }]);
    expect(gaps(plan(stop('a', 170), stop('l', 60, 'food'), stop('b', 100)), false)).toEqual([]); expect(gaps(plan(stop('a', 60)), false)).toEqual([]); expect(gaps(plan(stop('a', 60), stop('h', 0, 'inn')), true)).toEqual([]);
  });
  it('保存した店は、読み直しても店のまま残る', () => { const c = shopCopy(shop('天庵')); const s = parseState(JSON.parse(JSON.stringify({ v: 1, marks: { [c.id]: { spot: c, want: 1 } }, trips: [] })))!; expect(s.marks[c.id]!.spot).toEqual(c); });
  it('キーは形を確かめる', () => { expect(readHpKey(' abcdef0123456789 ')).toBe('abcdef0123456789'); expect(readHpKey('こんにちは')).toBeNull(); expect(readRakutenKey({ app: '12345678', access: '' })).toBeNull(); });
});
