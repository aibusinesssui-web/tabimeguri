import { distanceKm } from './geo';
import type { LatLon } from './types';

/** 運賃の計算。JRは旅客営業規則(2026年3月14日施行)の決まりと営業キロから、私鉄などは各社の運賃表から出す。データは scripts/build_fares.py */
type Bands = [number | null, number][];
interface Table { l: string[]; b?: Bands; p?: number[]; ic?: 1 }
interface Extra { l?: string[]; b?: [number, number][]; s?: [string, string]; y?: number }
export interface FareData { c: Record<string, number[]>; n: string[]; o: string[]; l: string[]; /** 駅名の番号, 経度, 緯度(千分の一度), 会社 */ s: number[]; /** 駅, 駅, 0.1km, JRは会社と線の種類・ほかは路線 */ e: [number, number, number, number | string][]; t: Record<string, { t: Table[]; x?: Extra[] }> }
interface Edge { to: number; km: number; k: number | string }
export interface FareStop extends LatLon { name: string }
export interface FareRide { stops: FareStop[]; agency: string; /** 新幹線 */ shinkansen: boolean; train: boolean; /** 時刻表に書かれた額 */ yen?: number }
/** yen は分かった分の合計。miss が true なら、運賃の分からない乗り物を含む */
export interface Fare { yen: number; miss: boolean }

export const plainName = (s: string) => s.normalize('NFKC').replace(/ /g, '').replace(/^\(.+?\)|\(.*?\)$/g, '').replace(/ヶ/g, 'ケ').replace(/ヵ/g, 'カ').replace(/^なんば$/, '難波');
const up10 = (x: number) => Math.ceil(x / 10 - 1e-6) * 10; const near10 = (x: number) => Math.round(x / 10 + 1e-6) * 10;

