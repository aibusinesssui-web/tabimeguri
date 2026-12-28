/** OpenStreetMap に登録された営業時間と決済方法を読む。
 *  書き方は決まっているが幅が広いので、確かに読めるものだけを使い、読めないものは「情報なし」とする */
export interface Slot { from: number; to: number; /** 終わりが書かれていない(17:00+) */ late?: boolean }
interface Md { m: number; d: number }
interface Rule { months: [Md, Md][]; days: number[] | null; /** 第2日曜など */ nth: [number, number[]][]; ph: boolean; slots: Slot[] }
export interface Hours { raw: string; rules: Rule[]; always: boolean }

const DAY = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']; const JA = '日月火水木金土'; const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const M = `(?:${MON.join('|')})`; const D = `(?:${DAY.join('|')})`; const MD = `${M}(?: \\d{1,2}(?!:?\\d))?`;
const MONTHS = new RegExp(`^(${MD}(?:-(?:${MD}|\\d{1,2}(?!:?\\d)))?(?:, ?${MD}(?:-(?:${MD}|\\d{1,2}(?!:?\\d)))?)*):? ?`);
const ONE = `(?:PH|${D}(?:\\[[1-5](?:[,-][1-5])*\\])?(?:-${D})?)`; const DAYS = new RegExp(`^(${ONE}(?:, ?${ONE})*):? ?`);
const TIME = /^(\d{1,2}):(\d{2})(?:-(\d{1,2}):(\d{2})(\+)?|(\+))$/;
const last = (m: number) => new Date(2024, m, 0).getDate();

export function parseHours(raw: string): Hours | null {
  const text = raw.trim().replace(/\s+/g, ' ').replace(/;\s*$/, ''); if (/^24\/7$/.test(text)) return { raw: text, rules: [], always: true };
  const rules: Rule[] = [];
  for (const part of text.split(/;| \|\| /)) {
    let s = part.trim(); if (!s) continue; const r: Rule = { months: [], days: null, nth: [], ph: false, slots: [] };
    const mm = s.match(MONTHS); if (mm) {
      for (const one of mm[1]!.split(/, ?/)) { const [a, b] = one.split('-'); const [m1, d1] = a!.split(' '); const from = { m: MON.indexOf(m1!) + 1, d: d1 ? Number(d1) : 1 }; const day = b && /^\d/.test(b); const [m2, d2] = day ? [m1, b] : b ? b.split(' ') : [m1, d1]; const m = MON.indexOf(m2!) + 1; r.months.push([from, { m, d: d2 ? Number(d2) : last(m) }]); }
      s = s.slice(mm[0].length);
    }
    const dd = s.match(DAYS); if (dd) {
      for (const one of dd[1]!.split(/,(?![1-5\-,]*\]) ?/)) {
        if (one === 'PH') { r.ph = true; continue; } const n = one.match(/^(..)\[(.+)\]$/);
        if (n) { r.nth.push([DAY.indexOf(n[1]!), n[2]!.split(',').flatMap((x) => { const [p, q] = x.split('-').map(Number); return Array.from({ length: (q ?? p!) - p! + 1 }, (_, i) => p! + i); })]); continue; }
        if (one.includes('[')) return null; const [a, b] = one.split('-').map((x) => DAY.indexOf(x)); r.days ??= []; for (let i = a!; ; i = (i + 1) % 7) { r.days.push(i); if (i === (b ?? a)) break; }
      }
      s = s.slice(dd[0].length);
    }
    s = s.trim(); if (/^(off|closed)$/i.test(s)) { if (!mm && !dd) return null; rules.push(r); continue; } if (/^(24\/7|open)$/.test(s) || (!s && mm && !dd)) s = '00:00-24:00'; if (!s) return null;
    for (const t of s.split(/, ?/)) { const x = t.match(TIME); if (!x) return null; const from = Number(x[1]) * 60 + Number(x[2]); let to = x[3] === undefined ? from : Number(x[3]) * 60 + Number(x[4]); const late = !!(x[5] || x[6]); if (from > 1440 || to > 2880) return null; if (to <= from && !(late && to === from)) to += 1440; r.slots.push({ from, to, ...(late ? { late } : {}) }); }
    rules.push(r);
  }
  return rules.some((r) => r.slots.length) ? { raw: text, rules, always: false } : null;
}

