import { describe, expect, it } from 'vitest';
import { JAPAN } from './japan';
import { edge, gain, lines, prefCount, tilt } from './stamp';
import type { Mark, SpotCopy } from './store';

const s = (id: string, area: string, group: SpotCopy['group'] = 'temple'): SpotCopy => ({ id, name: id, lat: 35, lon: 135, genre: 'x', group, area, pop: 1, stay: 30 });
const m = (x: SpotCopy): Record<string, Mark> => ({ [x.id]: { spot: x, been: ['2026-12-28'] } });
describe('記念スタンプ', () => {
  it('短い名前は1行、長い名前は切れのよい所で2行にする', () => {
    expect(lines('金閣寺')).toEqual(['金閣寺']); expect(lines('鹿苑寺(金閣寺)')).toEqual(['鹿苑寺']); expect(lines('京都国立近代美術館')).toEqual(['京都国立近代', '美術館']); expect(lines('国立民族学博物館')).toEqual(['国立民族学', '博物館']);
    expect(lines('清水寺・八坂の塔と坂')).toEqual(['清水寺', '八坂の塔と坂']);
    const l = lines('特別史跡及び特別名勝鹿苑寺庭園ならびに旧境内'); expect(l).toHaveLength(2); expect(l.every((x) => [...x].length <= 9)).toBe(true); expect(lines('(仮)')).toEqual(['(仮)']);
  });
  it('傾きは同じ記録ならいつも同じで、7度まで', () => { for (const k of ['a', '金閣寺2026', 'z9']) { expect(tilt(k)).toBe(tilt(k)); expect(Math.abs(tilt(k))).toBeLessThanOrEqual(7); } });
  it('ふちはどの種類でも閉じた線になる', () => { for (const g of ['temple', 'shrine', 'castle', 'historic', 'museum', 'scenic', 'garden', 'onsen', 'food'] as const) { const p = edge(g, 56); expect(p).toMatch(/^M.*z$/); expect(p).not.toContain('NaN'); } });
  it('はじめての都道府県だけを知らせ、店は数えない', () => {
    const a = s('金閣寺', '京都府京都市'); const b = s('東大寺', '奈良県奈良市'); const c = s('銀閣寺', '京都府京都市'); const shop = s('店', '', 'food');
    expect(gain(m(a), { ...m(a), ...m(b) }, [b], 'd')).toMatchObject({ pref: '奈良県', nth: 1, fresh: ['奈良県'] });
    expect(gain(m(a), { ...m(a), ...m(c) }, [c], 'd')).toMatchObject({ pref: '京都府', nth: 2, fresh: [] });
    expect(gain(m(a), { ...m(a), ...m(shop) }, [shop], 'd')).toMatchObject({ pref: '', nth: 0, fresh: [] }); expect(prefCount(m(shop)).size).toBe(0);
  });
  it('地図には47都道府県がそろっている', () => { expect(new Set(JAPAN.map((p) => p[0])).size).toBe(47); for (const n of ['北海道', '東京都', '京都府', '大阪府', '神奈川県', '沖縄県']) expect(JAPAN.some((p) => p[0] === n)).toBe(true); });
});
