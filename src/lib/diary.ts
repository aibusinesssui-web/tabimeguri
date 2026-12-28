import { isShopKind } from './shops';
import type { Mark } from './store';

export interface Entry { m: Mark; date: string; text: string }
export interface Diary { months: { label: string; list: Entry[] }[]; places: number; prefs: [string, number][]; year: number }
export const prefOf = (area: string) => area.match(/^(?:北海道|東京都|京都府|大阪府|.{2,3}?県)/)?.[0] ?? '';
/** 行った場所を新しい順に月ごとにまとめ、都道府県ごとに数える */
export function diary(marks: Record<string, Mark>, now: string): Diary {
  const all = Object.values(marks).filter((m) => m.been?.length); const es = all.flatMap((m) => m.been!.map((date) => ({ m, date, text: m.log?.[date] ?? '' }))).sort((a, b) => (a.date < b.date ? 1 : -1));
  const months: Diary['months'] = []; for (const e of es) { const label = `${e.date.slice(0, 4)}年${Number(e.date.slice(5, 7))}月`; if (months.at(-1)?.label !== label) months.push({ label, list: [] }); months.at(-1)!.list.push(e); }
  const spots = all.filter((m) => !isShopKind(m.spot.group)); const n = new Map<string, number>(); for (const m of spots) { const p = prefOf(m.spot.area); if (p) n.set(p, (n.get(p) ?? 0) + 1); }
  return { months, places: all.length, prefs: [...n].sort((a, b) => b[1] - a[1]), year: all.filter((m) => m.been!.some((d) => d.slice(0, 4) === now.slice(0, 4))).length };
}