// ───────── JR
/** 同じ運賃になるキロの帯の、真ん中の値 */
const middle = (k: number) => (k <= 50 ? Math.floor((k - 1) / 5) * 5 + 3 : k <= 100 ? Math.floor((k - 1) / 10) * 10 + 5 : k <= 600 ? Math.floor((k - 1) / 20) * 20 + 10 : Math.floor((k - 1) / 40) * 40 + 20);
function byRate(k: number, zones: [number, number][], up = false): number {
  const m = middle(k); let x = 0; let from = 0; for (const [to, r] of zones) { x += Math.max(0, Math.min(m, to) - from) * r; from = to; }
  x = k <= 100 ? up10(x) : Math.floor(x / 100 + 0.5 + 1e-9) * 100; return up ? up10(x * 1.1) : near10(x * 1.1);
}
const step = (k: number, b: [number, number][]) => b.find(([to]) => k <= to)?.[1];
const FAR = Infinity; const MAIN: [number, number][] = [[300, 16.2], [600, 12.85], [FAR, 7.05]]; const EAST: [number, number][] = [[300, 16.96], [600, 13.45], [FAR, 7.05]]; const ZONE: [number, number][] = [[300, 15.5], [600, 12.3], [FAR, 7.05]];
const HOK: [number, number][] = [[200, 21.16], [300, 16.2], [600, 12.85], [FAR, 7.05]]; const SHI: [number, number][] = [[300, 19.2], [600, 12.85], [FAR, 7.05]]; const KYU: [number, number][] = [[300, 19.75], [600, 12.85], [FAR, 7.05]];
// 100kmまでの表が決められている会社
const TABLE: Record<string, [number, number][]> = {
  H: [[3, 210], [6, 270], [10, 310], [15, 360], [20, 470], [25, 580], [30, 680], [35, 800], [40, 920], [45, 1040], [50, 1210], [60, 1380], [70, 1590], [80, 1800], [90, 2020], [100, 2240]],
  S: [[3, 190], [6, 240], [10, 280], [15, 330], [20, 430], [25, 530], [30, 630], [35, 740], [40, 850], [45, 980], [50, 1080], [60, 1240], [70, 1430], [80, 1640], [90, 1830], [100, 2010]],
  K: [[3, 200], [6, 240], [10, 270], [15, 340], [20, 450], [25, 560], [30, 660], [35, 760], [40, 870], [45, 990], [50, 1090], [60, 1300], [70, 1510], [80, 1730], [90, 1930], [100, 2130]],
};
const SHORT: Record<string, [number, number][]> = { M: [[3, 150], [6, 190], [10, 200]], ML: [[3, 150], [6, 190], [10, 210]], E: [[3, 160], [6, 200], [10, 210]], EL: [[3, 160], [6, 200], [10, 220]], HL: [[3, 210], [6, 270], [10, 320]] };
/** main は幹線、local は地方交通線の営業キロ(0.1km単位の合計) */
interface Span { main: number; local: number }
const real = (s: Span) => Math.ceil((s.main + s.local) / 10 - 1e-6); const count = (s: Span) => Math.ceil((s.main + Math.round(s.local * 1.1)) / 10 - 1e-6);
/** 本州3社の、値上げ前からの共通の額 */
function base(s: Span): number { const k = real(s); return k <= 10 ? step(k, s.local ? SHORT.ML! : SHORT.M!)! : byRate(count(s), MAIN); }
function own(co: string, s: Span): number {
  const k = real(s); const c = count(s);
  if (co === 'E') return k <= 10 ? step(k, s.local ? SHORT.EL! : SHORT.E!)! : byRate(c, EAST, true);
  if (co === 'H') return k <= 10 && s.local ? step(k, SHORT.HL!)! : step(c, TABLE.H!) ?? byRate(c, HOK);
  if (co === 'S' || co === 'K') return step(c, TABLE[co]!) ?? byRate(c, co === 'S' ? SHI : KYU); return base(s);
}
/** 私鉄と競う区間などの、割安に決められた額。[端, 端, このキロを超える区間, 円] 区間の内側で乗ったときに使う */
const DEAL: [string, string, number, number][] = [['大阪', '元町', 25, 420], ['北新地', '元町', 25, 420], ['大阪', '神戸', 25, 430], ['北新地', '神戸', 27, 450], ['大阪', '神戸', 27, 460], ['北新地', '神戸', 33, 460], ['大阪', '高槻', 15, 280], ['大阪', '高槻', 18, 290], ['大阪', '京都', 35, 580], ['大阪', '宝塚', 20, 340], ['北新地', '宝塚', 20, 340], ['茨木', '神戸', 40, 730], ['高槻', '神戸', 45, 830], ['京都', '神戸', 60, 1110], ['天王寺', '奈良', 30, 510], ['JR難波', '奈良', 35, 580], ['天王寺', '和歌山', 50, 880], ['天王寺', '和歌山', 56, 900], ['京都', '新田', 15, 310], ['京都', '城陽', 20, 380], ['京都', '奈良', 40, 720],
  ['名古屋', '尾張一宮', 15, 310], ['名古屋', '岐阜', 25, 480], ['枇杷島', '岐阜', 25, 440], ['金山', '名古屋', 3, 180], ['金山', '尾張一宮', 20, 380], ['金山', '岐阜', 30, 550], ['名古屋', '桑名', 20, 360], ['名古屋', '四日市', 25, 490], ['安城', '名古屋', 25, 490], ['岡崎', '名古屋', 35, 630]];
