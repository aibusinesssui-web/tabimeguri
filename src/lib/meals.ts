import { pointOf, type Plan } from './trip';
import type { What } from './places';

export interface Gap { after: string; what: What; label: '昼食' | '夕食' | '宿' }
/** 食事どきなのに店が入っていない所と、泊まる場所が決まっていない夜を見つける */
export function gaps(plan: Plan, more: boolean): Gap[] {
  const s = plan.slots; if (!s.length) return []; const out: Gap[] = []; const begin = s[0]!.start; const g = (x: (typeof s)[number]) => x.stop.spot?.group; const eats = s.filter((x) => ['food', 'cafe', 'bar'].includes(g(x) ?? ''));
  const find = (label: Gap['label'], from: number, to: number, noon: number, stay: number) => {
    if (begin > noon || plan.end < stay || eats.some((x) => x.start < to && x.leave > from)) return;
    // その時刻にいちばん近く終わる場所のあとに勧める
    const c = s.filter((x) => pointOf(x.stop) && x.leave >= from - 30 && x.leave <= to).sort((a, b) => Math.abs(a.leave - noon) - Math.abs(b.leave - noon))[0]; if (c) out.push({ after: c.stop.id, what: 'food', label });
  };
  find('昼食', 660, 840, 730, 780); find('夕食', 1050, 1230, 1110, 1080);
  const last = [...s].reverse().find((x) => pointOf(x.stop)); if (more && last && g(last) !== 'inn') out.push({ after: last.stop.id, what: 'inn', label: '宿' });
  return out;
}
