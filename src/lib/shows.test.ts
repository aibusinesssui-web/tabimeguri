import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error 配信元で動くので、型のない JavaScript のまま置く
import { allowed, onRequestGet } from '../../functions/api/site.js';
import { buildDataset } from './data';
import { diary } from './diary';
import { joinFound, mentions, nextPages, readEvents } from './events';
import { again, isOn, period, readPasted, readSite, showsOf, wentTo } from './shows';
import { copy, parseState, reconcile, initialState, type Mark, type Show } from './store';
import { learnTaste, propose } from './suggest';

const NOW = '2026-12-28'; const P = 'https://museum.example.jp/exhibition/'; const read = (h: string, now = NOW) => readEvents(`<html><head><title>展覧会 2026年12月1日(火)~2027年1月31日(日)</title></head><body>${h}</body>`, P, now).map((e) => [e.title, e.from, e.to]);
const spot = { id: 'a', name: '山川美術館', lat: 35, lon: 135, genre: 'art', group: 'museum' as const, area: '石川県金沢市', pop: 0, stay: 60 };
afterEach(() => vi.unstubAllGlobals());

describe('会期の読み取り', () => {
  it('名前が会期の上にある並びを、隣と取り違えずに読む', () => {
    expect(read('<h3>特別展「雪の国宝」</h3><p>会期:2026年12月5日(土)〜2027年1月17日(日)</p><h3>企画展 春の器</h3><p>2027.1.30[土]-3.14[日]</p>')).toEqual([['特別展「雪の国宝」', '2026-12-05', '2027-01-17'], ['企画展 春の器', '2027-01-30', '2027-03-14']]);
  });
  it('名前が会期の下にある並びでも、同じように読む', () => {
    expect(read('<div>2026年12月5日(土)~2027年1月17日(日)</div><h3>特別展「雪の国宝」</h3><div>2027年1月30日(土)~3月14日(日)</div><h3>企画展 春の器</h3><p>おわり</p>').map((x) => x[0])).toEqual(['特別展「雪の国宝」', '企画展 春の器']);
  });
  it('和暦、全角、同じ月の中の会期も読む', () => {
    expect(read('<h2>法堂「雲龍図」特別公開</h2><p>令和9年1月9日(土)から1月24日(日)まで</p>')).toEqual([['法堂「雲龍図」特別公開', '2027-01-09', '2027-01-24']]);
    expect(read('<h2>秋の特別展</h2><h3>特別展 山の仏</h3><p>2027年1月9日(土)~24日(日)</p>')).toEqual([['特別展 山の仏', '2027-01-09', '2027-01-24']]);
  });
  it('題名の終わりの線は、副題を囲む対なら残し、余りなら落とす', () => {
    expect(read('<h3>特集展示 ひつじづくし―干支を愛でる―</h3><p>2027年1月2日(土)~2月7日(日)</p><h3>茶室「堪庵」冬の特別公開 ―</h3><p>2027年1月13日(水)~1月17日(日)</p>').map((x) => x[0])).toEqual(['茶室「堪庵」冬の特別公開', '特集展示 ひつじづくし―干支を愛でる―']);
  });
  it('年のない会期は曜日で確かめ、合わなければ捨てる', () => {
    expect(read('<h3>特別展 山の仏</h3><p>12月5日(土)~1月17日(日)</p>')).toEqual([['特別展 山の仏', '2026-12-05', '2027-01-17']]); expect(read('<h3>特別展 山の仏</h3><p>12月5日(月)~1月17日(火)</p>')).toEqual([]); expect(read('<h3>特別展 山の仏</h3><p>12月5日~1月17日</p>')).toEqual([]);
  });
  it('休館、募集、終わった会期、ありえない日付は出さない', () => {
    for (const h of ['<h3>年末年始の休館</h3><p>2026年12月28日(月)~2027年1月3日(日)</p>', '<h3>インフォメーション</h3><p>2026年12月1日(火)~2027年1月31日(日)</p>', '<p>本日の展示・催し物へ移動</p><p>2026年12月1日(火)~2027年1月31日(日)</p>', '<h3>作品展の募集</h3><p>2026年12月1日(火)~2027年1月31日(日)</p>', '<h3>特別展 夏の器</h3><p>2026年7月1日(水)~8月30日(日)</p>', '<h3>特別展 夏の器</h3><p>2026年12月1日(火)~2027年2月31日</p>']) expect(read(h)).toEqual([]);
  });
  it('寺社の特別拝観: 文の中の公開、題名と離れた期間、恒例の公開を読む', () => {
    expect(read('<p>2027年1月9日(土)から3月18日(木)まで、国宝の書院を特別公開いたします。</p>')).toEqual([['国宝の書院 特別公開', '2027-01-09', '2027-03-18']]);
    expect(read('<p>2027年1月9日(土)から1月18日(月)まで、本堂の特別拝観は中止いたします。</p>')).toEqual([]);
    const far = '<h1>中金堂 吉祥天倚像 御開帳のご案内</h1>' + '<p>新春を寿ぐ法要を営み、尊像を拝んでいただきます。</p>'.repeat(9) + '<p>期間</p><p>2027年1月1日(金)~1月7日(木)</p>'; expect(read(far)).toEqual([['中金堂 吉祥天倚像 御開帳', '2027-01-01', '2027-01-07']]);
    const usual = readEvents('<title>年中行事</title><body><h2>年中行事</h2><p>4月26日~5月6日</p><p>五重塔特別公開</p>', P, NOW); expect(usual).toEqual([{ title: '五重塔特別公開', from: '2027-04-26', to: '2027-05-06', url: P, usual: true }]); expect(period(usual[0]!, NOW)).toBe('例年 4/26ごろから5/6ごろ(今年の日程は未確認)'); expect(isOn(usual[0]!, '2027-05-01')).toBe(false);
    const h = '<a href="/a">お知らせ</a><a href="/b">2027年 春の特別拝観について</a><a href="/c">令和6年 秋の特別拝観</a>'; expect(nextPages(h, 'https://t.jp/', 3, false, NOW)).toEqual(['https://t.jp/b', 'https://t.jp/a']);
  });
  it('同じ催しは1つにまとめ、JSONの埋め込みも読む', () => {
    const e = readEvents('<h3>特別展「雪の国宝」</h3><p>2026年12月5日(土)~2027年1月17日(日)</p><script type="application/ld+json">{"@type":"ExhibitionEvent","name":"特別展「雪の国宝」","startDate":"2026-12-05","endDate":"2027-01-17","url":"/x"}</script>', P, NOW); expect(e).toHaveLength(1); expect(joinFound([e, e], NOW)).toHaveLength(1);
  });
  it('別の館のサイトは採らず、中のページは同じサイトだけをたどる', () => {
    expect(mentions('<title>山川美術館 | 公式</title>', '金沢市立山川美術館')).toBe(true); expect(mentions('<title>展覧会の物販</title><body><p>会社概要</p>', '山川美術館')).toBe(false);
    const h = '<a href="/ex/now">開催中の展覧会</a><a href="/past">過去の展覧会</a><a href="https://other.jp/ex">特別展</a><a href="/ex/a.pdf">特別展</a><a href="/access">アクセス</a>'; expect(nextPages(h, 'https://m.jp/')).toEqual(['https://m.jp/ex/now']); expect(nextPages(h, 'https://m.jp/yamakawa/index.html', 2, true)).toEqual([]);
  });
  it('公式サイトを読む流れ: 一覧のページが読めなくても、最初のページの分は残る', async () => {
    const top = '<title>山川美術館</title><body><a href="/ex">展覧会</a><h3>特別展「雪の国宝」</h3><p>2026年12月5日(土)~2027年1月17日(日)</p>'; const get = async (u: string, p?: string) => { if (p) throw new Error('x'); return { html: top, url: u }; };
    expect(await readSite({ name: '山川美術館', web: 'https://m.jp/' }, false, NOW, get)).toHaveLength(1); expect(await readSite({ name: '海辺博物館', web: 'https://m.jp/' }, false, NOW, get)).toEqual([]);
  });
  it('貼り付けた文から名前と会期とリンクを読む', () => { expect(readPasted('山川美術館\n特別展「雪の国宝」\n会期 2026年12月5日(土)〜2027年1月17日(日)\nhttps://m.jp/ex', NOW)).toEqual({ title: '特別展「雪の国宝」', from: '2026-12-05', to: '2027-01-17', url: 'https://m.jp/ex' }); expect(readPasted('こんにちは、明日は晴れ', NOW)).toBeNull(); });
});

