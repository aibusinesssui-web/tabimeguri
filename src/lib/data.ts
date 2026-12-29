import type { Genre, GroupId, Spot, Station } from './types';

interface RawSpots {
  version: string; muni: string[]; n: string[]; y: number[]; x: number[];
  /** 名前を直した場所の、前の名前 */ p?: Record<string, string>; g: number[]; m: number[]; f: number[]; c: (0 | 1 | 2)[]; w: Record<string, string>;
  /** 地元の人が訪れる寺社に1 */ l?: string;
}
interface RawCurated {
  genres: Genre[];
  spots: { id: string; name: string; lat: number; lon: number; genre: string; area: string; pop: number; stay: number; desc: string; alias: string[]; web?: string }[];
}
interface RawStations { n: string[]; y: number[]; x: number[]; p: number[]; k: number[] }

export interface Dataset {
  version: string;
  genres: Genre[];
  genreOf: Map<string, Genre>;
  spots: Spot[];
  curatedCount: number;
}

const PREFS = ',北海道,青森県,岩手県,宮城県,秋田県,山形県,福島県,茨城県,栃木県,群馬県,埼玉県,千葉県,東京都,神奈川県,新潟県,富山県,石川県,福井県,山梨県,長野県,岐阜県,静岡県,愛知県,三重県,滋賀県,京都府,大阪府,兵庫県,奈良県,和歌山県,鳥取県,島根県,岡山県,広島県,山口県,徳島県,香川県,愛媛県,高知県,福岡県,佐賀県,長崎県,熊本県,大分県,宮崎県,鹿児島県,沖縄県'.split(',');

/** 外部データ由来のURLは http(s) だけを許可する */
export function safeUrl(u: string | undefined): string | undefined {
  if (!u) return undefined;
  try {
    const p = new URL(u);
    return p.protocol === 'https:' || p.protocol === 'http:' ? p.href : undefined;
  } catch {
    return undefined;
  }
}

/** データを作り直しても変わりにくいID。約100m単位の位置と名前から作る */
export const openId = (name: string, lat: number, lon: number) => `o:${name}@${lat.toFixed(3)},${lon.toFixed(3)}`;

/** 開いてすぐは、見えている範囲のぶんだけを先に読む。0.2度四方に分けたファイルは、ビルドのときに spots.json から作る */
export const CELL = 5;
export function cellsOf(b: { south: number; north: number; west: number; east: number }, most = 9): string[] {
  const out: string[] = []; for (let y = Math.floor(b.south * CELL); y <= Math.floor(b.north * CELL); y++) for (let x = Math.floor(b.west * CELL); x <= Math.floor(b.east * CELL); x++) { out.push(`${y}_${x}`); if (out.length > most) return []; } return out;
}
const near = new Map<string, Promise<RawSpots | null>>(); let head: Promise<RawCurated> | null = null;
/** 全国ぶんが届くまでのつなぎ。見どころと、見えている範囲の場所だけが入っている */
export async function loadNear(cells: string[]): Promise<Dataset> {
  for (const c of cells) if (!near.has(c)) near.set(c, fetch(`${import.meta.env.BASE_URL}data/near/${c}.json`).then((r) => (r.ok && /json/.test(r.headers.get('content-type') ?? '') ? (r.json() as Promise<RawSpots>) : null)).catch(() => { near.delete(c); return null; }));
  head ??= getJson<RawCurated>('curated.json').catch((e) => { head = null; throw e; });
  const [cur, ...raws] = await Promise.all([head, ...near.values()]); const all = raws.flatMap((r) => (r ? buildDataset(r, { ...cur, spots: [] }).spots : [])); const d = buildDataset({ version: '', muni: [], n: [], y: [], x: [], g: [], m: [], f: [], c: [], w: {} }, cur); return { ...d, spots: [...d.spots, ...all] };
}

export function buildDataset(raw: RawSpots, cur: RawCurated): Dataset {
  const genreOf = new Map(cur.genres.map((g) => [g.id, g]));
  const groupOf = (id: string): GroupId => genreOf.get(id)?.group ?? 'historic';
  const spots: Spot[] = cur.spots.map((s) => ({ ...s, web: safeUrl(s.web), group: groupOf(s.genre), fame: 9, conf: 2 }));
  for (let i = 0; i < raw.n.length; i++) {
    const name = raw.n[i]!;
    const lat = raw.y[i]! / 1e5;
    const lon = raw.x[i]! / 1e5;
    const g = cur.genres[raw.g[i]!]!;
    spots.push({
      id: openId(name, lat, lon), name, lat, lon, genre: g.id, group: g.group, area: raw.muni[raw.m[i]!]!,
      pop: 0, fame: raw.f[i]!, conf: raw.c[i]!, stay: g.stay, web: safeUrl(raw.w[i]), ...(raw.l?.[i] === '1' ? { local: true } : {}), ...(raw.p?.[i] ? { was: raw.p[i] } : {}),
    });
  }
  return { version: raw.version, genres: cur.genres, genreOf, spots, curatedCount: cur.spots.length };
}

async function getJson<T>(file: string, hold?: Promise<void>): Promise<T> {
  const r = await fetch(`${import.meta.env.BASE_URL}data/${file}`);
  if (!r.ok) throw new Error(`${file} を読み込めませんでした (${r.status})`);
  const text = await r.text(); await hold; return JSON.parse(text) as T;
}

/** 読み込みはすぐ始め、重い組み立ては hold が済むまで待つ */
export async function loadDataset(hold?: Promise<void>): Promise<Dataset> {
  const [raw, cur] = await Promise.all([getJson<RawSpots>('spots.json', hold), getJson<RawCurated>('curated.json', hold)]);
  return buildDataset(raw, cur);
}

let stations: Promise<Station[]> | null = null;
export function loadStations(): Promise<Station[]> {
  stations ??= Promise.all([getJson<RawStations>('stations.json'), /* 公式の時刻表から足した、ケーブルカーやロープウェイの駅 */ getJson<RawStations>('bus/hills.json').catch(() => null)])
    .then((l) => l.flatMap((r) => (r ?? { n: [], y: [], x: [], p: [], k: [] }).n.map((name, i) => ({ name: name.replace(/^name=/, ''), lat: r!.y[i]! / 1e5, lon: r!.x[i]! / 1e5, pref: PREFS[r!.p[i]!] ?? '', ferry: r!.k[i] === 1 }))))
    .catch((e) => { stations = null; throw e; });
  return stations;
}
