import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FareBook, plainName, type FareData } from './fare';
import { brief, each, lineFit, platformOf, type PlatformData, type PlatformLeg } from './platform';

const f = JSON.parse(readFileSync('public/data/fares.json', 'utf8')) as FareData; const book = new FareBook(f); const d = JSON.parse(readFileSync('public/data/platforms.json', 'utf8')) as PlatformData;
const at = (n: string, o: string) => { for (let i = 0; i < f.s.length; i += 4) if (f.n[f.s[i]!] === plainName(n) && f.o[f.s[i + 3]!] === o) return { name: n, lon: f.s[i + 1]! / 1e3, lat: f.s[i + 2]! / 1e3, t: 0 }; throw new Error(n); };
const leg = (s: string, line: string, x: Partial<PlatformLeg> = {}, o = 'JR'): PlatformLeg => { const l = s.split('-').map((n) => at(n, o)); return { from: l[0]!, to: l.at(-1)!, mid: l.slice(1, -1), line, sub: '', head: '', agency: o, fast: false, icon: 'train', ...x }; };
const got = (...a: Parameters<typeof leg>) => platformOf(d, book, leg(...a));
describe('番線', () => {
  it('番号の並びを短く書き、元に戻せる', () => { expect(brief(['19', '14', '15', '16', '17', '18'])).toBe('14〜19'); expect(brief(['8', '7', '3'])).toBe('3・7・8'); expect(each('1〜3・5')).toEqual(['1', '2', '3', '5']); });
  it('呼び名の違う同じ路線を見分け、似た名前の別の路線は選ばない', () => { expect(lineFit('山手線', 'JR山手線')).toBe(3); expect(lineFit('上野東京ライン', 'JR高崎線')).toBe(1); expect(lineFit('京浜東北線', 'JR東北線')).toBe(0); });
  it('同じ路線でも、向きで番線が変わる', () => { const a = got('池袋-大塚', 'JR山手線'); const b = got('池袋-目白', 'JR山手線'); expect(a).toBeTruthy(); expect(b).toBeTruthy(); expect(a).not.toBe(b); });
  it('新幹線は新幹線の番線だけ', () => { expect(got('品川-東京', 'のぞみ322号', { fast: true, paid: true, head: '東京' })).toBe('21・22'); });
  it('特急は、その列車の名前が書かれた番線', () => { expect(got('名古屋-千種', 'しなの11号', { paid: true, sub: '特急', head: '長野' })).toBe('10'); });
  it('名前と番号の付いた快速は、路線の名前で決める', () => { expect(got('高松-坂出-岡山', 'マリンライナー22号', { sub: 'JR宇野線', head: '岡山' })).toBe('5・6・8・9'); });
  it('ほかの会社の駅、バス、知らない駅、はっきりしない便では出さない', () => {
    expect(got('池袋-大塚', '丸ノ内線', { agency: '東京メトロ' })).toBeNull(); expect(got('池袋-大塚', 'JR山手線', { icon: 'bus' })).toBeNull();
    expect(got('池袋-大塚', 'JR山手線', { from: { name: 'どこか', lon: 139, lat: 35, t: 0 } })).toBeNull(); expect(got('旭川-深川', 'ライラック16号', { paid: true, sub: '特急', head: '札幌' })).toBeNull();
  });
  it('一覧の番線は、どれも番号か、番号と記号の組で書かれている', () => { const l = Object.values(d.s).flat().flatMap((g) => g[3]); expect(l.length).toBeGreaterThan(14000); expect(l.filter((r) => !each(r[0]).every((x) => /^(\d{1,2}[A-Z]?|[A-Z]\d{0,2})$/.test(x))).map((r) => r[0])).toEqual([]); });
});
