import { describe, expect, it } from 'vitest';
import { actions, getState, initialState, parseState, reconcile, spotStop, type SpotCopy } from './store';
import { toShop } from './shops';
import { parseTransit, reachStation, stationsNear, yahooTransit } from './transit';
import { addDays, alignRides, clock, dateLabel, dayText, fromInput, parseTrips, relink, schedule, toInput, type Day, type Stop, type Trip, roughMinutes } from './trip';
import type { Spot, Station } from './types';

const stop = (name: string, o: Partial<Stop> = {}): Stop => ({ id: name, name, stay: 60, leg: { mode: 'auto' }, ...o });
const day = (...stops: Stop[]): Day => ({ id: 'd', start: 540, stops });
const KYOTO = { lat: 34.9858, lon: 135.7588 }; const KIYOMIZU = { lat: 34.9949, lon: 135.785 }; const GINKAKU = { lat: 35.027, lon: 135.7982 };
const RIDE = { line: '近鉄京都線急行', from: '京都', to: '近鉄奈良', dep: 660, arr: 708 };

describe('時刻', () => {
  it('表示と入力', () => {
    expect(clock(540)).toBe('9:00'); expect(clock(1470)).toBe('翌0:30'); expect(toInput(1470)).toBe('00:30');
    expect(fromInput('07:05')).toBe(425); expect(fromInput('')).toBeUndefined(); expect(fromInput('24:00')).toBeUndefined();
  });
  it('月や年をまたぐ日付と曜日', () => { expect(addDays('2026-12-31', 1)).toBe('2027-01-01'); expect(dateLabel('2027-01-12')).toBe('1/12(火)'); });
});

describe('予定の計算', () => {
  it('近ければ徒歩、遠ければ乗り物の目安で、順に時刻が決まる', () => {
    const p = schedule(day(stop('清水寺', KIYOMIZU), stop('八坂', { lat: 35.0037, lon: 135.7786 }), stop('銀閣寺', GINKAKU)), 4.2);
    expect(p.slots[0]).toMatchObject({ start: 540, leave: 600 });
    expect(p.slots[1]!.move).toMatchObject({ mode: 'walk', rough: true, out: 600 }); expect(p.slots[2]!.move!.mode).toBe('transit');
    for (let i = 1; i < 3; i++) expect(p.slots[i]!.arrive).toBe(p.slots[i - 1]!.leave + p.slots[i]!.move!.min!);
    expect(p.end).toBe(p.slots[2]!.leave);
  });
  it('歩く速さが所要時間に効く', () => {
    const d = day(stop('a', KIYOMIZU), stop('b', { lat: 35.0037, lon: 135.7786 }));
    expect(schedule(d, 3.2).slots[1]!.arrive).toBeGreaterThan(schedule(d, 5).slots[1]!.arrive);
  });
  it('便の時刻に合わせ、駅までの徒歩と余裕を計算する', () => {
    const p = schedule(day(stop('東寺', { ...KYOTO, stay: 90 }), stop('奈良', { leg: { mode: 'auto', rides: [RIDE], access: 10, egress: 5, fare: 760 }, cost: 600 })), 4.2);
    expect(p.slots[1]!.move).toMatchObject({ timed: true, out: 650, in: 713, spare: 20, min: 63 }); expect(p.cost).toBe(1360); expect(p.troubles).toBe(0);
  });
  it('乗り遅れと、約束の時刻への遅れを知らせる', () => {
    const p = schedule(day(stop('東寺', { stay: 120 }), stop('奈良', { leg: { mode: 'transit', rides: [RIDE], access: 10 }, at: 700 })), 4.2);
    expect(p.slots[1]!.move!.spare).toBe(-10); expect(p.slots[1]!.late).toBe(8); expect(p.troubles).toBe(2);
  });
  it('早く着いたら始まるまで待つ', () => expect(schedule(day(stop('a', { at: 600 })), 4.2).slots[0]).toMatchObject({ arrive: 540, start: 600, wait: 60, leave: 660 }));
  it('位置がわからない場所は、所要時間を入れるまで未定とする', () => {
    expect(schedule(day(stop('a'), stop('b')), 4.2).slots[1]!.move!.min).toBeNull();
    expect(schedule(day(stop('a'), stop('b', { leg: { mode: 'walk', min: 7 } })), 4.2).slots[1]).toMatchObject({ arrive: 607 });
  });
  it('徒歩に切り替えると、控えた便は計算に使わない', () => expect(schedule(day(stop('a', KYOTO), stop('b', { ...KIYOMIZU, leg: { mode: 'walk', rides: [RIDE] } })), 4.2).slots[1]!.move!.timed).toBe(false));
  it('文章にできる', () => {
    const t: Trip = { id: 't', title: '奈良', date: '2027-01-12', days: [day(stop('京都駅', { stay: 0 }), stop('奈良', { leg: { mode: 'auto', rides: [RIDE], fare: 760 } }))] };
    expect(dayText(t, 0, 4.2)).toBe('奈良 1日目 1/12(火)\n\n9:00 京都駅\n  11:00 京都 → 11:48 近鉄奈良 近鉄京都線急行\n11:48〜12:48 奈良\n\n費用の合計 760円');
  });
});

