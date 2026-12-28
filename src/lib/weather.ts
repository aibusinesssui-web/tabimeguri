import { useEffect, useSyncExternalStore } from 'react';
import { daysBetween } from './events';
import { today } from './store';
import type { LatLon } from './types';

/** 天気予報(Open-Meteo)。場所はおよそ5km四方に丸めてから問い合わせる */
interface Raw { hourly: { time: string[]; weather_code: (number | null)[]; temperature_2m: (number | null)[]; precipitation_probability: (number | null)[] }; daily: { time: string[]; temperature_2m_max: (number | null)[]; temperature_2m_min: (number | null)[]; sunset: string[]; wind_gusts_10m_max: (number | null)[] } }
export interface Sky { t: number; day: string; c: (number | null)[]; d: (number | null)[]; p: (number | null)[]; hi: (number | null)[]; lo: (number | null)[]; set: string[]; gust: (number | null)[] }
const KEY = 'tabimeguri:weather'; const LIFE = 3 * 3_600_000; const AHEAD = 15;
export const cell = (p: LatLon) => `${(Math.round(p.lat * 20) / 20).toFixed(2)},${(Math.round(p.lon * 20) / 20).toFixed(2)}`;
export function pack(r: Raw, t: number): Sky | null {
  const h = r?.hourly; const d = r?.daily; if (!Array.isArray(h?.time) || !Array.isArray(d?.time) || !h.time.length || !h.time[0]!.endsWith('T00:00')) return null; const round = (a: (number | null)[] | undefined) => (a ?? []).map((x) => (typeof x === 'number' ? Math.round(x) : null));
  return { t, day: d.time[0]!, c: round(h.weather_code), d: round(h.temperature_2m), p: round(h.precipitation_probability), hi: round(d.temperature_2m_max), lo: round(d.temperature_2m_min), set: (d.sunset ?? []).map((s) => String(s).slice(11, 16)), gust: round(d.wind_gusts_10m_max) };
}
const ok = (s: unknown): s is Sky => { const x = s as Sky; return !!x && typeof x.t === 'number' && typeof x.day === 'string' && [x.c, x.d, x.p, x.hi, x.lo, x.set, x.gust].every(Array.isArray); };
type Box = Record<string, Sky>; const read = (): Box => { try { return Object.fromEntries(Object.entries(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Box).filter(([, v]) => ok(v))); } catch { return {}; } };
let box = read(); const subs = new Set<() => void>(); const asked = new Map<string, number>();
const put = (n: Box) => { box = Object.fromEntries(Object.entries({ ...box, ...n }).sort((a, b) => b[1].t - a[1].t).slice(0, 40)); try { localStorage.setItem(KEY, JSON.stringify(box)); } catch { /* 開いている間だけ覚えておく */ } subs.forEach((f) => f()); };
async function ask(cells: string[]) {
  const q = new URLSearchParams({ latitude: cells.map((c) => c.split(',')[0]).join(','), longitude: cells.map((c) => c.split(',')[1]).join(','), hourly: 'weather_code,temperature_2m,precipitation_probability', daily: 'temperature_2m_max,temperature_2m_min,sunset,wind_gusts_10m_max', wind_speed_unit: 'ms', timezone: 'Asia/Tokyo', forecast_days: String(AHEAD + 1) });
  const r = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`); if (!r.ok) throw new Error(String(r.status)); const j = (await r.json()) as Raw | Raw[]; const l = Array.isArray(j) ? j : [j];
  const n: Box = {}; l.forEach((x, i) => { const s = pack(x, Date.now()); if (s && cells[i]) n[cells[i]!] = s; }); put(n);
}
/** その日の予報が出ている範囲なら取りに行く。読めないときは、前に読んだものを使う */
export function useWeather(points: readonly LatLon[], date: string): (p: LatLon) => Sky | undefined {
  const b = useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => box); const cells = [...new Set(points.map(cell))].slice(0, 10); const key = cells.join('|');
  useEffect(() => {
    const n = daysBetween(today(), date); if (!key || n < 0 || n > AHEAD || !navigator.onLine) return; const now = Date.now();
    const need = cells.filter((c) => (!box[c] || now - box[c].t > LIFE) && now - (asked.get(c) ?? 0) > 600_000); if (!need.length) return; need.forEach((c) => asked.set(c, now)); void ask(need).catch(() => undefined);
  }, [key, date]);
  return (p) => b[cell(p)];
}

export type Look = 'sun' | 'cloud' | 'rain' | 'snow' | 'storm' | 'fog';
export const lookOf = (c: number): Look => (c <= 1 ? 'sun' : c <= 3 ? 'cloud' : c <= 48 ? 'fog' : c >= 95 ? 'storm' : (c >= 71 && c <= 77) || c === 85 || c === 86 ? 'snow' : 'rain');
const NAME: Record<Look, string> = { sun: '晴れ', cloud: 'くもり', rain: '雨', snow: '雪', storm: '雷雨', fog: '霧' };
const wet = (l: Look) => l === 'rain' || l === 'snow' || l === 'storm';
export interface HourSky { look: Look; text: string; deg: number | null; rain: number | null }
/** その時刻の予報。min は、その日の0時からの分 */
export function hourSky(s: Sky, date: string, min: number): HourSky | null {
  const i = daysBetween(s.day, date) * 24 + Math.floor(min / 60); const c = s.c[i]; if (i < 0 || c === null || c === undefined) return null; const look = lookOf(c); return { look, text: NAME[look], deg: s.d[i] ?? null, rain: s.p[i] ?? null };
}
export interface DaySky { look: Look; text: string; hi: number | null; lo: number | null; rain: number | null; sunset: string; warn: string; rough: boolean }
/** 出歩く時間(8時から19時)の空模様を、天気予報らしい言い方にまとめる */
export function daySky(s: Sky, date: string, now = today()): DaySky | null {
  const n = daysBetween(s.day, date); const looks = [...Array(11).keys()].flatMap((k) => { const c = s.c[n * 24 + 8 + k]; return c === null || c === undefined ? [] : [lookOf(c)]; }); if (n < 0 || looks.length < 6) return null;
  const main = (l: Look[]): Look => (l.filter((x) => x === 'sun').length * 2 >= l.length ? 'sun' : 'cloud'); const wets = (l: Look[]) => l.filter(wet).length;
  const rainy = wets(looks); const kind: Look = looks.includes('storm') ? 'storm' : rainy && looks.filter((l) => l === 'snow').length * 2 >= rainy ? 'snow' : 'rain'; const dry = looks.filter((l) => !wet(l)); const base = main(dry);
  // 午前と午後で雨の有無が入れ替わる日は「のち」と言う
  const [am, pm] = [looks.slice(0, 5), looks.slice(5)]; const [wa, wp] = [am, pm].map((l) => wets(l) * 2 > l.length); const other = dry.filter((l) => (l === 'sun') !== (base === 'sun')).length;
  const text = wa && wp ? NAME[kind] : wp ? `${NAME[main(am.filter((l) => !wet(l)))]}のち${NAME[kind]}` : wa ? `${NAME[kind]}のち${NAME[main(pm.filter((l) => !wet(l)))]}` : rainy ? `${NAME[base]}${rainy > 2 ? '時々' : '一時'}${NAME[kind]}` : other > 2 ? `${NAME[base]}時々${NAME[base === 'sun' ? 'cloud' : 'sun']}` : NAME[base];
  const most = wa || wp;
  const ps = [...Array(11).keys()].map((k) => s.p[n * 24 + 8 + k]).filter((x): x is number => typeof x === 'number'); const gust = s.gust[n] ?? 0;
  return { look: most ? kind : base, text, hi: s.hi[n] ?? null, lo: s.lo[n] ?? null, rain: ps.length ? Math.max(...ps) : null, sunset: s.set[n]?.replace(/^0/, '') ?? '', warn: gust >= 20 ? `強い風のおそれ(瞬間 ${gust}m/s)` : kind === 'storm' && rainy ? '雷のおそれ' : '', rough: daysBetween(now, date) > 7 };
}
