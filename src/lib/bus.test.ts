import { afterEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error 配信元で動くJavaScript
import { direct, hubs, pack } from '../../functions/_lib/bus.js';
// @ts-expect-error 配信元で動くJavaScript
import { onRequestGet } from '../../functions/api/bus.js';
import { busJoined, merged, runsOf, tripOf, withAccess, withEgress, type BusAnswer } from './bus';
import { FareBook } from './fare';
import type { RailAsk, RailLeg, RailTrip } from './rail';

const T = (h: string, d = '2027-01-06') => Date.parse(`${d}T${h}:00+09:00`);
// 駅前(35.00,135.00)、橋(35.01)、山(35.05)、寺(35.10)。寺では乗れず、駅前では降りられない
const stops: [number, number][] = [[135, 35], [135, 35.01], [135, 35.05], [135, 35.1]];
const DATA: Record<string, unknown> = {
  'feeds.json': { at: '2027-01-05', cells: ['350_1350', '351_1350'], feeds: [{ n: '山の町バス', o: '山の町', a: '2027-01-05' }] },
  't/350_1350.json': [['駅前', 135, 35, [0, 0, 1, 0]], ['橋', 135, 35.01, [0, 1, 1, 1]], ['山', 135, 35.05, [0, 2]]],
  't/351_1350.json': [['寺', 135, 35.1, [0, 3, 1, 2]]],
  'p/0.json': { d: '2027-01-05', p: [
    // 額は 駅前→橋150、駅前→山300、駅前→寺500、橋→山200、橋→寺不明、山→寺250
    { i: 0, r: '山線', g: '山の町', h: '寺', n: ['駅前', '橋', '山', '寺'], x: pack(stops), o: [[0, 5, 20, 40]], s: ['0110000', '0100000'], t: [[540, 0, 0], [600, 0, 0], [1430, 0, 0]], b: '2001', f: [[150, 300, 500, 200, 250], '#$%& \''], q: [[0, '町', 135, 35]], m: ['2', '', '', ''] },
    { i: 0, r: '予約便', g: '山の町', h: '寺', n: ['駅前', '橋', '寺'], x: pack([stops[0]!, stops[1]!, stops[3]!]), o: [[0, 5, 30]], s: ['0110000'], t: [[660, 0, 0]], k: 1 },
  ] },
};
const load = async (p: string) => DATA[p] ?? null; const at = (lat: number) => ({ lat, lon: 135 });

describe('バスの便をさがす', () => {
  it('頼まれた時間に出る便を、運賃とのりばを付けて返す', async () => {
    const d = await direct(load, { from: at(35.001), to: at(35.0995), t0: T('09:30'), t1: T('12:00') });
    expect(d.trips.map((t: number[]) => t[1])).toEqual([T('10:00'), T('11:00')]); const [a, b] = d.trips.map((t: number[]) => d.ways[t[0]!]);
    expect([a.r, a.y, a.m, a.n.length, a.k]).toEqual(['山線', 500, '2', 4, undefined]); expect([b.r, b.y, b.k]).toEqual(['予約便', null, 1]); expect(d.feeds).toEqual([{ n: '山の町バス', o: '山の町', a: '2027-01-05' }]);
  });
  it('着く時刻で頼むと、それまでに着く便だけにする', async () => {
    const d = await direct(load, { from: at(35), to: at(35.1), t0: T('07:00'), t1: T('10:45'), by: 'arr' }); expect(d.trips.map((t: number[]) => t[1])).toEqual([T('09:00'), T('10:00')]);
  });
  it('夜中をまたぐ便は、次の日の時刻としても見つかる', async () => {
    const d = await direct(load, { from: at(35.05), to: at(35.1), t0: T('00:00', '2027-01-07'), t1: T('01:00', '2027-01-07') }); expect(d.trips.map((t: number[]) => t[1])).toEqual([T('00:10', '2027-01-07')]); expect(d.ways[0].y).toBe(250);
  });
  it('走らない日、逆向き、歩けば着く所では出さない', async () => {
    expect((await direct(load, { from: at(35), to: at(35.1), t0: T('06:00', '2027-01-09'), t1: T('23:00', '2027-01-09') })).trips).toEqual([]);
    expect((await direct(load, { from: at(35.1), to: at(35), t0: T('06:00'), t1: T('23:00') })).trips).toEqual([]);
    expect((await direct(load, { from: at(35), to: at(35.004), t0: T('06:00'), t1: T('23:00') })).trips).toEqual([]);
  });
  it('分からない運賃は null のままにする', async () => { expect((await direct(load, { from: at(35.012), to: at(35.1), t0: T('09:30'), t1: T('10:30') })).ways[0].y).toBeNull(); });
  it('バスで行ける駅を返す', async () => { expect((await hubs(load, { at: at(35.1), side: 'to', t0: T('09:00'), t1: T('13:00') }))[0]).toMatchObject({ name: '町', ride: 40 }); expect(await hubs(load, { at: at(35.1), side: 'from', t0: T('09:00'), t1: T('13:00') })).toEqual([]); });
  it('サーバーは、おかしな頼みを断る', async () => {
    const go = (q: string) => onRequestGet({ env: { ASSETS: { fetch: async () => new Response('', { status: 404 }) } }, request: new Request(`https://x.test/api/bus?${q}`) }) as Promise<Response>;
    for (const q of ['', 'from=35,135&to=35.1,135', 'from=1,2&to=35.1,135&t0=1&t1=2', 'from=35,135&to=35.1,135&t0=1&t1=999999999999', 'from=35,135&to=../x&t0=1&t1=2']) expect((await go(q)).status).toBe(400);
    expect(await (await go(`from=35,135&to=35.1,135&t0=${T('09:00')}&t1=${T('10:00')}`)).json()).toEqual({ ways: [], trips: [], feeds: [] });
  });
});

const stop = (name: string, lat: number, t: number) => ({ name, lat, lon: 135, t });
const leg = (walk: boolean, a: ReturnType<typeof stop>, b: ReturnType<typeof stop>): RailLeg => ({ walk, from: a, to: b, line: walk ? '' : '本線', sub: '', head: '', color: '', icon: walk ? 'walk' : 'train', paid: false, agency: '', fast: false, mid: [], path: [[135, a.lat], [135, b.lat]], metres: 0 });
/** 遠くの駅から町駅まで電車、そこから寺まで2時間歩く便 */
const train = (h: string, back = 0): RailTrip => tripOf([leg(false, stop('遠い駅', 34.8, T(h) - 30 * 60_000), stop('町', 35, T(h))), leg(true, stop('町', 35, T(h)), stop('END', 35.1, T(h) + (120 - back) * 60_000))]);
const answer = async (f: number, t: number, h0: string, h1: string): Promise<BusAnswer> => direct(load, { from: at(f), to: at(t), t0: T(h0), t1: T(h1) });

describe('電車とバスをつなぐ', () => {
  it('長く歩く区間をバスに替える。乗り換えに3分は見る', async () => {
    const runs = runsOf(await answer(35, 35.1, '09:00', '12:00'), { ...at(35), name: '町' }, { ...at(35.1), name: 'END' });
    const t = withEgress(train('09:40'), runs)!; expect(t.legs.map((l) => l.line)).toEqual(['本線', '', '山線', '']); expect([t.changes, t.arr]).toEqual([1, T('10:40')]); expect(t.legs[2]).toMatchObject({ yen: 500, sub: '2のりば', src: '山の町(1/5取得)' });
    expect(withEgress(train('09:58'), runs)!.legs[2]!.line).toBe('予約便'); expect(withEgress(train('10:58'), runs)).toBeNull();
  });
  it('帰りは、電車に間に合ういちばん遅いバスにする', async () => {
    const runs = runsOf(await answer(35, 35.1, '08:30', '12:00'), { ...at(35), name: 'START' }, { ...at(35.1), name: '寺駅' });
    const t = tripOf([leg(true, stop('START', 35, T('09:30')), stop('寺駅', 35.1, T('11:30'))), leg(false, stop('寺駅', 35.1, T('11:30')), stop('遠い駅', 35.4, T('12:00')))]); const got = withAccess(t, runs)!; expect([got.dep, got.legs[1]!.line, got.arr]).toEqual([T('10:00'), '山線', T('12:00')]);
  });
  it('バスの運賃を足す', () => { expect(new FareBook({ n: [], s: [], e: [], c: {} } as never).fare([{ stops: [], agency: '', shinkansen: false, train: false, yen: 500 }])).toEqual({ yen: 500, miss: false }); });
  it('両方の時刻表にある便は1つにまとめ、路線名を補う', async () => {
    const own = runsOf(await answer(35, 35.1, '09:30', '12:00'), { ...at(35), name: 'START' }, { ...at(35.1), name: 'END' }).map((r) => tripOf(r.legs)); expect(own).toHaveLength(2);
    const l: RailLeg = { ...leg(false, stop('駅前', 35, T('10:00')), stop('寺', 35.1, T('10:40'))), icon: 'bus', line: '山の町' }; const got = merged([tripOf([l])], own);
    expect(got.map((t) => t.legs.find((x) => !x.walk)!.line)).toEqual(['山線', '予約便']); expect(got[0]!.legs[0]).toMatchObject({ yen: 500, head: '寺' });
    // 同じ時刻に同じ停留所から出る別の便は、そのまま残す
    expect(merged([tripOf([{ ...l, to: stop('海', 34.9, T('10:40')) }])], own)).toHaveLength(3);
  });
  afterEach(() => vi.unstubAllGlobals());
  it('近くに駅がないときは、バスで行ける駅までの便を1回だけ調べてつなぐ', async () => {
    vi.stubGlobal('fetch', async (u: string) => onRequestGet({ env: { ASSETS: { fetch: async (x: URL) => { const j = DATA[x.pathname.replace('/data/bus/', '')]; return new Response(j ? JSON.stringify(j) : '', { status: j ? 200 : 404, headers: { 'content-type': 'application/json' } }); } } }, request: new Request(`https://x.test${u}`) }));
    const a: RailAsk = { from: at(34.8), to: at(35.1), at: T('09:00'), by: 'dep', local: false, kmh: 4.8 }; let n = 0; const got = await busJoined(a, [], async (x) => { n++; expect(x.to).toMatchObject({ lat: 35, lon: 135 }); return [train('09:40', 119)]; });
    expect(n).toBe(1); expect(got.map((t) => [t.dep, t.arr])).toEqual([[T('09:10'), T('10:40')]]);
  });
});
