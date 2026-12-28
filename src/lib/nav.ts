import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { distanceKm } from './geo';
import type { Move, Path, Reason } from './road';
import type { Done, Job } from './road.worker';
import type { LatLon } from './types';

export interface Want { from: LatLon; to: LatLon; mode: Move; toll?: boolean }
export type Answer = Path | Reason;
const KEY = 'tabimeguri:roads2'; try { localStorage.removeItem('tabimeguri:roads'); } catch { /* 曲がる所のない古い控え */ } const ROOM = 900_000; const BASE_KMH = 4.2;
/** 遠出は有料道路を使い、近場は使わないのを既定にする */
export const useToll = (w: Want) => w.mode === 'car' && (w.toll ?? distanceKm(w.from, w.to) >= 25);
const at = (p: LatLon) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`;
export const wantKey = (w: Want) => `${w.mode}${useToll(w) ? '+' : ''}|${at(w.from)}|${at(w.to)}`;

// 一度求めた経路は端末に残す。電波のない所でも、前に見た道順は出せる
const known = new Map<string, Answer>(); const asked = new Map<string, number>();
try {
  const old: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
  if (Array.isArray(old)) for (const e of old) if (Array.isArray(e) && typeof e[0] === 'string' && e[1] && Array.isArray(e[1].line) && e[1].line.length > 1 && Number.isFinite(e[1].km) && Number.isFinite(e[1].min)) known.set(e[0], e[1] as Path);
} catch { /* 読めなければ求め直すだけ */ }
let timer = 0;
function save() {
  clearTimeout(timer);
  timer = window.setTimeout(() => {
    const all = [...known].filter((e): e is [string, Path] => typeof e[1] === 'object').reverse(); const out: string[] = []; let n = 0;
    for (const e of all) { const t = JSON.stringify(e); n += t.length; if (n > ROOM) break; out.unshift(t); }
    try { localStorage.setItem(KEY, `[${out.join(',')}]`); } catch { /* 旅程や記録を優先し、道順は残さない */ try { localStorage.removeItem(KEY); } catch { /* 保存できない環境 */ } }
  }, 800);
}

let version = 0; const subs = new Set<() => void>(); const emit = () => { version++; subs.forEach((f) => f()); };
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
let worker: Worker | null = null; let seq = 0; const jobs = new Map<number, string>();
function settle(id: number, a: Answer) { const k = jobs.get(id); if (!k) return; jobs.delete(id); asked.delete(k); known.delete(k); known.set(k, a); if (typeof a === 'object') save(); emit(); }
function start() {
  const w = new Worker(new URL('./road.worker.ts', import.meta.url), { type: 'module' });
  w.onmessage = (e: MessageEvent<Done>) => settle(e.data.id, 'path' in e.data ? e.data.path : e.data.reason);
  w.onerror = () => { worker = null; w.terminate(); for (const id of [...jobs.keys()]) settle(id, 'net'); };
  return w;
}
export function ask(w: Want, again = false) {
  const k = wantKey(w); const old = known.get(k); if (asked.has(k) || (old && !(again && old === 'net'))) return;
  if (old) { known.delete(k); emit(); }
  const id = ++seq; jobs.set(id, k); asked.set(k, id);
  try { worker ??= start(); worker.postMessage({ id, from: w.from, to: w.to, mode: w.mode, free: !useToll(w) } satisfies Job); } catch { settle(id, 'net'); }
}
/** 徒歩の時間は、設定した歩く速さに合わせる */
export const minutesOf = (p: Path, mode: Move, kmh: number) => Math.max(1, Math.ceil(mode === 'walk' ? (p.min * BASE_KMH) / kmh : p.min));

/** 欲しい経路を頼み、分かっているものを引く関数を返す */
export function useRoads(wants: Want[]): (w: Want) => Answer | undefined {
  const v = useSyncExternalStore(subscribe, () => version); const keys = wants.map(wantKey).join(';');
  useEffect(() => { for (const w of wants) ask(w); }, [keys]);
  return useCallback((w: Want) => known.get(wantKey(w)), [v]);
}

/** 1つの行き先への道順を見る画面 */
export type Way = Move | 'rail';
export interface NavView { to: LatLon | null; name: string; from?: LatLon; fromName?: string; mode?: Way }
/** 遠くへ行くときの手段。最後に選んだほうを次も使う */
const FAR = 'tabimeguri:route-mode';
export const farWay = (): Way => { try { return localStorage.getItem(FAR) === 'car' ? 'car' : 'rail'; } catch { return 'rail'; } };
export const setFarWay = (w: Way) => { if (w !== 'walk') try { localStorage.setItem(FAR, w); } catch { /* 次も電車から始まるだけ */ } };
let open: NavView | null = null; const viewSubs = new Set<() => void>();
export const showNav = (v: NavView | null) => { open = v; viewSubs.forEach((f) => f()); };
export const useNavView = () => useSyncExternalStore((f) => { viewSubs.add(f); return () => { viewSubs.delete(f); }; }, () => open);

/** 経路で最近使った場所。この端末だけに置く */
export interface Recent extends LatLon { name: string }
const RECENT = 'tabimeguri:route-recent';
export function recentPlaces(): Recent[] {
  try { const j: unknown = JSON.parse(localStorage.getItem(RECENT) ?? '[]'); return Array.isArray(j) ? j.filter((x): x is Recent => typeof x?.name === 'string' && Number.isFinite(x.lat) && Number.isFinite(x.lon)).slice(0, 6) : []; } catch { return []; }
}
export function addRecent(r: Recent) { try { localStorage.setItem(RECENT, JSON.stringify([r, ...recentPlaces().filter((x) => x.name !== r.name)].slice(0, 6))); } catch { /* 覚えられなくても経路は出せる */ } }