const PAIR: [string, string, number][] = [['東京', '西船橋', 350], ['新橋', '逗子', 910], ['浜松町', '逗子', 910], ['田町', '逗子', 910], ['品川', '東神奈川', 350], ['品川', '横浜', 350], ['品川', '逗子', 810], ['大井町', '逗子', 810], ['横浜', '逗子', 440], ['西大井', '横浜', 350], ['西大井', '逗子', 810], ['大久保', '八王子', 620], ['大久保', '高尾', 720], ['大久保', '昭島', 530], ['大久保', '拝島', 530], ['東中野', '高尾', 720], ['東中野', '拝島', 530], ['新宿', '八王子', 620], ['新宿', '高尾', 720], ['新宿', '中神', 530], ['新宿', '昭島', 530], ['新宿', '拝島', 530], ['渋谷', '新子安', 440], ['渋谷', '東神奈川', 440], ['渋谷', '横浜', 440], ['渋谷', '吉祥寺', 290], ['恵比寿', '東神奈川', 440], ['恵比寿', '横浜', 440], ['目黒', '横浜', 440], ['北千住', '綾瀬', 150]];
/** 線路の図から測ると、公表のキロよりわずかに短く出る */
const NEAR = 1.005;
/** 橋やトンネル、空港の線で足す額 */
const ADD: [string, string, number][] = [['南千歳', '新千歳空港', 20], ['日根野', 'りんくうタウン', 160], ['りんくうタウン', '関西空港', 170], ['児島', '宇多津', 110], ['児島', '坂出', 110], ['田吉', '宮崎空港', 130]];
const LOOP = '東京 神田 秋葉原 御徒町 上野 鶯谷 日暮里 西日暮里 田端 駒込 巣鴨 大塚 池袋 目白 高田馬場 新大久保 新宿 代々木 原宿 渋谷 恵比寿 目黒 五反田 大崎 品川 高輪ゲートウェイ 田町 浜松町 新橋 有楽町 御茶ノ水 水道橋 飯田橋 市ケ谷 四ツ谷 信濃町 千駄ケ谷'.split(' ');
/** 大阪・名古屋のあたりで足される、駅の設備のための料金 */
const CARE_C: [string, string][] = [['豊橋', '大垣'], ['名古屋', '多治見'], ['名古屋', '四日市'], ['大府', '武豊']];

