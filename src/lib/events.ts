/** 公式サイトの文章から、特別展や行事の名前と会期を読み取る。推測で補わず、確かめられないものは捨てる */
export interface Found { title: string; from: string; to: string; url: string; /** 毎年の行事として月日だけ書かれているもの。今年の日程としては扱わない */ usual?: true }
interface Line { t: string; h: boolean; href?: string }

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', middot: '・', hellip: '…', laquo: '«', raquo: '»', copy: '©', times: '×', rarr: '→', sim: '~', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’' };
const char = (n: number) => (n > 31 && n < 0x110000 && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : ' ');
const decode = (s: string) => s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (m, d, x, w) => (d ? char(Number(d)) : x ? char(parseInt(x, 16)) : ENT[String(w).toLowerCase()] ?? m));
const tidy = (s: string) => decode(s).normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g, '').replace(/[〜～∼˜]/g, '~').replace(/\s+/g, ' ').trim();
const attr = (tag: string, name: string) => { const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i')); return m ? decode(m[1] ?? m[2] ?? m[3] ?? '') : undefined; };
const INLINE = /^(?:a|span|b|strong|em|i|u|small|font|sup|sub|time|wbr|img|ruby|rb|rt|rp|mark|abbr|label|big|picture|source)$/;

export function linesOf(html: string): Line[] {
  const src = html.slice(0, 1_500_000).replace(/^[\s\S]*?<body\b/i, '<body').replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|noscript|svg|select|template)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  const out: Line[] = []; let buf = ''; let h = 0; let href: string | undefined; let seen: string | undefined; let ruby = false;
  const flush = () => { const t = tidy(buf); if (t) out.push({ t, h: h > 0, href: seen }); buf = ''; seen = href; };
  for (const m of src.matchAll(/<(\/?)([a-z][a-z0-9]*)\b((?:"[^"]*"|'[^']*'|[^'">])*)>|([^<]+)|</gi)) {
    if (m[4] !== undefined) { if (!ruby) buf += m[4]; continue; }
    const tag = m[2]?.toLowerCase(); if (!tag) continue; const close = m[1] === '/';
    if (tag === 'rt' || tag === 'rp') { ruby = !close; continue; }
    if (tag === 'a') { if (close) href = undefined; else { href = attr(m[3]!, 'href'); seen ??= href; } }
    if (tag === 'img') { const alt = attr(m[3]!, 'alt'); if (alt && alt.length > 3) { flush(); buf = alt; seen = href; flush(); } }
    if (!INLINE.test(tag)) { flush(); if (/^h[1-6]$/.test(tag)) h = Math.max(0, h + (close ? -1 : 1)); }
  }
  flush(); return out;
}

const WD = '(?:\\s*[(\\[]?\\s*((?:[月火水木金土日](?:曜日?)?|(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\\.?))(?:[・,、\\s/]*(?:祝日?|休日?|振休|振替休日))*\\s*[)\\]]?)?';
const DAY = `(?:(20\\d\\d)\\s*(?:\\((?:令和|R)\\s*\\d+\\)\\s*)?(?:年|[./-])|(?:令和|R)\\s*(\\d+|元)\\s*(?:\\(20\\d\\d\\)\\s*)?(?:年|\\.))?\\s*(\\d{1,2})\\s*(?:月|[./-])\\s*(\\d{1,2})(?!\\d)\\s*日?${WD}`;
const RANGE = new RegExp(`(?<![\\d./-])${DAY}\\s*(?:より|から|[~\\-–—―−‐ー→▶►]+)\\s*(?:${DAY}|(\\d{1,2})日${WD})`, 'gi');
const WEEK: Record<string, number> = { 日: 0, 月: 1, 火: 2, 水: 3, 木: 4, 金: 5, 土: 6, sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const wd = (s?: string) => (s ? WEEK[s[0]!] ?? WEEK[s.slice(0, 3).toLowerCase()] : undefined);
const iso = (y: number, m: number, d: number) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null; };
const week = (s: string) => new Date(`${s}T00:00:00Z`).getUTCDay();
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/** 年の書かれていない会期は、曜日が合う年だけを採る。曜日もなければ捨てる */
function readRange(m: RegExpMatchArray, now: string): { from: string; to: string } | null {
  const yr = (a?: string, r?: string) => (a ? Number(a) : r ? 2018 + (r === '元' ? 1 : Number(r)) : undefined);
  const y1 = yr(m[1], m[2]); let y2 = yr(m[6], m[7]); const m1 = Number(m[3]); const d1 = Number(m[4]); const w1 = wd(m[5]);
  const m2 = m[8] ? Number(m[8]) : m1; const d2 = Number(m[9] ?? m[11]); const w2 = wd(m[10] ?? m[12]); const over = m2 < m1 || (m2 === m1 && d2 < d1);
  const make = (a: number) => { const from = iso(a, m1, d1); const to = iso(y2 ?? a + (over ? 1 : 0), m2, d2); return from && to && from <= to && (w1 === undefined || week(from) === w1) && (w2 === undefined || week(to) === w2) ? { from, to } : null; };
  if (y1) return make(y1);
  if (y2) return make(y2 - (over ? 1 : 0));
  if (w1 === undefined && w2 === undefined) return null;
  const y = Number(now.slice(0, 4)); return [y, y - 1, y + 1].map(make).find((r) => r && daysBetween(now, r.to) > -120 && daysBetween(now, r.from) < 240) ?? null;
}

