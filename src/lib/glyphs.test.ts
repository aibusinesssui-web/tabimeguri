import { describe, expect, it } from 'vitest';
import { pack, stale, unpack } from './glyphs';

const g = (id: number, w: number, h: number) => ({ id, bitmap: { width: w, height: h, data: new Uint8Array(w * h).fill(id) }, metrics: { width: w, height: h, left: 1, top: -2, advance: 24, isDoubleResolution: true } });
describe('地図の字形の控え', () => {
  it('まとめて戻すと、大きさの違う字形も元どおりになる', () => {
    const m = new Map([['R|1', g(1, 3, 4)], ['B|2', g(2, 5, 2)]]); const out = new Map(); unpack(pack('ua', m), out);
    expect([...out.keys()]).toEqual(['R|1', 'B|2']); expect([...out.get('B|2').bitmap.data]).toEqual(Array(10).fill(2)); expect(out.get('R|1').metrics.top).toBe(-2);
  });
  it('途中で切れた控えは、読めるところまでにする', () => { const c = pack('ua', new Map([['a', g(1, 3, 3)], ['b', g(2, 3, 3)]])); const out = new Map(); unpack({ ...c, data: c.data.subarray(0, 12) }, out); expect([...out.keys()]).toEqual(['a']); });
  it('多すぎるときは、古い塊から捨てる', () => { expect(stale([3, 3, 3], 9)).toBe(0); expect(stale([3, 3, 3], 5)).toBe(2); expect(stale([9], 5)).toBe(1); });
});
