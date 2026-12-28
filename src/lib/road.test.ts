import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { distanceKm } from './geo';
import { corridor, NoRoute, route, slim, tileKey, type Tile } from './road';
import { schedule, type Day, type Stop } from './trip';

// 高千穂の地図データ(OpenStreetMap / OpenMapTiles)で、実際の道をたどれるかを確かめる
const saved = JSON.parse(readFileSync('src/lib/fixtures/takachiho.json', 'utf8')) as Record<string, string>;
const get = async (t: Tile[]) => t.map((x) => { const s = saved[tileKey(x)]; return s ? new Uint8Array(gunzipSync(Buffer.from(s, 'base64'))) : null; });
const shrine = { lat: 32.70664, lon: 131.30197 }; const gorge = { lat: 32.70197, lon: 131.30076 };
const length = (l: [number, number][]) => l.reduce((n, p, i) => (i ? n + distanceKm({ lat: l[i - 1]![1], lon: l[i - 1]![0] }, { lat: p[1], lon: p[0] }) : 0), 0);

describe('道に沿った経路', () => {
  it('徒歩: 直線より長く、Google の 1.1km と大きくは違わない', async () => {
    const r = await route(shrine, gorge, 'walk', 4.2, true, get); expect(r.km).toBeGreaterThan(0.7); expect(r.km).toBeLessThan(1.4); expect(r.min).toBeCloseTo((r.km / 4.2) * 60, -1);
    expect(length(r.line)).toBeCloseTo(r.km, 1); const [a, b] = [r.line[0]!, r.line.at(-1)!];
    expect(distanceKm(shrine, { lat: a[1], lon: a[0] })).toBeLessThan(0.15); expect(distanceKm(gorge, { lat: b[1], lon: b[0] })).toBeLessThan(0.15);
    for (let i = 1; i < r.line.length; i++) expect(length([r.line[i - 1]!, r.line[i]!])).toBeLessThan(0.4); // 道から外れて飛ばない
  });
  it('車: 階段や遊歩道を通らず、歩くより早い。目的地から離れた所で終わるなら、その長さを返す', async () => {
    const [car, walk] = await Promise.all([route(shrine, gorge, 'car', 4.2, true, get), route(shrine, gorge, 'walk', 4.2, true, get)]); expect(car.stairs).toBe(0); expect(car.min).toBeLessThan(walk.min); const e = car.line.at(-1)!; expect(car.gap! / 1000).toBeCloseTo(distanceKm(gorge, { lat: e[1], lon: e[0] }), 2); expect(walk.gap!).toBeLessThan(100);
  });
  it('道のない所と遠すぎる所は、理由を返す', async () => {
    const why = (p: Promise<unknown>) => p.then(() => 'ok', (e: unknown) => (e instanceof NoRoute ? e.reason : 'other'));
    expect(await why(route({ lat: 30, lon: 150 }, { lat: 30.01, lon: 150 }, 'walk', 4.2, true, get))).toBe('none');
    expect(await why(route(shrine, { lat: 33.7, lon: 131.3 }, 'walk', 4.2, true, get))).toBe('far');
  });
  it('読むタイルは線のまわりだけで、両端を必ず含む', () => {
    const t = corridor({ lat: 35, lon: 135 }, { lat: 35.3, lon: 135.4 }, 14, 0.5); const all = new Set(t.map((x) => x.x)).size * new Set(t.map((x) => x.y)).size;
    expect(t.length).toBeLessThan(all / 2); expect(t.length).toBeGreaterThan(20);
  });
  it('まっすぐな途中の点は省き、曲がり角は残す', () => { expect(slim([[135, 35], [135.001, 35], [135.002, 35], [135.002, 35.001]])).toEqual([[135, 35], [135.002, 35], [135.002, 35.001]]); });
});

describe('旅程への反映', () => {
  const st = (id: string, lat: number, leg: Stop['leg']): Stop => ({ id, name: id, lat, lon: 135, stay: 0, leg }); const roads = () => ({ km: 3, min: 40 });
  const day = (leg: Stop['leg']): Day => ({ id: 'd', start: 540, stops: [st('a', 35, { mode: 'auto' }), st('b', 35.01, leg)] });
  it('道順が分かれば、その時間と距離を使う', () => { const p = schedule(day({ mode: 'walk' }), 4.2, roads); expect(p.end).toBe(580); expect(p.walkKm).toBe(3); expect(p.slots[1]!.move!.road).toBe(3); });
  it('自分で入れた所要時間が優先で、電車には使わない', () => {
    expect(schedule(day({ mode: 'walk', min: 15 }), 4.2, roads).end).toBe(555); expect(schedule(day({ mode: 'transit' }), 4.2, roads).slots[1]!.move!.road).toBeUndefined();
  });
});
