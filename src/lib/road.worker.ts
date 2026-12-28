import { NoRoute, route, tileKey, type Move, type Path, type Reason, type Tile } from './road';
import type { LatLon } from './types';

/** 経路の計算は重いので、画面の動きを止めないよう別に走らせる */
export interface Job { id: number; from: LatLon; to: LatLon; mode: Move; free: boolean }
export type Done = { id: number; path: Path } | { id: number; reason: Reason };
export const BASE_KMH = 4.2;

let source: Promise<string> | null = null;
const address = () => (source ??= fetch('https://tiles.openfreemap.org/planet').then((r) => { if (!r.ok) throw new Error(); return r.json(); }).then((d: { tiles: string[] }) => d.tiles[0]!).catch((e: unknown) => { source = null; throw e; }));
const kept = new Map<string, ArrayBuffer | null>();
async function one(t: Tile, url: string): Promise<ArrayBuffer | null> {
  const k = tileKey(t); const old = kept.get(k); if (old !== undefined) { kept.delete(k); kept.set(k, old); return old; }
  const r = await fetch(url.replace('{z}', String(t.z)).replace('{x}', String(t.x)).replace('{y}', String(t.y)));
  if (!r.ok && r.status !== 404) throw new Error(String(r.status));
  const b = r.ok ? await r.arrayBuffer() : null; const v = b?.byteLength ? b : null;
  kept.set(k, v); if (kept.size > 90) kept.delete(kept.keys().next().value!); return v;
}
/** 配信元の決まりに合わせ、同時に読むのは4枚までにする */
async function get(tiles: Tile[]) {
  const url = await address(); const out: (ArrayBuffer | null)[] = new Array(tiles.length); let i = 0;
  await Promise.all(Array.from({ length: 4 }, async () => { while (i < tiles.length) { const n = i++; out[n] = await one(tiles[n]!, url); } }));
  return out;
}
let queue: Promise<unknown> = Promise.resolve();
self.onmessage = (e: MessageEvent<Job>) => {
  const { id, from, to, mode, free } = e.data;
  queue = queue.then(async () => {
    let done: Done;
    try { done = { id, path: await route(from, to, mode, BASE_KMH, free, get) }; } catch (x) { done = { id, reason: x instanceof NoRoute ? x.reason : 'net' }; }
    self.postMessage(done);
  });
};