describe('再び勧めるとき', () => {
  const s = { title: '特別展「雪の国宝」', from: '2026-12-05', to: '2027-01-17', url: 'https://m.jp/' }; const box = { k: { a: { t: 1, s: 'ok' as const, l: [s] } }, seen: [] }; const mark = (...been: string[]): Mark => ({ spot, been });
  it('前に行った場所は、まだ見ていない会期があるときだけ出す', () => {
    expect(again(mark('2025-05-01'), box, [], NOW)).toHaveLength(1); expect(again(mark('2025-05-01', '2026-12-10'), box, [], NOW)).toEqual([]); expect(again({ spot, want: 1 }, box, [], NOW)).toEqual([]); expect(again({ ...mark('2025-05-01'), hide: 1 }, box, [], NOW)).toEqual([]); expect(again(mark('2025-05-01'), box, [], '2027-01-18')).toEqual([]); expect(wentTo(s, mark('2027-01-17'))).toBe(true);
  });
  it('登録した催しと公式サイトの催しを重ねて出さない', () => { const mine: Show[] = [{ id: 'm', spot, title: '特別展 「雪の国宝」', from: s.from, to: s.to }]; const r = showsOf('a', box, mine, NOW); expect(r).toHaveLength(1); expect(r[0]!.mine).toBe('m'); });
  it('会期の言い方', () => { expect(period(s, NOW)).toBe('開催中 1/17(日)まで(あと20日)'); expect(period(s, '2027-01-17')).toBe('開催中 今日まで'); expect(period(s, '2026-12-01')).toBe('12/5(土)から1/17(日)'); });
  it('おすすめでも、催しのある日だけ行った場所が戻る', () => {
    const j = (f: string) => JSON.parse(readFileSync(`public/data/${f}`, 'utf8')); const ds = buildDataset(j('spots.json'), j('curated.json')); const m = ds.spots.find((x) => x.name === '京都国立博物館')!; const marks = { [m.id]: { spot: copy(m), been: ['2025-01-01'] } };
    const run = (showing?: Map<string, string>) => propose({ origin: { lat: 34.9858, lon: 135.7588 }, originName: '京都駅', start: 540, minutes: 480, mode: 'transit', groups: [], depth: 'mix', back: true, lunch: true }, { spots: ds.spots, genreOf: ds.genreOf, marks, taste: learnTaste([], ds.genreOf), kmh: 4.2, showing });
    expect(run().flatMap((p) => p.picks).some((x) => x.id === m.id)).toBe(false); const r = run(new Map([[m.id, '特別展「雪の国宝」を開催中']])); expect(r[0]!.reasons[m.id]).toBe('前に行った場所で、いまは特別展「雪の国宝」を開催中');
  });
});

