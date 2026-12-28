import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { merge, shared } from './merge';
import { atPrivate, newOwn, ownStop, sortOwn } from './own';
import { readLink, tripLink } from './share';
import { initialState, parseState, type Own, type State } from './store';
import { newDay, type Trip } from './trip';

const own = (id: string, x: Partial<Own> = {}): Own => ({ ...newOwn({ lat: 35, lon: 135 }), id, t: 1, ...x }); const st = (o?: Own[]): State => ({ ...initialState(), own: o });
describe('自宅とピン', () => {
  it('保存して読み直しても同じ。壊れたものだけを捨てる', () => { const a = own('a', { kind: 'home', addr: '京都市', note: '裏口' }); const s = parseState(JSON.parse(JSON.stringify({ ...st([a]), own: [a, { id: 'b', kind: 'x', name: '', lat: 1, lon: 1 }, { ...a, id: 'c', lat: 'x' }] })))!; expect(s.own).toEqual([a]); });
  it('2台で足したものは両方残り、消したものは消え、新しく直したほうを採る', () => {
    const base = st([own('a'), own('b')]); const r = merge(base, st([own('a', { name: '甲', t: 5 }), own('b'), own('c')]), st([own('a', { name: '乙', t: 9 }), own('d')])); expect(r.own!.map((o) => o.id).sort()).toEqual(['a', 'c', 'd']); expect(r.own!.find((o) => o.id === 'a')!.name).toBe('乙');
  });
  it('前の版の端末から届いた記録に無くても、消えたことにしない', () => { const { own: _, ...old } = st(); const theirs = parseState(old)!; expect(theirs.own).toBeUndefined(); expect(merge(st([own('a')]), st([own('a')]), theirs).own).toHaveLength(1); expect(shared(theirs).own).toBeUndefined(); expect(merge(null, theirs, st([own('a')])).own).toHaveLength(1); });
  it('自宅を先に、ほかは新しい順に並べる', () => expect(sortOwn([own('1', { t: 1 }), own('2', { t: 3 }), own('3', { kind: 'work' }), own('4', { kind: 'home' })]).map((o) => o.id)).toEqual(['4', '3', '2', '1']));
  it('旅程を人に送るとき、自宅の位置は入れない', async () => {
    const home = own('h', { kind: 'home', lat: 35.1, lon: 135.1 }); const pin = own('p', { name: '桜', lat: 35.2, lon: 135.2 }); const trip: Trip = { id: 't', title: '旅', date: '2027-04-01', days: [{ ...newDay(), stops: [ownStop(home), ownStop(pin)] }] };
    const got = (await readLink(await tripLink(trip, false, (s) => atPrivate(s, [home, pin]), 'https://x.jp/')))!.days[0]!.stops; expect(got[0]).toMatchObject({ name: '自宅' }); expect(got[0]!.lat).toBeUndefined(); expect(got[1]!.lat).toBe(35.2);
  });
});
it('文字を打つ欄にはすべて、連絡先の候補を出さない指定がある', () => {
  for (const f of readdirSync('src/ui').filter((x) => x.endsWith('.tsx'))) {
    const t = readFileSync(`src/ui/${f}`, 'utf8');
    for (const m of t.matchAll(/<(?:input|textarea)\b/g)) { let d = 0; let j = m.index; for (; !(t[j] === '>' && d === 0); j++) { if (t[j] === '{') d++; else if (t[j] === '}') d--; } const tag = t.slice(m.index, j); if (/type="(date|datetime-local|time|checkbox|file|number)"/.test(tag)) continue; expect(tag, f).toContain('{...PLAIN}'); expect(tag, f).not.toMatch(/(placeholder|aria-label|id)="[^"]*(名前|氏名|住所|電話|メール|name|address|mail)/); }
  }
});