export class FareBook {
  private adj: Edge[][]; private by = new Map<string, number[]>(); private city = new Map<number, number[]>();
  constructor(private d: FareData) {
    const n = d.s.length / 4; this.adj = Array.from({ length: n }, () => []);
    for (const [a, b, km, k] of d.e) { this.adj[a]!.push({ to: b, km, k }); this.adj[b]!.push({ to: a, km, k }); }
    for (let i = 0; i < n; i++) { const w = d.n[d.s[i * 4]!]!; const l = this.by.get(w); if (l) l.push(i); else this.by.set(w, [i]); }
    for (const l of Object.values(d.c)) for (const i of l) this.city.set(i, l);
  }
  private name = (i: number) => this.d.n[this.d.s[i * 4]!]!; private op = (i: number) => this.d.s[i * 4 + 3]!;
  private at(s: FareStop): number[] { return (this.by.get(plainName(s.name)) ?? []).filter((i) => distanceKm(s, { lon: this.d.s[i * 4 + 1]! / 1e3, lat: this.d.s[i * 4 + 2]! / 1e3 }) < 2.5); }
  /** 線路をたどるいちばん短い道。新幹線(s)と在来線を選べる */
  private path(a: number, b: number, use: 'all' | 'fast' | 'slow' = 'all', limit = 16_000): { km: number; steps: [number, Edge][] } | null {
    if (a === b) return { km: 0, steps: [] }; const best = new Map<number, number>([[a, 0]]); const prev = new Map<number, [number, Edge]>(); const heap: [number, number][] = [[0, a]];
    while (heap.length) {
      const top = heap[0]!; const end = heap.pop()!; if (heap.length) { heap[0] = end; let i = 0; for (;;) { const l = 2 * i + 1; const r = l + 1; let m = i; if (l < heap.length && heap[l]![0] < heap[m]![0]) m = l; if (r < heap.length && heap[r]![0] < heap[m]![0]) m = r; if (m === i) break; [heap[i], heap[m]] = [heap[m]!, heap[i]!]; i = m; } }
      const [k, v] = top; if (k > best.get(v)!) continue; if (v === b) break;
      for (const e of this.adj[v]!) {
        const fast = typeof e.k === 'string' && e.k[1] === 's'; if ((use === 'fast' && !fast) || (use === 'slow' && fast)) continue; const x = k + e.km; if (x > limit || x >= (best.get(e.to) ?? Infinity)) continue;
        best.set(e.to, x); prev.set(e.to, [v, e]); heap.push([x, e.to]); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p]![0] <= heap[i]![0]) break; [heap[i], heap[p]] = [heap[p]!, heap[i]!]; i = p; }
      }
    }
    if (!best.has(b)) return null; const steps: [number, Edge][] = []; for (let v = b; v !== a;) { const p = prev.get(v)!; steps.unshift(p); v = p[0]; } return { km: best.get(b)!, steps };
  }
  /** 次に止まる駅へ向かうとき、線路の上ではじめに通る隣の駅。快速が飛ばす駅も数える */
  firstStep(from: FareStop, to: FareStop, fast: boolean): string[] {
    const out = new Set<string>(); for (const a of this.at(from)) for (const b of this.at(to)) { if (this.op(a) !== this.op(b) || a === b) continue; const p = this.op(a) === 0 ? this.path(a, b, fast ? 'fast' : 'slow') : this.path(a, b, 'all', 4000); if (p?.steps[0]) out.add(this.name(p.steps[0][1].to)); } return [...out];
  }
  /** 乗る駅から降りる駅まで、どの会社の線路をどうたどるか */
  private track(r: FareRide): [number, Edge][] | null {
    const want = this.d.o.findIndex((o) => (o === 'JR' ? /^JR|旅客鉄道/.test(r.agency) : r.agency && (o.startsWith(plainName(r.agency)) || plainName(r.agency).startsWith(o)))); const at = r.stops.map((s) => this.at(s)).filter((l) => l.length); if (at.length < 2 || !this.at(r.stops[0]!).length || !this.at(r.stops.at(-1)!).length) return null;
    const out: [number, Edge][] = []; let now: number | null = null; let i = 0;
    while (i < at.length - 1) {
      let hit: { km: number; steps: [number, Edge][]; end: number; rank: number } | null = null; const next = at[i + 1]!;
      for (const a of at[i]!) for (const b of next) {
        if (this.op(a) !== this.op(b) || a === b) continue; const jr = this.op(a) === 0; const p = (jr && (r.shinkansen ? this.path(a, b, 'fast') : this.path(a, b, 'slow', 6000))) || this.path(a, b, 'all', jr ? 16_000 : 3000); if (!p) continue;
        const rank: number = p.km * (this.op(a) === want ? 1 : 1.6) + (now !== null && now !== a && this.op(now) === this.op(a) ? 200 : 0); if (!hit || rank < hit.rank) hit = { ...p, end: b, rank };
      }
      if (!hit) { if (at.length <= 2) return null; at.splice(i + 1, 1); if (i >= at.length - 1) return null; continue; }
      out.push(...hit.steps); now = hit.end; i++;
    }
    return out.length ? out : null;
  }
  fare(rides: FareRide[]): Fare {
    let yen = 0; let miss = false; let run: [number, Edge][] = []; const close = () => { if (!run.length) return; const y = this.op(run[0]![0]) === 0 ? this.jr(run) : this.other(run); if (y === null) miss = true; else yen += y; if (this.part) miss = true; this.part = false; run = []; };
    for (const r of rides) {
      if (r.yen !== undefined) { close(); yen += r.yen; continue; }
      const t = r.train ? this.track(r) : null; if (!t) { close(); miss = true; continue; }
      for (const s of t) { const last = run.at(-1); if (last && (this.op(last[0]) !== this.op(s[0]) || last[1].to !== s[0])) close(); run.push(s); }
    }
    close(); return { yen, miss };
  }
  private sum(run: [number, Edge][], co?: string): Span { let main = 0; let local = 0; for (const [, e] of run) { const k = e.k as string; if (co && k[0] !== co) continue; if (k[1] === 'c') local += e.km; else main += e.km; } return { main, local }; }
  private within(a: string, b: string, km: number, names: [number, number]): boolean {
    const A = (this.by.get(a) ?? []).find((i) => this.op(i) === 0); const B = (this.by.get(b) ?? []).find((i) => this.op(i) === 0); if (A === undefined || B === undefined) return false;
    const p = this.path(A, B, 'slow', 1200); if (!p) return false; const on = [A, ...p.steps.map(([, e]) => e.to)]; const i = on.indexOf(names[0]); const j = on.indexOf(names[1]); if (i < 0 || j < 0) return false;
    return Math.abs(p.steps.slice(Math.min(i, j), Math.max(i, j)).reduce((s, [, e]) => s + e.km, 0) - km) < 60;
  }
  private jr(run: [number, Edge][]): number {
    const from = run[0]![0]; const to = run.at(-1)![1].to; const fast = run.some(([, e]) => (e.k as string)[1] === 's'); const len = (r: [number, Edge][]) => r.reduce((s, [, e]) => s + e.km, 0); if (from === to) return 0;
    // 近郊では、どう乗ってもいちばん短い道の運賃になる
    if (!fast && len(run) < 1500) { const p = this.path(from, to, 'slow'); if (p && p.km < len(run)) run = p.steps; }
    // 遠くへ行くときは、市内のどの駅からでも中心の駅から数える
    for (const side of [0, 1] as const) {
      const end = side ? to : from; const other = side ? from : to; const far = this.city.get(end); const loop = LOOP.includes(this.name(end)) && far ? far : null; const group = far ?? loop; if (!group || group.includes(other)) continue; const mid = group[0]!;
      const i = run.findIndex(([v, e]) => (side ? e.to : v) === mid); let alt: [number, Edge][]; if (i >= 0) alt = side ? run.slice(0, i + 1) : run.slice(i); else { const p = side ? this.path(end, mid) : this.path(mid, end); if (!p) continue; alt = side ? [...run, ...p.steps] : [...p.steps, ...run]; }
      const km = len(alt); if (km > 2000 || (loop && km > 1000)) run = alt;
    }
    const cos = new Set(run.map(([, e]) => (e.k as string)[0]!)); const all = this.sum(run); const only = cos.size === 1 ? [...cos][0]! : ''; let y: number;
    if (only) y = own(only, all); else { y = base(all); for (const c of cos) if (c !== 'C' && c !== 'W') { const s = this.sum(run, c); y += Math.max(0, own(c, s) - base(s)); } }
    const k = real(all); if (run.every(([, e]) => (e.k as string) === 'Wz')) y = (k <= 10 ? step(k, [[3, 140], [6, 170], [10, 190]])! : byRate(k, ZONE)) + 10;
    const a = this.name(from); const b = this.name(to); const same = (x: string, z: string) => (x === a && z === b) || (x === b && z === a);
    if (!fast && k <= 120) {
      if (only === 'C' && CARE_C.some(([x, z]) => this.within(x, z, len(run), [from, to]))) y += 10;
      const p = PAIR.find(([x, z]) => same(x, z)); if (p && only === 'E') y = Math.min(y, p[2]);
      if (only === 'W' || only === 'C') { const l = new Map<string, number>(); for (const [x, z, over, yen] of DEAL) if (k > over && this.within(x, z, len(run), [from, to])) l.set(x + z, yen); y = Math.min(y, ...l.values()); }
    }
    const on = run.map(([v, e]) => [this.name(v), this.name(e.to)]); const has = (x: string, z: string) => on.some(([p, q]) => (p === x && q === z) || (p === z && q === x));
    if (has('日根野', 'りんくうタウン') && has('りんくうタウン', '関西空港')) y += 220; else for (const [x, z, n] of ADD) if (has(x, z)) y += n; return y;
  }
  /** 額の分からない線が混ざっていた */ private part = false;
  private other(run: [number, Edge][]): number | null {
    const op = this.d.o[this.op(run[0]![0])]!; const T = this.d.t[op]; if (!T) return null; const from = run[0]![0]; const to = run.at(-1)![1].to; if (from === to) return 0; const line = (e: Edge) => this.d.l[e.k as number]!;
    // 同じ会社でも、路面電車やケーブルカーのように別の運賃になる線は分けて足す
    const pick = (e: Edge) => T.t.find((t) => t.l.includes(line(e))) ?? (/鋼索線$/.test(line(e)) ? undefined : T.t.find((t) => !t.l.length) ?? T.t[0]!); const parts: { t: Table | undefined; run: [number, Edge][] }[] = []; for (const s of run) { const t = pick(s[1]); const p = parts.at(-1); if (p && p.t === t) p.run.push(s); else parts.push({ t, run: [s] }); }
    let sum = 0;
    for (const { t, run: r } of parts) {
      if (!t) { this.part = true; continue; }
      const a = r[0]![0]; const b = r.at(-1)![1].to; const A = this.d.s[a * 4]!; const B = this.d.s[b * 4]!; let y: number | undefined; const p = t.p ?? []; for (let i = 0; i < p.length; i += 3) if ((p[i] === A && p[i + 1] === B) || (p[i] === B && p[i + 1] === A)) { y = p[i + 2]; break; }
      if (y === undefined && t.b) { const short = this.path(a, b); const km = Math.min(short?.km ?? Infinity, r.reduce((s, [, e]) => s + e.km, 0)) * NEAR / 10; y = (t.b.find(([to2]) => to2 === null || km <= to2 + 0.04) ?? t.b.at(-1))?.[1]; } if (y === undefined) return null; sum += y;
    }
    // 空港線などの加算。区間が重なるものは、いちばん長い区間の額だけを足す
    const names = [this.name(from), ...run.map(([, e]) => this.name(e.to))]; const hits: { a: number; b: number; y: number }[] = [];
    for (const x of T.x ?? []) {
      if (x.b) { const km = run.reduce((s, [, e]) => s + (x.l!.includes(line(e)) ? e.km : 0), 0) / 10; if (km) sum += x.b.find(([k]) => km <= k)?.[1] ?? x.b.at(-1)![1]; continue; }
      const i = names.indexOf(x.s![0]); const j = names.indexOf(x.s![1]);
      if (i >= 0 && j >= 0) hits.push({ a: Math.min(i, j), b: Math.max(i, j), y: x.y! });
      else if (!x.l && (i >= 0 || j >= 0)) {
        // 加算の区間の途中で乗り降りしても、その額を足す
        const own = (n: string) => (this.by.get(n) ?? []).find((v) => this.op(v) === this.op(from)); const A = own(x.s![0]); const B = own(x.s![1]); const p = A !== undefined && B !== undefined ? this.path(A, B) : null; const inside = new Set(p?.steps.slice(0, -1).map(([, e]) => e.to));
        if (inside.has(from)) hits.push({ a: 0, b: Math.max(i, j), y: x.y! }); else if (inside.has(to)) hits.push({ a: Math.max(i, j), b: names.length - 1, y: x.y! });
      }
    }
    const used: typeof hits = []; for (const h of hits.sort((p, q) => q.b - q.a - (p.b - p.a) || q.y - p.y)) if (!used.some((u) => h.a < u.b && u.a < h.b)) { used.push(h); sum += h.y; }
    return up10(sum);
  }
}
let book: Promise<FareBook | null> | null = null;
export const loadFares = () => (book ??= fetch('/data/fares.json').then((r) => { if (!r.ok) throw new Error(); return r.json() as Promise<FareData>; }).then((d) => new FareBook(d)).catch(() => { book = null; return null; }));
