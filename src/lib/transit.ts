import { distanceKm } from './geo';
import { normalize } from './text';
import { addDays, DAY, roughMinutes, walkMinutes, type Ride } from './trip';
import type { LatLon, Station } from './types';

/** Yahoo!乗換案内の検索結果を開くリンク。t は date の0時からの分 */
export function yahooTransit(from: string, to: string, date: string, t: number, arriveBy = false): string {
  const [y, m, d] = addDays(date, Math.floor(t / DAY)).split('-') as [string, string, string];
  const k = ((t % DAY) + DAY) % DAY; const min = k % 60;
  return `https://transit.yahoo.co.jp/search/result?${new URLSearchParams({ from, to, y, m, d, hh: String(Math.floor(k / 60)).padStart(2, '0'), m1: String(Math.floor(min / 10)), m2: String(min % 10), type: arriveBy ? '4' : '1' })}`;
}

/** 近い駅を順に返す。同じ名前の駅は1つにまとめる */
export function stationsNear(stations: readonly Station[], p: LatLon, kmh: number, limit = 5): { name: string; km: number; min: number }[] {
  const seen = new Set<string>();
  return stations.filter((s) => !s.ferry && Math.abs(s.lat - p.lat) < 0.4 && Math.abs(s.lon - p.lon) < 0.5)
    .map((s) => ({ name: s.name, km: distanceKm(s, p) })).sort((a, b) => a.km - b.km)
    .filter((s) => !seen.has(s.name) && seen.add(s.name)).slice(0, limit)
    .map((s) => ({ ...s, min: s.km < 0.08 ? 0 : walkMinutes(s.km, kmh) }));
}
const bare = (n: string) => normalize(n.replace(/[((].*?[))]/g, '')).replace(/駅$/, '');
/** 便の駅と場所のあいだの移動。2kmより遠ければ歩かず、乗り物の目安にする。駅が見つからないときは undefined */
export function reachStation(stations: readonly Station[], name: string, p: LatLon | null, kmh: number): { min: number; km: number; ride: boolean } | undefined {
  if (!p) return undefined;
  const q = bare(name);
  const km = Math.min(...stations.filter((s) => bare(s.name) === q).map((s) => distanceKm(s, p)));
  if (km > 60) return undefined;
  return km > 2 ? { min: roughMinutes('transit', km, kmh), km, ride: true } : { min: km < 0.08 ? 0 : walkMinutes(km, kmh), km, ride: false };
}

export interface Route { rides: Ride[]; fare?: number }

