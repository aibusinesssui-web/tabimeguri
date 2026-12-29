import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
// @ts-expect-error 配信元で動くので、型のない JavaScript のまま置く
import { onRequestGet } from '../../functions/api/addr/[[path]].js';
import { likeAddress, numberOf } from './address';
import { buildDataset } from './data';
import { bareWord, byName, chunksFor, findKey, loadFamous, loadFind, match, placesNear, rank, readKey, sortOf, tilesNear, type Found } from './find';
import { distanceKm } from './geo';
import { mergeHits, readAsk } from './search';
import type { Station } from './types';

const j = (f: string) => JSON.parse(readFileSync(`public/data/${f}`, 'utf8')); const ds = buildDataset(j('spots.json'), j('curated.json')); const KYOTO = { lat: 34.9858, lon: 135.7588 }; const TOKYO = { lat: 35.6812, lon: 139.7671 };
const raw = j('stations.json') as { n: string[]; y: number[]; x: number[]; p: number[]; k: number[] }; const stations = raw.n.map((name, i) => ({ name, lat: raw.y[i]! / 1e5, lon: raw.x[i]! / 1e5, pref: '', ferry: raw.k[i] === 2 })) as unknown as Station[];
let famous: Found[] = [];
/** 画面と同じ手順で探す */
async function look(text: string, from = KYOTO, km = 5) {
  const ask = readAsk(text, famous, stations); const c = ask.at ?? from; const sorted = ask.near;
  const [around, wide] = await Promise.all([placesNear(c, sorted ? 2 : km, 6), sorted ? [] : byName(ask.words)]); return mergeHits(ask, { ds, famous, stations, around, wide }, from);
}
const names = async (t: string, from = KYOTO) => (await look(t, from)).map((h) => h.name);
beforeAll(async () => {
  vi.stubGlobal('fetch', async (u: string) => { const f = u.replace(/^.*?data\//, '').replace(/\?.*$/, ''); try { return new Response(readFileSync(`public/data/${f}`), { headers: { 'content-type': f.endsWith('.json') ? 'application/json' : 'text/plain' } }); } catch { return new Response('', { status: 404 }); } });
  famous = await loadFamous(); return () => vi.unstubAllGlobals();
});

describe('名前で探す', () => {
  it('駅のある空港は、滑走路の真ん中でなく、旅客ターミナルの駅を指す', async () => {
    for (const [n, st] of [['関西国際空港', '関西空港'], ['新千歳空港', '新千歳空港'], ['福岡空港', '福岡空港'], ['那覇空港', '那覇空港'], ['大阪国際空港', '大阪空港'], ['神戸空港', '神戸空港'], ['宮崎空港', '宮崎空港'], ['仙台空港', '仙台空港']] as const) {
      const s = stations.find((x) => x.name === st)!; const h = (await look(n))[0]!; expect([n, h.name.startsWith(n), distanceKm(h, s) < 0.1]).toEqual([n, true, true]);
    }
  });
  it('「本願寺」で、京都の西本願寺と東本願寺が先に出る', async () => { const n = await names('本願寺', TOKYO); expect(n.slice(0, 4)).toContain('西本願寺'); expect(n.slice(0, 4)).toContain('東本願寺'); });
  it('近くに同じ名前の見どころがあれば、遠くの有名なほうより先に出す', async () => { for (const [at, max] of [[{ lat: 34.513, lon: 135.8466 }, 10], [{ lat: 35.3192, lon: 139.5467 }, 5]] as const) { const h = (await look('長谷寺', at))[0]!; expect(h.name).toContain('長谷寺'); expect(h.km!).toBeLessThan(max); } expect((await look('長谷寺', TOKYO))[0]!.name).toContain('長谷寺'); });
  it('お寺の中の建物が、お寺そのものより先に出ない', async () => { for (const [t, own] of [['東本願寺', '東本願寺'], ['西本願寺', '西本願寺'], ['知恩院', '知恩院'], ['東福寺', '東福寺']] as const) for (const at of [TOKYO, KYOTO]) expect((await look(t, at))[0]!.name, t).toBe(own); const top = (await look('本願寺', KYOTO)).filter((x) => x.main).map((x) => x.name); expect(top.filter((x) => /^東本願寺 /.test(x))).toEqual([]); });
  it.each([['スカイツリー', '東京スカイツリー'], ['ユニバ', 'ユニバーサル・スタジオ・ジャパン'], ['東大寺', '東大寺 大仏殿'], ['きよみずでら', '清水寺'], ['ひめじじょう', '姫路城'], ['伊勢神宮', '伊勢神宮 内宮'], ['金閣', '金閣寺'], ['六角堂', '頂法寺'], ['一休寺', '酬恩庵'], ['USJ', 'ユニバーサル・スタジオ・ジャパン'], ['関空', '関西国際空港'], ['札幌市時計台', '札幌市時計台'], ['スタバ', 'スターバックス'], ['ヨドバシ 梅田', 'ヨドバシカメラ マルチメディア梅田'], ['祇王寺', '祇王寺'], ['いわしみず', '石清水八幡宮'], ['京都駅', '京都駅'], ['東京タワー', '東京タワー'], ['出雲大社', '出雲大社'], ['慶應病院', '慶應義塾大学病院'], ['とうきょうえき', '東京駅']])('「%s」で%sがいちばん上に出る', async (t, want) => { expect((await names(t))[0]).toBe(want); });
  it('有名な寺と同じ名前の、遠くの小さな寺は「ほかの場所」に入る', async () => { const h = await look('清水寺', TOKYO); expect(h[0]!.name).toBe('清水寺'); expect(h[0]!.lat).toBeCloseTo(34.99, 1); const rest = h.filter((x) => x.name === '清水寺' && x !== h[0]); expect(rest.length).toBeGreaterThan(2); expect(rest.filter((x) => !x.main).length).toBeGreaterThan(rest.length / 2); });
  it('地図に出ていない施設も、全国から見つかる', async () => { for (const [t, want] of [['京都市役所', /京都市役所/], ['イオンモール高崎', /イオンモール高崎/], ['武田病院', /武田病院/], ['東京都立中央図書館', /中央図書館/]] as const) expect((await names(t)).slice(0, 5).some((n) => want.test(n)), t).toBe(true); });
  it('地名を足して絞れる', async () => { const h = await look('清水寺 京都'); expect(h[0]!.lat).toBeCloseTo(34.99, 1); });
  it('北海道から沖縄まで、位置が正しい', async () => { for (const [t, y, x] of [['札幌駅', 43.068, 141.351], ['稚内市役所', 45.415, 141.673], ['イオン 根室店', 43.33, 145.58], ['石垣市役所', 24.34, 124.16]] as const) { const h = (await look(t))[0]!; expect(Math.abs(h.lat - y), t).toBeLessThan(0.05); expect(Math.abs(h.lon - x), t).toBeLessThan(0.05); } const all = await byName([findKey('セイコーマート')]); expect(all.length).toBeGreaterThan(20); expect(all.every((x) => x.lat > 20 && x.lat < 46 && x.lon > 122 && x.lon < 154)).toBe(true); });
  it('同じ場所を二重に出さない', async () => { for (const t of ['西本願寺', '東京スカイツリー', '姫路城', '京都駅']) { const h = await look(t); expect(h.filter((x) => findKey(x.name) === findKey(h[0]!.name) && Math.abs(x.lat - h[0]!.lat) < 0.004 && Math.abs(x.lon - h[0]!.lon) < 0.004), t).toHaveLength(1); } });
});
describe('種類で探す', () => {
  it('コンビニは近い順に出て、ほかの種類は混ざらない', async () => { const h = await look('コンビニ'); expect(h.length).toBeGreaterThan(15); expect(h.every((x) => x.place!.label === 'コンビニ')).toBe(true); expect(h.map((x) => x.km)).toEqual([...h.map((x) => x.km!)].sort((a, b) => a - b)); });
  it('「近くの」が付いても、「場所 種類」でも探せる', async () => { expect(readAsk('近くの駐車場', famous, stations).sort).toEqual(['駐車場']); const h = await look('東京駅 コンビニ'); expect(h[0]!.lat).toBeCloseTo(35.68, 1); expect(readAsk('東京駅 カフェ', famous, stations).at?.name).toBe('東京駅'); });
  it('ふだんの言い方を受ける', () => { expect(sortOf('歯医者')).toEqual(['歯科']); expect(sortOf('ガソスタ')).toEqual(['ガソリンスタンド']); expect(sortOf('ＡＴＭ')).toContain('ATM'); expect(bareWord('近くのトイレ')).toBe('トイレ'); expect(sortOf('清水寺')).toBeNull(); });
  it('種類の名前が、データの種類と合っている', async () => { const idx = await loadFind(); const have = new Set(idx.kinds.map((k) => k[0])); for (const w of ['コンビニ', 'スーパー', '病院', '歯医者', '薬局', '駐車場', 'ガソリンスタンド', 'バス停', '銀行', 'atm', '郵便局', 'トイレ', '交番', '市役所', '図書館', '公園', 'デパート', '本屋', '100均', '映画館', '銭湯', 'ジム', '美容院', 'コインランドリー', 'ネカフェ', '大学', '保育園', '教会', 'インター', 'お土産', '花屋', '空港', '充電']) for (const k of sortOf(w)!) expect(have, `${w} → ${k}`).toContain(k); });
});
describe('見出しと並べ方', () => {
  it('表記のゆれをそろえる', () => { expect(findKey('東本願寺 (真宗本廟)')).toBe('東本願寺真宗本廟'); expect(findKey('ひがしやま')).toBe('ヒガシヤマ'); expect(findKey('圓通寺')).toBe(findKey('円通寺')); expect(readKey('きよみずでら')).toBe(readKey('キヨミズテラ')); });
  it('打った言葉が範囲に入るファイルを選ぶ', () => { const idx = { cuts: ['ア', 'カ', 'サ', 'タ', 'ナ'], many: ['サ'] }; expect(chunksFor('カキ', idx)).toEqual(['n-1']); expect(chunksFor('ナ', idx)).toEqual(['n-3', 'n-4']); expect(chunksFor('', idx)).toEqual([]); });
  it('有名な場所は、近くの無名の同名より上', () => { expect(rank(0.92, 0.7, 400)).toBeGreaterThan(rank(1, 0.05, 30)); expect(rank(1, 0.05, 0.5)).toBeGreaterThan(rank(1, 0.05, 300)); });
  it('いくつかの言葉は、すべて当てはまるものだけ', () => { const x = { name: 'スターバックス 高山店', area: '岐阜県高山市', label: 'カフェ' }; expect(match(x, [findKey('スターバックス'), findKey('岐阜')])).toBeGreaterThan(0); expect(match(x, [findKey('スターバックス'), findKey('長野')])).toBe(0); });
  it('近い区切りから読む', async () => { const idx = await loadFind(); const t = tilesNear(KYOTO, 1, idx.tiles); expect(t.length).toBeGreaterThan(0); expect(t.length).toBeLessThan(12); });
});
describe('住所', () => {
  it('番号の書き方をそろえる', () => { expect(numberOf('5番34号')).toBe('5-34'); expect(numberOf('５−３４')).toBe('5-34'); expect(numberOf('30番地')).toBe('30'); expect(numberOf('8-1 都庁ビル')).toBe('8-1'); });
  it('住所らしい言葉だけを問い合わせる', () => { expect(likeAddress('世田谷区成城6-5-34')).toBe(true); expect(likeAddress('京都市東山区清水')).toBe(true); for (const t of ['京都駅', '清水寺', 'コンビニ', '東大寺 大仏殿']) expect(likeAddress(t), t).toBe(false); });
  it('取り次ぐのは、住所データのファイルだけ', async () => {
    const seen: string[] = []; const old = globalThis.fetch; vi.stubGlobal('fetch', async (u: string) => { seen.push(u); return new Response('{}', { status: 200 }); });
    const go = async (p: string, h: Record<string, string> = {}) => ((await onRequestGet({ request: new Request(`https://x/api/addr/ja${p}`, { headers: h }) })) as Response).status;
    expect(await go('.json')).toBe(200); expect(await go(`/${encodeURIComponent('東京都')}/${encodeURIComponent('世田谷区')}.json?v=1`)).toBe(200); expect(await go('/../secret')).toBe(404); expect(await go('/a/b.json')).toBe(404); expect(await go(`/${encodeURIComponent('東京都')}/${encodeURIComponent('世田谷区-住居表示.txt')}`, { range: 'bytes=0-9,20-30' })).toBe(416);
    expect(seen.every((u) => u.startsWith('https://japanese-addresses-v2.geoloniamaps.com/api/ja'))).toBe(true); vi.stubGlobal('fetch', old);
  });
});
