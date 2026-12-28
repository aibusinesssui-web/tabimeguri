/** 指で動かすパネルの計算。引いている間は指のとおりに、離したあとは、ばねの動きで止まる */
export interface Point { y: number; t: number }
/** 離す直前の速さ(px/ms、下が正)。全体の平均ではなく、最後の約0.1秒だけを見る。指が止まっていれば0。小さな震えも弾いたとはみなさない */
export function speed(l: readonly Point[], now: number): number {
  const last = l.at(-1); if (!last || now - last.t > 80) return 0;
  const from = l.find((p) => last.t - p.t <= 100)!; return last.t - from.t < 8 || Math.abs(last.y - from.y) < 14 ? 0 : (last.y - from.y) / (last.t - from.t);
}
/** 端を越えて引いた分は、だんだん重くする */
export const rubber = (over: number, room = 60) => (over <= 0 ? 0 : (over * room * 0.55) / (room + 0.55 * over));
/** 勢いのまま滑ったときに止まるはずの高さに、いちばん近い段。いまの高さから1段より遠くへは飛ばさない */
export function landing(stops: readonly number[], h: number, up: number): number {
  const near = (x: number) => stops.reduce((b, s, i) => (Math.abs(s - x) < Math.abs(stops[b]! - x) ? i : b), 0);
  const at = near(h); return Math.max(at - 1, Math.min(at + 1, near(h + up * 499)));
}
export interface Spring { x: number; v: number }
/** ばねを dt ミリ秒進める。x は目標からのずれ、v は px/秒。damping 1 は行き過ぎずに止まる */
export function step(s: Spring, dt: number, damping: number, response = 0.32): Spring {
  const w = (2 * Math.PI) / response; let { x, v } = s;
  for (let left = Math.min(dt, 64) / 1000; left > 0; left -= 0.002) { const d = Math.min(0.002, left); v += (-w * w * x - 2 * damping * w * v) * d; x += v * d; }
  return { x, v };
}
