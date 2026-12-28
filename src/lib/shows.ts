import { useSyncExternalStore } from 'react';
import { daysBetween, joinFound, mentions, nextPages, readEvents, type Found } from './events';
import { today, type Mark, type Show } from './store';
import { dateLabel } from './trip';
import type { Spot } from './types';

/** 公式サイトから読んだ催し。いつでも読み直せるので、記録やバックアップとは分けて置く */
interface Kept { t: number; s: 'ok' | 'none' | 'ng'; l: Found[] }
interface Box { k: Record<string, Kept>; seen: string[] }
const KEY = 'tabimeguri:shows2'; const DAY = 86_400_000; const LIFE = { ok: 3 * DAY, none: 7 * DAY, ng: DAY };
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null; const DATE = /^\d{4}-\d\d-\d\d$/;
const isFound = (x: unknown): x is Found => isObj(x) && typeof x.title === 'string' && DATE.test(String(x.from)) && DATE.test(String(x.to)) && /^https?:\/\//.test(String(x.url));
function read(): Box {
  const b: Box = { k: {}, seen: [] };
  try { const j: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null'); if (isObj(j) && isObj(j.k)) { for (const [id, v] of Object.entries(j.k)) if (isObj(v) && typeof v.t === 'number' && Array.isArray(v.l) && (v.s === 'ok' || v.s === 'none' || v.s === 'ng')) b.k[id] = { t: v.t, s: v.s, l: v.l.filter(isFound).map(({ usual, ...f }) => (usual === true ? { ...f, usual } : f)) }; if (Array.isArray(j.seen)) b.seen = j.seen.filter((x): x is string => typeof x === 'string'); } } catch { /* 読めなければ調べ直す */ }
  return b;
}
let box = read(); const subs = new Set<() => void>();
function put(n: Box) {
  const e = Object.entries(n.k); box = e.length > 400 ? { ...n, k: Object.fromEntries(e.sort((a, b) => b[1].t - a[1].t).slice(0, 300)) } : n;
  try { localStorage.setItem(KEY, JSON.stringify(box)); } catch { /* 開いている間だけ覚えておく */ } subs.forEach((f) => f());
}
export const useShowBox = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => box);
export const stale = (id: string, b: Box = box) => { const k = b.k[id]; return !k || Date.now() - k.t > LIFE[k.s]; };

/** 同じドメインをいくつもの場所が使っているか(市の公式サイトなど) */
const counts = new WeakMap<readonly Spot[], Map<string, number>>();
export function sharedSite(spot: Pick<Spot, 'web'>, spots: readonly Spot[]): boolean {
  let m = counts.get(spots); if (!m) { m = new Map(); for (const s of spots) if (s.web) { const h = new URL(s.web).host; m.set(h, (m.get(h) ?? 0) + 1); } counts.set(spots, m); }
  return (m.get(new URL(spot.web!).host) ?? 0) > 1;
}

