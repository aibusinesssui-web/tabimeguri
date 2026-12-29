import { useSyncExternalStore } from 'react';
import { distanceKm } from './geo';
import { newDay, parseSpotCopy, parseTrips, uid, type Day, type Pace, type Stop, type Trip } from './trip';
import { isOwnKind, type OwnKind } from './own';
import { isShopKind, SHOP_STAY, type Shop, type ShopKind } from './shops';
import type { GroupId, Spot } from './types';

/** 記録には場所の写しを持たせる。元データが作り直されて消えても、記録は残る */
/** 店や宿も同じ形で残す。その場合 group は店の種類、genre は表示名 */
export type SpotCopy = Pick<Spot, 'id' | 'name' | 'lat' | 'lon' | 'genre' | 'area' | 'pop' | 'stay'> & { group: GroupId | ShopKind };
export const shopCopy = (s: Shop): SpotCopy => ({ id: s.id, name: s.name, lat: s.lat, lon: s.lon, genre: s.label, group: s.kind, area: s.area ?? '', pop: 0, stay: SHOP_STAY[s.kind] });
export const shopOf = (s: SpotCopy): Shop | null => (isShopKind(s.group) ? { id: s.id, name: s.name, kind: s.group, label: s.genre, lat: s.lat, lon: s.lon, ...(s.area ? { area: s.area } : {}) } : null);
export interface Mark { spot: SpotCopy; want?: number; been?: string[]; hide?: number; note?: string; /** 訪れた日ごとのひとこと */ log?: Record<string, string> }
/** 行くつもりの特別展や行事。公式サイトから選ぶか、自分で書いて登録する */
export interface Show { id: string; spot: SpotCopy; title: string; from: string; to: string; url?: string }
/** 自宅などの住所や、地図に自分で立てたピン。住所はこの端末と、同期でつないだ端末にだけ残る */
export interface Own { id: string; kind: OwnKind; name: string; lat: number; lon: number; addr?: string; note?: string; t: number }
/** 乗り換えに楽だった号車の覚え書き。via は、降りる駅までに通った駅(近いものが後ろ)、dir は1つ前の駅からの方角(度)、next は次に乗る路線(駅を出るときは空) */
export interface Car { id: string; line: string; at: string; lat: number; lon: number; dir: number; via: string[]; next: string; text: string; t: number }
/** 自分で時刻を登録した路線。min は、はじめの停留所からの分。days は走る日(1=日曜…64=土曜、128=祝日)、deps ははじめの停留所を出る時刻(0時からの分) */
export interface OwnLine { id: string; name: string; op?: string; kind: 'bus' | 'train' | 'ferry'; stops: { name: string; lat: number; lon: number; min: number }[]; runs: { days: number; deps: number[] }[]; /** 終点までの運賃 */ yen?: number; /** どこまで乗っても同じ額 */ flat?: boolean; /** 走る期間 */ from?: string; to?: string; note?: string; t: number }
/** 好みの学習に使う行動の記録。端末の中だけに保存する */
export type SignalKind = 'view' | 'want' | 'unwant' | 'been' | 'hide' | 'site';
export interface Signal { t: number; k: SignalKind; id: string; g: string }
export interface Settings { base: 'map' | 'photo'; theme: 'auto' | 'light' | 'dark'; learn: boolean; pace: Pace }
export interface State { v: 1; marks: Record<string, Mark>; signals: Signal[]; trips: Trip[]; shows: Show[]; settings: Settings; /** 前の版の端末から届いた記録には無い。無いことと、全部消したことを区別する */ own?: Own[]; /** own と同じく、前の版の記録には無い */ cars?: Car[]; /** これも同じ */ lines?: OwnLine[] }

const KEY = 'tabimeguri:v1';
const MAX_SIGNALS = 3000;
export const initialState = (): State => ({ v: 1, marks: {}, signals: [], trips: [], shows: [], own: [], cars: [], lines: [], settings: { base: 'map', theme: 'auto', learn: true, pace: 'normal' } });

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const KINDS: SignalKind[] = ['view', 'want', 'unwant', 'been', 'hide', 'site'];

