import { afterEach, describe, expect, it, vi } from 'vitest';
import { busJoined, busOnly } from './bus';
import { clockOf, daysText, lineLack, lineOf, newLine, ownHubs, ownRuns, readTimes, reversed, runsOn, timesText, tidyStops } from './lines';
import { merge, shared } from './merge';
import type { RailAsk, RailTrip } from './rail';
import { actions, getState, initialState, parseState, type OwnLine, type State } from './store';

const T = (h: string, d = '2027-01-06') => Date.parse(`${d}T${h}:00+09:00`); const at = (lat: number, name = '') => ({ lat, lon: 135, name });
// 駅前(35.00)→橋(35.05)→寺(35.10)。平日は9:00と23:50、土日祝は10:00
const L = (x: Partial<OwnLine> = {}): OwnLine => ({ id: 'a', name: '山線', op: '山の町', kind: 'bus', stops: [{ ...at(35, '駅前'), min: 0 }, { ...at(35.05, '橋'), min: 12 }, { ...at(35.1, '寺'), min: 25 }], runs: [{ days: 62, deps: [540, 1430] }, { days: 193, deps: [600] }], yen: 480, t: 1, ...x });
const run = (l: OwnLine, a = at(35.001), b = at(35.099), t0 = T('08:00'), t1 = T('13:00'), by: 'dep' | 'arr' = 'dep') => ownRuns([l], a, b, t0, t1, by, 4.8);

