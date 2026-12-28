import { useSyncExternalStore } from 'react';
import { loadStations } from './data';
import { distanceKm } from './geo';
import { around, placesIn } from './places';
import { pointOf, realMode, type Trip } from './trip';
import type { LatLon, Spot } from './types';
import { fetchSpotInfo, infoKey, readInFull } from './wiki';

/** 旅程のまわりの地図と説明を端末に残し、圏外でも見られるようにする。
 *  地図の配信元の決まり: 1回3,000枚・50MBまで、同時に4本まで、利用者が自分で始めること */
export const MAX_TILES = 1500; const MAX_BYTES = 45_000_000;
const HOST = 'https://tiles.openfreemap.org'; const MAP = 'saved-map'; const KEY = 'tabimeguri:offline';
const savedKey = (t: string) => `${HOST}/saved/${t}`; const listKey = (id: string) => `${HOST}/saved/list/${encodeURIComponent(id)}`;
const xy = (p: LatLon, z: number): [number, number] => { const n = 2 ** z; const r = (p.lat * Math.PI) / 180; return [((p.lon + 180) / 360) * n, ((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n]; };
/** その点から km 以内にかかる区画 */
function near(p: LatLon, km: number, z: number): string[] {
  const [x, y] = xy(p, z); const r = km / ((40_075 * Math.cos((p.lat * Math.PI) / 180)) / 2 ** z); const out: string[] = [];
  for (let i = Math.floor(x - r); i <= Math.floor(x + r); i++) for (let j = Math.floor(y - r); j <= Math.floor(y + r); j++) out.push(`${z}/${i}/${j}`); return out;
}
/** 旅程に要る地図の区画。大事な順(広い地図、立ち寄る場所のまわり、途中の道)に並べる */
export function tilesFor(trip: Trip): string[] {
  const out = new Set<string>(); const add = (l: string[]) => l.forEach((t) => out.add(t)); const stops = trip.days.flatMap((d) => d.stops.flatMap((s) => { const p = pointOf(s); return p ? [p] : []; }));
  if (!stops.length) return []; add(['0/0/0', '1/1/0', '2/3/1']);
  for (const [z, km] of [[3, 900], [4, 700], [5, 400], [6, 200], [7, 100], [8, 50], [9, 30], [10, 20], [11, 12], [12, 7], [13, 4], [14, 1.6]] as const) for (const p of stops) add(near(p, km, z));
  for (const d of trip.days) d.stops.forEach((s, i) => {
    const a = i ? pointOf(d.stops[i - 1]!) : null; const b = pointOf(s); if (!a || !b) return; const km = distanceKm(a, b); const walk = realMode(s.leg, km) === 'walk'; const n = Math.ceil(km / 1.2);
    // 歩く道は細かく、乗り物の道は少し粗く。遠出の途中は広い地図だけにする
    for (let k = 1; k < n; k++) { const p = { lat: a.lat + ((b.lat - a.lat) * k) / n, lon: a.lon + ((b.lon - a.lon) * k) / n }; if (walk || km < 12) add(near(p, 0.9, 14)); if (km < 40) add(near(p, 1.5, 13)); add(near(p, 2, km < 150 ? 11 : 9)); }
  });
  return [...out].slice(0, MAX_TILES);
}
/** 保存したあとに場所が変わったかを見分ける印 */
export const signature = (trip: Trip) => trip.days.map((d) => d.stops.map((s) => (s.lat === undefined ? '' : `${s.lat.toFixed(3)},${s.lon!.toFixed(3)}`)).join(';')).join('|');

export interface Kept { at: number; sig: string; mb: number; missed: number }
type Box = Record<string, Kept>;
const read = (): Box => { try { const j: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return typeof j === 'object' && j ? Object.fromEntries(Object.entries(j as Box).filter(([, v]) => typeof v?.at === 'number' && typeof v.sig === 'string' && typeof v.mb === 'number')) : {}; } catch { return {}; } };
let box = read(); const subs = new Set<() => void>();
const put = (b: Box) => { box = b; try { localStorage.setItem(KEY, JSON.stringify(b)); } catch { /* 開いている間だけ覚えておく */ } subs.forEach((f) => f()); };
export const useKept = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => box);
export const canKeep = () => 'caches' in globalThis && !!navigator.serviceWorker?.controller;

async function pool<T>(list: readonly T[], n: number, stop: AbortSignal, f: (x: T) => Promise<void>) {
  let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < list.length && !stop.aborted) await f(list[i++]!); }));
}
const GLYPHS = ['0-255', '256-511', '8192-8447', '12288-12543', '65280-65535'];
export async function keepTrip(trip: Trip, spots: readonly Spot[], onStep: (done: number) => void, stop: AbortSignal): Promise<Kept> {
  await navigator.storage?.persist?.().catch(() => false); const cache = await caches.open(MAP);
  const url = ((await (await fetch(`${HOST}/planet`, { signal: stop })).json()) as { tiles: string[] }).tiles[0]!; const tiles = tilesFor(trip); const got: string[] = []; let bytes = 0; let done = 0; let missed = 0;
  const ids = new Set(trip.days.flatMap((d) => d.stops.map((s) => s.spot?.id))); const places = spots.filter((s) => ids.has(s.id)); const points = trip.days.flatMap((d) => d.stops.flatMap((s) => { const p = pointOf(s); return p ? [p] : []; }));
  const fonts = (await fetch(`${import.meta.env.BASE_URL}fonts.json`).then((r) => r.json() as Promise<string[]>).catch(() => [])).map((f) => `${import.meta.env.BASE_URL}${f}`);
  for (const face of ['Noto Sans Regular', 'Noto Sans Bold']) for (const g of GLYPHS) fonts.push(`${HOST}/fonts/${encodeURIComponent(face)}/${g}.pbf`);
  const total = tiles.length + fonts.length * 0.15 + places.length * 6 + points.length * 2; const step = (n: number) => { done += n; onStep(Math.min(0.99, done / total)); };
  await pool(tiles, 4, stop, async (t) => {
    if (bytes > MAX_BYTES) { missed++; return; } const [z, x, y] = t.split('/') as [string, string, string];
    try { const r = await fetch(url.replace('{z}', z).replace('{x}', x).replace('{y}', y), { signal: stop }); if (!r.ok && r.status !== 404) throw new Error(); const b = r.ok ? await r.arrayBuffer() : new ArrayBuffer(0); await cache.put(savedKey(t), new Response(b, { headers: { 'content-type': 'application/x-protobuf' } })); bytes += b.byteLength; got.push(savedKey(t)); } catch (e) { if ((e as Error).name === 'QuotaExceededError') throw e; missed++; }
    step(1);
  });
  // 保存し直しのときは、前に置いた分も控えに残す。途中でやめても、あとで消せる
  const before = ((await (await cache.match(listKey(trip.id)))?.json().catch(() => [])) ?? []) as string[];
  const note = () => cache.put(listKey(trip.id), new Response(JSON.stringify([...new Set([...before, ...got])])));
  const halt = async () => { if (!stop.aborted) return; await note(); if (!box[trip.id]) await dropTrip(trip.id); throw new DOMException('Aborted', 'AbortError'); };
  await halt();
  // 説明と写真は、ほかの場所を見ても押し出されないように、旅程の分として別に置く
  const photo = async (src: string) => { const r = await fetch(src, { signal: stop }); if (!r.ok) throw new Error(); await cache.put(src, r); got.push(src); };
  const quiet = (p: Promise<unknown>) => p.catch(() => { missed++; });
  await Promise.all([pool(fonts, 4, stop, async (f) => { await quiet(fetch(f, { signal: stop })); step(0.15); }),
    pool(places, 2, stop, async (s) => { await quiet(fetchSpotInfo(s, stop, true).then(async (i) => { await cache.put(infoKey(s.id), new Response(JSON.stringify(i))); got.push(infoKey(s.id)); if (!readInFull(s.id)) missed++; await Promise.all([i.article?.photo, ...i.photos.slice(0, 2)].map((p) => (p ? photo(p.src) : null))); })); step(6); }),
    pool(points, 2, stop, async (p) => { await quiet(Promise.all([placesIn(around(p, 1), 'food'), placesIn(around(p, 2), 'inn')])); step(2); }), quiet(loadStations()), ...['spots', 'curated', 'stations'].map((f) => quiet(fetch(`${import.meta.env.BASE_URL}data/${f}.json`, { signal: stop }).then((r) => r.arrayBuffer())))]);
  await halt(); await note();
  const k = { at: Date.now(), sig: signature(trip), mb: Math.max(1, Math.round(bytes / 1e6)), missed }; put({ ...box, [trip.id]: k }); return k;
}
/** 保存した地図を消す。ほかの旅程も使っている区画は残す */
export async function dropTrip(id: string) {
  const { [id]: _, ...rest } = box; const cache = await caches.open(MAP); const list = async (k: string) => ((await (await cache.match(listKey(k)))?.json().catch(() => [])) ?? []) as string[];
  const used = new Set((await Promise.all(Object.keys(rest).map(list))).flat()); for (const t of await list(id)) if (!used.has(t)) await cache.delete(t);
  await cache.delete(listKey(id)); put(rest);
}
/** 消した旅程の地図は、次に開いたときに片づける(消した直後は元に戻せるため) */
export const tidyKept = (ids: ReadonlySet<string>) => { for (const id of Object.keys(box)) if (!ids.has(id)) void dropTrip(id).catch(() => undefined); };
export const useOnline = () => useSyncExternalStore((f) => { addEventListener('online', f); addEventListener('offline', f); return () => { removeEventListener('online', f); removeEventListener('offline', f); }; }, () => navigator.onLine);