/** 年も曜日もない月日。次に来る日付に直す */
function yearly(m: RegExpMatchArray, now: string): { from: string; to: string } | null {
  if (m[1] || m[2] || m[6] || m[7] || m[5] || m[10] || m[12] || !m[0].includes('月')) return null; const [m1, d1, m2, d2] = [Number(m[3]), Number(m[4]), Number(m[8] ?? m[3]), Number(m[9] ?? m[11])]; const over = m2 < m1 || (m2 === m1 && d2 < d1);
  const y = Number(now.slice(0, 4)); for (const a of [y - 1, y, y + 1]) { const from = iso(a, m1, d1); const to = iso(a + (over ? 1 : 0), m2, d2); if (from && to && to >= now) return { from, to }; } return null;
}

/** 寺社などで、ふだん見られないものを見せる機会 */
const RARE = '(?:夜間|冬季|春季|夏季|秋季)?特別(?:拝観|公開|参拝|開扉|開帳|御開帳|拝観期間)|[御ご]?開帳|[御ご]?開扉|夜間(?:拝観|参拝|開園|開城|公開)|ライトアップ|秘仏公開|一般公開';
const RARES = new RegExp(RARE);
const GOOD = /展(?!示室|望|開|示館|覧会(?:情報|案内|一覧|スケジュール)?$|示(?:情報|案内|一覧)?$)|特別(?:公開|拝観|参拝|展示|開帳|御開帳|開扉)|開帳|開扉|夜間(?:特別)?(?:参拝|開園|開城|公開)|公開(?=$|[ 「」])|ライトアップ|夜間拝観|まつり|祭|フェス|コレクション|特集/;
const KIND = '(?:(?:新春|[春夏秋冬][季期]?|令和\\d+年度?|20\\d\\d年度?|注目の|同時開催)?(?:の)?(?:特別|企画|常設|コレクション|テーマ|特集|所蔵品|収蔵品|館蔵品|平常|巡回)?(?:展示?|展覧会|展示会|公開)|イベント|催し物?|行事|行催事|催事|event|exhibitions?)';
const LABEL = new RegExp(`^[\\s「【\\[(<●■◆・]*(?:開催(?:中|予定|期間|情報|日時?|概要)|会期|期間|日時|日程|(?:本|新|別|東|西|南|北)\\s*館|予\\s*告|次回.{0,6}|(?:現在|今後|過去|これから|開催中)の.{0,8}|${KIND}(?:[・/&\\s]*${KIND})*(?:情報|案内|一覧|スケジュール|カレンダー|のご案内|のお知らせ|概要|中)*|お知らせ|new|詳し[くい].*|詳細.*|概要|more|トップ.*|home|ホーム|終了.*|前期|後期|第?[\\d一二三四IVX]+期|クローズアップ展示\\d*)[\\s」】\\])>:!]*$`, 'i');
const SHOW = new RegExp(`^[\\s「【\\[(<●■◆・]*(?:会期|開催期間|展示期間|開催中|(?:新春|[春夏秋冬][季期]?|テーマ|特別|企画|特集|コレクション|小企画)*(?:の)?(?:特別|企画|特集|テーマ|コレクション)?展(?:覧会|示)?|特別公開|exhibitions?)[\\s」】\\])>:]*$`, 'i');
const NOT = /休館|休室|休園|閉館|閉室|休業|休止|工事|申込|申し込み|応募|募集|受付|受け付け|予約|前売|販売|発売|発送|貸出|開館時間|開園時間|営業時間|入館料|観覧料|割引|採用|試験|助成|講座|教室|スクール|プログラム|ワークショップ|講演|セミナー|トーク|ツアー|体験|展示替|入れ?替え?|アーカイブ|過去の|終了し|通行|停止|補助|受講|投票|入札|変更|中止|延期|年末年始|メンテナンス|コンクールの|対応期間|物販|グッズ|メニュー|ショップ|カレンダー|スケジュール|日程|一覧|アクセス|方へ$|について$|展示場所|会場$|会場[::]|展示室[\dA-Z\s・]*$|作品$|施設$|館\(|(?:常設|総合|基本|平常)展示?$|閉場|ピックアップ|ページへ|へ移動|その他の情報|^インフォメーション$|重要なお知らせ|important|attention|^すべて$|出品|朱印(?!船)|キャンペーン|謎解き|徒歩での|を?探す|フロアガイド|20\d\d年\s*\d+月|ください|いただけ|ます[。!]?$|です[。!]?$|しました|。./i;

function clean(s: string): string {
  let t = s.replace(/\s#[^\s#].*$/, '').replace(/^\s*\*+\s*/, '').replace(RANGE, ' ').replace(/\s(?:場所|会場)\s*[::].*$/, '').replace(/(?:会期|期間|日時|開催期間|開催日)\s*[::]?\s*/g, ' ').replace(/^[\s|/・:\-–—~●■◆◎○★☆▶>»※,、。]+|[\s|/:\-–—~>»,、]+$/g, '').replace(/^[[【(<](?:開催中|開催予定|終了|予告|次回|new|展覧会|特別展|企画展)[\]】)>]\s*/i, '').replace(/\s+/g, ' ').trim();
  t = t.replace(/^(?:開催中|開催予定|次回|予告|new!?|好評開催中|展覧会 exhibition|イベント event)\s*[::!]?\s+/i, '').replace(/\s*(?:開催中|開催予定|開催のお知らせ|を開催(?:し(?:ます|ています))?|のご案内|について)[!。]?$/, '').replace(/\s*の?(?:ポスター|チラシ|画像|バナー|イメージ|詳細)(?:画像)?$/, '').replace(/[\s|・:~]+$/, '');
  // 末尾の線は、副題を囲む対の片方なら残す
  if ((t.match(/[-–—―]/g)?.length ?? 0) % 2) t = t.replace(/\s*[-–—―]+$/, '');
  if ((t.match(/</g)?.length ?? 0) > (t.match(/>/g)?.length ?? 0)) t += '>';
  // 長い文の終わりに「」で名前があれば、それを使う
  const q = t.length > 40 ? t.match(/、.*「([^「」]{4,40})」$/)?.[1] ?? '' : ''; if (GOOD.test(q)) t = q;
  return t.length > 70 ? `${t.slice(0, 69)}…` : t;
}
/** 地の文を名前と取り違えない */
const prose = (t: string) => (t.length > 45 && !/[「『《:|]/.test(t) && (t.match(/、/g)?.length ?? 0) >= 2) || (t.length > 55 && /…$|[はがをに]、/.test(t) && /、/.test(t));
const same = (s: string) => s.replace(/[\s「」『』【】()[\]\-–—―~・:!?、。.…"'“”‘’]/g, '').toLowerCase();

const ONE = new RegExp(RANGE.source, 'i');
interface Hit { t: string; v: number; href?: string }
/** 会期の行から上(-1)か下(1)へたどり、催しの名前らしい行を選ぶ。別の会期をまたいでは探さない */
function look(L: readonly Line[], i: number, dir: -1 | 1): Hit | null {
  let best: Hit | null = null; let show = SHOW.test(L[i]!.t.replace(ONE, '')); let away = 0;
  for (let d = 1; d <= 6; d++) {
    const x = L[i + d * dir]; if (!x || ONE.test(x.t)) break; const t = clean(x.t);
    if (SHOW.test(t)) show = true;
    if (t.length < 3 || t.length > 90 || LABEL.test(t) || NOT.test(t) || prose(t) || /^[\d\s:/.,()-]+$/.test(t)) { if (NOT.test(t) && x.h) break; continue; }
    const v = (GOOD.test(t) ? 3 : 0) + (x.h ? 1.6 : 0) + (/[「『《].+[」』》]/.test(t) ? 1 : 0) + (show ? 1 : 0) - away++ * 0.9;
    if (!best || v > best.v) best = { t, v, href: x.href };
  }
  return best && best.v >= 1.6 ? best : null;
}

/** 「1月9日(土)から3月18日(木)まで、国宝の○○を特別公開いたします」のような文から、見せるものの名前を取り出す */
const TOLD = new RegExp(`^(?:まで|迄)?(?:の(?:期間|間))?(?:中)?[、,に\\s]*([^。、]{0,40}?)(?:を|の|が|にて|で)?\\s*(${RARE})`);
function told(after: string): string {
  const m = after.match(TOLD); if (!m) return ''; const what = m[1]!.replace(/^[\s)\]】」]+/, '').trim(); if (NOT.test(what) || /[?!]|です|ます|場合|以外|除/.test(what) || /^.{0,30}(?:は|も)?(?:ありません|行いません|中止|終了|休止)/.test(after.slice(m[0].length))) return '';
  return what.length >= 2 ? `${what}${/[」』]$/.test(what) ? '' : ' '}${m[2]!}` : '';
}
/** 記事のページなら、その題名。サイトの名前や、一覧の見出しは使わない */
function headline(html: string, L: readonly Line[]): string {
  const rare = new RegExp(RARE); const t = tidy(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').split(/\s*[|:<>«»]\s*|\s[-–—―]\s/)[0] ?? '';
  for (const x of [...L.filter((l) => l.h).slice(0, 6).map((l) => l.t), t]) { const c = clean(x); if (c.length >= 5 && c.length <= 70 && rare.test(c) && !LABEL.test(c) && !NOT.test(c) && !prose(c)) return c; }
  const c = clean(t); return c.length >= 5 && c.length <= 50 && GOOD.test(c) && !LABEL.test(c) && !NOT.test(c) ? c : '';
}

export function readEvents(html: string, page: string, now: string): Found[] {
  const L = linesOf(html); const out: (Found & { v: number })[] = [];
  const add = (title: string, from: string, to: string, v: number, href?: string, usual = false) => {
    if (to < now || (!usual && daysBetween(now, from) > 200) || daysBetween(from, to) > 400) return; const k = same(title); if (k.length < 3) return;
    if (usual && out.some((o) => !o.usual && same(o.title).includes(k))) return;
    let url = page; try { const u = new URL(href ?? '', page); if (/^https?:$/.test(u.protocol)) url = u.href; } catch { /* 読めないリンクは、そのページを指す */ }
    const twin = out.find((o) => { const a = same(o.title); return a === k || (o.to === to && o.from === from && (a.includes(k) || k.includes(a))); });
    if (!twin) out.push({ title, from, to, url, v, ...(usual ? { usual: true as const } : {}) }); else { if (v > twin.v) Object.assign(twin, { title, from, to, v }); if (twin.url === page) twin.url = url; }
  };
  const at: { i: number; m: RegExpMatchArray }[] = [];
  L.forEach((l, i) => { if (l.t.length <= 260) for (const m of l.t.matchAll(RANGE)) at.push({ i, m }); });
  // 名前が会期の上にあるか下にあるかは、ページごとにそろっている
  const own = (i: number) => { const t = clean(L[i]!.t); return t.length >= 4 && t.length <= 90 && !LABEL.test(t) && !NOT.test(t) && !prose(t) && (GOOD.test(t) || L[i]!.h || /[「『].+[」』]/.test(t)) ? t : ''; };
  const bare = at.filter((x) => !own(x.i)); const sum = (d: -1 | 1) => bare.reduce((n, x) => n + (look(L, x.i, d)?.v ?? 0), 0); const dir = sum(1) > sum(-1) * 1.25 ? 1 : -1;
  const customs: { i: number; y: { from: string; to: string } }[] = []; const top = headline(html, L); const lone = new Set(at.flatMap((x) => { const r = readRange(x.m, now); return r ? [`${r.from}${r.to}`] : []; })).size <= 2;
  for (const { i, m } of at) {
    const r = readRange(m, now); if (!r) { const y = yearly(m, now); if (y) customs.push({ i, y }); continue; } const l = L[i]!; const before = i ? L[i - 1]!.t : '';
    const say = told(l.t.slice(m.index! + m[0].length)); if (say) { add(say, r.from, r.to, 3, l.href); continue; }
    if (NOT.test(l.t.replace(RANGE, ' ').replace(/(?:[^\s]*(?:展示室|会場)\S*)/g, '')) || (before.length < 16 && NOT.test(before) && !/展示室|会場/.test(before))) continue;
    const mine = own(i); if (mine) { add(mine, r.from, r.to, 3.5, l.href); continue; }
    const h = look(L, i, dir); if (h) add(h.t, r.from, r.to, h.v, l.href ?? h.href);
    // 題名と期間が離れている記事。期間が1つか2つのページだけで使う
    else if (top && lone) add(top, r.from, r.to, 2, l.href);
  }
  // 「毎年4月26日〜5月6日 五重塔特別公開」のような恒例の公開。寺社の特別拝観に限り、毎年のものと書かれているときだけ
  if (customs.length && /毎年|例年|年中行事|年間行事|恒例/.test(L.map((l) => l.t).join('\n'))) for (const { i, y } of customs) {
    const l = L[i]!; const say = told(l.t.replace(/^[\s\S]*?\d日?(?=[^\d]*$)/, '')); const near = [l, L[i + 1], L[i - 1]].flatMap((x) => (x ? [clean(x.t)] : [])).find((t) => RARES.test(t) && t.length >= 5 && t.length <= 40 && !LABEL.test(t) && !NOT.test(t) && !prose(t)); const t = near ?? say; if (t) add(t, y.from, y.to, 1, l.href, true);
  }
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let j: unknown; try { j = JSON.parse(m[1]!); } catch { continue; }
    const go = (x: unknown): void => { if (Array.isArray(x)) { x.forEach(go); return; } if (typeof x !== 'object' || !x) return; const o = x as Record<string, unknown>; if (/Event$/.test(String(o['@type'])) && typeof o.name === 'string' && /^20\d\d-\d\d-\d\d/.test(String(o.startDate))) add(tidy(o.name).slice(0, 70), String(o.startDate).slice(0, 10), /^20\d\d-\d\d-\d\d/.test(String(o.endDate)) ? String(o.endDate).slice(0, 10) : String(o.startDate).slice(0, 10), 5, typeof o.url === 'string' ? o.url : undefined); go(o['@graph']); }; go(j);
  }
  return out.sort((a, b) => Number(!!a.usual) - Number(!!b.usual) || (a.from <= now ? 0 : 1) - (b.from <= now ? 0 : 1) || (a.to < b.to ? -1 : 1)).slice(0, 12).map(({ v: _, ...e }) => e);
}

const WAY: [RegExp, number][] = [[/開催中|現在の展/, 6], [new RegExp(RARE), 5.5], [/特別展|企画展/, 5], [/展覧会|exhibition/i, 4.5], [/今月の行事|イベント情報/, 3.2], [/展示(?:案内|情報|・|スケジュール|会)/, 3], [/年間(?:スケジュール|予定)|展示/, 2.5], [/イベント|催し|行事|schedule|event/i, 2], [/^(?:お知らせ|新着情報|news|トピックス)(?:一覧)?/i, 1.6]];
/** 題名の年月から、もう終わったと分かる記事 */
function old(t: string, now: string): boolean {
  if (!now) return false; const y = Number(now.slice(0, 4)); const m = [...t.matchAll(/(?:(20\d\d)|令和\s*(\d+|元))\s*(?:年|[./-]|$)/g)].map((x) => (x[1] ? Number(x[1]) : 2018 + (x[2] === '元' ? 1 : Number(x[2])))); return m.length > 0 && Math.max(...m) < y - (Number(now.slice(5, 7)) <= 3 ? 1 : 0);
}
/** 何枚かのページから読んだものを合わせる。同じ催しは1つにする */
export function joinFound(lists: Found[][], now: string): Found[] {
  const out: Found[] = [];
  for (const f of lists.flat()) { const k = same(f.title); const twin = out.find((o) => { const a = same(o.title); return a === k || (o.from === f.from && o.to === f.to && (a.includes(k) || k.includes(a))); }); if (!twin) out.push({ ...f }); else if (k.length > same(twin.title).length && k.length < 40) twin.title = f.title; }
  return out.sort((a, b) => Number(!!a.usual) - Number(!!b.usual) || (a.from <= now ? 0 : 1) - (b.from <= now ? 0 : 1) || (a.to < b.to ? -1 : 1)).slice(0, 12);
}
/** 展覧会の一覧らしいページを、同じサイトの中から選ぶ。共用サイトでは、その場所の階層より下だけを見る */
export function nextPages(html: string, page: string, max = 2, below = false, now = ''): string[] {
  const at = new URL(page); const dir = below ? at.pathname.replace(/[^/]*$/, '') : '/'; const got = new Map<string, number>();
  const src = html.slice(0, 1_500_000).replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, '');
  for (const m of src.matchAll(/<a\b((?:"[^"]*"|'[^']*'|[^'">])*)>([\s\S]{0,3000}?)<\/a\s*>/gi)) {
    const l = { href: attr(m[1]!, 'href'), t: tidy(m[2]!.replace(/<img\b[^>]*>/gi, (x) => ` ${attr(x, 'alt') ?? ''} `).replace(/<[^>]*>/g, ' ')) };
    if (!l.href || l.t.length > (RARES.test(l.t) ? 90 : 40) || (RARES.test(l.t) && old(l.t, now)) || /過去|アーカイブ|archive|past|終了|団体|貸/i.test(l.t + l.href)) continue;
    let u: URL; try { u = new URL(l.href, page); } catch { continue; } u.hash = ''; if (!/^https?:$/.test(u.protocol) || u.host !== at.host || u.href === at.href || !u.pathname.startsWith(dir) || /\.(?:pdf|jpe?g|png|zip|docx?|xlsx?)$/i.test(u.pathname)) continue;
    const v = Math.max(...WAY.map(([r, n]) => (r.test(l.t) ? n : r.test(u.pathname) ? n * 0.6 : 0))) - l.t.length * 0.02; if (v > 1) got.set(u.href, Math.max(v, got.get(u.href) ?? 0));
  }
  return [...got].sort((a, b) => b[1] - a[1]).slice(0, max).map((x) => x[0]);
}

/** そのページが本当にその場所のものかを、名前が載っているかで確かめる */
export function mentions(html: string, name: string, strict = false): boolean {
  const bare = (x: string) => same(x.normalize('NFKC').replace(/\(.*?\)/g, '')); const key = bare(name); const short = key.replace(/^(?:.{2,4}[都道府県])?(?:.{1,6}?[市区町村])?(?:立|営)?/, '');
  const head = tidy((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '') + ' ' + [...html.matchAll(/<meta\b[^>]*(?:site_name|og:title)[^>]*>/gi)].map((m) => attr(m[0], 'content') ?? '').join(' '));
  const hit = (t: string) => { const b = bare(t); return b.includes(key) || (short.length >= 4 && b.includes(short)); };
  return hit(head) || (!strict && linesOf(html).some((l) => hit(l.t)));
}
