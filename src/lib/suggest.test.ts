import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildDataset } from './data';
import { distanceKm } from './geo';
import { copy, type Mark, type Signal } from './store';
import { bestOrder, learnTaste, propose, replacePick, toDay, type Ask, type Known } from './suggest';
import { schedule, type Day, type Stop } from './trip';

const j = (f: string) => JSON.parse(readFileSync(`public/data/${f}`, 'utf8'));
const ds = buildDataset(j('spots.json'), j('curated.json')); const NOW = Date.now();
const sig = (k: Signal['k'], g: string, n: number, t = NOW): Signal[] => Array.from({ length: n }, (_, i) => ({ t, k, id: `${g}${i}`, g }));
const known = (o: Partial<Known> = {}): Known => ({ spots: ds.spots, genreOf: ds.genreOf, marks: {}, taste: learnTaste([], ds.genreOf), kmh: 4.2, ...o });
const ask = (o: Partial<Ask> = {}): Ask => ({ origin: { lat: 34.9858, lon: 135.7588 }, originName: '京都駅', start: 540, minutes: 480, mode: 'transit', groups: [], depth: 'mix', back: true, lunch: true, ...o });

describe('好みの学習', () => {
  it('保存は好み、興味なしは逆に働き、古い記録は弱くなる', () => {
    const t = learnTaste([...sig('want', 'kofun', 3), ...sig('hide', 'art', 2)], ds.genreOf, NOW);
    expect(t.score('kofun', 'historic')).toBeGreaterThan(0.4); expect(t.score('art', 'museum')).toBeLessThan(-0.4); expect(t.score('onsen', 'onsen')).toBe(0);
    expect(learnTaste(sig('want', 'kofun', 3, NOW - 400 * 86_400_000), ds.genreOf, NOW).genre.kofun!).toBeLessThan(t.genre.kofun! / 3);
  });
  it('同じ場所を何度見ても3回までしか数えない', () => {
    const v = (n: number) => learnTaste(Array.from({ length: n }, () => ({ t: NOW, k: 'view' as const, id: 'a', g: 'temple' })), ds.genreOf, NOW).genre.temple; expect(v(50)).toBe(v(3));
  });
});

