import { initialState, type Car, type Mark, type Own, type OwnLine, type Show, type Signal, type State } from './store';
import { uid, type Day, type Trip } from './trip';

/** 書く順番が違っても同じ中身なら同じ文字列にする */
export function key(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(key).join(',')}]`;
  if (typeof x === 'object' && x !== null) return `{${Object.entries(x).filter((e) => e[1] !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${JSON.stringify(k)}:${key(v)}`).join(',')}}`;
  return JSON.stringify(x) ?? 'null';
}
const same = (a: unknown, b: unknown) => a === b || key(a) === key(b);
/** 片方だけが変えていれば、変えたほう。両方が違う形に変えていれば clash に任せる */
const pick = <T>(base: T, mine: T, theirs: T, clash: (mine: T, theirs: T) => T): T => (same(mine, theirs) || same(theirs, base) ? mine : same(mine, base) ? theirs : clash(mine, theirs));
/** 集まりは、どちらかが足したものを足し、どちらかが消したものを消す */
function union<T>(base: readonly T[], mine: readonly T[], theirs: readonly T[], id: (x: T) => string): T[] {
  const b = new Set(base.map(id)); const m = new Set(mine.map(id)); const t = new Set(theirs.map(id)); const seen = new Set<string>();
  return [...mine, ...theirs].filter((x) => { const k = id(x); if (seen.has(k) || (b.has(k) && !(m.has(k) && t.has(k)))) return false; seen.add(k); return true; });
}

function mark(base: Mark | undefined, mine: Mark | undefined, theirs: Mark | undefined): Mark | undefined {
  // 場所の写しは、両方が違えば、どちらの端末で合わせても同じほうを選ぶ
  const spot = mine && theirs ? pick(base?.spot ?? mine.spot, mine.spot, theirs.spot, (a, b) => (key(a) < key(b) ? a : b)) : mine?.spot ?? theirs?.spot; if (!spot) return undefined; const out: Mark = { spot };
  const newer = (a: number | undefined, b: number | undefined) => (a === undefined ? b : b === undefined ? a : Math.max(a, b));
  const want = pick(base?.want, mine?.want, theirs?.want, newer); const hide = pick(base?.hide, mine?.hide, theirs?.hide, newer);
  const note = pick(base?.note, mine?.note, theirs?.note, (a, b) => (!a || !b ? a || b : a.includes(b) ? a : b.includes(a) ? b : `${a}\n${b}`));
  const been = union(base?.been ?? [], mine?.been ?? [], theirs?.been ?? [], (x) => x).sort();
  // 「行きたい」と「興味なし」は片方しか付かない。新しいほうを残す
  if (want && !(hide && hide > want)) out.want = want; else if (hide) out.hide = hide; if (note) out.note = note;
  if (been.length) {
    out.been = been; const log: Record<string, string> = {};
    for (const d of been) { const t = pick(base?.log?.[d], mine?.log?.[d], theirs?.log?.[d], (a, b) => (!a || !b ? a || b : a.includes(b) ? a : b.includes(a) ? b : `${a}\n${b}`)); if (t) log[d] = t; }
    if (Object.keys(log).length) out.log = log;
  }
  return out.want || out.hide || out.note || out.been ? out : undefined;
}

/** 別々の日を直しただけなら1つにまとめる。同じ日を両方で直していたら null */
function oneTrip(base: Trip | undefined, mine: Trip, theirs: Trip): Trip | null {
  if (!base) return null; const ids = (t: Trip) => t.days.map((d) => d.id).join(); if (ids(base) !== ids(mine) || ids(base) !== ids(theirs)) return null;
  const { days: b, ...bh } = base; const { days: m, ...mh } = mine; const { days: t, ...th } = theirs; let clash = false; const no = <T>(a: T) => { clash = true; return a; };
  const head = Object.fromEntries([...new Set([...Object.keys(mh), ...Object.keys(th)])].map((k) => [k, pick((bh as Record<string, unknown>)[k], (mh as Record<string, unknown>)[k], (th as Record<string, unknown>)[k], no)]).filter((e) => e[1] !== undefined));
  const days: Day[] = m.map((d, i) => pick(b[i]!, d, t[i]!, no)); return clash ? null : ({ ...head, days } as Trip);
}
const trips = (base: readonly Trip[], mine: readonly Trip[], theirs: readonly Trip[]) => {
  const out: Trip[] = []; const find = (l: readonly Trip[], id: string) => l.find((x) => x.id === id);
  for (const id of new Set([...mine, ...theirs].map((x) => x.id))) {
    const b = find(base, id); const m = find(mine, id); const t = find(theirs, id);
    if (m && t) { const one = same(m, t) || (b && same(t, b)) ? m : b && same(m, b) ? t : oneTrip(b, m, t); if (one) out.push(one); else out.push(m, { ...t, id: uid(), title: `${t.title}(別の端末の内容)`.slice(0, 60) }); }
    else { const only = (m ?? t)!; if (!b || !same(only, b)) out.push(only); } // 片方で消し、もう片方で直していたら残す
  }
  return out;
};
type Has = { id: string };
/** 並びの取り消し。変更の直後(after)から今(now)までに届いた変更は残し、変更そのものだけを前(before)に戻す */
function undoList<T extends Has>(after: readonly T[], before: readonly T[], now: readonly T[], clash: (a: T, b: T, n: T) => T): T[] {
  const at = (l: readonly T[], id: string) => l.find((x) => x.id === id); const ids = (l: readonly T[]) => l.map((x) => x.id).join();
  const out = now.flatMap((n) => { const a = at(after, n.id); const b = at(before, n.id); return !a ? [n] : b ? [pick(a, b, n, () => clash(a, b, n))] : same(a, n) ? [] : [n]; });
  if (ids(now) === ids(after)) { const place = (x: T) => { const i = before.findIndex((y) => y.id === x.id); return i < 0 ? before.length : i; }; out.sort((x, y) => place(x) - place(y)); }
  before.forEach((b, i) => { if (at(now, b.id)) return; const a = at(after, b.id); if (!a || !same(a, b)) out.splice(Math.min(i, out.length), 0, b); });
  return out;
}
/** 旅程の「元に戻す」。戻すまでの間に別の端末から届いた変更は消さない */
export function undoTrip(after: Trip | undefined, before: Trip, now: Trip | undefined): Trip {
  if (!now || same(now, after)) return before; if (!after) return now;
  const { days: a, ...ah } = after; const { days: b, ...bh } = before; const { days: n, ...nh } = now; const of = (o: object, k: string) => (o as Record<string, unknown>)[k];
  const head = Object.fromEntries([...new Set([...Object.keys(ah), ...Object.keys(bh), ...Object.keys(nh)])].map((k) => [k, pick(of(ah, k), of(bh, k), of(nh, k), (_, x) => x)]).filter((e) => e[1] !== undefined));
  const days = undoList(a, b, n, (x, y, z) => ({ ...z, start: pick(x.start, y.start, z.start, (_, s) => s), stops: undoList(x.stops, y.stops, z.stops, (_a, _b, s) => s) }));
  return { ...head, days } as Trip;
}
const shows = (base: readonly Show[], mine: readonly Show[], theirs: readonly Show[]) => union(base, mine, theirs, (x) => x.id).map((x) => { const f = (l: readonly Show[]) => l.find((y) => y.id === x.id); return pick(f(base), f(mine), f(theirs), (a) => a) ?? x; });

/** 前の版の端末は自宅やピン、号車の覚え書き、登録した路線を知らず、送る記録に入れてこない。そのときは何も変えていないものとして扱う */
const dated = <T extends { id: string; t: number }>(base: readonly T[] | undefined, m: T[] | undefined, t: T[] | undefined): T[] | undefined => {
  if (!m || !t) return m ?? t; const b = base ?? []; const f = (l: readonly T[], id: string) => l.find((x) => x.id === id);
  return union(b, m, t, (x) => x.id).map((x) => pick(f(b, x.id), f(m, x.id), f(t, x.id), (p, q) => (!p || !q ? p ?? q : p.t > q.t || (p.t === q.t && key(p) < key(q)) ? p : q)) ?? x);
};

/** 前にそろえたときの控え(base)と比べ、2つの端末の記録を1つにする。地図の種類と明るさは端末ごとのまま */
export function merge(before: State | null, mine: State, theirs: State): State {
  const base = before ?? initialState(); const marks: Record<string, Mark> = {};
  for (const id of new Set([...Object.keys(mine.marks), ...Object.keys(theirs.marks)])) { const m = mark(base.marks[id], mine.marks[id], theirs.marks[id]); if (m) marks[id] = m; }
  return {
    v: 1, marks, trips: trips(base.trips, mine.trips, theirs.trips), shows: shows(base.shows, mine.shows, theirs.shows), own: dated<Own>(base.own, mine.own, theirs.own), cars: dated<Car>(base.cars, mine.cars, theirs.cars), lines: dated<OwnLine>(base.lines, mine.lines, theirs.lines),
    signals: union<Signal>(base.signals, mine.signals, theirs.signals, (s) => `${s.t}${s.k}${s.id}`).sort((a, b) => a.t - b.t).slice(-3000),
    settings: { ...mine.settings, pace: pick(base.settings.pace, mine.settings.pace, theirs.settings.pace, (a) => a), learn: pick(base.settings.learn, mine.settings.learn, theirs.settings.learn, () => false) },
  };
}
const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1);
/** 送る中身。端末ごとの設定は含めない。並び順の違いだけで送り合いが続かないよう、順番もそろえる */
export const shared = (s: State): State => ({ ...s, trips: [...s.trips].sort(byId), shows: [...s.shows].sort(byId), ...(s.own ? { own: [...s.own].sort(byId) } : {}), ...(s.cars ? { cars: [...s.cars].sort(byId) } : {}), ...(s.lines ? { lines: [...s.lines].sort(byId) } : {}), signals: [...s.signals].sort((a, b) => a.t - b.t || (key(a) < key(b) ? -1 : 1)), settings: { ...s.settings, base: 'map', theme: 'auto' } });