/** 日本の祝日。春分と秋分は、国立天文台の式による2099年までの近似 */
export function isHoliday(d: Date): boolean {
  const own = (x: Date): boolean => {
    const y = x.getFullYear(); const m = x.getMonth() + 1; const n = x.getDate(); const mon = x.getDay() === 1 ? Math.ceil(n / 7) : 0; const k = 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4);
    return ['1/1', '2/11', '2/23', '4/29', '5/3', '5/4', '5/5', '8/11', '11/3', '11/23'].includes(`${m}/${n}`) || (m === 1 && mon === 2) || (m === 7 && mon === 3) || (m === 9 && mon === 3) || (m === 10 && mon === 2) || (m === 3 && n === Math.floor(20.8431 + k)) || (m === 9 && n === Math.floor(23.2488 + k));
  };
  const by = (x: Date, n: number) => new Date(x.getFullYear(), x.getMonth(), x.getDate() + n); if (own(d)) return true;
  if (own(by(d, -1)) && own(by(d, 1))) return true; // 祝日にはさまれた日
  for (let i = 1; i < 8; i++) { const p = by(d, -i); if (!own(p)) return false; if (p.getDay() === 0) return true; } return false; // 日曜と重なった祝日の振り替え
}
const inMonths = (r: Rule, d: Date) => !r.months.length || r.months.some(([a, b]) => { const n = (d.getMonth() + 1) * 100 + d.getDate(); const x = a.m * 100 + a.d; const y = b.m * 100 + b.d; return x <= y ? n >= x && n <= y : n >= x || n <= y; });
/** その日の営業時間。休みなら空。どの決まりにも当てはまらない日も休みとして扱う */
export function slotsOn(h: Hours, d: Date): Slot[] {
  if (h.always) return [{ from: 0, to: 1440 }]; const hol = isHoliday(d); let out: Slot[] = [];
  for (const r of h.rules) {
    if (!inMonths(r, d)) continue; const w = d.getDay(); const n = Math.ceil(d.getDate() / 7);
    const fits = r.days === null && !r.nth.length && !r.ph ? true : (r.ph && hol) || !!r.days?.includes(w) || r.nth.some(([x, k]) => x === w && k.includes(n)); if (fits) out = r.slots;
  }
  return out;
}
export interface Now { open: boolean; /** 開いているなら閉まる時刻、閉まっているなら今日このあと開く時刻(分) */ at?: number }
export function openAt(h: Hours, t: Date): Now {
  if (h.always) return { open: true }; const n = t.getHours() * 60 + t.getMinutes(); const y = new Date(t.getFullYear(), t.getMonth(), t.getDate() - 1); const day = slotsOn(h, t);
  for (const [l, by] of [[day, 0], [slotsOn(h, y), 1440]] as const) for (const s of l) if (n + by >= s.from && (n + by < s.to || (s.late && by === 0))) return s.late && n + by >= s.to ? { open: true } : { open: true, at: s.late ? undefined : s.to - by };
  const next = day.map((s) => s.from).filter((x) => x > n).sort((a, b) => a - b)[0]; return { open: false, ...(next !== undefined ? { at: next } : {}) };
}
const hm = (n: number) => `${n > 1440 ? '翌' : ''}${Math.floor((n > 1440 ? n - 1440 : n) / 60)}:${String(n % 60).padStart(2, '0')}`;
export const nowText = (x: Now, /** 店ではなく、寺や博物館など */ place = false) => (x.open ? `${place ? '開いています' : '営業中'}${x.at !== undefined ? `、${hm(x.at)}まで` : ''}` : x.at !== undefined ? `時間外、${hm(x.at)}から` : place ? '閉まっています' : '営業時間外');
const slotText = (l: Slot[]) => (!l.length ? '休み' : l.length === 1 && l[0]!.from === 0 && l[0]!.to === 1440 ? '24時間' : l.map((s) => `${hm(s.from)}〜${s.late && s.to === s.from ? '' : hm(s.to)}`).join('、'));
const week = [1, 2, 3, 4, 5, 6, 0];
/** 曜日の並びを「月〜金」「土・日」のように縮める */
function dayText(l: number[], ph = false): string {
  const at = week.flatMap((d, i) => (l.includes(d) ? [i] : [])); if (at.length === 7 && !ph) return '毎日'; const out: string[] = [];
  for (let i = 0; i < at.length;) { let j = i; while (at[j + 1] === at[j]! + 1) j++; const n = (k: number) => JA[week[at[k]!]!]!; if (j - i >= 2) out.push(`${n(i)}〜${n(j)}`); else for (let k = i; k <= j; k++) out.push(n(k)); i = j + 1; }
  if (ph) out.push('祝'); return out.join('・');
}
/** 見出しと時間の組。月で変わらない店は、曜日ごとにまとめて出す */
export function hoursText(h: Hours): [string, string][] {
  if (h.always) return [['毎日', '24時間']];
  if (!h.rules.some((r) => r.months.length || r.nth.length)) {
    const of = (w: number) => { let s: Slot[] = []; for (const r of h.rules) if ((r.days === null && !r.ph) || r.days?.includes(w)) s = r.slots; return slotText(s); }; const by = new Map<string, number[]>(); for (const w of week) by.set(of(w), [...(by.get(of(w)) ?? []), w]);
    let hol: string | null = null; for (const r of h.rules) if (r.ph) hol = slotText(r.slots); else if (r.days === null && hol !== null) hol = slotText(r.slots);
    const rows = [...by].map(([t, l]): [string, string] => [dayText(l, hol === t), t]); if (hol !== null && !by.has(hol)) rows.push(['祝日', hol]); return rows.sort((a, b) => Number(a[1] === '休み') - Number(b[1] === '休み'));
  }
  return h.rules.map((r): [string, string] => {
    const m = r.months.map(([a, b]) => (a.d === 1 && b.d === last(b.m) ? (a.m === b.m ? `${a.m}月` : `${a.m}〜${b.m}月`) : a.m === b.m && a.d === b.d ? `${a.m}月${a.d}日` : `${a.m}月${a.d}日〜${b.m}月${b.d}日`)).join('・');
    const d = [r.days || r.ph ? dayText(r.days ?? [], r.ph) : '', ...r.nth.map(([w, n]) => `第${n.join('・')}${JA[w]}曜`)].filter(Boolean).join('・'); return [[m, d].filter(Boolean).join(' ') || '毎日', slotText(r.slots)];
  });
}

