import { distanceKm } from './geo';
import { normalize } from './text';
import type { Spot } from './types';

export interface Photo { src: string; /** 先に出しておく小さな写真 */ small?: string; page: string; title: string; credit: string; license: string; nearby: boolean }
export interface Article { title: string; extract: string; url: string; photo?: Photo }
export interface SpotInfo { article: Article | null; photos: Photo[] }

export interface WikiPage {
  title: string; extract?: string; fullurl?: string; pageimage?: string;
  thumbnail?: { source: string }; coordinates?: { lat: number; lon: number }[]; index?: number;
}
interface ImagePage {
  title: string;
  imageinfo?: { url: string; thumburl?: string; descriptionurl: string; mime?: string; width?: number; height?: number; extmetadata?: Record<string, { value: unknown } | undefined> }[];
}

const bare = (t: string) => normalize(t.replace(/\s*[((][^))]*[))]\s*$/, ''));

/** 近くにある記事から、その場所そのものの記事だけを選ぶ。別の場所の説明を出さないことを優先する */
export function pickArticle(pages: readonly WikiPage[], spot: Pick<Spot, 'name' | 'lat' | 'lon' | 'alias'>): WikiPage | null {
  const names = [spot.name, ...(spot.alias ?? [])].map(bare).filter((n) => n.length > 1);
  let best: { p: WikiPage; s: number } | null = null;
  for (const p of pages) {
    const t = bare(p.title);
    const c = p.coordinates?.[0];
    const d = c ? distanceKm(spot, c) : 0.5;
    let s = 0;
    if (names.includes(t)) s = 10 - names.indexOf(t) * 0.5;
    else if (t.length >= 3 && names.some((n) => n.endsWith(t) || n.startsWith(t)) && d < 0.4) s = 5 + t.length * 0.1;
    else if (names.some((n) => n.length >= 4 && t.includes(n)) && d < 0.4) s = 4;
    if (!s) continue;
    s -= d;
    if (!best || s > best.s) best = { p, s };
  }
  return best && best.s > 2 ? best.p : null;
}

/** 著作者欄などに含まれるHTMLを文字だけにする */
export function plain(html: unknown): string {
  if (typeof html !== 'string') return '';
  return (new DOMParser().parseFromString(html, 'text/html').body.textContent ?? '').replace(/\s+/g, ' ').trim();
}

const https = (u: string | undefined) => (u && u.startsWith('https://') ? u : undefined);

export function toPhoto(p: ImagePage, nearby: boolean): Photo | null {
  const i = p.imageinfo?.[0];
  const src = https(i?.thumburl ?? i?.url);
  const page = https(i?.descriptionurl);
  if (!i || !src || !page) return null;
  const meta = (k: string) => plain(i.extmetadata?.[k]?.value);
  return {
    src, small: smaller(src), page, nearby,
    title: p.title.replace(/^[^:]+:/, '').replace(/\.\w+$/, '').replace(/_/g, ' '),
    credit: (meta('Artist') || '作者不明').slice(0, 60),
    license: meta('LicenseShortName') || 'ライセンスは出典を参照',
  };
}

async function api<T>(host: string, params: Record<string, string>, signal: AbortSignal): Promise<T[]> {
  const q = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', origin: '*', maxage: '86400', smaxage: '86400', ...params });
  const r = await fetch(`https://${host}/w/api.php?${q}`, { signal });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = (await r.json()) as { query?: { pages?: T[] } };
  return j.query?.pages ?? [];
}

const IMG = { prop: 'imageinfo', iiprop: 'url|extmetadata|mime|size', iiurlwidth: '960', iiextmetadatafilter: 'Artist|LicenseShortName', iiextmetadatalanguage: 'ja' };

const cache = new Map<string, SpotInfo>();
/** 旅程と一緒に端末へ保存した説明の置き場所 */
export const infoKey = (id: string) => `https://tiles.openfreemap.org/saved/info/${encodeURIComponent(id)}`;
/** 欠けなく読めたか */
export const readInFull = (id: string) => cache.has(id);
const savedInfo = async (id: string): Promise<SpotInfo | null> => { try { const r = await caches.match(infoKey(id)); return r ? ((await r.json()) as SpotInfo) : null; } catch { return null; } };