const half = (s: string) => s.normalize('NFKC').replace(/[〜~]/g, '~');
const TIME = /(\d{1,2}):(\d{2})/g;
const mins = (s: string): number[] => [...s.matchAll(TIME)].map((m) => Number(m[1]) * 60 + Number(m[2])).filter((t) => t < DAY * 2);
const yenOf = (s: string) => { const m = /([\d,]+)\s*円/.exec(s); return m ? Number(m[1]!.replaceAll(',', '')) : undefined; };
/** 駅名の後ろに続く「時刻表」「地図」「4番線発」などを落とす */
const station = (s: string) => s.replace(/^[■◆●○◎□▼▲・\s]+/, '').replace(/\s*(時刻表|出口|地図).*$/, '').replace(/\s*[[((]?(発|着)?[\]))]?\s*\d+(・\d+)*番線.*$/, '').replace(/(^|\s)(発|着)$/, '').trim();
const NOISE = /^(\[|当駅始発|\d+駅|[\d,]+円|ルート|定期券|早|楽|安|IC|現金|乗換|所要|距離|検索|時刻表|地図|出口|\d+番線|運賃|片道|指定席|自由席|グリーン|座席|カレンダー|メール|印刷)/;

/** 日付をまたぐ便に合わせ、時刻が必ず進むようにそろえる */
function forward(rides: Ride[]): Ride[] {
  let last = -1;
  const step = (t: number) => { while (t < last) t += DAY; last = t; return t; };
  return rides.map((r) => ({ ...r, dep: step(r.dep), arr: step(r.arr) }));
}

/** 画面をそのまま写した形。時刻の行のあとに「発 京都」「着 宇治」が続く */
function fromScreen(lines: string[]): Ride[] {
  const rides: Ride[] = []; let t: number | null = null; let open: { from: string; dep: number; line: string } | null = null; let here = '';
  for (const l of lines) {
    const only = /^(\d{1,2}:\d{2})\s*(.*)$/.exec(l); let rest = l;
    if (only) { t = mins(only[1]!)[0] ?? null; rest = only[2]!; }
    const m = /^(発|着)\s*(.*)$/.exec(rest);
    if (m && t !== null) {
      const name = station(m[2]!);
      if (m[1] === '着') { if (open) rides.push({ line: open.line, from: open.from, to: name || here, dep: open.dep, arr: t }); open = null; here = name; } else { open = { from: name || here, dep: t, line: '' }; here = open.from; }
      t = null; continue;
    }
    if (!rest) continue;
    // 乗り換え駅は「着 発」の時刻だけが並び、駅名が後ろに来る
    if (open && !open.from) { open.from = station(rest); const p = rides.at(-1); if (p && !p.to) p.to = open.from; continue; }
    if (open && !open.line && !NOISE.test(rest) && !mins(rest).length) open.line = rest.replace(/\s*時刻表.*$/, '');
  }
  return rides;
}

/** 共有やメールの文面。印のついた駅名のあいだに、路線と「9:00-9:48」が並ぶ */
function fromShare(lines: string[]): Ride[] {
  const rides: Ride[] = []; let from = ''; let cur: { line: string; dep: number; arr: number } | null = null; let line = '';
  for (const raw of lines) {
    if (/^[■◆●○◎□▼▲]/.test(raw)) {
      const name = station(raw);
      if (cur) rides.push({ ...cur, line: cur.line || line, from, to: name });
      from = name; cur = null; line = ''; continue;
    }
    const l = raw.replace(/^[|│┃↓⇓\s]+/, '').trim(); if (!from || !l) continue;
    const ts = mins(l);
    if (ts.length >= 2) cur = { line, dep: ts[0]!, arr: ts[1]! };
    else if (!NOISE.test(l) && !/^[-=─]+$/.test(l) && !ts.length) { if (cur) cur.line ||= l; else line ||= l; }
  }
  return rides;
}

/** 乗換案内の結果をコピーした文章から、便の時刻と運賃を読み取る。複数の候補があればすべて返す */
export function parseTransit(text: string): Route[] {
  const lines = half(text.slice(0, 60_000)).split(/\r?\n/).map((l) => l.replace(/[\t ]+/g, ' ').trim()).filter(Boolean);
  // 「09:10→09:34(24分)」の見出しごとに候補を分ける
  const head = (l: string) => /^\d{1,2}:\d{2}\s*(発)?\s*(→|⇒|->)\s*\d{1,2}:\d{2}\s*(着)?\s*(\(|\d+時間|\d+分|$)/.test(l);
  const cuts = lines.flatMap((l, i) => (head(l) ? [i] : []));
  const blocks = cuts.length > 1 ? cuts.map((c, i) => lines.slice(c, cuts[i + 1])) : [lines];
  const routes: Route[] = [];
  for (const b of blocks) {
    let rides = [fromShare(b), fromScreen(b)].sort((x, y) => y.length - x.length)[0]!;
    if (!rides.length) {
      // 途中の駅が読めなくても、出発と到着だけは取り込む
      const h = b.find((l) => mins(l).length === 2 && /→|⇒|~|-|発/.test(l)); const ab = b.map((l) => /^([^\d:]+?)\s*(?:→|⇒)\s*([^\d:]+)$/.exec(l)).find(Boolean);
      if (h) { const [dep, arr] = mins(h) as [number, number]; rides = [{ line: '', from: ab ? station(ab[1]!) : '', to: ab ? station(ab[2]!) : '', dep, arr }]; }
    }
    if (!rides.length) continue;
    const total = b.find((l) => /(運賃|IC優先|現金優先|料金|合計).*円/.test(l) && !/内訳/.test(l));
    const parts = b.filter((l) => /^[|│┃\s]*[\d,]+円$/.test(l)).map((l) => yenOf(l)!);
    const fare = total ? yenOf(total) : parts.length ? parts.reduce((x, y) => x + y, 0) : undefined;
    routes.push({ rides: forward(rides), ...(fare === undefined ? {} : { fare }) });
  }
  return routes;
}
