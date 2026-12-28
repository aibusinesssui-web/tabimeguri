import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { callAt, nextTurns, placeOn, restOf, speech, strayed, track, turnName } from './guide';
import { route, tileKey, type Path, type Tile } from './road';

const K = 1 / 111_195; const C = Math.cos(35 * Math.PI / 180);
const at = (x: number, y: number): [number, number] => [135 + (x * K) / C, 35 + y * K]; const me = (x: number, y: number) => { const [lon, lat] = at(x, y); return { lat, lon }; };
// 北へ200m、右に曲がって東へ300m
const path: Path = { line: [at(0, 0), at(0, 200), at(300, 200)], km: 0.5, min: 7, stairs: 0, toll: false, turns: [[0.2, 90]] };

describe('案内', () => {
  it('道順の上の位置、進む向き、残り、次の曲がり角', () => {
    const t = track(path); expect(t.total).toBeCloseTo(500, -1); const s = placeOn(t, me(6, 120), 100); expect(s.along).toBeCloseTo(120, 0); expect(s.off).toBeCloseTo(6, 0); expect(s.course).toBeCloseTo(0, 0);
    expect(nextTurns(t, s.along)[0]!.at - s.along).toBeCloseTo(80, 0); expect(placeOn(t, me(100, 203), 200).course).toBeCloseTo(90, 0); expect(nextTurns(t, 260)).toEqual([]); expect(restOf(t, s)).toHaveLength(3);
  });
  it('同じ道を戻る経路でも、先へ飛ばない', () => {
    const t = track({ ...path, line: [at(0, 0), at(0, 400), at(3, 400), at(3, 0)], km: 0.803, turns: [] }); expect(placeOn(t, me(2, 60), 50).along).toBeLessThan(80); expect(placeOn(t, me(1, 60), 730).along).toBeGreaterThan(700);
  });
  it('外れたかどうかは、GPSの誤差と、出発地が道から離れているぶんを見込む', () => {
    expect(strayed(60, 200, 10, 'walk', 0)).toBe(true); expect(strayed(60, 200, 80, 'walk', 0)).toBe(false); expect(strayed(60, 0, 10, 'walk', 50)).toBe(false); expect(strayed(20, 200, 5, 'walk', 0)).toBe(false);
  });
  it('言い方と、知らせる距離', () => {
    expect([90, -90, 45, -140, 175].map(turnName)).toEqual(['右に曲がる', '左に曲がる', '右ななめ方向へ', '左へ大きく曲がる', '折り返す']);
    expect(callAt('walk', 200)).toBeNull(); expect(callAt('walk', 80)).toEqual({ step: 1, last: false }); expect(callAt('car', 50)!.last).toBe(true); expect(speech(90, 82, false)).toBe('およそ80メートル先、右に曲がります'); expect(speech(-45, 10, true)).toBe('まもなく、左ななめ方向です');
  });
  it('実際の道で、曲がる所を順番に、道の長さの中で返す', async () => {
    const saved = JSON.parse(readFileSync('src/lib/fixtures/takachiho.json', 'utf8')) as Record<string, string>; const get = async (l: Tile[]) => l.map((x) => { const s = saved[tileKey(x)]; return s ? new Uint8Array(gunzipSync(Buffer.from(s, 'base64'))) : null; });
    const p = await route({ lat: 32.70664, lon: 131.30197 }, { lat: 32.70197, lon: 131.30076 }, 'walk', 4.2, true, get); const t = p.turns!; expect(t.length).toBeGreaterThan(0); expect(t.length).toBeLessThan(25);
    t.forEach(([d, a], i) => { expect(d).toBeLessThan(p.km); if (i) expect(d).toBeGreaterThanOrEqual(t[i - 1]![0]); expect(Math.abs(a)).toBeGreaterThanOrEqual(40); });
  });
});
