import { distanceKm } from './geo';
import type { SpotCopy } from './store';
import { isShopKind } from './shops';
import { GROUPS, type LatLon } from './types';

/** 時刻はその日の0時からの分で持つ。日付をまたぐと 1440 以上になる */
export interface Ride { line: string; from: string; to: string; dep: number; arr: number }
export type LegMode = 'auto' | 'walk' | 'transit' | 'car';
/** 前の場所からの移動。rides があれば実際の便の時刻で、なければ所要時間の目安で計算する */
export interface Leg { mode: LegMode; min?: number; rides?: Ride[]; access?: number; egress?: number; accessRide?: boolean; egressRide?: boolean; fare?: number; toll?: boolean; /** 選んだ便の線路と、駅まで歩く道。c は路線の色で、歩く区間は空 */ way?: { c: string; p: string }[] }
export interface Stop {
  id: string; name: string; lat?: number; lon?: number; spot?: SpotCopy;
  stay: number; at?: number; cost?: number; note?: string; leg: Leg;
}
export interface Day { id: string; start: number; stops: Stop[] }
export interface Trip { id: string; title: string; date: string; days: Day[]; budget?: number }

export type Pace = 'slow' | 'normal' | 'fast';
export const PACE_KMH: Record<Pace, number> = { slow: 3.2, normal: 4.2, fast: 5 };
/** 直線距離から道のりへの割り増し */
const DETOUR = 1.3;
export const DAY = 1440;

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const newDay = (): Day => ({ id: uid(), start: 9 * 60, stops: [] });
export const pointOf = (s: Stop): LatLon | null => (s.lat !== undefined && s.lon !== undefined ? { lat: s.lat, lon: s.lon } : null);

