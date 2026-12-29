import { useSyncExternalStore } from 'react';
import type { BusRun, Hub } from './bus';
import { isHoliday } from './hours';
import { atMinute, dayOf, type RailLeg, type RailStop } from './rail';
import type { OwnLine } from './store';
import { addDays, uid } from './trip';
import type { LatLon } from './types';

/** 自分で時刻を登録した路線。どの時刻表にも載っていないバスや船を、経路検索に出す */
export type LineStop = OwnLine['stops'][number];
export type LineDraft = Omit<OwnLine, 'id' | 't'> & { id?: string };
const MIN = 60_000; const HOLIDAY = 128;
/** 走る日。1=日曜、2=月曜…64=土曜、128=祝日 */
export const DAYS: [string, number][] = [['毎日', 255], ['平日', 62], ['土曜', 64], ['日祝', 129], ['土日祝', 193]];
export const WEEK: [string, number][] = [['月', 2], ['火', 4], ['水', 8], ['木', 16], ['金', 32], ['土', 64], ['日', 1], ['祝', HOLIDAY]];
export const daysText = (d: number) => DAYS.find((x) => x[1] === d)?.[0] ?? WEEK.filter((x) => d & x[1]).map((x) => x[0]).join('・');
/** その日に走るか。祝日は、曜日にかかわらず「祝」の付いたものだけが走る */
export function runsOn(days: number, date: string): boolean { const [y, m, d] = date.split('-').map(Number) as [number, number, number]; const x = new Date(y, m - 1, d); return !!(days & (isHoliday(x) ? HOLIDAY : 1 << x.getDay())); }
export const clockOf = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;

/** 時刻の並びを読む。「7:10 7:40」、「710 740」のほか、駅やバス停の時刻表の「7 | 10 40」「7時 10 40」の形も読める。読めなかったものは bad に入れる */
export function readTimes(text: string): { deps: number[]; bad: string[] } {
  const deps = new Set<number>(); const bad: string[] = [];
  const add = (h: number, m: number, raw: string) => { if (h < 28 && m < 60) deps.add(h * 60 + m); else bad.push(raw); };
  for (const line of text.normalize('NFKC').split('\n')) {
    let hour: number | null = null; let first = true;
    for (const [raw, h, m, only, four, two] of line.matchAll(/(\d{1,2})\s*[:時]\s*(\d{2})(?!\d)|(\d{1,2})\s*時|(\d{3,})|(\d{1,2})/g)) {
      // 「7: 10 40」のように、時と分のあとに分だけが続くときは、同じ時の続きとみる
      if (h !== undefined) { hour = Number(h); add(hour, Number(m), raw); } else if (only !== undefined) hour = Number(only);
      else if (four !== undefined) { if (four.length > 4) bad.push(raw); else { hour = Number(four.slice(0, -2)); add(hour, Number(four.slice(-2)), raw); } }
      else if (first) { hour = Number(two); if (hour > 27) { bad.push(raw); hour = null; } } else if (hour !== null && two!.length === 2) add(hour, Number(two), raw); else bad.push(raw);
      first = false;
    }
  }
  return { deps: [...deps].sort((a, b) => a - b), bad };
}
/** 書き直すときに欄へ戻す形。1時間ごとに1行 */
export function timesText(deps: readonly number[]): string { const by = new Map<number, number[]>(); for (const d of deps) { const h = Math.floor(d / 60); by.set(h, [...(by.get(h) ?? []), d]); } return [...by.values()].map((l) => l.map(clockOf).join(' ')).join('\n'); }