describe('乗換案内', () => {
  it('検索条件つきのリンク', () => {
    const q = new URL(yahooTransit('京都', '奈良', '2026-12-31', 1440 + 65)).searchParams;
    expect(Object.fromEntries(q)).toEqual({ from: '京都', to: '奈良', y: '2027', m: '01', d: '01', hh: '01', m1: '0', m2: '5', type: '1' });
  });
  const screen = `早時間順
1
09:10→09:34（24分）
早楽安
IC優先:240円乗換:0回14.9km

ルート共有

09:10
\t発\t京都時刻表地図
ＪＲ奈良線
当駅始発奈良行
[発] 10番線 → [着] 3・4番線
8駅

240円

09:34
\t着\t宇治(奈良線)時刻表地図

2
09:34→09:51（17分）
IC優先:1,240円乗換:0回14.9km

09:34
\t発\t京都時刻表地図
ＪＲみやこ路快速603号
09:51
\t着\t宇治(奈良線)時刻表地図`;
  it('画面をコピーした文章から、候補をすべて読む', () => expect(parseTransit(screen)).toEqual([
    { rides: [{ line: 'JR奈良線', from: '京都', to: '宇治(奈良線)', dep: 550, arr: 574 }], fare: 240 },
    { rides: [{ line: 'JRみやこ路快速603号', from: '京都', to: '宇治(奈良線)', dep: 574, arr: 591 }], fare: 1240 },
  ]));
  it('共有の文面を読む。乗り換えと徒歩も分ける', () => expect(parseTransit(`京都⇒奈良
2027年1月12日(火)
09:00⇒10:05
------------------------------
所要時間：1時間5分
運賃[IC優先]：760円
------------------------------

■京都　4番線発
｜近鉄京都線急行　近鉄奈良行
｜09:00-09:48［48分］
｜760円
■近鉄奈良　2番線着
｜徒歩
｜09:50-10:05［15分］
■奈良`)).toEqual([{ rides: [
    { line: '近鉄京都線急行 近鉄奈良行', from: '京都', to: '近鉄奈良', dep: 540, arr: 588 },
    { line: '徒歩', from: '近鉄奈良', to: '奈良', dep: 590, arr: 605 }], fare: 760 }]));
  it('日付をまたぐ便', () => expect(parseTransit('東京⇒高松\n21:50⇒07:27')).toEqual([{ rides: [{ line: '', from: '東京', to: '高松', dep: 1310, arr: 1887 }] }]));
  it('関係のない文章からは何も作らない', () => { expect(parseTransit('今日は9:00に集合')).toEqual([]); expect(parseTransit('')).toEqual([]); });
  const st: Station[] = [{ name: '近鉄奈良', lat: 34.6844, lon: 135.8279, pref: '', ferry: false }, { name: '奈良', lat: 34.6806, lon: 135.8188, pref: '', ferry: false }, { name: '奈良', lat: 34.6806, lon: 135.8189, pref: '', ferry: false }];
  it('近い駅と、駅からの徒歩', () => {
    const p = { lat: 34.685, lon: 135.8398 };
    expect(stationsNear(st, p, 4.2).map((s) => s.name)).toEqual(['近鉄奈良', '奈良']);
    expect(reachStation(st, '近鉄奈良駅', p, 4.2)).toMatchObject({ min: 21, ride: false }); expect(reachStation(st, '宇治', p, 4.2)).toBeUndefined();
    expect(reachStation(st, '奈良', { lat: 34.63, lon: 135.82 }, 4.2)).toMatchObject({ ride: true });
  });
});