/** 保存データやバックアップを検証しながら読む。壊れた項目だけを捨てる */
export function parseState(input: unknown): State | null {
  if (!isObj(input) || input.v !== 1 || !isObj(input.marks)) return null;
  const out = initialState();
  for (const [id, m] of Object.entries(input.marks)) {
    const spot = isObj(m) ? parseSpotCopy(id, m.spot) : null;
    if (!isObj(m) || !spot) continue;
    const mark: Mark = { spot };
    if (typeof m.want === 'number') mark.want = m.want;
    if (typeof m.hide === 'number') mark.hide = m.hide;
    if (typeof m.note === 'string' && m.note) mark.note = m.note;
    if (Array.isArray(m.been)) {
      const d = m.been.filter((x): x is string => typeof x === 'string' && DATE.test(x));
      if (d.length) mark.been = d;
      if (d.length && isObj(m.log)) { const log = Object.fromEntries(Object.entries(m.log).filter((e): e is [string, string] => d.includes(e[0]) && typeof e[1] === 'string' && !!e[1])); if (Object.keys(log).length) mark.log = log; }
    }
    out.marks[id] = mark;
  }
  if (Array.isArray(input.signals)) {
    out.signals = (input.signals as unknown[]).filter((x): x is Signal =>
      isObj(x) && typeof x.t === 'number' && typeof x.id === 'string' && typeof x.g === 'string' && KINDS.includes(x.k as SignalKind)).slice(-MAX_SIGNALS);
  }
  out.trips = parseTrips(input.trips);
  if (Array.isArray(input.shows)) for (const s of input.shows as unknown[]) {
    if (!isObj(s) || !isObj(s.spot) || typeof s.id !== 'string' || typeof s.title !== 'string' || !s.title || !DATE.test(String(s.from)) || !DATE.test(String(s.to)) || String(s.from) > String(s.to)) continue;
    const spot = parseSpotCopy(String(s.spot.id), s.spot); if (spot) out.shows.push({ id: s.id, spot, title: s.title, from: String(s.from), to: String(s.to), ...(typeof s.url === 'string' && /^https?:\/\//.test(s.url) ? { url: s.url } : {}) });
  }
  out.own = Array.isArray(input.own) ? (input.own as unknown[]).flatMap((x): Own[] => {
    if (!isObj(x) || typeof x.id !== 'string' || !isOwnKind(x.kind) || typeof x.name !== 'string' || !Number.isFinite(x.lat) || !Number.isFinite(x.lon) || Math.abs(x.lat as number) > 90 || Math.abs(x.lon as number) > 180) return [];
    return [{ id: x.id, kind: x.kind, name: x.name.slice(0, 60), lat: x.lat as number, lon: x.lon as number, t: typeof x.t === 'number' ? x.t : 0, ...(typeof x.addr === 'string' && x.addr ? { addr: x.addr.slice(0, 200) } : {}), ...(typeof x.note === 'string' && x.note ? { note: x.note.slice(0, 2000) } : {}) }];
  }) : undefined;
  out.cars = Array.isArray(input.cars) ? (input.cars as unknown[]).flatMap((x): Car[] => {
    if (!isObj(x) || typeof x.id !== 'string' || typeof x.line !== 'string' || typeof x.at !== 'string' || typeof x.next !== 'string' || typeof x.text !== 'string' || !x.text || !Number.isFinite(x.lat) || !Number.isFinite(x.lon) || !Number.isFinite(x.dir) || !Array.isArray(x.via)) return [];
    return [{ id: x.id, line: x.line.slice(0, 60), at: x.at.slice(0, 60), lat: x.lat as number, lon: x.lon as number, dir: x.dir as number, via: (x.via as unknown[]).filter((v): v is string => typeof v === 'string').slice(-8), next: x.next.slice(0, 60), text: x.text.slice(0, 60), t: typeof x.t === 'number' ? x.t : 0 }];
  }) : undefined;
  out.lines = Array.isArray(input.lines) ? (input.lines as unknown[]).flatMap((x): OwnLine[] => {
    if (!isObj(x) || typeof x.id !== 'string' || typeof x.name !== 'string' || !x.name || !Array.isArray(x.stops) || !Array.isArray(x.runs)) return []; const int = (n: unknown, max: number): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= max;
    const stops = (x.stops as unknown[]).flatMap((s) => (isObj(s) && typeof s.name === 'string' && Number.isFinite(s.lat) && Number.isFinite(s.lon) && Math.abs(s.lat as number) <= 90 && Math.abs(s.lon as number) <= 180 && int(s.min, 2880) ? [{ name: s.name.slice(0, 60), lat: s.lat as number, lon: s.lon as number, min: s.min }] : [])).slice(0, 80);
    const runs = (x.runs as unknown[]).flatMap((r) => (isObj(r) && int(r.days, 255) && Array.isArray(r.deps) ? [{ days: r.days, deps: (r.deps as unknown[]).filter((d): d is number => int(d, 1679)).slice(0, 400) }] : [])).filter((r) => r.days && r.deps.length).slice(0, 12);
    if (stops.length < 2 || !runs.length || stops[0]!.min !== 0 || stops.some((s, i) => i > 0 && s.min <= stops[i - 1]!.min)) return []; const day = (k: 'from' | 'to') => (typeof x[k] === 'string' && DATE.test(x[k]) ? { [k]: x[k] } : {});
    return [{ id: x.id, name: x.name.slice(0, 60), kind: x.kind === 'train' || x.kind === 'ferry' ? x.kind : 'bus', stops, runs, t: typeof x.t === 'number' ? x.t : 0, ...(typeof x.op === 'string' && x.op ? { op: x.op.slice(0, 60) } : {}), ...(int(x.yen, 999_999) ? { yen: x.yen } : {}), ...(x.flat === true ? { flat: true } : {}), ...day('from'), ...day('to'), ...(typeof x.note === 'string' && x.note ? { note: x.note.slice(0, 500) } : {}) }];
  }) : undefined;
  if (isObj(input.settings)) {
    const s = input.settings;
    if (s.base === 'photo') out.settings.base = 'photo';
    if (s.theme === 'light' || s.theme === 'dark') out.settings.theme = s.theme;
    if (s.learn === false) out.settings.learn = false;
    if (s.pace === 'slow' || s.pace === 'fast') out.settings.pace = s.pace;
  }
  return out;
}

let state: State = initialState();
let saveFailed = false;
let disk: string | null = null; // この画面が最後に読み書きした本体。別のタブが書いたかどうかを見分ける
let lost = false; // 開いたときに本体が無かった、または読めなかった
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

/** 文字列から記録を読む。途中で切れたJSONなど、読めないものは null */
export function parseText(raw: string): State | null {
  try { return parseState(JSON.parse(raw)); } catch { return null; }
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) { lost = true; return; }
    const s = parseText(raw); lost = !s;
    if (s) { state = s; disk = raw; saveFailed = false; }
    else localStorage.setItem(`${KEY}:broken`, raw); // 読めないデータも消さずに残す
  } catch { /* 保存領域が使えない環境では記録なしで動かす */ }
}
load();
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => { if (e.key === KEY) { load(); emit(); } });
}