/** 小さな写真のURL。Wikimedia が用意している大きさ(330)にする。元が小さく縮小版でないものは無い */
export const smaller = (src: string) => (/\/(?:960|1024|1280)px-/.test(src) ? src.replace(/\/\d+px-/, '/330px-') : undefined);
/** 説明と写真。part を渡すと、見つかったものから順に知らせる */
export async function fetchSpotInfo(spot: Spot, signal: AbortSignal, again = false, part?: (i: SpotInfo) => void): Promise<SpotInfo> {
  const hit = cache.get(spot.id);
  if (hit && !again) return hit;
  const at = `${spot.lat.toFixed(5)}|${spot.lon.toFixed(5)}`;
  const asked = [
    api<WikiPage>('ja.wikipedia.org', {
      generator: 'geosearch', ggscoord: at, ggsradius: spot.pop ? '1500' : '600', ggslimit: '20',
      prop: 'extracts|pageimages|coordinates|info', exintro: '1', explaintext: '1', exlimit: '20', colimit: '20',
      piprop: 'thumbnail|name', pithumbsize: '960', pilimit: '20', inprop: 'url',
    }, signal),
    api<ImagePage>('commons.wikimedia.org', {
      generator: 'geosearch', ggscoord: at, ggsradius: spot.group === 'scenic' ? '250' : '120', ggslimit: '12', ggsnamespace: '6', ...IMG,
    }, signal),
  ] as const;
  // 記事が分かったら、近くの写真や作者名を待たずに見せる
  if (part) void asked[0].then((v) => { const p = pickArticle(v, spot); const a = p && firstLook(p); if (a && !signal.aborted) part({ article: a, photos: [] }); }).catch(() => undefined);
  const [arts, near] = await Promise.allSettled(asked);
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
  if (arts.status === 'rejected' && near.status === 'rejected') { const old = again ? null : await savedInfo(spot.id); if (old) return old; throw arts.reason; }

  let complete = arts.status === 'fulfilled' && near.status === 'fulfilled';
  const lost = () => { complete = false; return []; };
  let article: Article | null = null;
  if (arts.status === 'fulfilled') {
    let p = pickArticle(arts.value, spot);
    if (!p && spot.pop) {
      // 記事に座標がない有名スポットは名前で引く
      const byName = await api<WikiPage & { missing?: boolean; pageprops?: { disambiguation?: string } }>('ja.wikipedia.org', {
        titles: spot.name, redirects: '1', prop: 'extracts|pageimages|info|pageprops', exintro: '1', explaintext: '1',
        piprop: 'thumbnail|name', pithumbsize: '960', inprop: 'url', ppprop: 'disambiguation',
      }, signal).catch(lost);
      const q = byName[0];
      if (q && !q.missing && q.pageprops?.disambiguation === undefined) p = q;
    }
    const url = https(p?.fullurl);
    if (p && url) {
      article = { title: p.title, extract: (p.extract ?? '').trim(), url };
      if (p.pageimage && p.thumbnail) {
        const f = await api<ImagePage>('ja.wikipedia.org', { titles: `File:${p.pageimage}`, ...IMG }, signal).catch(lost);
        const ph = f[0] && toPhoto(f[0], false);
        if (ph) article.photo = ph;
      }
    }
  }
  const key = normalize(spot.name);
  const photos = near.status !== 'fulfilled' ? [] : near.value
    .filter((p) => { const i = p.imageinfo?.[0]; return i?.mime === 'image/jpeg' && (i.width ?? 0) >= 500; })
    .map((p) => toPhoto(p, true))
    .filter((p): p is Photo => p !== null && p.page !== article?.photo?.page)
    .sort((a, b) => Number(normalize(b.title).includes(key)) - Number(normalize(a.title).includes(key)));
  const info = { article, photos };
  // どれか一つでも失敗したときは次回また取りに行く
  if (complete) cache.set(spot.id, info);
  return info;
}

/** 作者名を調べる前の記事。写真の出典は、画像の説明ページへの案内だけにしておく */
export function firstLook(p: WikiPage): Article | null {
  const url = https(p.fullurl); if (!url) return null; const src = https(p.thumbnail?.source); const a: Article = { title: p.title, extract: (p.extract ?? '').trim(), url };
  if (src && p.pageimage) a.photo = { src, small: smaller(src), page: `https://ja.wikipedia.org/wiki/${encodeURIComponent(`ファイル:${p.pageimage}`)}`, title: p.title, credit: '写真の出典', license: 'Wikipedia', nearby: false };
  return a;
}

/** 要約は文の切れ目で短くする */
export function shorten(text: string, max = 220): string {
  const t = text.replace(/\s*\n+\s*/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const end = cut.lastIndexOf('。');
  return end > max * 0.4 ? cut.slice(0, end + 1) : `${cut}…`;
}