/** 540 → 9:00、1470 → 翌0:30 */
export function clock(t: number): string {
  const d = Math.floor(t / DAY); const m = ((t % DAY) + DAY) % DAY;
  return `${d === 1 ? '翌' : d > 1 ? `${d}日後 ` : d < 0 ? '前日 ' : ''}${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}
export const toInput = (t: number) => { const m = ((t % DAY) + DAY) % DAY; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
export function fromInput(v: string): number | undefined {
  const m = /^(\d{1,2}):(\d{2})/.exec(v); if (!m) return undefined;
  const t = Number(m[1]) * 60 + Number(m[2]); return Number(m[2]) < 60 && t < DAY ? t : undefined;
}
export const duration = (m: number) => (m < 60 ? `${m}分` : `${Math.floor(m / 60)}時間${m % 60 ? `${m % 60}分` : ''}`);
export const yen = (n: number) => `${n.toLocaleString('ja-JP')}円`;

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const x = new Date(Date.UTC(y, m - 1, d + n)); return x.toISOString().slice(0, 10);
}
export function dateLabel(date: string): string {
  const x = new Date(`${date}T00:00:00Z`);
  return `${x.getUTCMonth() + 1}/${x.getUTCDate()}(${'日月火水木金土'[x.getUTCDay()]})`;
}

export const walkMinutes = (km: number, kmh: number) => Math.max(1, Math.ceil((km * DETOUR * 60) / kmh));
/** 実際に使う移動手段。「おまかせ」は近ければ徒歩、遠ければ乗り物 */
export const realMode = (leg: Leg, km: number | null): Exclude<LegMode, 'auto'> =>
  leg.mode !== 'auto' ? leg.mode : leg.rides?.length ? 'transit' : km !== null && km <= 1.5 ? 'walk' : 'transit';
/** 時刻表を入れる前の、直線距離だけから出す目安。5分単位に切り上げる */
export function roughMinutes(mode: Exclude<LegMode, 'auto'>, km: number, kmh: number): number {
  if (mode === 'walk') return walkMinutes(km, kmh);
  const up = (m: number) => Math.ceil(m / 5) * 5;
  // 街なか、近郊、遠出の順に速くなる。区切りで段差ができると、遠いほうが早く着くことになってしまう
  const [wait, ...legs] = mode === 'car' ? [5, [8, 22], [42, 45], [Infinity, 80]] as const : [15, [10, 24], [50, 55], [Infinity, 160]] as const;
  let left = km * DETOUR; let min = wait;
  for (const [len, speed] of legs) { const d = Math.min(left, len); min += (d / speed) * 60; left -= d; }
  return up(min);
}

export interface Move {
  mode: Exclude<LegMode, 'auto'>; km: number | null; min: number | null;
  /** 前の場所を出る時刻と、この場所に着く時刻 */
  out: number; in: number; rough: boolean; timed: boolean;
  /** 前の場所で余る時間。マイナスなら乗り遅れ */
  spare: number;
  /** 実際の道に沿った長さ(km)。まだ分からないときはなし */
  road?: number;
}
/** 道に沿った距離と時間を引く。分からなければ undefined */
export type RoadLookup = (a: LatLon, b: LatLon, mode: 'walk' | 'car', toll?: boolean) => { km: number; min: number } | undefined;
export interface Slot { stop: Stop; move: Move | null; arrive: number; start: number; leave: number; wait: number; late: number }
export interface Plan { slots: Slot[]; cost: number; walkKm: number; end: number; troubles: number }

export function schedule(day: Day, kmh: number, roads?: RoadLookup): Plan {
  const slots: Slot[] = []; let cost = 0; let walkKm = 0; let troubles = 0;
  day.stops.forEach((stop, i) => {
    const prev = slots[i - 1]; let move: Move | null = null; let arrive = day.start;
    if (prev) {
      const a = pointOf(prev.stop); const b = pointOf(stop); const km = a && b ? distanceKm(a, b) : null;
      const { leg } = stop; const mode = realMode(leg, km); const ready = prev.leave;
      if (mode === 'transit' && leg.rides?.length) {
        const out = leg.rides[0]!.dep - (leg.access ?? 0); arrive = leg.rides.at(-1)!.arr + (leg.egress ?? 0);
        move = { mode, km, min: arrive - out, out, in: arrive, rough: false, timed: true, spare: out - ready };
        walkKm += (((leg.accessRide ? 0 : leg.access) ?? 0) + ((leg.egressRide ? 0 : leg.egress) ?? 0)) * kmh / 60;
        if (move.spare < 0) troubles++;
      } else {
        const road = roads && a && b && mode !== 'transit' ? roads(a, b, mode, leg.toll) : undefined;
        const min = leg.min ?? road?.min ?? (km === null ? null : roughMinutes(mode, km, kmh)); arrive = ready + (min ?? 0);
        move = { mode, km, min, out: ready, in: arrive, rough: leg.min === undefined, timed: false, spare: 0, ...(road ? { road: road.km } : {}) };
        if (mode === 'walk' && km !== null) walkKm += road?.km ?? km * DETOUR;
        if (min === null) troubles++;
      }
      cost += leg.fare ?? 0;
    }
    const start = Math.max(arrive, stop.at ?? 0); const late = stop.at !== undefined ? Math.max(0, arrive - stop.at) : 0;
    if (late) troubles++;
    cost += stop.cost ?? 0;
    slots.push({ stop, move, arrive, start, leave: start + stop.stay, wait: start - arrive, late });
  });
  return { slots, cost, walkKm, end: slots.at(-1)?.leave ?? day.start, troubles };
}

/** 便の時刻を、前の場所を出る時刻に合う日付へそろえ、必ず前へ進むようにする */
export function alignRides(rides: Ride[], ready: number): Ride[] {
  let last = ready - DAY / 2;
  const step = (t: number) => { t = ((t % DAY) + DAY) % DAY; while (t < last) t += DAY; last = t; return t; };
  return rides.map((r) => ({ ...r, dep: step(r.dep), arr: step(r.arr) }));
}
/** 並びを変えたあと、前の場所が変わった移動だけを目安に戻す(便や所要時間は区間ごとのものなので) */
export function relink(before: Stop[], after: Stop[]): Stop[] {
  const was = new Map(before.map((s, i) => [s.id, before[i - 1]?.id]));
  return after.map((s, i) => (was.has(s.id) && was.get(s.id) === after[i - 1]?.id ? s : { ...s, leg: { mode: s.leg.mode === 'car' ? 'car' : 'auto' } }));
}

/** 予定を、家族などに送れる文章にする */
export function dayText(trip: Trip, index: number, kmh: number, roads?: RoadLookup): string {
  const day = trip.days[index]!; const p = schedule(day, kmh, roads);
  const out = [`${trip.title} ${index + 1}日目 ${dateLabel(addDays(trip.date, index))}`, ''];
  for (const s of p.slots) {
    const m = s.move;
    if (m) {
      if (m.timed) for (const r of s.stop.leg.rides!) out.push(`  ${clock(r.dep)} ${r.from} → ${clock(r.arr)} ${r.to}${r.line ? ` ${r.line}` : ''}`);
      else out.push(`  ${{ walk: '徒歩', transit: '電車・バス', car: '車' }[m.mode]}${m.min === null ? '' : ` ${m.rough ? '約' : ''}${duration(m.min)}`}`);
    }
    out.push(`${clock(s.start)}${s.stop.stay ? `〜${clock(s.leave)}` : ''} ${s.stop.name}`);
    if (s.stop.note) out.push(`  ${s.stop.note}`);
  }
  if (p.cost) out.push('', `費用の合計 ${yen(p.cost)}`);
  return out.join('\n');
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const num = (x: unknown, lo: number, hi: number): number | undefined => (typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi ? x : undefined);
const str = (x: unknown, n = 200) => (typeof x === 'string' ? x.slice(0, n) : '');
const defined = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
const MODES: LegMode[] = ['auto', 'walk', 'transit', 'car'];
const T_MAX = DAY * 3;

function parseLeg(x: unknown): Leg {
  if (!isObj(x)) return { mode: 'auto' };
  const rides = (Array.isArray(x.rides) ? x.rides : []).flatMap((r): Ride[] => {
    if (!isObj(r)) return [];
    const dep = num(r.dep, 0, T_MAX); const arr = num(r.arr, 0, T_MAX);
    return dep === undefined || arr === undefined ? [] : [{ line: str(r.line), from: str(r.from), to: str(r.to), dep, arr }];
  });
  const way = Array.isArray(x.way) && x.way.length <= 24 ? x.way.flatMap((w) => (isObj(w) && typeof w.p === 'string' && w.p.length <= 8000 && /^[?-~]*$/.test(w.p) && typeof w.c === 'string' && /^(#[0-9a-f]{6})?$/.test(w.c) ? [{ c: w.c, p: w.p }] : [])) : [];
  return defined({ way: rides.length && way.length ? way : undefined, mode: MODES.includes(x.mode as LegMode) ? (x.mode as LegMode) : 'auto', min: num(x.min, 0, DAY), rides: rides.length ? rides : undefined, access: num(x.access, 0, 600), egress: num(x.egress, 0, 600), accessRide: x.accessRide === true || undefined, egressRide: x.egressRide === true || undefined, fare: num(x.fare, 0, 1e7), toll: typeof x.toll === 'boolean' ? x.toll : undefined });
}
export function parseSpotCopy(id: string, s: unknown): SpotCopy | null {
  if (!isObj(s) || typeof s.name !== 'string' || !Number.isFinite(s.lat) || !Number.isFinite(s.lon) || typeof s.genre !== 'string') return null;
  return {
    id, name: s.name, lat: s.lat as number, lon: s.lon as number, genre: s.genre,
    group: GROUPS.some((g) => g.id === s.group) || (typeof s.group === 'string' && isShopKind(s.group)) ? (s.group as SpotCopy['group']) : 'historic',
    area: typeof s.area === 'string' ? s.area : '', pop: typeof s.pop === 'number' ? s.pop : 0, stay: typeof s.stay === 'number' ? s.stay : 30,
  };
}
/** 保存データを検証しながら読む。壊れた項目だけを捨てる */
export function parseTrips(x: unknown): Trip[] {
  if (!Array.isArray(x)) return [];
  return x.flatMap((t): Trip[] => {
    if (!isObj(t) || !Array.isArray(t.days) || typeof t.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(t.date) || Number.isNaN(Date.parse(t.date))) return [];
    const days = t.days.flatMap((d): Day[] => {
      if (!isObj(d)) return [];
      const stops = (Array.isArray(d.stops) ? d.stops : []).flatMap((s): Stop[] => {
        if (!isObj(s) || typeof s.name !== 'string' || !s.name) return [];
        const spot = isObj(s.spot) ? parseSpotCopy(str(s.spot.id, 400), s.spot) ?? undefined : undefined;
        const lat = num(s.lat, -90, 90); const lon = num(s.lon, -180, 180); const at = lat !== undefined && lon !== undefined;
        return [defined({ id: str(s.id) || uid(), name: str(s.name), lat: at ? lat : undefined, lon: at ? lon : undefined, spot, stay: num(s.stay, 0, DAY) ?? 0, at: num(s.at, 0, T_MAX), cost: num(s.cost, 0, 1e7), note: str(s.note, 2000) || undefined, leg: parseLeg(s.leg) })];
      });
      return [{ id: str(d.id) || uid(), start: num(d.start, 0, DAY - 1) ?? 540, stops }];
    });
    return [defined({ id: str(t.id) || uid(), title: str(t.title) || '旅程', date: t.date, days: days.length ? days : [newDay()], budget: num(t.budget, 0, 1e8) })];
  });
}
