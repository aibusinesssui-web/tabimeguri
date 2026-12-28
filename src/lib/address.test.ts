import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildingOf, findAddress, levelOf, placedAt } from './address';

const town = vi.hoisted(() => ({ r: {} as Record<string, unknown> }));
vi.mock('@geolonia/normalize-japanese-addresses', () => ({ config: {}, normalize: async () => town.r }));
const shops = vi.hoisted(() => ({ l: [] as unknown[] }));
vi.mock('./find', async (o) => ({ ...(await o<typeof import('./find')>()), byName: async () => shops.l }));
/** 国土地理院の答えをまねる。打った言葉に key が入っていれば、その位置を返す */
const gsi = (m: Record<string, [string, number, number]>) => { vi.stubGlobal('location', { origin: 'http://x' }); vi.stubGlobal('fetch', async (u: string) => { const q = decodeURIComponent(u); const k = Object.keys(m).find((x) => q.endsWith(x)); return Response.json(k ? [{ properties: { title: m[k]![0] }, geometry: { coordinates: [m[k]![2], m[k]![1]] } }] : []); }); };
afterEach(() => { vi.unstubAllGlobals(); shops.l = []; });
const KYO = { pref: '京都府', city: '京都市中京区', town: '上本能寺前町', level: 8, addr: '488', other: '', point: { level: 3, lat: 35.0115, lng: 135.7679 } };

describe('住所の位置', () => {
  it('通り名つきの京都の住所を、区の真ん中にしない', async () => {
    town.r = KYO; gsi({ '京都市中京区寺町通御池上る上本能寺前町488': ['京都府京都市中京区', 35.01, 135.7514], '京都市中京区上本能寺前町488': ['京都府京都市中京区上本能寺前町４８８番地', 35.0115, 135.7678] });
    const [h] = await findAddress('京都市中京区寺町通御池上る上本能寺前町488'); expect(h).toMatchObject({ lat: 35.0115, lon: 135.7678, level: 3, name: '京都府京都市中京区上本能寺前町488' }); expect(h!.exact).toBeUndefined(); expect(placedAt(h!)).toBe('住所、番地のあたり');
  });
  it('町までしか分からないときは、そう伝える', async () => {
    town.r = { pref: '熊本県', city: '山鹿市', town: '平山', level: 3, other: '281-1', point: { level: 3, lat: 33.05, lng: 130.68 } }; gsi({ '281-1': ['熊本県山鹿市平山', 33.05, 130.68] });
    const [h] = await findAddress('山鹿市平山281-1'); expect(h!.level).toBe(1); expect(placedAt(h!)).toBe('住所、町の真ん中');
  });
  it('号まで分かれば、それを使う', async () => { town.r = { ...KYO, point: { ...KYO.point, level: 8 } }; gsi({}); expect((await findAddress('京都市中京区上本能寺前町488'))[0]).toMatchObject({ exact: true, level: 4 }); });
  it('建物名があれば、近くの同じ名前の建物を先に出す', async () => {
    town.r = { pref: '東京都', city: '新宿区', town: '西新宿二丁目', level: 3, other: '8-1 見本マンション203', point: { level: 3, lat: 35.6894, lng: 139.6917 } }; gsi({ '8-1': ['東京都新宿区西新宿二丁目８番', 35.6896, 139.6917] });
    shops.l = [{ name: '見本マンション', lat: 34.7, lon: 135.5 }, { name: '見本マンション', lat: 35.69, lon: 139.692 }, { name: '見本マンション管理組合', lat: 35.6896, lon: 139.6917 }];
    const l = await findAddress('新宿区西新宿2-8-1 見本マンション203'); expect(l[0]).toMatchObject({ lat: 35.69, building: '見本マンション', exact: true }); expect(l[1]).toMatchObject({ level: 3 });
  });
  it('番号のあとの建物名だけを取り出す', () => { for (const [q, b] of [['8-1 ABCマンション203', 'ABCマンション'], ['8-1-203', ''], ['8番1号 第二コーポ山田 203号室', '第二コーポ山田'], ['8-1', ''], ['6-22ひまわりビル403', 'ひまわりビル']] as const) expect(buildingOf(q), q).toBe(b); });
  it('答えの終わり方から細かさを読む', () => { for (const [q, l] of [['京都府京都市中京区', 0], ['長野県長野市', 0], ['熊本県山鹿市平山', 1], ['東京都新宿区西新宿二丁目', 2], ['東京都新宿区西新宿二丁目８番', 3], ['大阪府大阪市中央区難波五丁目１番６０号', 4]] as const) expect(levelOf(q), q).toBe(l); });
});