const metres = (a: LatLon, b: LatLon) => Math.hypot((a.lon - b.lon) * 111_320 * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180), (a.lat - b.lat) * 110_950);
const walkMin = (m: number, kmh: number) => Math.ceil((m * 1.3) / ((kmh * 1000) / 60));
/** 停留所まで歩く上限(m)。自分で登録した路線は使う気があるものなので、広めにとる */
const REACH = 1500;
/** 走る日と時刻。前の日の夜中の便も入れる */
function starts(l: OwnLine, t0: number, t1: number): number[] {
  const out = new Set<number>(); const last = dayOf(t1);
  for (let d = addDays(dayOf(t0), -1); d <= last; d = addDays(d, 1)) { if ((l.from && d < l.from) || (l.to && d > l.to)) continue; for (const r of l.runs) if (runsOn(r.days, d)) for (const m of r.deps) out.add(atMinute(d, m)); }
  return [...out].sort((a, b) => a - b);
}
const walk = (from: RailStop, to: RailStop, m: number): RailLeg => ({ walk: true, from, to, line: '', sub: '', head: '', color: '', icon: 'walk', paid: false, agency: '', fast: false, mid: [], path: [[from.lon, from.lat], [to.lon, to.lat]], metres: Math.round(m * 1.3), rough: true });
/** 登録した路線1本で行ける便。前後の歩きも付ける */
export function ownRuns(lines: readonly OwnLine[], from: LatLon & { name: string }, to: LatLon & { name: string }, t0: number, t1: number, by: 'dep' | 'arr', kmh: number): BusRun[] {
  const all = walkMin(metres(from, to), kmh);
  return lines.flatMap((l): BusRun[] => {
    let best: { i: number; j: number; a: number; b: number } | null = null; const s = l.stops;
    for (let i = 0; i < s.length - 1; i++) { const a = metres(from, s[i]!); if (a > REACH) continue; for (let j = i + 1; j < s.length; j++) { const b = metres(to, s[j]!); if (b <= REACH && (!best || a + b < best.a + best.b)) best = { i, j, a, b }; } }
    if (!best) return []; const { i, j, a, b } = best; const wa = walkMin(a, kmh); const wb = walkMin(b, kmh); if (wa + wb + s[j]!.min - s[i]!.min + 5 >= all) return [];
    return starts(l, t0, t1).flatMap((z): BusRun[] => {
      const dep = z + (s[i]!.min - wa) * MIN; const arr = z + (s[j]!.min + wb) * MIN; if (by === 'dep' ? dep < t0 || dep > t1 : arr > t1 || arr < t0) return [];
      const st = s.slice(i, j + 1).map((x): RailStop => ({ name: x.name, lat: x.lat, lon: x.lon, t: z + x.min * MIN })); const whole = l.flat || (i === 0 && j === s.length - 1); const on = st[0]!; const off = st.at(-1)!;
      return [{ dep, arr, legs: [walk({ ...from, t: dep }, { ...on }, a), { walk: false, from: on, to: off, line: l.name, sub: '', head: s.at(-1)!.name, color: '#51657a', icon: l.kind, paid: false, agency: l.op ?? '', fast: false, mid: st.slice(1, -1), path: st.map((x) => [x.lon, x.lat]), metres: metres(on, off), yen: whole ? l.yen ?? null : null, mine: l.id }, walk({ ...off }, { ...to, t: arr }, b)] }];
    });
  });
}
/** 近くに駅がないとき、登録した路線で行ける起点(駅のことが多い)。その時間に走るものだけ */
export function ownHubs(lines: readonly OwnLine[], here: LatLon, side: 'from' | 'to', t0: number, t1: number, kmh: number): Hub[] {
  return lines.flatMap((l) => {
    const k = l.stops.reduce((b, s, i) => (metres(here, s) < metres(here, l.stops[b]!) ? i : b), 0); const m = metres(here, l.stops[k]!); const z = side === 'to' ? 0 : l.stops.length - 1; if (m > REACH || z === k) return [];
    const n = starts(l, t0, t1 + 3 * 60 * MIN).filter((x) => x >= t0 - 60 * MIN).length; const s = l.stops[z]!; return n ? [{ name: s.name, lat: s.lat, lon: s.lon, n, ride: Math.abs(s.min - l.stops[k]!.min), walk: walkMin(m, kmh) }] : [];
  }).sort((a, b) => b.n - a.n);
}
/** 逆向きの下書き。停留所の順と所要時間を入れ替え、時刻は空にする */
export function reversed(l: OwnLine): LineDraft { const end = l.stops.at(-1)!.min; const { id: _i, t: _t, ...x } = l; return { ...x, stops: [...l.stops].reverse().map((s) => ({ ...s, min: end - s.min })), runs: l.runs.map((r) => ({ days: r.days, deps: [] })) }; }
/** はじめの停留所を0分にし、所要時間の順に並べる */
export function tidyStops(l: readonly LineStop[]): LineStop[] { const z = l[0]?.min ?? 0; return l.map((s) => ({ ...s, min: s.min - z })).sort((a, b) => a.min - b.min); }
/** 保存できない理由。なければ空 */
export function lineLack(l: LineDraft): string {
  if (!l.name.trim()) return '路線の呼び方を入れてください。'; if (l.stops.length < 2) return '乗る停留所と降りる停留所を入れてください。';
  if (l.stops.slice(1).some((s) => !(s.min > 0))) return 'はじめの停留所から何分かかるかを入れてください。'; if (new Set(l.stops.map((s) => s.min)).size < l.stops.length) return '同じ分数の停留所があります。1分以上ずらしてください。';
  if (!l.runs.some((r) => r.days && r.deps.length)) return '出る時刻を入れてください。'; if (l.runs.some((r) => r.deps.length && !r.days)) return '走る曜日を選んでください。'; if (l.from && l.to && l.to < l.from) return '期間の終わりが、始まりより前になっています。'; return '';
}
export const newLine = (x: Partial<LineDraft> = {}): LineDraft => ({ name: '', kind: 'bus', stops: [], runs: [{ days: 255, deps: [] }], ...x });
export const lineOf = (d: LineDraft): OwnLine => ({ ...d, id: d.id ?? uid(), name: d.name.trim(), stops: tidyStops(d.stops), runs: d.runs.filter((r) => r.days && r.deps.length), t: Date.now() });

/** 登録の画面。どこからでも開ける。時刻表を見に別のページへ移っている間に読み込み直されても続きから書けるよう、書きかけを端末に残す */
export interface LineOpen { /** 開くたびに変わる番号 */ n: number; d: LineDraft; near: LatLon | null; /** 降りる所だけが先に分かっているとき */ end?: Omit<LineStop, 'min'>; /** 書きかけの時刻の欄 */ texts?: string[] }
const KEY = 'tabimeguri:line'; const KEEP = 12 * 60 * MIN; let count = 0;
const kept = (): LineOpen | null => { try { const x = JSON.parse(localStorage.getItem(KEY) ?? 'null') as (LineOpen & { at: number }) | null; return x && Date.now() - x.at < KEEP && Array.isArray(x.d?.stops) && Array.isArray(x.d.runs) ? { ...x, n: 0 } : null; } catch { return null; } };
export const keepLine = (x: Omit<LineOpen, 'n'> | null) => { try { if (x) localStorage.setItem(KEY, JSON.stringify({ ...x, at: Date.now() })); else localStorage.removeItem(KEY); } catch { /* 残せなくても、開いている間は書ける */ } };
let open: LineOpen | null = kept(); const subs = new Set<() => void>();
export const editLine = (d: LineDraft | null, near: LatLon | null = null, end?: Omit<LineStop, 'min'>) => { keepLine(null); open = d && { n: ++count, d, near, ...(end ? { end } : {}) }; subs.forEach((f) => f()); };
export const useLineForm = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => open);