describe('記録', () => {
  it('ひとことと催しは書き出して読み直しても残り、古いバックアップも読める', () => {
    const st = { ...initialState(), marks: { a: { spot, been: ['2026-12-10'], log: { '2026-12-10': '雪がきれい', '2020-01-01': '消えた日' } } }, shows: [{ id: 'm', spot, title: '特別展', from: '2026-12-05', to: '2027-01-17', url: 'javascript:alert(1)' }] };
    const r = parseState(JSON.parse(JSON.stringify(st)))!; expect(r.marks.a!.log).toEqual({ '2026-12-10': '雪がきれい' }); expect(r.shows).toEqual([{ id: 'm', spot, title: '特別展', from: '2026-12-05', to: '2027-01-17' }]); const { shows: _, ...old } = st; expect(parseState(JSON.parse(JSON.stringify(old)))!.shows).toEqual([]);
    const moved = reconcile(r, [{ ...spot, id: 'b', fame: 0, conf: 2 }]); expect(moved.shows[0]!.spot.id).toBe('b'); expect(Object.keys(moved.marks)).toEqual(['b']);
  });
  it('月ごとにまとめ、都道府県を数える', () => {
    const d = diary({ a: { spot, been: ['2025-05-01', '2026-12-10'] }, b: { spot: { ...spot, id: 'b', area: '東京都台東区' }, been: ['2026-12-20'] }, c: { spot: { ...spot, id: 'c', group: 'food', area: '' }, been: ['2026-12-20'] } }, NOW);
    expect(d.months.map((m) => [m.label, m.list.length])).toEqual([['2026年12月', 3], ['2025年5月', 1]]); expect([d.places, d.year, d.prefs.length]).toEqual([3, 3, 2]);
  });
});

