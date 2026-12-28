import type { Own } from './store';
import { distanceKm } from './geo';
import { uid, type Stop } from './trip';
import type { LatLon } from './types';

/** 自分で決めた場所の種類。記号と色は icons.tsx と colors.ts にある */
export const OWN = [
  { id: 'home', label: '自宅' }, { id: 'work', label: '職場' }, { id: 'kin', label: '実家' }, { id: 'pin', label: '目印' }, { id: 'star', label: 'お気に入り' },
  { id: 'meet', label: '集合場所' }, { id: 'park', label: '駐車した所' }, { id: 'photo', label: '撮りたい' },
] as const;
export type OwnKind = (typeof OWN)[number]['id'];
export const isOwnKind = (x: unknown): x is OwnKind => OWN.some((o) => o.id === x);
export const ownLabel = (k: OwnKind) => OWN.find((o) => o.id === k)!.label;
/** 家や職場など、人に知らせたくない場所 */
export const PRIVATE: readonly OwnKind[] = ['home', 'work', 'kin'];
export const newOwn = (p: LatLon, x: Partial<Own> = {}): Own => ({ id: uid(), kind: 'pin', name: '', lat: p.lat, lon: p.lon, t: Date.now(), ...x });
export const ownName = (o: Own) => o.name || ownLabel(o.kind);
export const ownStop = (o: Own): Stop => ({ id: uid(), name: ownName(o), lat: o.lat, lon: o.lon, stay: PRIVATE.includes(o.kind) ? 0 : 20, ...(o.note ? { note: o.note } : {}), leg: { mode: 'auto' } });
/** 自宅などは先に、ほかは新しい順に */
export const sortOwn = (l: readonly Own[]) => [...l].sort((a, b) => rank(a) - rank(b) || b.t - a.t);
const rank = (o: Own) => { const i = PRIVATE.indexOf(o.kind); return i < 0 ? PRIVATE.length : i; };
/** 登録した家や職場にあたる場所か。旅程を人に送るとき、位置を外すために使う */
export const atPrivate = (p: { lat?: number; lon?: number }, own: readonly Own[]) => p.lat !== undefined && p.lon !== undefined && own.some((o) => PRIVATE.includes(o.kind) && distanceKm(o, p as LatLon) < 0.1);

/** 地図の位置から「○○市○○町」までの住所を調べる。国土地理院の公開サービスを使う */
let muni: Promise<Record<string, string>> | null = null;
const loadMuni = () => (muni ??= fetch(`${import.meta.env.BASE_URL}data/muni.json`).then((r) => { if (!r.ok) throw new Error('muni'); return r.json() as Promise<Record<string, string>>; }).catch((e: unknown) => { muni = null; throw e; }));
export async function addressAt(p: LatLon): Promise<string> {
  const [names, r] = await Promise.all([loadMuni(), fetch(`https://mreversegeocoder.gsi.go.jp/reverse-geocoder/LonLatToAddress?lat=${p.lat.toFixed(6)}&lon=${p.lon.toFixed(6)}`)]);
  if (!r.ok) throw new Error('address'); const j = (await r.json()) as { results?: { muniCd?: string; lv01Nm?: string } }; const x = j.results; if (!x?.muniCd) return '';
  return `${names[String(Number(x.muniCd))] ?? ''}${x.lv01Nm && x.lv01Nm !== '－' && x.lv01Nm !== '-' ? x.lv01Nm : ''}`;
}
