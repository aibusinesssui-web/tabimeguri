import { useEffect, useMemo, useState } from 'react';
import type { Dataset } from '../lib/data';
import { byName, findKey, loadFamous, placesNear, sortOf, type Found } from '../lib/find';
import { distanceKm } from '../lib/geo';
import { around, placesIn, useLoad } from '../lib/places';
import { mergeHits, readAsk, type Ask, type Hit } from '../lib/search';
import type { Shop } from '../lib/shops';
import type { LatLon, Station } from '../lib/types';

const NONE: never[] = [];
export interface FoundView { hits: Hit[]; ask: Ask | null; /** まだ読んでいる途中か */ loading: boolean; /** 一部を読み込めなかった */ failed: boolean }
/** 打った言葉に合う場所を、全国から探す。from は、近さを測る場所(見ている地図の中心) */
export function useFound(text: string, from: LatLon | null, ds: Dataset | null, stations: Station[]): FoundView {
  const t = text.trim(); const on = !!t; const [famous, setFamous] = useState<Found[]>(NONE); const [bad, setBad] = useState(false);
  useEffect(() => { if (!on || famous.length) return; let live = true; loadFamous().then((f) => { if (live) { setFamous(f); setBad(false); } }).catch(() => { if (live) setBad(true); }); return () => { live = false; }; }, [on, famous.length, t]);
  const ask = useMemo(() => (on ? readAsk(t, famous, stations) : null), [t, on, famous, stations]); const c = ask?.at ?? from; const sorted = !!ask?.near;
  const spot = c && `${c.lat.toFixed(3)},${c.lon.toFixed(3)}`; const long = t.length > 1 || !!sortOf(t);
  // 種類で探すときは、見つかるまで範囲を広げる
  const near = useLoad(long && c ? `${spot}|${sorted ? ask!.words.join() : ''}` : null, async (): Promise<Shop[]> => {
    const get = async (km: number, max: number) => (await Promise.all([placesNear(c!, km, max), placesIn(around(c!, Math.min(km, 5)), 'food'), placesIn(around(c!, Math.max(km, 10)), 'inn')])).flatMap((x) => x ?? []);
    if (!sorted) return get(5, 6); let l: Shop[] = [];
    for (const [km, max] of [[1.5, 6], [6, 12], [25, 24]] as const) { l = await get(km, max); if (mergeHits({ ...ask!, at: ask!.at }, { ds: EMPTY, famous: NONE, stations: NONE, around: l.filter((x) => distanceKm(c!, x) <= km), wide: NONE }, c, 8).length >= 6) break; } return l;
  }, 200);
  const key = ask && !sorted && ask.words.some((w) => w.length > 1) ? ask.words.join(' ') : null; const wide = useLoad(key, () => byName(ask!.words), 220);
  const hits = useMemo(() => (ask && ds ? mergeHits(ask, { ds, famous, stations, around: near.data ?? NONE, wide: wide.data ?? NONE }, from) : NONE), [ask, ds, famous, stations, near.data, wide.data, from?.lat, from?.lon]);
  return { hits, ask, loading: on && ((!famous.length && !bad) || (long && !!c && near.state === 'loading') || (key !== null && wide.state === 'loading')), failed: bad || near.state === 'error' || wide.state === 'error' };
}
const EMPTY = { version: '', genres: [], genreOf: new Map(), spots: [], curatedCount: 0 } as unknown as Dataset;
export const sameWord = (a: string, b: string) => findKey(a) === findKey(b) || findKey(a) === `${findKey(b)}駅`;
