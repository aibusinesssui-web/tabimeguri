import type { Move, Path } from './road';
import type { LatLon } from './types';

/** 道順の上のどこにいるかを追い、次に曲がる所を求める。距離はすべてm */
export interface Track { line: [number, number][]; at: number[]; total: number; turns: { at: number; angle: number }[] }
export interface Place { along: number; off: number; p: [number, number]; i: number; course: number }
const M = 111_195; const RAD = Math.PI / 180;
const flat = (a: [number, number], b: [number, number]) => [(b[0] - a[0]) * M * Math.cos(a[1] * RAD), (b[1] - a[1]) * M] as const;

export function track(p: Path): Track {
  const at = [0]; for (let i = 1; i < p.line.length; i++) at.push(at[i - 1]! + Math.hypot(...flat(p.line[i - 1]!, p.line[i]!)));
  const total = at.at(-1)!; const k = p.km > 0 ? total / (p.km * 1000) : 1;
  return { line: p.line, at, total, turns: (p.turns ?? []).map(([km, angle]) => ({ at: km * 1000 * k, angle })).filter((t) => t.at > 8 && t.at < total - 12) };
}
/** いちばん近い道の上の点。同じ道を往復する所で先へ飛ばないよう、前にいた所の近くを優先する */
export function placeOn(t: Track, me: LatLon, last: number | null): Place {
  let best: Place | null = null; let low = Infinity; const q: [number, number] = [me.lon, me.lat];
  for (let i = 1; i < t.line.length; i++) {
    const a = t.line[i - 1]!; const [dx, dy] = flat(a, t.line[i]!); const [x, y] = flat(a, q); const n = dx * dx + dy * dy; const f = n ? Math.min(1, Math.max(0, (x * dx + y * dy) / n)) : 0;
    const off = Math.hypot(x - dx * f, y - dy * f); const along = t.at[i - 1]! + Math.sqrt(n) * f;
    const jump = last === null ? 0 : along < last ? Math.min(80, Math.max(0, last - along - 15) * 0.4) : Math.min(120, Math.max(0, along - last - 150) * 0.3);
    if (off + jump < low) { low = off + jump; best = { along, off, i, p: [a[0] + (t.line[i]![0] - a[0]) * f, a[1] + (t.line[i]![1] - a[1]) * f], course: (Math.atan2(dx, dy) / RAD + 360) % 360 }; }
  }
  return best!;
}
export const restOf = (t: Track, s: Place): [number, number][] => [s.p, ...t.line.slice(s.i)];
export const nextTurns = (t: Track, along: number) => t.turns.filter((x) => x.at > along - 4).slice(0, 2);

export function turnName(angle: number): string {
  const side = angle > 0 ? '右' : '左'; const a = Math.abs(angle); return a > 160 ? '折り返す' : a > 125 ? `${side}へ大きく曲がる` : a < 58 ? `${side}ななめ方向へ` : `${side}に曲がる`;
}
export const roughly = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)}km` : m >= 300 ? `${Math.round(m / 50) * 50}m` : `${Math.max(10, Math.round(m / 10) * 10)}m`);
/** 声で知らせる距離。車は早めに知らせる */
const CALL: Record<Move, number[]> = { walk: [90, 22], car: [600, 180, 55] };
export const callAt = (mode: Move, d: number) => { const n = CALL[mode].filter((x) => d <= x).length; return n ? { step: n, last: n === CALL[mode].length } : null; };
export const speech = (angle: number, d: number, last: boolean) => { const w = turnName(angle).replace('曲がる', '曲がります').replace('折り返す', '折り返します').replace('方向へ', '方向です'); return last ? `まもなく、${w}` : `およそ${roughly(d).replace('km', 'キロ').replace('m', 'メートル')}先、${w}`; };

/** 道から外れたと言える距離。GPSの誤差が大きいときは、そのぶん待つ */
export const strayed = (off: number, along: number, accuracy: number, mode: Move, lead: number) => off > Math.max(mode === 'car' ? 45 : 35, Math.min(150, accuracy * 1.2)) + (along < 25 ? lead : 0);
