import { useSyncExternalStore } from 'react';
import { prefOf } from './diary';
import { isShopKind, type ShopKind } from './shops';
import { actions, getState, type Mark, type SpotCopy } from './store';
import type { GroupId } from './types';

/** ふちの形。[波の数, 深さ]で、0は丸。負の数は角の数 */
const EDGE: Record<GroupId, readonly [number, number]> = { temple: [0, 0], shrine: [-8, 0], castle: [-6, 0], historic: [0, 0], museum: [-4, 0], scenic: [28, 0.022], garden: [8, 0.05], onsen: [14, 0.034] };
const pt = (r: number, t: number) => `${(60 + r * Math.cos(t)).toFixed(1)} ${(60 + r * Math.sin(t)).toFixed(1)}`;
/** スタンプのふちを描く線。r は中心からの大きさ */
export function edge(g: GroupId | ShopKind, r: number): string {
  const [n, d] = isShopKind(g) ? [-4, 0] : EDGE[g as GroupId];
  if (n === 0) return `M${60 - r} 60a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0z`;
  if (n === -4) { const a = r * 0.96; const c = 13; const s = a * 2 - c * 2; return `M${60 - a + c} ${60 - a}h${s}a${c} ${c} 0 0 1 ${c} ${c}v${s}a${c} ${c} 0 0 1 ${-c} ${c}h${-s}a${c} ${c} 0 0 1 ${-c} ${-c}v${-s}a${c} ${c} 0 0 1 ${c} ${-c}z`; }
  if (n < 0) return `M${Array.from({ length: -n }, (_, i) => pt(r * 1.03, ((i + 0.5) / -n) * Math.PI * 2)).join('L')}z`;
  return `M${Array.from({ length: n * 10 }, (_, i) => { const t = (i / (n * 10)) * Math.PI * 2; return pt(r * (1 + d * Math.cos(n * t)), t - Math.PI / 2); }).join('L')}z`;
}
/** 名前を1行か2行に分ける。長い名前は途中までにする */
export function lines(name: string): string[] {
  const c = [...name.replace(/[（(].*?[）)]/g, '').trim() || name]; if (c.length <= 7) return [c.join('')];
  const s = c.length > 16 ? [...c.slice(0, 15), '…'] : c; const mid = s.length / 2; let cut = Math.ceil(mid);
  // 半分に近い「・」「の」や空白があれば、そこで折る。「の」より「・」と空白を優先する
  let best = 2.6; for (let i = 2; i < s.length - 1; i++) { const c0 = s[i - 1]!; const far = Math.abs(i - mid) + (c0 === 'の' ? 1 : 0); if (/[・の\s]/.test(c0) && far < best && Math.max(i, s.length - i) <= 9) { best = far; cut = i; } }
  // 「博物館」や「神社」などの言葉は、途中で割らない
  const tail = /(?:歴史|郷土|民俗)?(?:博物館|美術館|資料館|記念館|大明神|八幡宮|天満宮|神社|大社|神宮|公園|庭園|温泉|展望台|集落)$/.exec(s.join('')); if (tail && best === 2.6) { const i = [...tail.input.slice(0, tail.index)].length; if (i >= 2 && Math.max(i, s.length - i) <= 9) cut = i; }
  return [s.slice(0, cut).join('').replace(/[・\s]$/, ''), s.slice(cut).join('')];
}
const hash = (s: string) => { let h = 7; for (const c of s) h = (h * 31 + c.codePointAt(0)!) | 0; return Math.abs(h); };
/** 手で押したような、わずかな傾き(度)。同じ記録ならいつも同じ */
export const tilt = (key: string) => (hash(key) % 15) - 7;

/** 都道府県ごとの、行った見どころの数 */
export function prefCount(marks: Record<string, Mark>): Map<string, number> {
  const n = new Map<string, number>(); for (const m of Object.values(marks)) { const p = m.been?.length && !isShopKind(m.spot.group) ? prefOf(m.spot.area) : ''; if (p) n.set(p, (n.get(p) ?? 0) + 1); } return n;
}
export interface Pressed { spots: SpotCopy[]; date: string; pref: string; /** その都道府県で何か所めか */ nth: number; /** はじめて訪れた都道府県 */ fresh: string[]; prefs: Map<string, number> }
/** 押す前と後を比べて、何が増えたかをまとめる */
export function gain(before: Record<string, Mark>, after: Record<string, Mark>, spots: SpotCopy[], date: string): Pressed {
  const a = prefCount(before); const b = prefCount(after); const pref = spots.map((s) => (isShopKind(s.group) ? '' : prefOf(s.area))).find(Boolean) ?? '';
  return { spots, date, pref, nth: b.get(pref) ?? 0, fresh: [...b.keys()].filter((p) => !a.has(p)), prefs: b };
}

let now: Pressed | null = null; const subs = new Set<() => void>();
const show = (p: Pressed | null) => { now = p; for (const f of subs) f(); };
export const usePressed = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => now);
export const closePressed = () => show(null);
/** 「行った」に記録して、スタンプを押す */
export function press(spots: readonly SpotCopy[], date: string) {
  const before = getState().marks; actions.addVisits(spots, date); const after = getState().marks;
  const done = spots.filter((s) => after[s.id]?.been?.includes(date)); if (done.length) show(gain(before, after, done, date));
}
