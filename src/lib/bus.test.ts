import { afterEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error 配信元で動くJavaScript
import { direct, hubs, linked, overlay, pack } from '../../functions/_lib/bus.js';
// @ts-expect-error 配信元で動くJavaScript
import { onRequestGet } from '../../functions/api/bus.js';
// @ts-expect-error 配信元で動くJavaScript
import { chest } from '../../functions/_lib/shut.js';
import { busJoined, busOnly, merged, onward, runsOf, tripOf, withAccess, withEgress, type BusAnswer } from './bus';
import { FareBook } from './fare';
import { railUrl, type RailAsk, type RailLeg, type RailTrip } from './rail';

const T = (h: string, d = '2027-01-06') => Date.parse(`${d}T${h}:00+09:00`);
// 駅前(35.00,135.00)、橋(35.01)、山(35.05)、寺(35.10)。寺では乗れず、駅前では降りられない
const stops: [number, number][] = [[135, 35], [135, 35.01], [135, 35.05], [135, 35.1]];
const DATA: Record<string, unknown> = {
  'feeds.json': { at: '2027-01-05', d: '2027-01-05', days: [[1, 2], [3, 4]], cells: ['350_1350', '351_1350', '352_1350'], feeds: [{ n: '山の町バス', o: '山の町', a: '2027-01-05' }] },
  't/350_1350.json': [['駅前', 135, 35, [0, 0, 1, 0]], ['橋', 135, 35.01, [0, 1, 1, 1]], ['山', 135, 35.05, [0, 2]]],
  't/351_1350.json': [['寺', 135, 35.1, [0, 3, 1, 2]], ['寺前', 135, 35.101, [2, 0, 3, 0, 1000, 0]]],
  't/352_1350.json': [['海', 135, 35.25, [2, 1, 3, 1, 1000, 1]]],
  'p/0.json': { d: '2027-01-05', p: [
    // 額は 駅前→橋150、駅前→山300、駅前→寺500、橋→山200、橋→寺不明、山→寺250
    { i: 0, r: '山線', g: '山の町', h: '寺', n: ['駅前', '橋', '山', '寺'], x: pack(stops), o: [[0, 5, 20, 40]], s: ['0110000', '0100000'], t: [[540, 0, 0], [600, 0, 0], [1430, 0, 0]], b: '2001', f: [[150, 300, 500, 200, 250], '#$%& \''], q: [[0, '町', 135, 35]], m: ['2', '', '', ''] },
    { i: 0, r: '予約便', g: '山の町', h: '寺', n: ['駅前', '橋', '寺'], x: pack([stops[0]!, stops[1]!, stops[3]!]), o: [[0, 5, 30]], s: ['0110000'], t: [[660, 0, 0]], k: 1 },
    // 寺前から海へ。無料の便と、間に合わない便
    { i: 0, r: '海線', g: '山の町', h: '海', n: ['寺前', '海'], x: pack([[135, 35.101], [135, 35.25]]), o: [[0, 20]], s: ['0110000'], t: [[584, 0, 0], [650, 0, 0], [760, 0, 0]], f: 0 },
    { i: 0, r: '夏だけ', g: '山の町', h: '海', n: ['寺前', '海'], x: pack([[135, 35.101], [135, 35.25]]), o: [[0, 20]], s: ['0001000'], t: [[645, 0, 0]] },
  ] },
};
const load = async (p: string) => DATA[p] ?? null; const at = (lat: number) => ({ lat, lon: 135 });

describe('バスの便をさがす', () => {
  it('頼まれた時間に出る便を、運賃とのりばを付けて返す', async () => {
    const d = await direct(load, { from: at(35.001), to: at(35.0995), t0: T('09:30'), t1: T('12:00') });
    expect(d.trips.map((t: number[]) => t[1])).toEqual([T('10:00'), T('11:00')]); const [a, b] = d.trips.map((t: number[]) => d.ways[t[0]!]);
    expect([a.r, a.y, a.m, a.n.length, a.k]).toEqual(['山線', 500, '2', 4, undefined]); expect([b.r, b.y, b.k]).toEqual(['予約便', null, 1]); expect(d.feeds).toEqual([{ n: '山の町バス', o: '山の町', a: '2027-01-05' }]);
  });
  it('時刻表が切り替わる日に、終わる版のまとまりが多くても、始まる版の便が落ちない', async () => {
    const o = DATA['p/0.json'] as { d: string; p: object[] }; const old = Array.from({ length: 80 }, () => ({ ...o.p[0], s: ['0000000', '0000000'] }));  // 前の日で終わった版
    const two: Record<string, unknown> = { ...DATA, 'p/0.json': { d: o.d, p: [...old, o.p[0]] }, 't/350_1350.json': [['駅前', 135, 35, old.concat([{} as never]).flatMap((_, i) => [i, 0])]], 't/351_1350.json': [['寺', 135, 35.1, old.concat([{} as never]).flatMap((_, i) => [i, 3])]] };
    const d = await direct(async (p: string) => two[p] ?? null, { from: at(35), to: at(35.1), t0: T('08:30'), t1: T('10:30') }); expect(d.trips.map((t: number[]) => t[1])).toEqual([T('09:00'), T('10:00')]);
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
  it('2本を乗り継ぐ便を返す。3分で乗り換えられない便と、1時間より長く待つ便は使わない', async () => {
    const d = await linked(load, { from: at(35), to: at(35.25), t0: T('08:30'), t1: T('12:00') });
    // 9:00発は寺に9:40着で9:44発に(歩き2分と3分の余裕がなく)間に合わない。11:00発は11:30着で、次は12:40発なので待ちすぎ
    expect(d.joins.map((j: number[]) => [j[1], j[4]])).toEqual([[T('10:00'), T('10:50')]]); const [a, , , b, , , m] = d.joins[0]; expect([d.ways[a].r, d.ways[a].y, d.ways[b].r, d.ways[b].y, d.ways[b].n]).toEqual(['山線', 500, '海線', 0, ['寺前', '海']]); expect(m).toBeGreaterThan(100);
  });
  it('着く時刻で頼んでも、同じ乗り継ぎが見つかる', async () => {
    expect((await linked(load, { from: at(35), to: at(35.25), t0: T('08:00'), t1: T('11:15'), by: 'arr' })).joins.map((j: number[]) => [j[1], j[4]])).toEqual([[T('10:00'), T('10:50')]]);
    expect((await linked(load, { from: at(35), to: at(35.25), t0: T('08:00'), t1: T('11:05'), by: 'arr' })).joins).toEqual([]);
  });
  it('バスで行ける駅を返す', async () => { expect((await hubs(load, { at: at(35.1), side: 'to', t0: T('09:00'), t1: T('13:00') }))[0]).toMatchObject({ name: '町', ride: 40 }); expect((await hubs(load, { at: at(35.1), side: 'from', t0: T('09:00'), t1: T('13:00') })).map((x: { name: string }) => x.name)).toEqual(['海']); });
  it('駅とつながらない所では、反対側の端の停留所を返す', async () => {
    const h = await hubs(load, { at: at(35.25), side: 'to', t0: T('08:00'), t1: T('12:00') }); expect(h.map((x: { name: string; ride: number }) => [x.name, x.ride])).toEqual([['寺前', 20]]);
  });
  it('サーバーは、おかしな頼みを断る', async () => {
    const go = (q: string) => onRequestGet({ env: { ASSETS: { fetch: async () => new Response('', { status: 404 }) } }, request: new Request(`https://x.test/api/bus?${q}`) }) as Promise<Response>;
    for (const q of ['', 'from=35,135&to=35.1,135', 'from=1,2&to=35.1,135&t0=1&t1=2', 'from=35,135&to=35.1,135&t0=1&t1=999999999999', 'from=35,135&to=../x&t0=1&t1=2']) expect((await go(q)).status).toBe(400);
    expect(await (await go(`from=35,135&to=35.1,135&t0=${T('09:00')}&t1=${T('10:00')}`)).json()).toEqual({ ways: [], trips: [], joins: [], feeds: [] });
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
    // 停留所の書き方だけが違っても運賃を補い、公式ページで確かめた印も残す
    const hand = { name: '手入れ', at: '2026-01-05', url: '', note: '' }; const mine = own.map((x) => ({ ...x, legs: x.legs.map((y) => (y.src ? { ...y, hand } : y)) }));
    expect(merged([tripOf([{ ...l, from: stop('駅', 35, T('10:00')), to: stop('寺前', 35.1, T('10:40')) }])], mine)[0]!.legs[0]).toMatchObject({ yen: 500, hand });
    // 同じ時刻に同じ停留所から出る別の便は、そのまま残す
    expect(merged([tripOf([{ ...l, to: stop('海', 34.9, T('10:40')) }])], own)).toHaveLength(3);
  });
  it('2本の乗り継ぎを、乗り換えの歩きを入れて1つの便にする', async () => {
    const d = await linked(load, { from: at(35), to: at(35.25), t0: T('08:30'), t1: T('12:00') }); const [r] = runsOf({ ...d, trips: [] }, { ...at(35), name: 'START' }, { ...at(35.25), name: 'END' }); const t = tripOf(r!.legs);
    expect(t.legs.map((l) => l.line || '歩く')).toEqual(['歩く', '山線', '歩く', '海線', '歩く']); expect([t.changes, t.dep, t.arr]).toEqual([1, T('10:00'), T('11:10')]); expect(t.legs[2]).toMatchObject({ from: { name: '寺' }, to: { name: '寺前' } });
    expect(new FareBook({ n: [], s: [], e: [], c: {} } as never).fare(t.legs.filter((l) => !l.walk).map((l) => ({ stops: [], agency: '', shinkansen: false, train: false, yen: l.yen! })))).toEqual({ yen: 500, miss: false });
  });
  afterEach(() => vi.unstubAllGlobals());
  it('近くに駅がないときは、バスで行ける駅までの便を1回だけ調べてつなぐ', async () => {
    vi.stubGlobal('fetch', async (u: string) => onRequestGet({ env: { ASSETS: { fetch: async (x: URL) => { const j = DATA[x.pathname.replace('/data/bus/', '')]; return new Response(j ? JSON.stringify(j) : '', { status: j ? 200 : 404, headers: { 'content-type': 'application/json' } }); } } }, request: new Request(`https://x.test${u}`) }));
    const a: RailAsk = { from: at(34.8), to: at(35.1), at: T('09:00'), by: 'dep', local: false, kmh: 4.8 }; let n = 0; const got = await busJoined(a, [], async (x) => { n++; expect(x.to).toMatchObject({ lat: 35, lon: 135 }); return [train('09:40', 119)]; });
    expect(n).toBe(1); expect(got.map((t) => [t.dep, t.arr])).toEqual([[T('09:10'), T('10:40')]]);
  });
});

describe('ふもとの駅とバス停', () => {
  // バス停「ふもと口」と、245m 離れたロープウェイのふもとの駅
  const far = (w?: string): Record<string, unknown> => ({
    'feeds.json': { at: '2027-01-05', d: '2027-01-05', days: [[1, 2]], cells: ['350_1350'], rise: w ? [1] : [], feeds: [{ n: '町バス', o: '町', a: '2027-01-04' }] },
    't/350_1350.json': [['町', 135, 35, [0, 0]], ['ふもと口', 135, 35.05, [0, 1]], ['ふもと', 135, 35.0522, [1, 0]], ['山頂', 135, 35.07, [1, 1]]],
    'p/0.json': { d: '2027-01-05', p: [{ i: 0, r: '町線', g: '町', h: 'ふもと口', n: ['町', 'ふもと口'], x: pack([[135, 35], [135, 35.05]]), o: [[0, 20]], s: ['0110000'], t: [[600, 0, 0]] }, { i: 0, r: '山の線', g: '山', h: '山頂', ...(w ? { w } : {}), n: ['ふもと', '山頂'], x: pack([[135, 35.0522], [135, 35.07]]), o: [[0, 7]], s: ['0110000'], t: [[640, 0, 0]] }] },
  });
  it('ケーブルカーとロープウェイだけは、300mまで歩いて乗り継ぐ', async () => {
    const go = (w?: string) => linked(async (p: string) => far(w)[p] ?? null, { from: at(35), to: at(35.07), t0: T('09:00'), t1: T('12:00') });
    expect((await go('rope')).joins).toHaveLength(1); expect((await go()).joins).toHaveLength(0);
  });
  it('上がってすぐ下りるだけの便は出さない', async () => {
    const d = (w?: string): Record<string, unknown> => ({ 'feeds.json': { at: '2027-01-05', d: '2027-01-05', days: [[1, 2]], cells: ['350_1350'], rise: [0, 1], feeds: [{ n: '山', o: '山', a: '2027-01-04' }] }, 't/350_1350.json': [['ふもと', 135, 35, [0, 0, 1, 1]], ['山頂', 135, 35.03, [0, 1, 1, 0]]],
      'p/0.json': { d: '2027-01-05', p: [['ふもと', '山頂'], ['山頂', 'ふもと']].map((n, i) => ({ i: 0, r: '山の線', g: '山', h: n[1], ...(w ? { w } : {}), n, x: pack(i ? [[135, 35.03], [135, 35]] : [[135, 35], [135, 35.03]]), o: [[0, 7]], s: ['0110000'], t: [[600 + i * 15, 0, 0]] })) } });
    expect((await linked(async (p: string) => d('rope')[p] ?? null, { from: at(34.998), to: at(35.001), t0: T('09:00'), t1: T('12:00') })).joins).toHaveLength(0);
  });
});

it('川や港を渡る船は、まっすぐ測ると近くても出す。同じ岸で少し動くだけの所では出さない', async () => {
  const D = (w?: string): Record<string, unknown> => ({ 'feeds.json': { at: '2027-01-05', d: '2027-01-05', days: [[1, 2]], cells: ['350_1350'], feeds: [{ n: '渡船', o: '市', a: '2027-01-04' }] }, 't/350_1350.json': [['西の渡し場', 135, 35, [0, 0]], ['東の渡し場', 135, 35.004, [0, 1]]],
    'p/0.json': { d: '2027-01-05', p: [{ i: 0, r: '渡船', g: '市', h: '東の渡し場', ...(w ? { w } : {}), n: ['西の渡し場', '東の渡し場'], x: pack([[135, 35], [135, 35.004]]), o: [[0, 3]], s: ['0110000'], t: [[600, 0, 0]], f: 0 }] } });
  const ask = async (w: string | undefined, to: number) => { const d = D(w); return (await direct(async (p: string) => d[p] ?? null, { from: at(35), to: at(to), t0: T('09:50'), t1: T('10:30') })).trips.length; };
  expect([await ask('ferry', 35.004), await ask(undefined, 35.004), await ask('ferry', 35.0015)]).toEqual([1, 0, 0]);
});

describe('ケーブルカーとロープウェイ', () => {
  // ふもと - 中の駅 =(2分で接続)= 中の駅 - 山頂。平地なら歩いてもすぐの短さ
  const D: Record<string, unknown> = {
    'feeds.json': { at: '2027-01-05', d: '2027-01-05', days: [[1, 2]], cells: ['350_1350'], hill: [[0, 0, 135, 35]], feeds: [{ n: '山ケーブル', o: '山の会社', a: '2027-01-04', h: '火曜は運休です。', u: 'https://example.jp/t' }] },
    't/350_1350.json': [['ふもと', 135, 35, [0, 0]], ['中の駅', 135, 35.007, [0, 1, 1, 0]], ['山頂', 135, 35.014, [1, 1]]],
    'p/0.json': { d: '2027-01-05', p: [
      { i: 0, r: '山ケーブル', g: '山の会社', h: '中の駅', w: 'cable', n: ['ふもと', '中の駅'], x: pack([[135, 35], [135, 35.007]]), o: [[0, 6]], s: ['0110000'], t: [[600, 0, 0], [620, 0, 0]], f: 430, q: [[0, 'ふもと', 135, 35]] },
      { i: 0, r: '山ロープ', g: '山の会社', h: '山頂', w: 'rope', n: ['中の駅', '山頂'], x: pack([[135, 35.007], [135, 35.014]]), o: [[0, 3]], s: ['0110000'], t: [[608, 0, 0], [628, 0, 0]], f: 210 },
    ] },
  };
  const get = async (p: string) => D[p] ?? null; const q = { from: at(35), to: at(35.014), t0: T('09:50'), t1: T('10:30'), reach: 1500 };
  it('歩いてもすぐに見える短い区間でも出し、出どころに公式ページと注意を付ける', async () => {
    const r = await direct(get, { ...q, to: at(35.007) }); expect(r.trips).toHaveLength(2); expect(r.feeds[0]).toMatchObject({ h: '火曜は運休です。', u: 'https://example.jp/t' }); const leg = runsOf(r, { name: 'A', ...at(35) }, { name: 'B', ...at(35.007) })[0]!.legs[1]!; expect(leg.icon).toBe('cable'); expect(leg.hand).toEqual({ name: '山ケーブル', at: '2027-01-04', url: 'https://example.jp/t', note: '火曜は運休です。' });
  });
  it('途中の駅から山頂まで長く歩かせず、2分の接続で乗り継ぐ', async () => {
    expect((await direct(get, q)).trips).toHaveLength(0); const r = await linked(get, q); expect(r.joins.map((j: number[]) => [j[1], j[4]])).toEqual([[T('10:00'), T('10:08')], [T('10:20'), T('10:28')]]);
  });
  it('駅からふもとまで長く歩く便にも、行きと帰りでつなぐ', async () => {
    const S = (name: string, lat: number, t: string) => ({ name, ...at(lat), t: T(t) }); const L = (walk: boolean, a: ReturnType<typeof S>, b: ReturnType<typeof S>): RailLeg => ({ walk, from: a, to: b, line: walk ? '' : '本線', sub: '', head: '', color: '', icon: walk ? 'walk' : 'train', paid: false, agency: '', fast: false, mid: [], path: [], metres: walk ? 1500 : 0 });
    const up = runsOf(await direct(get, { ...q, to: at(35.007) }), { name: 'START', ...at(35) }, { name: 'END', ...at(35.007) }); const go = onward(tripOf([L(false, S('町', 34.9, '09:20'), S('駅', 34.986, '09:35')), L(true, S('駅', 34.986, '09:35'), S('END', 35, '09:58'))]), up, 'to')!;
    expect(go.legs.map((l) => `${l.from.name}${l.walk ? '~' : '-'}${l.to.name}`)).toEqual(['町-駅', '駅~ふもと', 'ふもと-中の駅']); expect(go.arr).toBe(T('10:06')); expect(go.walk).toBe(23);
    const down = [{ ...up[0]!, dep: T('10:00'), arr: T('10:06') }]; const back = onward(tripOf([L(true, S('START', 35, '10:10'), S('駅', 34.986, '10:33')), L(false, S('駅', 34.986, '10:40'), S('町', 34.9, '10:55'))]), down, 'from')!; expect(back.dep).toBe(T('10:00')); expect(back.legs.map((l) => l.walk)).toEqual([false, true, false]);
    expect(onward(tripOf([L(false, S('町', 34.9, '10:20'), S('駅', 34.986, '10:35')), L(true, S('駅', 34.986, '10:35'), S('END', 35, '10:58'))]), up, 'to')).toBeNull();
  });
  it('ふもとの駅へは、バス停より遠くからでも歩く', async () => { const far = { ...q, to: at(35.007), reach: 1000 }; expect((await direct(get, { ...far, from: at(34.988) })).ways[0].ma).toBeGreaterThan(1500); expect((await direct(get, { ...far, from: at(34.982) })).trips).toHaveLength(0); });
  it('山の上の駅は、電車で行ける駅として勧めない', async () => { expect((await hubs(get, { at: at(35.007), side: 'to', t0: q.t0, t1: q.t1, reach: 1500 })).map((h: { name: string }) => h.name)).toEqual(['ふもと']); });
});

it('桟橋からロープウェイの駅まで、離れていても決まった分だけ歩いて乗り継ぐ', async () => {
  const D: Record<string, unknown> = {
    'feeds.json': { at: '2027-01-04', d: '2027-01-03', cells: ['350_1350'], walks: [[135, 35.02, 135, 35.03, 26]], rise: [1], hill: [[1, 0, 135, 35.03], [0, 1, 135, 35.02]], days: [[3, 3]], feeds: [{ n: '船と山', o: '船と山', l: '', u: '', a: '2027-01-04', e: '2027-01-05', h: '' }] },
    't/350_1350.json': [['港', 135, 35, [0, 0]], ['島の桟橋', 135, 35.02, [0, 1]], ['谷', 135, 35.03, [1, 0]], ['獅子', 135, 35.05, [1, 1]]],
    'p/0.json': { d: '2027-01-03', p: [
      { i: 0, r: '島の船', g: '船', h: '島の桟橋', w: 'ferry', n: ['港', '島の桟橋'], x: pack([[135, 35], [135, 35.02]]), o: [[0, 10]], s: ['0001000'], t: [[600, 0, 0]], f: 200, q: [[0, '港口', 135, 35]] },
      { i: 0, r: '島ロープ', g: '山', h: '獅子', w: 'rope', n: ['谷', '獅子'], x: pack([[135, 35.03], [135, 35.05]]), o: [[0, 5]], s: ['0001000'], t: [[635, 0, 0], [640, 0, 0]], f: 1100, q: [[0, '谷', 135, 35.03]], v: [[0, 0, '港口', 135, 35, 36]] },
    ] },
  };
  const get = async (p: string) => D[p] ?? null; const d = await linked(get, { from: at(35), to: at(35.05), t0: T('09:50'), t1: T('12:00') });
  expect(d.joins).toHaveLength(1); expect([d.joins[0][4], d.joins[0][7]]).toEqual([T('10:40'), 26]); // 10:10に着いて26分歩き、3分の余裕を見る
  const [r] = runsOf({ ...d, trips: [] }, { ...at(35), name: 'START' }, { ...at(35.05), name: 'END' }); const walk = tripOf(r!.legs).legs.find((l) => l.walk && l.from.name === '島の桟橋')!; expect(walk.to.t - walk.from.t).toBe(26 * 60_000);
  expect((await direct(get, { from: at(35.02), to: at(35.05), t0: T('10:00'), t1: T('12:00') })).ways[0].wa).toBe(26);
  // 島の中の駅は、電車で行ける駅として勧めず、手前の港の駅を出す
  expect((await hubs(get, { at: at(35.05), side: 'to', t0: T('09:00'), t1: T('12:00') })).map((h: { name: string }) => h.name)).toEqual(['港口']);
});

it('ロープウェイの乗り場まで歩けても遠いときは、乗り場へ行くバスも調べる', async () => {
  const one = (r: string, a: number, b: number, t: number[], w?: string) => ({ i: w ? 1 : 0, r, g: '会社', h: '先', ...(w ? { w } : {}), n: ['前', '先'], x: pack([[135, a], [135, b]]), o: [[0, 5]], s: ['0001000'], t: t.map((x) => [x, 0, 0]), f: 100 });
  const D: Record<string, unknown> = { 'feeds.json': { at: '2027-01-04', d: '2027-01-03', cells: ['350_1350'], days: [[3, 3]], rise: [1], hill: [[1, 0, 135, 35.0131]], feeds: [{ n: 'バス', o: '', l: '', u: '', a: '2027-01-04', e: '' }, { n: '山ロープ', o: '', l: '', u: '', a: '2027-01-04', e: '', h: '' }] }, 't/350_1350.json': [['駅', 135, 35, [0, 0]], ['乗り場', 135, 35.013, [0, 1]], ['ふもと', 135, 35.0131, [1, 0]], ['山', 135, 35.04, [1, 1]]], 'p/0.json': { d: '2027-01-03', p: [one('ふもとバス', 35, 35.013, [570, 630]), one('山ロープ', 35.0131, 35.04, [580, 595, 610, 625, 640, 655, 670, 685], 'rope')].map((p, k) => (k ? { ...p, q: [[0, '駅', 135, 35]] } : p)) } };
  vi.resetModules();
  // @ts-expect-error 配信元で動くJavaScript
  const { onRequestGet: fresh } = await import('../../functions/api/bus.js'); // 前の試験で読んだファイルを覚えているため
  const r = await fresh({ env: { ASSETS: { fetch: async (x: URL) => { const j = D[x.pathname.replace('/data/bus/', '')]; return new Response(j ? JSON.stringify(j) : '', { status: j ? 200 : 404, headers: { 'content-type': 'application/json' } }); } } }, request: new Request(`http://far.example/api/bus?from=35,135&to=35.04,135&via=1&t0=${T('09:00')}&t1=${T('12:00')}`) } as never);
  const d = await r.json() as BusAnswer; expect(d.trips.length).toBeGreaterThanOrEqual(6); expect(d.ways[d.trips[0]![0]]!.wa).toBeGreaterThan(15); expect(d.joins!.length).toBeGreaterThan(0); expect(d.ways[d.joins![0]![0]]!.r).toBe('ふもとバス');
});

it('調べる時間の幅より後に出る直通のほうが楽な乗り継ぎは、出さない', async () => {
  const one = (r: string, n: string[], a: number, b: number, t: number, ride: number) => ({ i: 0, r, g: '会社', h: n[1], n, x: pack([[135, a], [135, b]]), o: [[0, ride]], s: ['0001000'], t: [[t, 0, 0]], f: 100 });
  const go = async (straight: boolean) => {
    const p = [one('手前線', ['駅', '中'], 35, 35.03, 630, 10), one('先線', ['中', '海'], 35.03, 35.08, 680, 12), ...(straight ? [one('直通', ['駅', '海'], 35, 35.08, 670, 22)] : [])];
    const D: Record<string, unknown> = { 'feeds.json': { at: '2027-01-04', d: '2027-01-03', cells: ['350_1350'], days: [[3, 3]], feeds: [{ n: 'バス', o: '', l: '', u: '', a: '2027-01-04', e: '' }] }, 't/350_1350.json': [['駅', 135, 35, straight ? [0, 0, 2, 0] : [0, 0]], ['中', 135, 35.03, [0, 1, 1, 0]], ['海', 135, 35.08, straight ? [1, 1, 2, 1] : [1, 1]]], 'p/0.json': { d: '2027-01-03', p } };
    vi.resetModules();
    // @ts-expect-error 配信元で動くJavaScript
    const { onRequestGet: fresh } = await import('../../functions/api/bus.js');
    const r = await fresh({ env: { ASSETS: { fetch: async (x: URL) => { const j = D[x.pathname.replace('/data/bus/', '')]; return new Response(j ? JSON.stringify(j) : '', { status: j ? 200 : 404, headers: { 'content-type': 'application/json' } }); } } }, request: new Request(`http://late${straight}.example/api/bus?from=35,135&to=35.08,135&via=1&t0=${T('09:30')}&t1=${T('11:00')}`) } as never);
    return await r.json() as BusAnswer;
  };
  expect((await go(false)).joins).toHaveLength(1); const d = await go(true); expect(d.trips).toHaveLength(0); expect(d.joins).toHaveLength(0);
});

it('調べる幅が長すぎるときは、サーバーが受け付ける26時間までにする', async () => {
  const seen: number[][] = []; vi.stubGlobal('fetch', async (u: string) => { const q = new URL(u, 'http://x').searchParams; seen.push([Number(q.get('t0')), Number(q.get('t1'))]); return Response.json({ ways: [], trips: [], feeds: [] }); });
  const a: RailAsk = { from: at(35), to: at(35.1), at: T('09:00'), by: 'dep', local: false, kmh: 4.8 }; const day = 26 * 3_600_000;
  await busOnly(a, T('09:00'), T('09:00') + 2 * day); await busOnly({ ...a, by: 'arr' }, T('09:00') - 2 * day, T('09:00')); vi.unstubAllGlobals();
  expect(seen).toEqual([[T('09:00'), T('09:00') + day], [T('09:00') - day, T('09:00')]]);
});

it('公開していない路線は、番号をずらして重ね、ふだんの便と乗り継げる', async () => {
  const one = (i: number, r: string, a: number, b: number, t: number, w?: string) => ({ i, r, g: '会社', h: '先', ...(w ? { w } : {}), n: ['前', '先'], x: pack([[135, a], [135, b]]), o: [[0, 10]], s: ['0001000'], t: [[t, 0, 0]], f: 100 });
  const D: Record<string, unknown> = { 'feeds.json': { at: '2027-01-04', d: '2027-01-03', cells: ['350_1350'], days: [[3, 3]], feeds: [{ n: 'バス', o: '', l: '', u: '', a: '2027-01-04', e: '' }] }, 't/350_1350.json': [['前', 135, 35, [0, 0]], ['先', 135, 35.03, [0, 1]]], 'p/0.json': { d: '2027-01-03', p: [one(0, 'ふもとバス', 35, 35.03, 600)] } };
  // 1日あとの版の上に重ねても、動く日がずれない
  const own = { d: '2027-01-02', hill: [], rise: [5000000], walks: [], days: { 5000: [4, 4] }, feeds: { 1000: { n: '山ロープ', o: '', l: '', u: '', a: '2027-01-04', e: '', h: '' } }, t: { '350_1350': [['ふもと', 135, 35.03, [5000000, 0]], ['山', 135, 35.06, [5000000, 1]]] }, p: { 5000: { d: '2027-01-02', p: [{ ...one(1000, '山ロープ', 35.03, 35.06, 620, 'rope'), s: ['0000100'] }] } } as Record<string, object> };
  const shut = { ...own, cells: ['350_1350'], read: async (k: 't' | 'p', i: string) => own[k][i as '350_1350'] ?? null };
  const load = async (p: string) => D[p] ?? null; const q = { from: at(35), to: at(35.06), t0: T('09:30'), t1: T('12:00') };
  expect((await linked(load, q)).joins).toHaveLength(0); const d = await linked(overlay(load, shut), q); expect(d.joins).toHaveLength(1); expect(d.feeds.map((f: { n: string }) => f.n)).toEqual(['バス', '山ロープ']);
});

it('暗号にして分けて置いた時刻表は、鍵と名前がそろったときだけ開く', async () => {
  const raw = Uint8Array.from({ length: 64 }, (_, i) => i); const key = btoa(String.fromCharCode(...raw)); const text = new TextEncoder(); const files: Record<string, ArrayBuffer> = {}; let asked = 0;
  const put = async (at: string, v: object) => {
    const z = await new Response(new Blob([JSON.stringify(v)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer(); const iv = raw.slice(0, 12);
    const c = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: text.encode(at) }, await crypto.subtle.importKey('raw', raw.slice(0, 32), 'AES-GCM', false, ['encrypt']), z);
    const h = await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', raw.slice(32), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), text.encode(`name\0${at}`));
    const n = `${[...new Uint8Array(h)].slice(0, 16).map((x) => x.toString(16).padStart(2, '0')).join('')}.bin`; files[n] = await new Blob([iv, c]).arrayBuffer(); return n;
  };
  const a = await put('t/175_675', { '350_1350': [['駅', 135, 35, [5000000, 0]]] }); const b = await put('p/5000', { p: [1] }); const get = async (n: string) => { asked++; return files[n] ?? null; };
  const read = chest(key, get); expect(await read('t', '350_1350')).toEqual([['駅', 135, 35, [5000000, 0]]]); expect(await read('t', '351_1351')).toBeNull(); expect(asked).toBe(1); expect(await read('p', '5000')).toEqual({ p: [1] }); expect(await read('p', '5001')).toBeNull();
  const other = chest(btoa(String.fromCharCode(...raw.map((x) => x ^ 1))), async () => files[a]); expect(await other('t', '350_1350')).toBeNull(); // 鍵が違えば開かない
  const mixed = chest(key, async () => files[b]); expect(await mixed('t', '350_1350')).toBeNull(); // 中身の入れかわりにも気づく
});

it('ケーブルカーなどの乗り場へは、まず15分まで歩く便で探す', () => {
  const a: RailAsk = { from: at(35), to: at(35.1), at: T('09:00'), by: 'dep', local: false, kmh: 4.8, near: 'to' }; const q = (r?: number) => { const u = new URL(railUrl(a, undefined, r)).searchParams; return [u.get('maxPreTransitTime'), u.get('maxPostTransitTime')]; };
  expect(q()).toEqual(['1500', '900']); expect(q(2700)).toEqual(['2700', '2700']);
});
