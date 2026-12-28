import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { boundsAround, distanceKm, formatDistance, inBounds, tileXY } from './geo';
import { normalize } from './text';
import { buildDataset, safeUrl } from './data';
import { EMPTY_FILTER, filterSpots, searchStations, sortSpots, type FilterContext } from './filter';
import { pickArticle, shorten } from './wiki';
import { actions, getState, initialState, parseState, parseText, reconcile, today, type State } from './store';
import type { Spot } from './types';

const json = (f: string) => JSON.parse(readFileSync(`public/data/${f}`, 'utf8'));
const ds = buildDataset(json('spots.json'), json('curated.json'));
const ctx: FilterContext = { origin: null, been: () => false, hidden: () => false };
const kiyomizu = ds.spots.find((s) => s.id === 'c:清水寺')!;

describe('距離', () => {
  it('東京駅と新大阪駅は直線で約400km', () => {
    const d = distanceKm({ lat: 35.6812, lon: 139.7671 }, { lat: 34.7335, lon: 135.5003 });
    expect(d).toBeGreaterThan(395); expect(d).toBeLessThan(408);
  });
  it('表示を丸める', () => {
    expect(formatDistance(0.004)).toBe('10m'); expect(formatDistance(0.234)).toBe('230m');
    expect(formatDistance(2.34)).toBe('2.3km'); expect(formatDistance(1234)).toBe('1,234km');
  });
  it('半径の円は外接する四角に収まる', () => {
    const c = { lat: 35, lon: 135 }; const b = boundsAround(c, 10);
    expect(distanceKm(c, { lat: b.north, lon: 135 })).toBeCloseTo(10, 1);
    expect(distanceKm(c, { lat: 35, lon: b.east })).toBeCloseTo(10, 1);
  });
  it('タイル座標', () => {
    const t = tileXY({ lat: 34.9949, lon: 135.785 }, 15);
    expect(Math.floor(t.x)).toBe(28743); expect(Math.floor(t.y)).toBe(12979);
  });
});

describe('データ', () => {
  it('10万件以上あり、IDは重複せず、すべて日本の範囲にある', () => {
    expect(ds.spots.length).toBeGreaterThan(100_000);
    expect(new Set(ds.spots.map((s) => s.id)).size).toBe(ds.spots.length);
    const jp = { south: 24, north: 45.6, west: 122.9, east: 146 };
    expect(ds.spots.filter((s) => !inBounds(s, jp))).toEqual([]);
  });
  it('分類が正しくつながっている', () => expect(ds.spots.every((s) => ds.genreOf.get(s.genre)?.group === s.group && !!s.area)).toBe(true));
  it('危険なURLを通さない', () => {
    expect(safeUrl('javascript:alert(1)')).toBeUndefined(); expect(safeUrl('x')).toBeUndefined(); expect(safeUrl('https://a.jp/')).toBe('https://a.jp/');
  });
});

describe('検索と絞り込み', () => {
  it('表記ゆれを吸収する', () => {
    expect(normalize('ニジョウジョウ')).toBe(normalize('にじょうじょう'));
    expect(normalize('五ヶ瀬')).toBe(normalize('五ケ瀬')); expect(normalize('嚴島 神社')).toBe('厳島神社');
  });
  it('名前検索では有名な場所が先に来る', () => {
    const r = sortSpots(filterSpots(ds.spots, { ...EMPTY_FILTER, text: '清水寺' }, ctx), 'renown', null, '清水寺');
    expect(r[0]!.id).toBe('c:清水寺'); expect(r.length).toBeGreaterThan(20);
  });
  it('名前と地名を組み合わせられる', () => {
    const r = filterSpots(ds.spots, { ...EMPTY_FILTER, text: '清水寺 福岡県' }, ctx);
    expect(r.length).toBeGreaterThan(0); expect(r.every((s) => s.area.startsWith('福岡県'))).toBe(true);
  });
  it('距離とジャンルを組み合わせられる', () => {
    const r = filterSpots(ds.spots, { ...EMPTY_FILTER, genres: ['kofun'], radiusKm: 10 }, { ...ctx, origin: { lat: 34.48, lon: 135.82 } });
    expect(r.length).toBeGreaterThan(20);
    expect(r.every((s) => s.genre === 'kofun' && distanceKm(s, { lat: 34.48, lon: 135.82 }) <= 10)).toBe(true);
  });
  it('穴場だけ・行った場所を隠す・興味なし', () => {
    const near = { ...EMPTY_FILTER, radiusKm: 1 }; const c = { ...ctx, origin: kiyomizu };
    expect(filterSpots(ds.spots, near, c)).toContain(kiyomizu);
    expect(filterSpots(ds.spots, { ...near, renown: 'hidden' }, c)).not.toContain(kiyomizu);
    expect(filterSpots(ds.spots, { ...near, hideBeen: true }, { ...c, been: (id) => id === kiyomizu.id })).not.toContain(kiyomizu);
    expect(filterSpots(ds.spots, near, { ...c, hidden: (id) => id === kiyomizu.id })).not.toContain(kiyomizu);
  });
  it('近い順', () => {
    const r = sortSpots(filterSpots(ds.spots, { ...EMPTY_FILTER, radiusKm: 3 }, { ...ctx, origin: kiyomizu }), 'near', kiyomizu);
    const d = r.map((s) => distanceKm(kiyomizu, s)); expect(d).toEqual([...d].sort((a, b) => a - b));
  });
  it('駅を探せる', () => {
    const st = [{ name: '京都', lat: 34.98, lon: 135.75, pref: '京都府', ferry: false }, { name: '京都河原町', lat: 35, lon: 135.76, pref: '京都府', ferry: false }];
    expect(searchStations(st, '京都駅', null).map((s) => s.name)).toEqual(['京都', '京都河原町']);
  });
});

