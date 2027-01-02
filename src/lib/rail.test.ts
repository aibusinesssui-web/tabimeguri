import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { tripLink } from './share';
import { parseTrips } from './trip';
import { atMinute, beside, bestOf, dayOf, edgeOf, fromField, hm, inkOn, lineFinder, noDetour, pack, railUrl, readBoard, readPlan, sortTrips, tagsOf, toField, toMove, trainName, unpack, type Lines, type RawLeg, type RawPlan } from './rail';

const find = lineFinder(JSON.parse(readFileSync('public/data/lines.json', 'utf8')) as Lines);
const T = (h: string) => new Date(Date.parse(`2027-01-12T${h}:00+09:00`)).toISOString();
const at = (name: string, lat: number, lon: number) => ({ name, lat, lon });
const P = { 京都: at('京都', 34.9846, 135.7584), 奈良: at('奈良', 34.6808, 135.8189), 嵯峨嵐山: at('嵯峨嵐山', 35.0182, 135.6809), 大阪: at('大阪', 34.7025, 135.4959), 新大阪: at('新大阪', 34.7335, 135.5) };
const leg = (from: RawLeg['from'], to: RawLeg['to'], a: string, b: string, more: Partial<RawLeg> = {}): RawLeg => ({ mode: 'REGIONAL_RAIL', from, to, startTime: T(a), endTime: T(b), agencyName: 'JR', routeType: 106, routeShortName: '8898631', ...more });
const walk = (from: RawLeg['from'], to: RawLeg['to'], a: string, b: string): RawLeg => ({ mode: 'WALK', from, to, startTime: T(a), endTime: T(b), distance: 200 });
const plan = (...l: RawLeg[][]): RawPlan => ({ itineraries: l.map((legs) => ({ legs, startTime: legs[0]!.startTime, endTime: legs.at(-1)!.endTime })) });
const one = (l: RawLeg) => readPlan(plan([l]), find)[0]!.legs[0]!;

