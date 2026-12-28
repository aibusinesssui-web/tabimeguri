import { describe, expect, it } from 'vitest';
import { MAX_TILES, signature, tilesFor } from './offline';
import { readLink, tripLink } from './share';
import type { Leg, Trip } from './trip';
import { cell, daySky, hourSky, pack } from './weather';

const spot = (name: string, lat: number, lon: number) => ({ id: `c:${name}`, name, lat, lon, genre: 'temple', group: 'temple' as const, area: '京都府京都市', pop: 3, stay: 60 });
const stop = (name: string, lat: number, lon: number, leg: Leg = { mode: 'auto' }, x = {}) => ({ id: name, name, lat, lon, spot: spot(name, lat, lon), stay: 60, leg, ...x });
const trip: Trip = { id: 't1', title: '京都の旅', date: '2027-01-09', budget: 30000, days: [{ id: 'd1', start: 540, stops: [stop('清水寺', 34.99485, 135.78504), stop('三十三間堂', 34.98789, 135.77171, { mode: 'transit', rides: [{ line: '市バス', from: '清水道', to: '博物館三十三間堂前', dep: 620, arr: 626 }], fare: 230 }, { note: '予約番号 ABC123', cost: 600 }), { id: 'x', name: '宿(名前未定)', stay: 0, leg: { mode: 'auto' } }] }] };

describe('圏外用の地図', () => {
  it('配信元の決まりに収まり、立ち寄る場所の細かい地図が入る', () => {
    const t = tilesFor(trip); expect(t.length).toBeLessThan(200); expect(t).toContain('14/14371/6489'); expect(t).toContain('0/0/0'); expect(new Set(t).size).toBe(t.length);
    const far: Trip = { ...trip, days: Array.from({ length: 14 }, (_, i) => ({ id: `d${i}`, start: 540, stops: Array.from({ length: 12 }, (_, k) => stop(`${i}-${k}`, 32 + i * 0.8 + k * 0.05, 131 + i * 0.7 + k * 0.05)) })) };
    const big = tilesFor(far); expect(big.length).toBeLessThanOrEqual(MAX_TILES); expect(MAX_TILES).toBeLessThanOrEqual(3000); expect(big.every((x) => /^\d+\/\d+\/\d+$/.test(x))).toBe(true); expect(tilesFor({ ...trip, days: [{ id: 'd', start: 0, stops: [] }] })).toEqual([]);
  });
  it('場所が変わったことだけを見分ける', () => { const d = trip.days[0]!; expect(signature({ ...trip, title: '別の名前' })).toBe(signature(trip)); expect(signature({ ...trip, days: [{ ...d, stops: d.stops.slice(1) }] })).not.toBe(signature(trip)); });
});

describe('旅程をリンクで送る', () => {
  it('便の時刻や費用まで元どおりに読め、メモは選んだときだけ入る', async () => {
    const l = await tripLink(trip, false, undefined, 'https://x.jp/'); const r = (await readLink(`旅程です ${l} よろしく`))!; const s = r.days[0]!.stops;
    expect(l.length).toBeLessThan(1500); expect([r.id, r.title, r.date, r.budget]).toEqual(['t1', '京都の旅', '2027-01-09', 30000]); expect(s.map((x) => x.name)).toEqual(['清水寺', '三十三間堂', '宿(名前未定)']); expect(s[0]!.spot).toEqual(trip.days[0]!.stops[0]!.spot); expect(s[1]!.leg.rides).toEqual(trip.days[0]!.stops[1]!.leg.rides); expect(s[1]!.note).toBeUndefined(); expect(s[2]!.lat).toBeUndefined();
    expect((await readLink(await tripLink(trip, true, undefined, 'https://x.jp/')))!.days[0]!.stops[1]!.note).toBe('予約番号 ABC123');
  });
  it('壊れたリンクや関係のない文は読まない', async () => { const l = await tripLink(trip, false, undefined, 'https://x.jp/'); for (const t of [l.slice(0, -30), 'https://x.jp/#trip=abc', 'こんにちは', '#trip=']) expect(await readLink(t)).toBeNull(); });
});

describe('天気', () => {
  const T = Array.from({ length: 16 * 24 }, (_, i) => new Date(Date.UTC(2027, 0, 9) + i * 3.6e6).toISOString().slice(0, 16)); const make = (f: (h: number, d: number) => number | null) => pack({ hourly: { time: T, weather_code: T.map((_, i) => f(i % 24, Math.floor(i / 24))), temperature_2m: T.map((_, i) => i % 24), precipitation_probability: T.map((_, i) => (i < 200 ? 40 : null)) }, daily: { time: T.filter((_, i) => i % 24 === 0).map((x) => x.slice(0, 10)), temperature_2m_max: Array(16).fill(9.4), temperature_2m_min: Array(16).fill(-0.6), sunset: T.filter((_, i) => i % 24 === 0).map((x) => `${x.slice(0, 10)}T17:05`), wind_gusts_10m_max: Array(16).fill(24) } }, 1)!;
  it('出歩く時間の空模様にまとめ、夜中だけの雨では「雨」と言わない', () => {
    expect(daySky(make((h) => (h < 5 ? 63 : 0)), '2027-01-09', '2027-01-09')).toEqual({ look: 'sun', text: '晴れ', hi: 9, lo: -1, rain: 40, sunset: '17:05', warn: '強い風のおそれ(瞬間 24m/s)', rough: false });
    expect(daySky(make((h) => (h > 8 ? 63 : 3)), '2027-01-10', '2027-01-09')!.text).toBe('雨'); expect(daySky(make((h) => (h === 12 ? 73 : 3)), '2027-01-10', '2027-01-09')!.text).toBe('くもり一時雪'); expect(daySky(make((h) => (h < 13 ? 1 : 3)), '2027-01-20', '2027-01-09')).toMatchObject({ text: 'くもり時々晴れ', rough: true });
    expect(daySky(make((h) => (h > 12 ? 61 : 1)), '2027-01-10', '2027-01-09')).toMatchObject({ look: 'rain', text: '晴れのち雨' }); expect(daySky(make((h) => (h < 13 ? 95 : 3)), '2027-01-10', '2027-01-09')!.text).toBe('雷雨のちくもり');
  });
  it('着く時刻の予報を引き、範囲の外や抜けた値では出さない', () => { const s = make((h) => (h === 14 ? 61 : 2)); expect(hourSky(s, '2027-01-10', 14 * 60 + 20)).toEqual({ look: 'rain', text: '雨', deg: 14, rain: 40 }); expect(hourSky(s, '2027-01-10', 24 * 60 + 30)?.deg).toBe(0); expect(hourSky(s, '2027-01-08', 600)).toBeNull(); expect(hourSky(s, '2027-02-20', 600)).toBeNull(); expect(daySky(make(() => null), '2027-01-09')).toBeNull(); expect(cell({ lat: 34.99485, lon: 135.78504 })).toBe('35.00,135.80'); });
});