describe('公式サイトの取り次ぎ', () => {
  const env = { ASSETS: { fetch: async () => new Response('\nm.jp\nwww.city.jp\n') } }; const call = (q: Record<string, string>, h: Record<string, string> = {}) => onRequestGet({ env, request: new Request(`https://x.jp/api/site?${new URLSearchParams(q)}`, { headers: h }) }) as Promise<Response>;
  const net = (m: Record<string, () => Response>) => { const f = vi.fn(async (u: string | URL) => m[String(u)]?.() ?? new Response('', { status: 404 })); vi.stubGlobal('fetch', f); return f; }; const html = (t: string) => () => new Response(t, { headers: { 'content-type': 'text/html' } });
  it('収録した公式サイトだけを読む', async () => {
    const f = net({ 'https://m.jp/': html('<p>展覧会</p>') }); const r = await call({ u: 'https://m.jp/' }); expect(r.status).toBe(200); expect(await r.text()).toBe('<p>展覧会</p>'); expect(r.headers.get('content-type')).toBe('application/octet-stream'); f.mockClear();
    for (const u of ['https://evil.com/', 'http://127.0.0.1/', 'http://localhost/', 'file:///etc/passwd', 'https://m.jp:8080/', 'https://m.jp@evil.com/', 'jp']) expect((await call({ u })).status).toBeGreaterThanOrEqual(400);
    expect((await call({ u: 'https://m.jp/', p: 'https://evil.com/' })).status).toBe(403); expect((await call({ u: 'https://m.jp/' }, { 'sec-fetch-site': 'cross-site' })).status).toBe(403); expect(f.mock.calls.some((c) => /evil|127|localhost/.test(String(c[0])))).toBe(false);
  });
  it('引っ越し先のページは読み、robots.txt の断りには従う', async () => {
    net({ 'https://m.jp/': () => new Response(null, { status: 301, headers: { location: 'https://new-m.jp/' } }), 'https://new-m.jp/': html('ok'), 'https://new-m.jp/ex': html('ex') }); expect((await call({ u: 'https://m.jp/', p: 'https://new-m.jp/ex' })).status).toBe(200);
    net({ 'https://m.jp/robots.txt': () => new Response('User-agent: *\nDisallow: /', { headers: { 'content-type': 'text/plain' } }), 'https://m.jp/': html('ok') }); const r = await call({ u: 'https://m.jp/' }); expect(r.status).toBe(403); expect(await r.text()).toContain('robots');
  });
  it('robots.txt の読み方', () => { const t = 'User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nDisallow: /admin\nAllow: /admin/open\nDisallow: /*.pdf$'; expect([allowed(t, '/'), allowed(t, '/admin/x'), allowed(t, '/admin/open'), allowed(t, '/a.pdf'), allowed('', '/')]).toEqual([true, false, true, false, true]); });
});