describe('時刻', () => {
  it('端末の時間帯によらず日本時間で出す', () => { const t = Date.parse('2027-01-11T15:05:00Z'); expect(hm(t)).toBe('0:05'); expect(dayOf(t)).toBe('2027-01-12'); expect(toField(t)).toBe('2027-01-12T00:05'); expect(fromField('2027-01-12T00:05')).toBe(t); expect(fromField('')).toBeNull(); });
  it('終電は夜中まで、始発は明け方から。夜中の1時はまだ前の日とみる', () => {
    const night = atMinute('2027-01-13', 60); expect(edgeOf(night, 'last')).toEqual({ at: atMinute('2027-01-13', 170), by: 'arr' }); expect(edgeOf(atMinute('2027-01-12', 600), 'last')).toEqual({ at: atMinute('2027-01-13', 170), by: 'arr' }); expect(edgeOf(atMinute('2027-01-12', 600), 'first')).toEqual({ at: atMinute('2027-01-12', 210), by: 'dep' });
  });
});
describe('路線の名前', () => {
  it('番号しかない便に、停まる駅から路線名を付ける', () => { expect(one(leg(P.京都, P.嵯峨嵐山, '10:08', '10:25', { intermediateStops: ['丹波口', '二条', '円町'].map((n) => at(n, 35, 135.7)) }))).toMatchObject({ line: 'JR嵯峨野線', sub: '', paid: false }); });
  it('近鉄はJRと混ぜない。特急は別料金', () => { expect(one(leg(P.京都, at('大和西大寺', 34.69, 135.78), '10:10', '10:39', { agencyName: '近畿日本鉄道', routeType: 103, intermediateStops: [at('近鉄丹波橋', 34.9, 135.7)] }))).toMatchObject({ line: '近鉄京都線', sub: '特急', paid: true }); });
  it('列車名を読みやすくする', () => {
    expect(trainName('Ｄみやこ路快速605号', '京都')).toBe('みやこ路快速'); expect(trainName('Ｅ快速201号', '京都')).toBe('快速'); expect(trainName('（新快速）3号', '大阪')).toBe('新快速'); expect(trainName('のぞみ23号', '東京')).toBe('のぞみ23号'); expect(trainName('ひのとり　６２１列車', '')).toBe('ひのとり 621列車');
    expect(trainName('はしだて7号（京都―夕日ヶ浦木津温泉）%0a（夕日ヶ浦木津温泉―豊岡(兵庫県)）', '京都')).toBe('はしだて7号'); expect(trainName('（ＪＲ難波―奈良）%0aＤみやこ路快速604号（奈良―京都）', '奈良')).toBe('みやこ路快速');
  });
  it('会社名に電鉄とあってもバスはバス。富山の市内電車は、バスという種類でも電車', () => {
    const bus = (agencyName: string, routeLongName?: string) => one(leg(P.京都, P.大阪, '10:00', '10:30', { mode: 'BUS', routeType: 3, agencyName, routeLongName })).icon;
    expect(['京王電鉄バス株式会社', '熊本電鉄バス', '広島電鉄'].map((a) => bus(a, '3号線'))).toEqual(['bus', 'bus', 'bus']); expect(bus('富山地方鉄道株式会社', '下赤江(米田)線')).toBe('bus');
    expect(['市内軌道線', '富山港線（南富山）', '環状線'].map((l) => bus('富山地方鉄道株式会社', l))).toEqual(['train', 'train', 'train']);
  });
  it('新幹線と有料の種別、無料の特急を分ける', () => {
    expect(one(leg(P.京都, P.新大阪, '10:08', '10:22', { routeType: 101, routeShortName: 'のぞみ327号' }))).toMatchObject({ line: 'のぞみ327号', sub: '新幹線', paid: true });
    expect(one(leg(at('新宿', 35.69, 139.7), at('小田原', 35.25, 139.15), '10:00', '11:10', { agencyName: '小田急電鉄', routeLongName: '小田急小田原線', routeShortName: 'OH', headsign: '【有料特急】箱根湯本' }))).toMatchObject({ line: '小田急小田原線', sub: '特急', head: '箱根湯本', paid: true });
    expect(one(leg(at('新宿', 35.69, 139.7), at('高尾山口', 35.63, 139.27), '10:00', '10:55', { agencyName: '京王電鉄', routeLongName: '京王線', headsign: '【特急】高尾山口', routeType: 109 }))).toMatchObject({ sub: '特急', paid: false });
    expect(one(leg(at('大阪梅田(阪急)', 34.7, 135.49), at('神戸三宮(阪急)', 34.69, 135.19), '10:00', '10:27', { agencyName: '阪急電鉄', routeType: 103 }))).toMatchObject({ paid: false, from: { name: '大阪梅田' } });
  });
  it('バスは会社と系統で出し、行き先の余分を落とす', () => { expect(one(leg(P.京都, P.奈良, '10:00', '10:20', { mode: 'BUS', routeType: 3, agencyName: '草軽交通株式会社', routeShortName: '', headsign: '草津温泉(系統:01 急行バス 経由) 【2番のりば】' }))).toMatchObject({ line: '草軽交通', head: '草津温泉', icon: 'bus' }); });
  it('名前が決められなければ会社名にとどめる', () => { expect(one(leg(at('ない駅', 35, 135), at('ない駅2', 35, 135.1), '10:00', '10:20'))).toMatchObject({ line: 'JR' }); });
});
describe('便の整理', () => {
  it('同じ便は1つに、あとから出て先に着く便に負けるものは外す', () => {
    const a = leg(P.京都, P.奈良, '10:04', '10:51'); const slow = leg(P.京都, at('別', 34.7, 135.8), '10:00', '11:20');
    const r = readPlan(plan([walk(at('START', 34.98, 135.75), P.京都, '10:01', '10:04'), a], [walk(at('START', 34.98, 135.75), P.京都, '10:01', '10:04'), { ...a, endTime: T('10:52') }], [slow]), find); expect(r).toHaveLength(1); expect(r[0]).toMatchObject({ changes: 0, walk: 3 }); expect(hm(r[0]!.dep)).toBe('10:01');
  });
  it('安くて遅い便は、別料金の速い便があっても残す', () => { const r = readPlan(plan([leg(P.京都, P.新大阪, '10:08', '10:22', { routeType: 101, routeShortName: 'のぞみ327号' })], [leg(P.京都, at('大阪', 34.7, 135.5), '10:05', '10:40')]), find); expect(r).toHaveLength(2); expect(tagsOf(r).size).toBeGreaterThan(0); });
  it('はじめに開く便は、乗り換えと歩きも考えて選ぶ', () => { const r = readPlan(plan([leg(P.京都, P.新大阪, '10:00', '10:12'), leg(P.新大阪, P.大阪, '10:15', '10:20'), leg(P.大阪, P.奈良, '10:25', '10:58')], [leg(P.京都, P.奈良, '10:04', '11:00')]), find); expect(bestOf(r, 'dep')!.changes).toBe(0); expect(bestOf([], 'dep')).toBeUndefined(); });
  it('壊れた答えでも落ちない', () => { expect(readPlan({}, null)).toEqual([]); expect(readPlan({ itineraries: [{ startTime: 'x', endTime: 'y', legs: [] }] }, null)).toEqual([]); expect(readPlan(plan([walk(P.京都, P.奈良, '10:00', '10:30')]), null)).toEqual([]); });
  it('旅程に入れると、日付をまたぐ便は1440分より後になる', () => {
    const t = readPlan(plan([walk(at('START', 34.98, 135.75), P.京都, '10:01', '10:04'), leg(P.京都, P.奈良, '10:04', '10:51'), walk(P.奈良, at('END', 34.68, 135.82), '10:51', '10:55')]), find)[0]!;
    expect(toMove(t, '2027-01-12')).toMatchObject({ mode: 'transit', access: 3, egress: 4, rides: [{ from: '京都', to: '奈良', dep: 604, arr: 651 }] }); expect(toMove(t, '2027-01-11').rides![0]!.dep).toBe(2044);
  });
});
describe('問い合わせ', () => {
  const ask = { from: { lat: 34.985849, lon: 135.758766 }, to: { lat: 34.68123, lon: 135.81975 }, at: Date.parse('2027-01-12T01:00:00Z'), by: 'dep' as const, local: false, kmh: 4.2 };
  it('自宅などは約100mにぼかして送る', () => { const q = new URL(railUrl({ ...ask, blur: { from: true } })).searchParams; expect(q.get('fromPlace')).toBe('34.986,135.759'); expect(q.get('toPlace')).toBe('34.6812,135.8197'); expect(q.get('time')).toBe('2027-01-12T01:00:00Z'); expect(q.has('transitModes')).toBe(false); });
  it('新幹線を外す、到着時刻で探す', () => { const q = new URL(railUrl({ ...ask, by: 'arr', local: true }, 'NEXT')).searchParams; expect(q.get('arriveBy')).toBe('true'); expect(q.get('transitModes')).not.toContain('HIGHSPEED'); expect(q.get('pageCursor')).toBe('NEXT'); });
});
it('線の座標と文字の色', () => { expect(unpack('_p~iF~ps|U_ulLnnqC_mqNvxq`@', 5)).toEqual([[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]]); expect(inkOn('#ffcc00')).toBe('#1b1b1d'); expect(inkOn('#0000cd')).toBe('#ffffff'); });

