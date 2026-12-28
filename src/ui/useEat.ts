import { useMemo } from 'react';
import { BadKey, searchHp, searchRakuten } from '../lib/booking';
import { distanceKm, type Bounds } from '../lib/geo';
import { hpKey, rakutenKey } from '../lib/keys';
import { canPay, openAt, parseHours, slotsOn, type Hours } from '../lib/hours';
import { around, merge, placesIn, plainName, useLoad } from '../lib/places';
import type { Shop } from '../lib/shops';
import { addDays } from '../lib/trip';
import type { LatLon } from '../lib/types';
import type { EatState, EatView } from './EatPanel';

const NONE: Shop[] = [];
const noon = (h: Hours, d: Date) => slotsOn(h, d).some((s) => s.from <= 750 && (s.to >= 780 || s.late));
/** 条件に合うものを、近い順(宿は安い順や評価の順も)に並べる */
export function choose(all: Shop[], e: EatState, from: LatLon | null, now = new Date()): Shop[] {
  const q = e.text.split(/[\s\u3000]+/).map(plainName).filter(Boolean); const food = e.what === 'food'; const timed = food && (e.open || e.lunch); const price = (s: Shop) => s.rk?.price ?? s.rk?.min;
  const fits = (s: Shop) => {
    if ((e.groups.length && !e.groups.includes(s.group ?? '')) || (e.noChain && s.chain) || (e.contact && !s.tel && !s.web && !s.hp && !s.rk)) return false;
    // 予約サイトには条件を付けて聞いているので、載っている店はそのまま合っている。ほかは登録された営業時間で確かめる
    if (timed && !s.hp) { const h = s.hours ? parseHours(s.hours) : null; if (!h || (e.open && !openAt(h, now).open) || (e.lunch && !noon(h, now))) return false; }
    if (food && e.budget && (s.hp?.upto ?? Infinity) > e.budget) return false;
    if (food && e.pay && !(canPay(s.pay, e.pay) || (e.pay === 'card' && s.hp?.facts.includes('カード可')))) return false;
    if (!food && ((e.vacant && !s.rk?.price) || (e.max && (price(s) ?? Infinity) > e.max) || (e.star && (s.rk?.star ?? 0) < e.star))) return false;
    return q.every((w) => plainName(s.name).includes(w) || plainName(s.label).includes(w));
  };
  const at = e.within ? e.at ?? from : from; const list = all.filter(fits).map((s) => [at ? distanceKm(at, s) : 0, s] as const).filter((x) => !e.within || !at || x[0] <= e.within);
  const rank = (x: readonly [number, Shop]) => (e.sort === 'cheap' ? price(x[1]) ?? Infinity : e.sort === 'star' ? -(x[1].rk?.star ?? 0) : 0);
  return (at ? list.sort((a, b) => (rank(a) === rank(b) ? 0 : rank(a) - rank(b)) || a[0] - b[0]) : list).map((x) => x[1]);
}
/** 見ている範囲の店や宿を集め、キーがあれば予約サイトの内容を重ねる */
export function useEat(e: EatState | null, seen: Bounds | undefined, from: LatLon | null): EatView & { retry: () => void } {
  const near = e?.within && e.at ? e : null; const b = useMemo(() => (near ? around(near.at!, near.within) : seen), [near?.at, near?.within, seen]); // 距離を決めたら、地図を動かしても同じ範囲を探す
  const hk = hpKey.use(); const rk = rakutenKey.use(); const food = e?.what === 'food';
  const base = useLoad(e && b ? `${e.what}${[b.south, b.north, b.west, b.east].map((x) => x.toFixed(4))}` : null, () => placesIn(b!, e!.what));
  const has = e ? (food ? !!hk : !!rk) : false; const vacant = !!e && !food && e.vacant; const wide = base.state === 'ok' && base.data === null;
  const at = b && { lat: (b.south + b.north) / 2, lon: (b.west + b.east) / 2 }; const km = b ? distanceKm(at!, { lat: b.north, lon: b.east }) : 0;
  const extra = useLoad(has && b && !wide ? [food ? `h${e!.open}${e!.lunch}` : `r${vacant ? `${e!.date}${e!.adults}` : ''}`, at!.lat.toFixed(3), at!.lon.toFixed(3), km.toFixed(1)].join() : null, async () => {
    try { return { list: food ? await searchHp(hk!, at!, km, { open: e!.open, lunch: e!.lunch }) : await searchRakuten(rk!, at!, km, vacant ? { date: e!.date, out: addDays(e!.date, 1), adults: e!.adults } : undefined) }; } catch (x) { if (x instanceof BadKey) return { list: NONE, bad: true }; throw x; }
  }, 700);
  const found = extra.data?.list ?? NONE; const onlyListed = !!e && has && (food ? e.budget > 0 : vacant || e.max > 0 || e.star > 0);
  const all = useMemo(() => { const inside = b ? found.filter((s) => s.lat >= b.south && s.lat <= b.north && s.lon >= b.west && s.lon <= b.east) : found; return merge(base.data ?? NONE, inside, food ? 0.15 : 0.4); }, [base.data, found, food]);
  const known = useMemo(() => ({ hours: all.filter((s) => s.hours || s.hp?.open).length, pay: all.filter((s) => s.pay || s.hp?.facts.includes('カード可')).length }), [all]);
  const list = useMemo(() => (e && !wide ? choose(all, e, from) : NONE), [all, e, wide, from?.lat, from?.lon]);
  return { list, known, total: all.length, state: wide ? 'wide' : base.state === 'ok' && has && (onlyListed || !!e?.open || !!e?.lunch) && extra.state === 'loading' ? 'loading' : base.state, extra: !has ? 'off' : extra.data?.bad ? 'key' : extra.state, onlyListed, far: km > 3, retry: base.retry };
}
