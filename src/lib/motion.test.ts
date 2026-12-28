import { describe, expect, it } from 'vitest';
import { landing, rubber, speed, step } from './motion';

const S = [66, 360, 706];
describe('パネルの動き', () => {
  it('ゆっくり動かしたあとに弾いたら、最後の速さで決まる', () => { const l = [...Array.from({ length: 10 }, (_, i) => ({ y: 400 + i * 3, t: i * 60 })), { y: 400, t: 556 }, { y: 370, t: 572 }, { y: 340, t: 588 }]; expect(speed(l, 590)).toBeLessThan(-0.5); expect(speed(l, 700)).toBe(0); expect(speed([], 0)).toBe(0); expect(speed([{ y: 400, t: 0 }, { y: 392, t: 10 }], 12)).toBe(0); });
  it('勢いに応じた段で止まり、一度に2段は飛ばない', () => { expect(landing(S, 420, 1)).toBe(2); expect(landing(S, 420, 0)).toBe(1); expect(landing(S, 100, 5)).toBe(1); expect(landing(S, 650, -4)).toBe(1); expect(landing(S, 380, -0.8)).toBe(0); });
  it('端では重くなり、決まった幅より先へは行かない', () => { expect(rubber(-5)).toBe(0); expect(rubber(20)).toBeLessThan(20); expect(rubber(40)).toBeGreaterThan(rubber(20)); expect(rubber(5000)).toBeLessThan(60); });
  it('行き過ぎずに止まり、弾いたときだけ少し行き過ぎる', () => { const run = (damping: number, v: number) => { let s = { x: -300, v }; let max = -300; for (let i = 0; i < 60; i++) { s = step(s, 16, damping); max = Math.max(max, s.x); } return { end: Math.abs(s.x), max }; }; expect(run(1, 0).max).toBeLessThan(1); expect(run(1, 0).end).toBeLessThan(0.5); const f = run(0.82, 1500); expect(f.max).toBeGreaterThan(1); expect(f.max).toBeLessThan(40); expect(f.end).toBeLessThan(0.5); });
});