describe('Wikipediaの記事選び', () => {
  const at = (title: string, lat = kiyomizu.lat, lon = kiyomizu.lon) => ({ title, coordinates: [{ lat, lon }] });
  it('同名の記事を選ぶ', () => expect(pickArticle([at('地主神社 (京都市)'), at('清水寺 (京都市)')], kiyomizu)?.title).toBe('清水寺 (京都市)'));
  it('近くの別の場所は選ばない', () => expect(pickArticle([at('地主神社 (京都市)'), at('産寧坂')], kiyomizu)).toBeNull());
  it('遠い部分一致は選ばない', () => expect(pickArticle([at('清水', 35.004, 135.785)], { ...kiyomizu, alias: [] })).toBeNull());
  it('要約は文末で切る', () => expect(shorten('あ'.repeat(100) + '。' + 'い'.repeat(200), 150)).toBe('あ'.repeat(100) + '。'));
});

describe('記録', () => {
  const s = ds.spots[5000]!;
  const st = (id: string, over: Partial<Spot> = {}): State => ({ ...initialState(), marks: { [id]: { spot: { ...s, id, ...over }, want: 1 } } });
  it('保存して読み直せる。壊れた項目だけ捨てる', () => {
    const a = st(s.id); const raw = JSON.parse(JSON.stringify(a));
    raw.marks.bad = { spot: { name: 1 } }; raw.signals = [{ t: 1, k: 'view', id: 'a', g: 'temple' }, { t: 'x' }];
    const b = parseState(raw)!;
    expect(Object.keys(b.marks)).toEqual([s.id]); expect(b.signals).toHaveLength(1);
    expect(parseState({ v: 2 })).toBeNull(); expect(parseState(null)).toBeNull();
  });
  it('データ更新でIDが変わっても記録が引き継がれる', () => {
    const r = reconcile(st('o:old', { lat: s.lat + 0.001 }), ds.spots);
    expect(r.marks[s.id]?.want).toBe(1); expect(r.marks['o:old']).toBeUndefined();
  });
  it('名前を直した場所にも、前の名前の記録が引き継がれる', () => {
    const r = reconcile(st('o:old', { name: '前の名前', lat: s.lat + 0.004 }), ds.spots.map((x) => (x.id === s.id ? { ...x, was: '前の名前' } : x)));
    expect(r.marks[s.id]?.want).toBe(1); expect(r.marks['o:old']).toBeUndefined();
  });
  it('データから消えた場所の記録も残る', () => {
    const r = reconcile(st('o:gone', { name: '存在しない場所XYZ' }), ds.spots); expect(r.marks['o:gone']?.want).toBe(1);
  });
  it('日付は端末の現地日付', () => expect(today(new Date(2026, 0, 5, 0, 30))).toBe('2026-01-05'));
});

describe('点検で見つけた問題の再発防止', () => {
  const none = { origin: null, been: () => false, hidden: () => false };
  it('細かいジャンルを選んでも、別の大分類は消えない', () => {
    const temple = ds.genres.filter((g) => g.group === 'temple');
    const r = filterSpots(ds.spots, { ...EMPTY_FILTER, groups: ['temple', 'shrine'], genres: [temple[1]!.id] }, none);
    expect(r.some((s) => s.group === 'shrine')).toBe(true);
    expect(r.filter((s) => s.group === 'temple').every((s) => s.genre === temple[1]!.id)).toBe(true);
  });
  it('地名を足しても名前が一致する場所が先頭に来る', () => {
    const r = filterSpots(ds.spots, { ...EMPTY_FILTER, text: '清水寺 京都' }, none);
    expect(sortSpots(r, 'renown', null, '清水寺 京都')[0]!.name).toBe('清水寺');
  });
  it('先頭だけ取り出しても、全部並べ替えた結果と同じ', () => {
    const o = { lat: 35, lon: 135.77 };
    for (const k of ['near', 'renown'] as const)
      expect(sortSpots(ds.spots, k, o, '', 40).map((s) => s.id)).toEqual(sortSpots(ds.spots, k, o).slice(0, 40).map((s) => s.id));
  });
  it('途中で切れた記録は読めないものとして扱う', () => expect(parseText('{"v":1,"marks":{"a":')).toBeNull());
  it('最後の訪問日を消すと「行った」ではなくなり、メモは残る', () => {
    const s = ds.spots[0]!;
    actions.setNote(s, '朝がよい'); actions.addVisit(s, '2026-01-05'); actions.removeVisit(s, '2026-01-05');
    expect(getState().marks[s.id]?.been).toBeUndefined();
    expect(getState().marks[s.id]?.note).toBe('朝がよい');
    actions.setNote(s, '');
  });
});