describe('並べ替えと前後の便', () => {
  const r = readPlan(plan([leg(P.京都, P.新大阪, '10:08', '10:22', { routeType: 101, routeShortName: 'のぞみ327号' })], [leg(P.京都, at('大阪', 34.7, 135.5), '10:05', '10:40')], [leg(P.京都, P.奈良, '10:30', '11:20')]), find); const f = new Map(r.map((t, i) => [t.id, { yen: [580, 1450, 400][i]!, miss: false }]));
  it('最短、最安で並ぶ。特急料金のかかる便は、最安では後ろ', () => { expect(sortTrips(r, 'fast', f)[0]!.paid).toBe(true); expect(sortTrips(r, 'cheap', f).map((t) => f.get(t.id)!.yen)).toEqual([400, 580, 1450]); expect(sortTrips(r, 'cheap', new Map([[r[2]!.id, { yen: 100, miss: true }], [r[0]!.id, { yen: 580, miss: false }]]))[0]!.id).toBe(r[0]!.id); });
  it('並べ方によらず、時刻の順で前後に動く', () => { expect(beside(r, r[1]!.id, 'next')!.id).toBe(r[2]!.id); expect(beside(r, r[0]!.id, 'prev')).toBeUndefined(); expect(beside(r, undefined, 'next')).toBeUndefined(); });
  it('前の便を足しても、はじめの便は変わらない', () => { expect(hm(bestOf(r, 'dep', Date.parse(T('10:20')))!.dep)).toBe('10:30'); });
});
describe('線の記録', () => {
  it('座標を文字列にして戻せる', () => { const p: [number, number][] = [[135.7584, 34.9846], [135.70001, 34.98], [-0.5, -12.34567]]; expect(unpack(pack(p), 5)).toEqual(p); });
  it('旅程に線を残し、読み直しても消えない。壊れた線は捨てる。共有のリンクには入れない', async () => {
    const t = readPlan(plan([walk(at('START', 34.98, 135.75), P.京都, '10:01', '10:04'), leg(P.京都, P.奈良, '10:04', '10:51')]), find)[0]!; const m = toMove(t, '2027-01-12', { yen: 720, miss: false }); expect(m.fare).toBe(720); expect(m.way!.map((w) => !!w.c)).toEqual([false, true]);
    const stop = (id: string, leg: unknown) => ({ id, name: id, lat: 35, lon: 135, stay: 0, leg }); const trip = (leg: unknown) => ({ id: 't', title: 'x', date: '2027-01-12', days: [{ id: 'd', start: 540, stops: [stop('a', { mode: 'auto' }), stop('b', leg)] }] });
    const kept = parseTrips([trip(m)])[0]!; expect(kept.days[0]!.stops[1]!.leg.way).toEqual(m.way); expect(parseTrips([trip({ ...m, way: [{ c: 'red', p: 'x' }, { c: '', p: '<b>' }] })])[0]!.days[0]!.stops[1]!.leg.way).toBeUndefined();
    const { readLink } = await import('./share'); expect((await readLink(await tripLink(kept, true, () => false, 'https://x/')))!.days[0]!.stops[1]!.leg.way).toBeUndefined();
  });
});
describe('駅の発車案内', () => {
  it('同じ路線と行き先をまとめ、早い順に並べる。この駅止まりは出さない', () => {
    const x = (h: string, to: { name: string; lat: number; lon: number }, more = {}) => ({ place: { ...P.京都, departure: T(h) }, tripTo: to, mode: 'REGIONAL_RAIL', headsign: to.name, agencyName: 'JR', routeType: 106, routeShortName: '1', ...more });
    const b = readBoard({ stopTimes: [x('10:30', P.奈良), x('10:05', P.奈良), x('10:01', P.京都), x('10:02', P.大阪, { cancelled: true }), x('10:20', P.大阪)] }, find); expect(b.map((r) => [r.head, r.times.length])).toEqual([['奈良', 2], ['大阪', 1]]); expect(hm(b[0]!.times[0]!)).toBe('10:05'); expect(readBoard({}, null)).toEqual([]);
  });
});
it('歩ける近さなのに、遠くへ行って戻ってくる便は出さない', () => {
  const t = (id: string, min: number) => ({ id, dep: atMinute('2027-01-20', 600), arr: atMinute('2027-01-20', 600 + min), changes: 0, walk: 5, paid: false, legs: [] }); const l = [t('a', 20), t('b', 334), t('c', 58)]; const go = (km: number) => noDetour(l, { from: { lat: 33.6, lon: 135.94 }, to: { lat: 33.6 + km / 111, lon: 135.94 }, kmh: 4.8 }).map((x) => x.id);
  expect(go(1.5)).toEqual(['a', 'c']); expect(go(12)).toEqual(['a', 'b', 'c']); // 遠いときは、時間がかかる便も手がかりとして残す
});