class Refused extends Error {}
async function page(site: string, p?: string): Promise<{ html: string; url: string }> {
  const r = await fetch(`/api/site?${new URLSearchParams({ u: site, ...(p ? { p } : {}) })}`); const url = r.headers.get('x-site-url');
  if (!r.ok || !url) throw r.status === 403 ? new Refused() : new Error('site'); const b = new Uint8Array(await r.arrayBuffer());
  const head = `${r.headers.get('x-site-type') ?? ''} ${new TextDecoder('latin1').decode(b.subarray(0, 4000))}`; const set = head.match(/charset\s*=\s*["']?\s*([\w-]+)/i)?.[1] ?? 'utf-8';
  let d: TextDecoder; try { d = new TextDecoder(set); } catch { d = new TextDecoder(); } return { html: d.decode(b), url };
}
export type Pages = typeof page;
/** 公式サイトの最初のページと、催しの案内らしいページを読む。館は2枚、記事に分かれていることの多い寺社などは3枚まで。その場所のサイトだと確かめられなければ何も返さない */
export async function readSite(spot: Pick<Spot, 'name' | 'web'> & { group?: Spot['group'] }, shared: boolean, now: string, get: Pages = page): Promise<Found[]> {
  const top = await get(spot.web!); if (!mentions(top.html, spot.name, shared)) return [];
  const more = await Promise.allSettled(nextPages(top.html, top.url, spot.group === 'museum' ? 2 : 3, shared, now).map((p) => get(spot.web!, p)));
  return joinFound([top, ...more.flatMap((m) => (m.status === 'fulfilled' ? [m.value] : []))].map((x) => readEvents(x.html, x.url, now)), now);
}
const busy = new Map<string, Promise<void>>(); let running = 0; const queue: (() => void)[] = [];
/** 同時に調べるのは4か所まで。新しい結果があれば調べ直さない */
export function checkShows(spot: Spot, spots: readonly Spot[], force = false): Promise<void> {
  if (!spot.web || (!force && !stale(spot.id))) return Promise.resolve(); const now = busy.get(spot.id); if (now) return now;
  const job = (async () => {
    if (running >= 4) await new Promise<void>((go) => queue.push(go)); else running++;
    let k: Kept;
    try { const l = await readSite(spot, sharedSite(spot, spots), today()); k = { t: Date.now(), s: l.length ? 'ok' : 'none', l }; }
    // 読めなかったときは、前に読めた分を残しておく
    catch (e) { k = { t: Date.now(), s: e instanceof Refused ? 'none' : 'ng', l: box.k[spot.id]?.l ?? [] }; }
    finally { const n = queue.shift(); if (n) n(); else running--; busy.delete(spot.id); }
    put({ ...box, k: { ...box.k, [spot.id]: k } });
  })();
  busy.set(spot.id, job); return job;
}

/* ---------- 使う側 ---------- */
export interface Item extends Found { mine?: string }
const key = (s: string) => s.replace(/[\s「」『』()・:~―-]/g, '');
/** その場所の催し。自分で登録したものと公式サイトのものを合わせ、終わったものは除く */
export function showsOf(id: string, b: Box, mine: readonly Show[], now = today()): Item[] {
  const own = mine.filter((s) => s.spot.id === id && s.to >= now); const out: Item[] = own.map((s) => ({ title: s.title, from: s.from, to: s.to, url: s.url ?? '', mine: s.id }));
  for (const f of b.k[id]?.l ?? []) if (f.to >= now && !own.some((s) => key(s.title) === key(f.title))) out.push(f);
  return out.sort((x, y) => Number(!!x.usual) - Number(!!y.usual) || (x.from <= now ? 0 : 1) - (y.from <= now ? 0 : 1) || (x.to < y.to ? -1 : 1));
}
/** 「例年」の月日は今年の日程と決まっていないので、開催中とはみなさない */
export const isOn = (s: { from: string; to: string; usual?: true }, date: string) => !s.usual && s.from <= date && date <= s.to;
/** その催しの会期中に、もう訪れたか */
export const wentTo = (s: { from: string; to: string }, m: Mark | undefined) => !!m?.been?.some((d) => isOn(s, d));
/** 前に行った場所で、まだ見ていない催し。60日先に始まるものまで */
export const again = (m: Mark, b: Box, mine: readonly Show[], now = today()) => (m.been?.length && !m.hide ? showsOf(m.spot.id, b, mine, now).filter((s) => !s.usual && !wentTo(s, m) && daysBetween(now, s.from) <= 60) : []);
export const newsKey = (id: string, s: { title: string }) => `${id}|${key(s.title)}`;
export const markSeen = (keys: string[]) => { const n = keys.filter((k) => !box.seen.includes(k)); if (n.length) put({ ...box, seen: [...box.seen, ...n].slice(-300) }); };
const day = (d: string, now: string) => (Math.abs(daysBetween(now, d)) > 330 ? `${d.slice(0, 4)}年` : '') + dateLabel(d);
export function period(s: { from: string; to: string; usual?: true }, now = today()): string {
  if (s.usual) return `例年 ${s.from.slice(5).split('-').map(Number).join('/')}ごろから${s.to.slice(5).split('-').map(Number).join('/')}ごろ(今年の日程は未確認)`;
  if (s.from > now) return s.from === s.to ? day(s.from, now) : `${day(s.from, now)}から${day(s.to, now)}`;
  const left = daysBetween(now, s.to); return left === 0 ? '開催中 今日まで' : `開催中 ${day(s.to, now)}まで${left <= 30 ? `(あと${left}日)` : ''}`;
}
/** ちらしや公式サイトから写した文を読む */
export function readPasted(text: string, now = today()): (Partial<Found> & { url?: string }) | null {
  const url = text.match(/https?:\/\/[^\s<>"「」]+/)?.[0]; const esc = text.replace(/https?:\/\/\S+/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const f = readEvents(esc.split(/\r?\n/).map((l) => `<p>${l}</p>`).join(''), url ?? 'https://example.com/', now)[0]; return f ? { title: f.title, from: f.from, to: f.to, url } : url ? { url } : null;
}