function save(): boolean {
  const raw = JSON.stringify(state); try { localStorage.setItem(KEY, raw); disk = raw; saveFailed = false; } catch { saveFailed = true; } return !saveFailed;
}
function set(next: State) { state = next; save(); emit(); }

export const lostAtStart = () => lost;
/** 同期の直前に、画面が持つ記録と保存されている本体をそろえる。
 *  ok: そろった / lost: 本体が失われていたか、保存できない間に別のタブが書いていて、前回からの続きとは言えない / full: 保存できない */
export function refresh(): 'ok' | 'lost' | 'full' {
  let raw: string | null; try { raw = localStorage.getItem(KEY); } catch { return 'full'; }
  if (saveFailed) { const other = raw !== disk; if (!save()) return 'full'; emit(); return other ? 'lost' : 'ok'; }
  if (raw !== null && raw === disk) return 'ok';
  const s = raw ? parseText(raw) : null; if (s) { state = s; disk = raw; emit(); return 'ok'; }
  if (raw) try { localStorage.setItem(`${KEY}:broken`, raw); } catch { /* 残せなくても続ける */ }
  return save() ? 'lost' : 'full';
}

export const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useStore = (): State => useSyncExternalStore(subscribe, () => state);
export const useSaveFailed = (): boolean => useSyncExternalStore(subscribe, () => saveFailed);
export const getState = () => state;

