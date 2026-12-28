import { describe, expect, it } from 'vitest';
import { key, merge, shared, undoTrip } from './merge';
import { initialState, type Mark, type SpotCopy, type State } from './store';
import type { Trip } from './trip';

const spot = (id: string): SpotCopy => ({ id, name: id, lat: 35, lon: 135, genre: 'temple', group: 'temple', area: '', pop: 0, stay: 60 });
const st = (x: Partial<State> = {}): State => ({ ...initialState(), ...x }); const m = (id: string, x: Partial<Mark>): Record<string, Mark> => ({ [id]: { spot: spot(id), ...x } });
const trip = (title: string, a = 540, b = 540): Trip => ({ id: 't', title, date: '2027-01-02', days: [{ id: 'a', start: a, stops: [] }, { id: 'b', start: b, stops: [] }] });

describe('2つの端末の記録を合わせる', () => {
  it('初めてつなぐとき、どちらの記録も消えない', () => {
    const r = merge(null, st({ marks: m('a', { want: 1 }) }), st({ marks: { ...m('b', { been: ['2026-01-01'] }), ...m('a', { note: '朝がよい' }) } })); expect(r.marks.a).toMatchObject({ want: 1, note: '朝がよい' }); expect(r.marks.b!.been).toEqual(['2026-01-01']);
  });
  it('消したことも伝わる。もう片方が別の項目を足していたら、そちらは残る', () => {
    const base = st({ marks: { ...m('a', { want: 1 }), ...m('b', { want: 1 }) } }); const r = merge(base, st({ marks: m('b', { want: 1 }) }), st({ marks: { ...m('a', { want: 1 }), ...m('b', { want: 1, note: 'x' }) } })); expect(r.marks.a).toBeUndefined(); expect(r.marks.b).toMatchObject({ want: 1, note: 'x' });
  });
  it('行った日とひとことを足し合わせ、消した日は戻らない', () => {
    const base = st({ marks: m('a', { been: ['2026-01-01', '2026-02-01'] }) }); const r = merge(base, st({ marks: m('a', { been: ['2026-02-01', '2026-03-01'], log: { '2026-03-01': '雪' } }) }), st({ marks: m('a', { been: ['2026-01-01', '2026-02-01', '2026-04-01'] }) }));
    expect(r.marks.a!.been).toEqual(['2026-02-01', '2026-03-01', '2026-04-01']); expect(r.marks.a!.log).toEqual({ '2026-03-01': '雪' });
  });
  it('両方で書き換えたメモは、どちらも残す', () => { expect(merge(st({ marks: m('a', { note: '元' }) }), st({ marks: m('a', { note: '甲' }) }), st({ marks: m('a', { note: '乙' }) })).marks.a!.note).toBe('甲\n乙'); });
  it('旅程: 別々の日の変更は1つにまとめ、同じ日の変更は両方残す', () => {
    const base = st({ trips: [trip('旅')] }); const one = merge(base, st({ trips: [trip('旅', 600)] }), st({ trips: [trip('春の旅', 540, 660)] })).trips; expect(one).toHaveLength(1); expect(one[0]).toMatchObject({ title: '春の旅', days: [{ start: 600 }, { start: 660 }] });
    const two = merge(base, st({ trips: [trip('旅', 600)] }), st({ trips: [trip('旅', 700)] })).trips; expect(two.map((t) => t.days[0]!.start)).toEqual([600, 700]); expect(new Set(two.map((t) => t.id)).size).toBe(2);
  });
  it('旅程: 消したら消える。もう片方で直していたら残す', () => { const base = st({ trips: [trip('旅')] }); expect(merge(base, st(), base).trips).toEqual([]); expect(merge(base, st(), st({ trips: [trip('旅', 600)] })).trips).toHaveLength(1); });
  it('学習の記録を消したことが伝わり、もう片方の新しい記録は残る', () => { const s = (t: number) => ({ t, k: 'view' as const, id: 'a', g: 'temple' }); expect(merge(st({ signals: [s(1), s(2)] }), st(), st({ signals: [s(1), s(2), s(3)] })).signals.map((x) => x.t)).toEqual([3]); });
  it('並び順だけが違う記録は、同じ中身とみなす', () => { const a = st({ trips: [trip('甲'), { ...trip('乙'), id: 'u' }] }); const b = st({ trips: [...a.trips].reverse() }); expect(key(shared(merge(null, a, b)))).toBe(key(shared(merge(null, b, a)))); });
  it('地図の種類と明るさは端末ごと、歩く速さはそろえる', () => {
    const a = st(); const b = st(); a.settings = { ...a.settings, base: 'photo', theme: 'dark' }; b.settings = { ...b.settings, pace: 'slow' }; const r = merge(st(), a, shared(b)); expect(r.settings).toMatchObject({ base: 'photo', theme: 'dark', pace: 'slow' }); expect(key(shared(r))).toBe(key(shared(merge(st(), b, shared(a)))));
  });
});

describe('旅程の「元に戻す」', () => {
  const stop = (id: string, stay = 60) => ({ id, name: id, stay, leg: { mode: 'auto' as const } }); const make = (a: string[], b: string[]): Trip => ({ ...trip('旅'), days: [{ id: 'a', start: 540, stops: a.map((x) => stop(x)) }, { id: 'b', start: 540, stops: b.map((x) => stop(x)) }] }); const at = (t: Trip) => t.days.map((d) => d.stops.map((s) => s.id).join('')).join('|');
  it('届いた変更がなければ、前の形にそのまま戻る', () => { const b = make(['1', '2', '3'], []); expect(undoTrip(make(['3', '1'], []), b, make(['3', '1'], []))).toBe(b); expect(undoTrip(undefined, b, undefined)).toBe(b); });
  it('外した場所は戻り、その間に届いた別の日と同じ日の予定は残る', () => { const b = make(['1', '2'], []); const a = make(['1'], []); expect(at(undoTrip(a, b, make(['1'], ['9'])))).toBe('12|9'); expect(at(undoTrip(a, b, make(['1', '8'], [])))).toBe('128|'); });
  it('別の日へ移した場所は二重にならず、順番の変更も戻る', () => { expect(at(undoTrip(make(['1'], ['2']), make(['1', '2'], []), make(['1'], ['2', '9'])))).toBe('12|9'); const now = make(['2', '1'], []); now.days[0]!.stops[0]!.stay = 90; const r = undoTrip(make(['2', '1'], []), make(['1', '2'], []), now); expect(at(r)).toBe('12|'); expect(r.days[0]!.stops[1]!.stay).toBe(90); });
  it('消した日と旅程が戻り、名前の変更は残る', () => { const b = make(['1'], ['2']); const a = { ...b, days: [b.days[1]!] }; const r = undoTrip(a, b, { ...a, title: '春の旅' }); expect(at(r)).toBe('1|2'); expect(r.title).toBe('春の旅'); const back = make(['5'], []); expect(undoTrip(undefined, b, back)).toBe(back); });
});