describe('旅程の保存', () => {
  const s: SpotCopy = { id: 'o:x', name: '東寺', lat: 34.98, lon: 135.7478, genre: 'temple', group: 'temple', area: '京都府', pop: 0, stay: 60 };
  it('作って、書き出して、読み直せる', () => {
    const id = actions.addTrip('京都', '2027-01-12', 2); const d = getState().trips[0]!.days[0]!.id;
    actions.editDay(id, d, (x) => ({ ...x, stops: [spotStop(s), stop('昼食', { at: 720, cost: 1200, leg: { mode: 'transit', rides: [RIDE], fare: 230 } })] }));
    expect(parseState(JSON.parse(JSON.stringify(getState())))!.trips).toEqual(getState().trips);
    const t = getState().trips[0]!; actions.removeTrip(id); expect(getState().trips).toEqual([]);
    actions.putTrip(t, 0); expect(getState().trips).toEqual([t]); actions.removeTrip(id);
  });
  it('以前の記録も読める。壊れた項目だけ捨てる', () => {
    expect(parseState({ v: 1, marks: {} })!.trips).toEqual([]);
    const t = parseTrips([{ title: 'x', date: '2027-13-45', days: [] }, { title: 'y', date: '2027-01-12', days: [{ stops: [{ name: 1 }, { name: 'ok', stay: -5, lat: 1, leg: { mode: '?', rides: [{ dep: 'a' }] } }] }] }]);
    expect(t).toHaveLength(1); expect(t[0]!.days[0]!.stops).toHaveLength(1); expect(t[0]!.days[0]!.stops[0]).toMatchObject({ name: 'ok', stay: 0, leg: { mode: 'auto' } }); expect(t[0]!.days[0]!.stops[0]!.lat).toBeUndefined();
  });
  it('データ更新でIDが変わっても、旅程の場所がつながる', () => {
    const st0 = { ...initialState(), trips: [{ id: 't', title: '', date: '2027-01-12', days: [day(spotStop(s))] }] };
    expect(reconcile(st0, [{ ...s, id: 'o:new', lat: 34.9801, fame: 0, conf: 1 } as Spot]).trips[0]!.days[0]!.stops[0]!.spot!.id).toBe('o:new');
  });
});

describe('便の時刻と並べ替え', () => {
  it('深夜に出発が続く便は翌日の時刻にそろえる', () => {
    expect(alignRides([{ ...RIDE, dep: 1430, arr: 10 }, { ...RIDE, dep: 20, arr: 50 }], 1400).map((r) => [r.dep, r.arr])).toEqual([[1430, 1450], [1460, 1490]]);
    expect(alignRides([{ ...RIDE, dep: 15, arr: 40 }], 1435)[0]).toMatchObject({ dep: 1455, arr: 1480 });
  });
  it('準備より少し早い便は翌日に送らず、間に合わない便として残す', () => { expect(alignRides([RIDE], 700)[0]).toMatchObject({ dep: 660, arr: 708 }); });
  it('前の場所が変わった区間だけ便を消す', () => {
    const leg = { mode: 'transit' as const, rides: [RIDE] }; const [a, b, c, d] = [stop('a'), stop('b', { leg }), stop('c', { leg }), stop('d', { leg })];
    const r = relink([a!, b!, c!, d!], [a!, c!, b!, d!]);
    expect(r.map((s) => !!s.leg.rides)).toEqual([false, false, false, false]);
    expect(relink([a!, b!, c!, d!], [a!, b!, d!]).map((s) => !!s.leg.rides)).toEqual([false, true, false]);
  });
  it('車での移動は並べ替えても車のまま', () => { const c = stop('c', { leg: { mode: 'car', min: 20 } }); expect(relink([stop('a'), stop('b'), c], [stop('a'), c, stop('b')])[1]!.leg).toEqual({ mode: 'car' }); });
});

describe('普通の店', () => {
  it('種類と日本語名を読み取る', () => {
    expect(toShop({ class: 'restaurant', subclass: 'restaurant', name: 'Ajiro', 'name:ja': '阿じろ' }, 35, 135)).toMatchObject({ id: 'm:阿じろ@35.0000,135.0000', name: '阿じろ', kind: 'food', label: '飲食店' });
    expect(toShop({ class: 'toilets', subclass: 'toilets' }, 35, 135)).toMatchObject({ name: 'トイレ', kind: 'wc' });
  });
  it('対象外の種類と名前のない店は出さない', () => { expect(toShop({ class: 'school', name: '学校' }, 35, 135)).toBeNull(); expect(toShop({ class: 'cafe' }, 35, 135)).toBeNull(); });
});

it('移動の目安は、遠いほど長くなる', () => {
  for (const mode of ['transit', 'car', 'walk'] as const) { let prev = 0; for (let km = 0.5; km < 600; km += 0.5) { const m = roughMinutes(mode, km, 4.2); expect(m).toBeGreaterThanOrEqual(prev); prev = m; } }
});
