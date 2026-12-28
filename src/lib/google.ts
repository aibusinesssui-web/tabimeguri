import { useSyncExternalStore } from 'react';
import type { LatLon } from './types';

/** Google の埋め込み地図。キーは記録とは別に保存し、バックアップのファイルには含めない */
const KEY = 'tabimeguri:google-key';
export type Travel = 'transit' | 'walking' | 'driving' | 'bicycling';
export interface GoogleView { view: 'route' | 'street'; to: LatLon; name: string; from?: LatLon; fromName?: string; mode?: Travel }

/** 余分な空白や、URLごと貼り付けた場合も受け付ける。キーの形でなければ null */
export function parseKey(text: string): string | null {
  const t = text.trim(); const k = /[?&]key=([^&\s]+)/.exec(t)?.[1] ?? t;
  return /^[\w.-]{30,120}$/.test(k) ? k : null;
}
const at = (p: LatLon) => `${p.lat},${p.lon}`;
const url = (mode: string, p: Record<string, string>) => `https://www.google.com/maps/embed/v1/${mode}?${new URLSearchParams({ ...p, language: 'ja', region: 'JP' })}`;
export const embedRoute = (key: string, from: LatLon | string, to: LatLon, mode: Travel, photo = false) => url('directions', { key, ...(photo ? { maptype: 'satellite' } : {}), origin: typeof from === 'string' ? from : at(from), destination: at(to), mode, units: 'metric' });
export const embedStreet = (key: string, p: LatLon) => url('streetview', { key, location: at(p) });

const subs = new Set<() => void>(); const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
let key: string | null = null; let open: GoogleView | null = null;
try { key = parseKey(localStorage.getItem(KEY) ?? ''); } catch { /* 保存領域が使えない環境ではキーなし */ }

/** 保存できなかったときは false(開いている間だけ使える) */
export function setGoogleKey(k: string | null): boolean {
  key = k; emit();
  try { if (k) localStorage.setItem(KEY, k); else localStorage.removeItem(KEY); return true; } catch { return false; }
}
export const useGoogleKey = () => useSyncExternalStore(subscribe, () => key);
export const useGoogleView = () => useSyncExternalStore(subscribe, () => open);
export const showGoogle = (v: GoogleView | null) => { open = v; emit(); };