describe('提案', () => {
  const places: [string, number, number, Ask['mode'], number][] = [['京都', 34.9858, 135.7588, 'transit', 480], ['京都 徒歩', 34.9958, 135.7687, 'walk', 180], ['高千穂', 32.7117, 131.3078, 'car', 360], ['東京', 35.6812, 139.7671, 'transit', 240], ['那覇', 26.2124, 127.6809, 'car', 600]];
  it.each(places)('%s: 使える時間に収まり、重複がなく、性格の違う案が出る', (_, lat, lon, mode, minutes) => {
    const r = propose(ask({ origin: { lat, lon }, mode, minutes }), known()); expect(r.length).toBeGreaterThanOrEqual(2);
    for (const p of r) {
      const d = toDay(p, 4.2); const plan = schedule(d, 4.2); expect(plan.end).toBeLessThanOrEqual(540 + minutes); expect(plan.troubles).toBe(0);
      expect(new Set(p.picks.map((s) => s.id)).size).toBe(p.picks.length); expect(p.picks.every((s) => p.reasons[s.id])).toBe(true);
      expect(d.stops[0]!.name).toBe('京都駅'); expect(d.stops.at(-1)!.name).toBe('京都駅');
    }
    expect(new Set(r.map((p) => p.picks.map((s) => s.id).sort().join())).size).toBe(r.length);
  });
  it('行った場所と興味なしは出さず、行きたい場所は入れる', () => {
    const first = propose(ask(), known())[0]!; const [a, b] = first.picks; const want = ds.spots.find((s) => s.id === 'c:三十三間堂')!;
    const marks: Record<string, Mark> = { [a!.id]: { spot: copy(a!), been: ['2026-01-01'] }, [b!.id]: { spot: copy(b!), hide: 1 } };
    const ids = propose(ask(), known({ marks })).flatMap((p) => p.picks.map((s) => s.id)); expect(ids).not.toContain(a!.id); expect(ids).not.toContain(b!.id);
    const w = propose(ask(), known({ marks: { [want.id]: { spot: copy(want), want: 1 } } }))[0]!; expect(w.picks.map((s) => s.id)).toContain(want.id); expect(w.reasons[want.id]).toContain('行きたい');
  });
  it('ジャンルの指定を守り、好みのジャンルが増える', () => {
    for (const p of propose(ask({ groups: ['garden'] }), known())) expect(p.picks.every((s) => s.group === 'garden')).toBe(true);
    const count = (k: Known) => propose(ask({ depth: 'deep' }), k).flatMap((p) => p.picks).filter((s) => s.genre === 'kofun').length;
    expect(count(known({ taste: learnTaste(sig('want', 'kofun', 6), ds.genreOf, NOW) }))).toBeGreaterThan(count(known()));
  });
  it('穴場では厳選スポットを勧めず、近くの案は遠くへ行かない', () => {
    const r = propose(ask(), known()); expect(r.find((p) => p.style === 'deep')!.picks.every((s) => s.pop === 0 && s.fame < 3)).toBe(true);
    expect(r.find((p) => p.style === 'near')!.picks.every((s) => distanceKm(ask().origin, s) < 6)).toBe(true);
  });
  it('ほかの案は前と違う場所が中心になり、1か所の入れ替えはほかを残す', () => {
    const a = propose(ask(), known()); const ids = new Set(a.flatMap((p) => p.picks.map((s) => s.id))); const b = propose(ask(), known(), ids)[0]!;
    expect(b.picks.filter((s) => ids.has(s.id)).length).toBeLessThan(b.picks.length / 2);
    const p = a[1]!; const out = p.picks[1]!; const n = replacePick(p, out.id, known(), new Set()); const now = n.picks.map((s) => s.id);
    expect(now).not.toContain(out.id); for (const s of p.picks) if (s !== out) expect(now).toContain(s.id); expect(now.length).toBeLessThanOrEqual(p.picks.length);
  });
  it('回れる場所がなければ空を返す', () => { expect(propose(ask({ origin: { lat: 30, lon: 150 } }), known())).toEqual([]); });
});

describe('早く回れる順', () => {
  const spot = ds.spots[0]!; const st = (id: string, lon: number, o: Partial<Stop> = {}): Stop => ({ id, name: id, lat: 35, lon, stay: 30, spot: copy(spot), leg: { mode: 'auto' }, ...o });
  const day = (...stops: Stop[]): Day => ({ id: 'd', start: 540, stops }); const home = { spot: undefined, stay: 0 }; const order = (d: Day) => bestOrder(d, 4.2)?.stops.map((s) => s.id).join('');
  it('行ったり来たりをなくし、最初と最後の宿は動かさない', () => {
    const d = day(st('S', 135, home), st('c', 135.3), st('a', 135.1), st('b', 135.2), st('E', 135.4, home)); expect(order(d)).toBe('SabcE'); expect(bestOrder(d, 4.2)!.saved).toBeGreaterThan(0);
    expect(order(day(st('S', 135, home), st('a', 135.1), st('b', 135.2), st('c', 135.3)))).toBeUndefined();
  });
  it('決めた開始時刻に遅れる並びにしない', () => {
    const d = day(st('S', 135, home), st('a', 135.1), st('b', 135.2), st('c', 135.3, { at: 620 })); const r = bestOrder(d, 4.2)!; expect(r.stops[1]!.id).toBe('c'); expect(r.late).toBe(true);
  });
  it('位置のない予定は直前の場所と一緒に動く', () => {
    const d = day(st('S', 135, home), st('c', 135.3), st('x', 0, { lat: undefined, lon: undefined, spot: undefined }), st('a', 135.1), st('b', 135.2)); expect(order(d)).toBe('Sabcx');
  });
  it('9か所でも終わる', () => { const d = day(st('S', 135, home), ...[8, 1, 6, 3, 5, 2, 7, 4, 9].map((n) => st(String(n), 135 + n / 10))); expect(order(d)).toBe('S123456789'); });
});