export const copy = (s: SpotCopy): SpotCopy => ({ id: s.id, name: s.name, lat: s.lat, lon: s.lon, genre: s.genre, group: s.group, area: s.area, pop: s.pop, stay: s.stay });

function withSignal(s: State, k: SignalKind, spot: SpotCopy): State {
  if (!s.settings.learn) return s;
  return { ...s, signals: [...s.signals, { t: Date.now(), k, id: spot.id, g: spot.genre }].slice(-MAX_SIGNALS) };
}
function patch(spot: SpotCopy, change: Partial<Mark>, k?: SignalKind) {
  const m: Mark = { ...(state.marks[spot.id] ?? { spot: copy(spot) }), ...change };
  const marks = { ...state.marks };
  if (m.want || m.been?.length || m.hide || m.note) marks[spot.id] = m; else delete marks[spot.id];
  const next = { ...state, marks };
  set(k && !isShopKind(spot.group) ? withSignal(next, k, spot) : next); // 好みの学習は見どころだけで行う
}

export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const actions = {
  viewed(spot: SpotCopy) {
    const last = state.signals.at(-1);
    if (last?.id === spot.id && last.k === 'view') return;
    const n = withSignal(state, 'view', spot);
    if (n !== state) set(n);
  },
  openedSite: (spot: SpotCopy) => { const n = withSignal(state, 'site', spot); if (n !== state) set(n); },
  toggleWant(spot: SpotCopy) {
    const on = !state.marks[spot.id]?.want;
    patch(spot, on ? { want: Date.now(), hide: undefined } : { want: undefined }, on ? 'want' : 'unwant');
  },
  addVisit(spot: SpotCopy, date: string) {
    if (!DATE.test(date)) return;
    const been = [...new Set([...(state.marks[spot.id]?.been ?? []), date])].sort();
    patch(spot, { been, want: undefined, hide: undefined }, 'been');
  },
  removeVisit(spot: SpotCopy, date: string) {
    const been = (state.marks[spot.id]?.been ?? []).filter((d) => d !== date);
    const { [date]: _, ...log } = state.marks[spot.id]?.log ?? {}; patch(spot, { been: been.length ? been : undefined, log: Object.keys(log).length ? log : undefined });
  },
  setLog(spot: SpotCopy, date: string, text: string) {
    const m = state.marks[spot.id]; if (!m?.been?.includes(date)) return; const { [date]: _, ...rest } = m.log ?? {}; const log = text.trim() ? { ...rest, [date]: text } : rest;
    patch(spot, { log: Object.keys(log).length ? log : undefined });
  },
  /** 旅程の1日分をまとめて「行った」にする */
  addVisits(spots: readonly SpotCopy[], date: string) { for (const s of spots) actions.addVisit(s, date); },
  addShow: (s: Omit<Show, 'id'>) => set({ ...state, shows: [...state.shows, { ...s, spot: copy(s.spot), id: uid() }] }),
  removeShow: (id: string) => set({ ...state, shows: state.shows.filter((s) => s.id !== id) }),
  /** 自宅などの住所やピンを残す。同じものがあれば置き換える */
  putOwn(o: Own) { const l = state.own ?? []; set({ ...state, own: l.some((x) => x.id === o.id) ? l.map((x) => (x.id === o.id ? o : x)) : [...l, o] }); },
  removeOwn: (id: string) => set({ ...state, own: (state.own ?? []).filter((x) => x.id !== id) }),
  putLine(o: OwnLine) { const l = state.lines ?? []; set({ ...state, lines: l.some((x) => x.id === o.id) ? l.map((x) => (x.id === o.id ? o : x)) : [...l, o] }); },
  removeLine: (id: string) => set({ ...state, lines: (state.lines ?? []).filter((x) => x.id !== id) }),
  setCars: (cars: Car[]) => set({ ...state, cars }),
  toggleHide(spot: SpotCopy) {
    const on = !state.marks[spot.id]?.hide;
    patch(spot, on ? { hide: Date.now(), want: undefined } : { hide: undefined }, on ? 'hide' : undefined);
  },
  setNote: (spot: SpotCopy, note: string) => patch(spot, { note: note.trim() ? note : undefined }),
  setting: (p: Partial<Settings>) => set({ ...state, settings: { ...state.settings, ...p } }),
  addTrip(title: string, date: string, days: number): string {
    const t: Trip = { id: uid(), title, date, days: Array.from({ length: days }, newDay) };
    set({ ...state, trips: [...state.trips, t] }); return t.id;
  },
  trip: (id: string) => state.trips.find((t) => t.id === id),
  editTrip: (id: string, f: (t: Trip) => Trip) => set({ ...state, trips: state.trips.map((t) => (t.id === id ? f(t) : t)) }),
  editDay: (id: string, day: string, f: (d: Day) => Day) => actions.editTrip(id, (t) => ({ ...t, days: t.days.map((d) => (d.id === day ? f(d) : d)) })),
  removeTrip: (id: string) => set({ ...state, trips: state.trips.filter((t) => t.id !== id) }),
  /** 取り消し用。消した旅程も、同じ旅程の前の状態も戻せる */
  putTrip(t: Trip, at: number) {
    const has = state.trips.some((x) => x.id === t.id); const trips = has ? state.trips.map((x) => (x.id === t.id ? t : x)) : [...state.trips];
    if (!has) trips.splice(at, 0, t);
    set({ ...state, trips });
  },
  clearLearning: () => set({ ...state, signals: [] }),
  /** 端末に保存できたかどうかを返す */
  restore: (s: State): boolean => { set({ ...s, own: s.own ?? state.own, cars: s.cars ?? state.cars, lines: s.lines ?? state.lines }); return !saveFailed; },
};