describe('時刻の読み取り', () => {
  const read = (s: string) => readTimes(s).deps.map(clockOf).join(' ');
  it('並べて書いたもの、詰めて書いたもの', () => { expect(read('7:10 7:40、8:05')).toBe('7:10 7:40 8:05'); expect(read('710 740 1805')).toBe('7:10 7:40 18:05'); expect(read('７：１０　７時４０分')).toBe('7:10 7:40'); });
  it('時刻表の形。1行に1時間ぶん', () => { expect(read('7 10 40\n8 05 35 55')).toBe('7:10 7:40 8:05 8:35 8:55'); expect(read('7時 10 40\n8時\n9時 00')).toBe('7:10 7:40 9:00'); expect(read('7 | 10 | 40')).toBe('7:10 7:40'); expect(read('6:15 45\n7:05 35')).toBe('6:15 6:45 7:05 7:35'); });
  it('夜中の続き、同じ時刻、順番の乱れ', () => { expect(read('24:10 9:00 8:00 9:00')).toBe('8:00 9:00 24:10'); });
  it('読めないものは知らせる', () => { expect(readTimes('7:75 9:00')).toEqual({ deps: [540], bad: ['7:75'] }); expect(readTimes('45 10').bad.length).toBeGreaterThan(0); expect(readTimes('12345').bad).toEqual(['12345']); expect(readTimes('')).toEqual({ deps: [], bad: [] }); });
  it('欄へ戻しても同じ時刻に読める', () => { const d = [430, 460, 485, 1450]; expect(timesText(d)).toBe('7:10 7:40\n8:05\n24:10'); expect(readTimes(timesText(d)).deps).toEqual(d); });
});
describe('走る日', () => {
  it('平日の祝日は、日祝の時刻になる', () => { expect([runsOn(62, '2027-01-06'), runsOn(62, '2027-01-11'), runsOn(129, '2027-01-11'), runsOn(129, '2027-01-10'), runsOn(64, '2027-01-09')]).toEqual([true, false, true, true, true]); });
  it('呼び名', () => { expect([daysText(255), daysText(62), daysText(6), daysText(129)]).toEqual(['毎日', '平日', '月・火', '日祝']); });
});
describe('登録した路線の便', () => {
  it('歩いて乗り、歩いて着くまでを出す', () => { const [r] = run(L()); expect(r!.legs.map((l) => l.walk)).toEqual([true, false, true]); expect(r!.legs[1]).toMatchObject({ line: '山線', yen: 480, mine: 'a', from: { name: '駅前', t: T('09:00') }, to: { name: '寺', t: T('09:25') } }); expect(r!.legs[1]!.mid.map((m) => m.name)).toEqual(['橋']); expect(r!.dep).toBeLessThan(T('09:00')); expect(run(L())).toHaveLength(1); });
  it('途中で降りるときは、同じ額のときだけ運賃を出す', () => { expect(run(L(), at(35), at(35.05))[0]!.legs[1]!.yen).toBeNull(); expect(run(L({ flat: true }), at(35), at(35.05))[0]!.legs[1]!.yen).toBe(480); });
  it('逆向き、遠い所、歩いたほうが早い所には出さない', () => { expect(run(L(), at(35.1), at(35))).toEqual([]); expect(run(L(), at(35), at(35.13))).toEqual([]); expect(run(L(), at(35), at(35.004))).toEqual([]); });
  it('曜日、期間、夜中をまたぐ便', () => {
    expect(run(L(), at(35), at(35.1), T('08:00', '2027-01-09'), T('13:00', '2027-01-09')).map((r) => r.legs[1]!.from.t)).toEqual([T('10:00', '2027-01-09')]); expect(run(L({ from: '2027-02-01' }))).toEqual([]); expect(run(L({ to: '2027-01-05' }))).toEqual([]); expect(run(L({ from: '2027-01-06', to: '2027-01-06' }))).toHaveLength(1);
    expect(run(L(), at(35.05), at(35.1), T('00:00', '2027-01-07'), T('01:00', '2027-01-07')).map((r) => r.legs[1]!.from.t)).toEqual([T('00:02', '2027-01-07')]);
  });
  it('着く時刻で頼むと、それまでに着くものだけ', () => { expect(run(L(), at(35), at(35.1), T('05:00'), T('09:20'), 'arr')).toEqual([]); expect(run(L(), at(35), at(35.1), T('05:00'), T('09:40'), 'arr')).toHaveLength(1); });
  it('近くに駅がないとき、行ける起点を出す', () => { expect(ownHubs([L()], at(35.1), 'to', T('08:00'), T('13:00'), 4.8)).toMatchObject([{ name: '駅前', ride: 25 }]); expect(ownHubs([L()], at(35.1), 'from', T('08:00'), T('13:00'), 4.8)).toEqual([]); expect(ownHubs([L({ to: '2026-01-01' })], at(35.1), 'to', T('08:00'), T('13:00'), 4.8)).toEqual([]); });
});
describe('検索へのつなぎ込み', () => {
  afterEach(() => { vi.unstubAllGlobals(); actions.removeLine('a'); }); const ask = (from: number, to: number): RailAsk => ({ from: at(from), to: at(to), at: T('08:00'), by: 'dep', local: false, kmh: 4.8 });
  it('配信元のバスの検索につながらなくても、登録した便は出る', async () => { vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('net'); })); actions.putLine(L()); const l = await busOnly(ask(35, 35.1), T('08:00'), T('13:00')); expect(l.map((t) => t.legs.find((x) => x.mine)?.line)).toEqual(['山線']); });
  it('運賃を直すと、別の便として計算し直す', async () => { vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('net'); })); const id = async (yen: number) => { actions.putLine(L({ yen })); return (await busOnly(ask(35, 35.1), T('08:00'), T('13:00')))[0]!.id; }; expect(await id(300)).not.toBe(await id(350)); });
  it('電車のあとにつなぐ', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('net'); })); actions.putLine(L()); const stop = (lat: number, name: string, t: number) => ({ ...at(lat, name), t }); const leg = (walk: boolean, a: ReturnType<typeof stop>, b: ReturnType<typeof stop>) => ({ walk, from: a, to: b, line: walk ? '' : '本線', sub: '', head: '', color: '#333333', icon: walk ? 'walk' as const : 'train' as const, paid: false, agency: '', fast: false, mid: [], path: [] as [number, number][], metres: 0 });
    const st = stop(35.0005, '駅', T('08:40')); const goal = stop(35.1, 'END', T('11:00')); const train = { id: 'x', dep: T('08:00'), arr: goal.t, changes: 0, walk: 140, paid: false, legs: [leg(false, stop(34.5, '町', T('08:00')), st), leg(true, st, goal)] } as unknown as RailTrip;
    const l = await busJoined(ask(34.5, 35.1), [train], null); expect(l).toHaveLength(1); expect(l[0]!.legs.filter((x) => !x.walk).map((x) => x.line)).toEqual(['本線', '山線']); expect(l[0]!.arr).toBeLessThan(T('09:40'));
  });
});
describe('登録の内容', () => {
  it('足りないものを順に知らせる', () => { const d = newLine(); expect(lineLack(d)).toMatch('呼び方'); expect(lineLack({ ...L(), stops: [] })).toMatch('停留所'); expect(lineLack({ ...L(), stops: [{ ...at(35, 'あ'), min: 0 }, { ...at(35.1, 'い'), min: 0 }] })).toMatch('何分'); expect(lineLack({ ...L(), runs: [{ days: 255, deps: [] }] })).toMatch('時刻'); expect(lineLack({ ...L(), from: '2027-02-01', to: '2027-01-01' })).toMatch('期間'); expect(lineLack(L())).toBe(''); });
  it('逆向きは、停留所と所要時間が入れ替わり、時刻は空', () => { const r = reversed(L()); expect(r.id).toBeUndefined(); expect(r.stops.map((s) => [s.name, s.min])).toEqual([['寺', 0], ['橋', 13], ['駅前', 25]]); expect(r.runs.every((x) => !x.deps.length)).toBe(true); });
  it('あとから足した途中の停留所は、時間の順に並ぶ', () => { expect(tidyStops([{ ...at(1, 'a'), min: 0 }, { ...at(2, 'c'), min: 20 }, { ...at(3, 'b'), min: 9 }]).map((s) => s.name)).toEqual(['a', 'b', 'c']); });
  it('保存して読み直しても同じ。壊れたものは捨てる', () => { const { t: _, ...l } = lineOf(L({ from: '2027-01-01', note: 'のりば3', flat: true })); const r = parseState(JSON.parse(JSON.stringify({ ...initialState(), lines: [{ ...l, t: 5 }, { ...l, id: 'b', stops: [] }, { ...l, id: 'c', runs: [{ days: 0, deps: [1] }] }, 3] })))!; expect(r.lines).toEqual([{ ...l, t: 5 }]); });
  it('同期。片方で足したもの、消したもの、両方で直したもの。前の版の端末は消さない', () => {
    const s = (lines?: OwnLine[]): State => ({ ...initialState(), lines }); const r = merge(s([L(), L({ id: 'b' })]), s([L({ yen: 1, t: 5 }), L({ id: 'b' }), L({ id: 'c' })]), s([L({ yen: 2, t: 9 })])); expect(r.lines!.map((x) => x.id).sort()).toEqual(['a', 'c']); expect(r.lines!.find((x) => x.id === 'a')!.yen).toBe(2);
    const { lines: _, ...old } = s(); const theirs = parseState(old)!; expect(theirs.lines).toBeUndefined(); expect(merge(s([L()]), s([L()]), theirs).lines).toHaveLength(1); expect(shared(theirs).lines).toBeUndefined();
  });
  it('書き出したものを読み込むと戻る', () => { actions.putLine(L()); const s = JSON.parse(JSON.stringify(getState())); actions.removeLine('a'); expect(getState().lines).toEqual([]); actions.restore(parseState(s)!); expect(getState().lines).toHaveLength(1); actions.removeLine('a'); });
});