/** 決済方法。1文字ずつの記号で持ち、大文字は使える、小文字は使えない */
const PAY: Record<string, string> = { C: 'クレジットカード', I: '交通系IC', E: '電子マネー', P: 'PayPay', Q: 'コード決済', M: '現金' };
export type PayKind = 'card' | 'ic' | 'code';
const FIT: Record<PayKind, RegExp> = { card: /C/, ic: /[IE]/, code: /[PQ]/ };
export const canPay = (pay: string | undefined, k: PayKind) => !!pay && FIT[k].test(pay);
export function payText(pay: string): string {
  const yes = [...pay].filter((c) => c !== 'M' && c === c.toUpperCase()).map((c) => (c === 'Q' && pay.includes('P') ? 'ほかのコード決済' : PAY[c]!)); const no = [...pay].filter((c) => c !== c.toUpperCase()).map((c) => PAY[c.toUpperCase()]!);
  if (yes.length) return [...yes, ...(pay.includes('M') ? ['現金'] : [])].join('、'); if (pay.includes('M')) return pay.includes('c') ? '現金のみ' : '現金'; return `${no.join('、')}は使えません`;
}

/** 見どころの営業時間。詳細を開いたときに一度だけ読む */
export interface Known { hours?: string; pay?: string; asOf: string }
let spots: Promise<Record<string, [string, string, string?]>> | null = null;
export async function spotHours(id: string): Promise<Known | null> {
  spots ??= fetch(`${import.meta.env.BASE_URL}data/hours.json`).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<Record<string, [string, string, string?]>>; }).catch((e: unknown) => { spots = null; throw e; });
  const x = (await spots)[id]; return x ? { hours: x[0] || undefined, asOf: x[1], pay: x[2] } : null;
}