export const spotStop = (s: SpotCopy): Stop => ({ id: uid(), name: s.name, lat: s.lat, lon: s.lon, spot: copy(s), stay: s.stay, leg: { mode: 'auto' } });

/** データの作り直しでIDが変わった記録と旅程を、同じ名前で近くにある場所へ付け替える */
export function reconcile(s: State, spots: readonly Spot[]): State {
  const used = [...Object.values(s.marks).map((m) => m.spot), ...s.shows.map((x) => x.spot), ...s.trips.flatMap((t) => t.days.flatMap((d) => d.stops.flatMap((x) => (x.spot ? [x.spot] : []))))];
  if (!used.length) return s;
  const ids = new Set(spots.map((x) => x.id));
  const lost = used.filter((x) => !ids.has(x.id) && !isShopKind(x.group));
  if (!lost.length) return s;
  const names = new Set(lost.map((x) => x.name));
  const cands = spots.filter((x) => names.has(x.name) || (x.was !== undefined && names.has(x.was)));
  const find = (o: SpotCopy) => cands.filter((x) => (x.name === o.name && distanceKm(x, o) < 0.3) || (x.was === o.name && distanceKm(x, o) < 0.8)).sort((a, b) => distanceKm(a, o) - distanceKm(b, o));
  const marks = { ...s.marks };
  let changed = false;
  for (const m of Object.values(s.marks)) {
    if (ids.has(m.spot.id) || isShopKind(m.spot.group)) continue;
    const to = find(m.spot).find((x) => !marks[x.id]);
    if (!to) continue;
    delete marks[m.spot.id];
    marks[to.id] = { ...m, spot: copy(to) };
    changed = true;
  }
  const trips = s.trips.map((t) => ({ ...t, days: t.days.map((d) => ({ ...d, stops: d.stops.map((x) => {
    const to = x.spot && !ids.has(x.spot.id) && !isShopKind(x.spot.group) ? find(x.spot)[0] : undefined;
    if (!to) return x;
    changed = true; return { ...x, spot: copy(to), lat: to.lat, lon: to.lon };
  }) })) }));
  const shows = s.shows.map((x) => { const to = ids.has(x.spot.id) || isShopKind(x.spot.group) ? undefined : find(x.spot)[0]; if (!to) return x; changed = true; return { ...x, spot: copy(to) }; });
  return changed ? { ...s, marks, trips, shows } : s;
}
export function reconcileWith(spots: readonly Spot[]) {
  const n = reconcile(state, spots);
  if (n !== state) set(n);
}
