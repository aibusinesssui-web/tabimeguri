import { describe, expect, it } from 'vitest';
import { carKey, carWhen, findCar, writeCar } from './cars';
import { merge, shared } from './merge';
import type { RailLeg, RailStop } from './rail';
import { initialState, parseState, type Car, type State } from './store';

const P: Record<string, [number, number]> = { 京都: [34.985, 135.758], 新大阪: [34.733, 135.5], 大阪: [34.702, 135.495], 高槻: [34.852, 135.618], 三ノ宮: [34.694, 135.195], 尼崎: [34.733, 135.431], 梅田: [34.704, 135.498], 難波: [34.667, 135.5] };
const s = (n: string): RailStop => ({ name: n, lat: P[n]![0], lon: P[n]![1], t: 0 }) as RailStop;
const leg = (names: string, line: string, x: Partial<RailLeg> = {}): RailLeg => { const l = names.split('-').map(s); return { walk: false, from: l[0]!, to: l.at(-1)!, mid: l.slice(1, -1), line, sub: '', head: '', color: '#000', icon: 'train', paid: false, agency: 'JR', fast: false, path: [], metres: 0, ...x }; };
const walk = leg('大阪-梅田', '', { walk: true, icon: 'walk' }); const metro = leg('梅田-難波', '御堂筋線', { agency: 'Osaka Metro' });
const car = (id: string, x: Partial<Car> = {}): Car => ({ id, line: 'A線', at: '大阪', lat: 34.7, lon: 135.5, dir: 0, via: ['京都'], next: '', text: '3号車', t: 1, ...x }); const st = (c?: Car[]): State => ({ ...initialState(), cars: c });
describe('号車のメモ', () => {
  const k = carKey([leg('京都-高槻-新大阪-大阪', 'JR京都線'), walk, metro], 0)!; const l = writeCar([], k, ' 6号車の後ろ ');
  it('書いたものが、乗った駅や止まる駅が違っても、同じ乗り換えなら出る', () => { expect(carWhen(k)).toBe('大阪で御堂筋線に乗り換えるとき'); expect(findCar(l, carKey([leg('高槻-大阪', 'JR京都線'), walk, metro], 0)!)?.text).toBe('6号車の後ろ'); });
  it('反対から来たとき、別の路線、そこで降りるだけのときは出さない', () => { for (const x of [[leg('三ノ宮-尼崎-大阪', 'JR京都線'), walk, metro], [leg('京都-大阪', 'JR神戸線'), walk, metro], [leg('京都-新大阪-大阪', 'JR京都線')]]) expect(findCar(l, carKey(x, 0)!)).toBeUndefined(); });
  it('通った駅が重ならなくても、方角が近ければ同じ向きとみなす', () => { expect(findCar(writeCar([], carKey([leg('新大阪-大阪', 'JR京都線')], 0)!, '1号車'), carKey([leg('高槻-大阪', 'JR京都線')], 0)!)?.text).toBe('1号車'); });
  it('列車の番号が違っても同じ列車、新幹線はどれも同じとみなす', () => { expect(carKey([leg('京都-大阪', 'はるか17号', { paid: true })], 0)!.line).toBe('はるか'); expect(carKey([leg('京都-新大阪', 'のぞみ1号', { fast: true })], 0)!.line).toBe('新幹線'); expect(carKey([walk, metro], 0)).toBeNull(); });
  it('書き直すと入れ替わり、空にすると消える', () => { const b = writeCar(l, k, '7号車'); expect(b).toHaveLength(1); expect(b[0]).toMatchObject({ id: l[0]!.id, text: '7号車' }); expect(writeCar(b, k, ' ')).toEqual([]); });
  it('保存して読み直しても同じ。壊れたものだけを捨てる', () => { expect(parseState(JSON.parse(JSON.stringify({ ...st(), cars: [car('a'), { ...car('b'), dir: 'x' }, { ...car('c'), text: '' }] })))!.cars).toEqual([car('a')]); });
  it('2台で書いたものは両方残り、消したものは消え、前の版の端末に無くても消えない', () => {
    const r = merge(st([car('a'), car('b')]), st([car('a', { text: '甲', t: 5 }), car('b'), car('c')]), st([car('a', { text: '乙', t: 9 }), car('d')])); expect(r.cars!.map((c) => c.id).sort()).toEqual(['a', 'c', 'd']); expect(r.cars!.find((c) => c.id === 'a')!.text).toBe('乙');
    const { cars: _, ...old } = st(); const theirs = parseState(old)!; expect(theirs.cars).toBeUndefined(); expect(merge(st([car('a')]), st([car('a')]), theirs).cars).toHaveLength(1); expect(shared(theirs).cars).toBeUndefined();
  });
});
