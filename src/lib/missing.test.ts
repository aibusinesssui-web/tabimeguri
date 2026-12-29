import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cellsAt, lineName, missingBus, type NoBus } from './missing';
import type { RailTrip } from './rail';

const A = { lat: 35, lon: 135 }; const B = { lat: 35.05, lon: 135.05 }; const at = (p: typeof A): [number, number] => [Math.round(p.lon * 1e4) + 10, Math.round(p.lat * 1e4) + 10];
const d: NoBus = { o: ['甲バス', '乙市のバス'], l: [[0, '5'], [0, '7'], [1, '5']], s: [['駅前', ...at(A), 0, [0]], ['山門', ...at(B), 0, [0, 1]], ['役場', ...at(B), 1, [2]], ['遠い所', 1352000, 352000, 0, [0]]] };
const trip = (walk: number, changes: number) => ({ walk, changes }) as RailTrip; const find = (t: RailTrip[], x = d) => missingBus([x], [x], A, B, t);
describe('載っていないバスの案内', () => {
  it('両端の近くを同じ系統が通れば、乗る所と降りる所を出す', () => expect(find([trip(10, 2)])).toMatchObject({ op: '甲バス', line: '5系統', on: '駅前', off: '山門' }));
  it('乗り換えも長い歩きもない便があれば出さない。近すぎるときも出さない', () => { expect(find([trip(5, 0), trip(30, 1)])).toBeNull(); expect(missingBus([d], [d], A, { lat: 35.003, lon: 135 }, [])).toBeNull(); });
  it('時刻表をすべて載せた会社の、古い系統は案内しない', () => { expect(missingBus([d], [d], A, B, [trip(10, 2)], ['甲バス'])).toBeNull(); expect(missingBus([d], [d], A, B, [trip(20, 1)], ['甲バス'])).toMatchObject({ op: '乙市のバス', off: '役場' }); });
  it('会社の一部の系統だけ載せたときは、その系統だけ案内しない', () => { const f = (...x: string[]) => missingBus([d], [d], A, B, [trip(10, 2)], x); expect(f('甲バス(株)|5')).toBeNull(); expect(f('甲バス(株)|7')).toMatchObject({ op: '甲バス', line: '5系統' }); expect(f('乙市|5')).toMatchObject({ op: '甲バス' }); });
  it('国のデータの名前(市の名前だけ、(株)付き)でも、案内の「〜のバス」と同じ会社とみなす', () => { expect(missingBus([d], [d], A, B, [trip(20, 1)], ['甲バス(株)', '乙市'])).toBeNull(); });
  it('国のデータの会社名に(株)が付いていても、同じ会社とみなす', () => { const k: typeof d = { ...d, o: d.o.map((o) => (o === '甲バス' ? '甲バス(株)' : o)) }; expect(missingBus([k], [k], A, B, [trip(10, 2)])).toMatchObject({ op: '甲バス(株)' }); expect(missingBus([k], [k], A, B, [trip(10, 2)], ['甲バス'])).toBeNull(); });
  it('会社か系統が違うときは、便がないか長く歩くときだけ、目的地の停留所を出す', () => { const x = { ...d, s: d.s.slice(0, 1).concat(d.s.slice(2)) }; expect(find([trip(8, 1)], x)).toBeNull(); for (const t of [[], [trip(20, 1)]]) expect(find(t, x)).toMatchObject({ op: '乙市のバス', off: '役場', line: '' }); });
  it('見つかった便がもう降りている停留所は、載っていないとは言わない', () => { const x = { ...d, s: d.s.slice(0, 1).concat(d.s.slice(2)) }; const by = (p: typeof A) => [{ ...trip(20, 0), legs: [{ walk: false, from: { ...A, name: '駅前', t: 0 }, to: { ...p, name: '役場', t: 9 } }] }] as unknown as RailTrip[]; expect(find(by({ lat: 35.0505, lon: 135.0505 }), x)).toBeNull(); expect(find(by({ lat: 35.06, lon: 135.06 }), x)).toMatchObject({ off: '役場' }); expect(find(by(B))).toBeNull(); expect(find(by(B), { ...d, s: [...d.s, ['駅の南', 1350050, 349970, 0, [0]]] })).toBeNull(); });
  it('系統の名前を短くし、深夜や高速のバスは案内しない', () => { expect(['202号系統循環系統(均一区間)', '5', '東山線(平日)', '第二桜山公園循環系統経由駅前行き'].map(lineName)).toEqual(['202系統', '5系統', '東山線', '第二桜山公園循環系統経由駅前行き'.slice(0, 18)]); expect(find([trip(10, 2)], { ...d, l: [[0, '深夜5'], [0, '7'], [1, '5']] })).toBeNull(); });
  it('区画の端では、隣も読む', () => { expect(cellsAt({ lat: 35.1, lon: 135.1 })).toEqual(['140_540']); expect(cellsAt({ lat: 35.005, lon: 135.1 })).toEqual(['139_540', '140_540']); });
  it('できあがったデータは、番号がずれていない', () => { const l = readdirSync('public/data/nobus'); expect(l.length).toBeGreaterThan(500); expect(existsSync('public/data/nobus/140_543.json')).toBe(true); for (const f of l.slice(0, 80)) { const c = JSON.parse(readFileSync(`public/data/nobus/${f}`, 'utf8')) as NoBus; for (const [n, x, y, o, r] of c.s) if (!n || !c.o[o] || r.some((i) => c.l[i]?.[0] !== o) || f !== `${Math.floor(y / 2500)}_${Math.floor(x / 2500)}.json`) if (y % 2500 && x % 2500) throw new Error(`${f} ${n}`); } });
});
