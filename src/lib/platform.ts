import { distanceKm } from './geo';
import { loadFares, plainName, type FareBook } from './fare';
import type { RailLeg } from './rail';

/** ふだん使われる番線。元はウィキペディアの駅の記事の「のりば」の表で、scripts/build_platforms.py が向き(隣の駅)に直してある。
 *  番線は時刻表に入っていないので、その便の番線ではなく「この路線のこの向きは、いつも何番線か」を出す */
type Row = [/** 1・2 や 14〜19 */ string, /** 路線 */ string, /** 隣の駅 */ string, /** 行き先 */ string, /** 特急、快速など */ string, /** 1=新幹線 2=一部の列車だけ */ number, /** この番線を使うと書かれている列車 */ string?];
export interface PlatformData { o: string[]; s: Record<string, [number, number, number, Row[]][]> }
export type PlatformLeg = Pick<RailLeg, 'from' | 'to' | 'mid' | 'line' | 'sub' | 'head' | 'agency' | 'fast' | 'icon'> & { paid?: boolean };

/** 「1〜3」「7・8」を1つずつに */
export function each(p: string): string[] { return p.split('・').flatMap((x) => { const [a, b] = x.split('〜'); return b ? Array.from({ length: Number(b) - Number(a) + 1 }, (_, i) => String(Number(a) + i)) : [a!]; }); }
/** 番号の並びを短く書く */
export function brief(l: readonly string[]): string {
  const n = [...new Set(l)].sort((a, b) => Number.parseInt(a, 10) - Number.parseInt(b, 10) || (a < b ? -1 : 1)); const out: string[] = [];
  for (let i = 0; i < n.length;) { let j = i; while (j + 1 < n.length && /^\d+$/.test(n[j]!) && /^\d+$/.test(n[j + 1]!) && Number(n[j + 1]) === Number(n[j]) + 1) j++; if (j - i >= 2) out.push(`${n[i]}〜${n[j]}`); else out.push(...n.slice(i, j + 1)); i = j + 1; }
  return out.join('・');
}
/** 直通や愛称で、駅の案内と時刻表の名前が違う線。はじめの名前が、ほかの名前のどれかで呼ばれる */
const SAME: Record<string, string[]> = { 上野東京ライン: ['宇都宮', '高崎', '東北', '東海道', '常磐'], 湘南新宿ライン: ['宇都宮', '高崎', '東北', '横須賀', '東海道'], 宇都宮: ['東北'], 横須賀: ['総武'], 京浜東北: ['根岸'], 埼京: ['川越', 'りんかい', '赤羽'], 中央総武: ['総武'],
  神戸: ['山陽', '東海道'], 京都: ['東海道', '琵琶湖', '湖西', '北陸'], 琵琶湖: ['東海道', '北陸'], 宝塚: ['福知山'], 学研都市: ['片町', '東西'], 大和路: ['関西'], 嵯峨野: ['山陰'], 学園都市: ['札沼'], 福北ゆたか: ['筑豊', '篠栗'], 万葉まほろば: ['桜井'], 瀬戸大橋: ['本四備讃', '宇野', '予讃'] };
const alias = (p: string, q: string) => !!SAME[p]?.includes(q) || !!SAME[q]?.includes(p);
const words = (s: string) => s.normalize('NFKC').replace(/「.*?」/g, '').replace(/中央・総武/g, '中央総武').split(/[・、\/\n]| +/).map((x) => x.replace(/^(JR|東急|東武|西武|京成|京王|小田急|京急|相鉄|東京メトロ|都営地下鉄|都営|近鉄|阪急|阪神|京阪|南海|名鉄|西鉄|Osaka Metro|大阪メトロ|[^ ]{1,4}市営|地下鉄)+(?!線$|本線$)/, '').replace(/[()]|本線|線/g, '')).filter((x) => x.length > 1 && !/^(普通|特急|快速|新快速|急行|各駅停車|直通)$/.test(x));
/** 路線の名前の合いぐあい。3=同じ、2=片方がもう片方を含む、1=直通や愛称、0=合わない */
export function lineFit(a: string, b: string): 0 | 1 | 2 | 3 {
  const x = words(a); const y = words(b); const any = (f: (p: string, q: string) => boolean) => x.some((p) => y.some((q) => f(p, q))); const core = (p: string) => p.replace(/快速|緩行|各駅停車|特急/, '');
  return any((p, q) => p === q) ? 3 : any((p, q) => !(p + q).includes('中央総武') && (p.startsWith(q) || q.startsWith(p)) || ((p.endsWith(q) || q.endsWith(p)) && !(p + q).includes('京浜東北'))) ? 2 : any((p, q) => core(p) === core(q) || alias(core(p), core(q))) ? 1 : 0;
}
const FAST = { test: (s: string) => /特急|ライナー|エクスプレス/.test(s.replace(/舎人ライナー|つくばエクスプレス/g, '')) };
const company = (op: string, agency: string) => (op === 'JR' ? /^JR|旅客鉄道/.test(agency) : !!agency && (op.startsWith(plainName(agency)) || plainName(agency).startsWith(op) || (op === '東京都' && agency.startsWith('東京都')) || (op === '東京地下鉄' && agency === '東京メトロ') || (op === '大阪市高速電気軌道' && agency === 'Osaka Metro')));

/** 乗る便の番線。はっきりしないときは出さない */
export function platformOf(d: PlatformData, book: Pick<FareBook, 'firstStep'>, l: PlatformLeg): string | null {
  if (l.icon !== 'train') return null; const here = (d.s[plainName(l.from.name)] ?? []).filter(([x, y]) => distanceKm(l.from, { lon: x / 1e3, lat: y / 1e3 }) < 1.5); if (!here.length) return null;
  const mine = here.filter(([, , o]) => company(d.o[o]!, l.agency)); const next = l.mid[0] ?? l.to; const side = book.firstStep(l.from, next, l.fast); const all = (g: typeof here) => g.flatMap(([, , , r]) => r).filter((r) => (r[5] & 1) === (l.fast ? 1 : 0));
  // 直通の電車は、駅を持つ会社と時刻表の会社が違うことがある。そのときは路線の名前が合うものだけを見る
  return choose(all(mine), l, side) ?? (l.fast ? null : choose(all(here.filter((g) => !mine.includes(g))).filter((r) => lineFit(r[1], l.line) >= 2), l, side));
}
function choose(rows: Row[], l: PlatformLeg, side: readonly string[]): string | null {
  if (!rows.length) return null; const on = new Set([...l.mid, l.to].map((s) => plainName(s.name))); /** 快速などに名前と番号が付くと、路線の名前は sub に入る */ const line = /(線|ライン)$/.test(l.sub) ? l.sub : l.line; const train = l.line.replace(/^JR/, '').replace(/[\s\d]*号?$/, ''); const end = plainName(l.head.replace(/(行き?|方面)$/, ''));
  const goes = (r: Row) => { const to = r[3].split(' '); return (to.includes(end) ? 2 : 0) + (to.some((x) => on.has(x)) ? 1 : 0); }; const toward = rows.filter((r) => r[2].split(' ').some((x) => side.includes(x))); const calls = (r: Row) => (r[6] ?? '').split(' ').includes(train);
  // 遠回りの行き先が並んでいて向きを決めにくい行も、その列車の名前が書かれた、ただ1つの番線なら使う
  const only = l.paid ? rows.filter((r) => calls(r) && goes(r) > 0) : []; rows = toward.length && !(only.length === 1 && !toward.some(calls)) ? toward : only.length === 1 ? only : rows.filter((r) => goes(r) > 0);
  /** 条件に合う行があるときだけ、それに絞る */
  const narrow = (f: (r: Row) => boolean) => { const got = rows.filter(f); if (got.length) rows = got; return got.length > 0; };
  if (!l.fast) {
    const express = !!l.paid || /特急|ライナー/.test(l.sub); let sure = false;
    if (express) {
      // 列車の名前が書かれた番線があればそれ。別の特急の番線だけが書かれているときは、分からないとする
      sure = narrow((r) => calls(r) || r[1] === train) || (!!l.paid && narrow((r) => FAST.test(r[1] + r[4])));
      if (!sure && l.paid && (rows.some((r) => /山手線|京浜東北|各駅停車|緩行/.test(r[1])) || rows.some((r) => r[6]) || new Set(rows.map((r) => r[1])).size > 1)) return null; if (!l.paid) narrow((r) => /特急/.test(r[1] + r[4]));
    } else rows = rows.filter((r) => !(FAST.test(r[1] + r[4]) && !/普通|快速|急行|各駅停車/.test(r[4])));
    const best = Math.max(0, ...rows.map((r) => lineFit(r[1], line)));
    if (best && !sure) rows = rows.filter((r) => lineFit(r[1], line) === best);
    // 路線の名前が合わず、ほかの路線の番線も混ざっているときは、行き先で1つの路線に決まる場合だけにする
    else if (!sure && new Set(rows.map((r) => r[1])).size > 1 && !(narrow((r) => goes(r) > 0) && new Set(rows.map((r) => r[1])).size === 1)) return null;
    const kind = (/新快速|特別快速|区間快速|快速|急行|普通|各駅停車/.exec(l.sub) ?? /快速|各駅停車|緩行/.exec(line))?.[0]; const slow = !!kind && /普通|各駅停車|緩行/.test(kind);
    if (kind) narrow((r) => !r[4] || r[4].split(' ').some((k) => (slow ? /普通|各駅停車/.test(k) : k === kind)));
  }
  narrow((r) => goes(r) > 0); narrow((r) => !(r[5] & 2));
  const all = [...new Set(rows.flatMap((r) => each(r[0])))]; return all.length && all.length <= (l.fast ? 8 : 5) ? brief(all) : null;
}

let data: Promise<PlatformData | null> | null = null;
const load = () => (data ??= fetch('/data/platforms.json').then((r) => { if (!r.ok) throw new Error(); return r.json() as Promise<PlatformData>; }).catch(() => { data = null; return null; }));
export async function platformsFor(legs: readonly RailLeg[]): Promise<(string | null)[]> { const [d, b] = await Promise.all([load(), loadFares()]); return legs.map((l) => (d && b && !l.walk ? platformOf(d, b, l) : null)); }
