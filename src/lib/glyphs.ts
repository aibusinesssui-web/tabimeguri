import type { Map as MlMap } from 'maplibre-gl';

/** 地図の漢字は、開くたびに1文字ずつ絵にしている。重いので、作った絵を端末に控えて次から使う */
interface Metrics { width: number; height: number; left: number; top: number; advance: number; isDoubleResolution?: boolean }
interface Glyph { id: number; bitmap: { width: number; height: number; data: Uint8Array | Uint8ClampedArray }; metrics: Metrics }
export interface Saved { k: string; w: number; h: number; m: Metrics }
export interface Chunk { ua: string; list: Saved[]; data: Uint8Array }
type Draw = (this: unknown, entry: unknown, stack: string, id: number) => Glyph;
const MAX = 4500;
/** 地図の部品は、書体の指定(localIdeographFontFamily)を標準の書体名のときしか見ない。端末任せにすると漢字が中国の字形になることがあるので、日本の書体を名指しする */
export const JP = '"Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans CJK JP","Noto Sans JP","Yu Gothic UI","Yu Gothic",Meiryo,sans-serif'; const LOOK = 'jp1|';

/** 新しい字形を1つの塊にまとめる */
export function pack(ua: string, g: ReadonlyMap<string, Glyph>): Chunk {
  let n = 0; for (const x of g.values()) n += x.bitmap.data.length; const data = new Uint8Array(n); const list: Saved[] = []; let at = 0;
  for (const [k, x] of g) { data.set(x.bitmap.data, at); at += x.bitmap.data.length; list.push({ k, w: x.bitmap.width, h: x.bitmap.height, m: x.metrics }); } return { ua, list, data };
}
/** 塊を字形に戻す。長さが合わないものは使わない */
export function unpack(c: Chunk, into: Map<string, Omit<Glyph, 'id'>>) {
  let at = 0; for (const s of c.list) { const n = s.w * s.h; if (at + n > c.data.length) return; into.set(s.k, { bitmap: { width: s.w, height: s.h, data: c.data.subarray(at, at + n) }, metrics: s.m }); at += n; }
}

const open = () => new Promise<IDBDatabase>((ok, no) => { const q = indexedDB.open('tabimeguri-glyphs', 1); q.onupgradeneeded = () => q.result.createObjectStore('g', { autoIncrement: true }); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
const known = new Map<string, Omit<Glyph, 'id'>>(); let fresh = new Map<string, Glyph>(); let timer = 0; const UA = LOOK + (typeof navigator === 'undefined' ? '' : navigator.userAgent);
/** 控えが多すぎるとき、古い塊から捨てて残りを上限に収める。捨てる塊の数を返す */
export function stale(counts: readonly number[], max = MAX) { let n = counts.reduce((a, b) => a + b, 0); let k = 0; while (n > max && k < counts.length) n -= counts[k++]!; return k; }
/** 前に作った字形を読む。機種やOSが変わっていたら捨てる */
async function load() {
  const db = await open(); const st = db.transaction('g', 'readwrite').objectStore('g'); const get = <T>(q: IDBRequest<T>) => new Promise<T>((ok, no) => { q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
  const [all, keys] = await Promise.all([get(st.getAll() as IDBRequest<Chunk[]>), get(st.getAllKeys())]);
  if (all.some((c) => c.ua !== UA)) st.clear(); else { const k = stale(all.map((c) => c.list.length)); keys.slice(0, k).forEach((x) => st.delete(x)); for (const c of all.slice(k)) unpack(c, known); } db.close();
}
async function save() {
  if (!fresh.size) return; const c = pack(UA, fresh); fresh = new Map(); const db = await open(); const tx = db.transaction('g', 'readwrite'); tx.objectStore('g').add(c); tx.oncomplete = () => db.close(); tx.onabort = () => db.close();
}
if (typeof indexedDB !== 'undefined') { void load().catch(() => undefined); addEventListener('pagehide', () => void save().catch(() => undefined)); }

let done = false;
/** 地図の部品が字形を作るところに、控えを挟む。部品の作りが変わっていたら何もしない */
export function keepGlyphs(map: MlMap) {
  if (done) return;
  const p = Object.getPrototypeOf((map as unknown as { style?: { glyphManager?: object } }).style?.glyphManager ?? {}) as { _drawGlyph?: Draw; _createTinySDF?: (stack: string) => { ctx?: CanvasRenderingContext2D; lang?: string } }; const draw = p._drawGlyph; const pen = p._createTinySDF;
  if (typeof pen === 'function') p._createTinySDF = function (stack) { const t = pen.call(this, stack); const px = t.ctx?.font.match(/([\d.]+)px/)?.[1]; if (t.ctx && px) { t.ctx.font = `${/bold/i.test(stack) ? 700 : 400} ${px}px ${JP}`; t.lang = 'ja'; } return t; };
  if (typeof indexedDB === 'undefined') { done = true; return; }
  if (typeof draw !== 'function' || draw.length !== 3) return; done = true; let Image: (new (s: { width: number; height: number }, d: Uint8Array) => Glyph['bitmap']) | null = null;
  p._drawGlyph = function (entry, stack, id) {
    const k = `${stack}|${id}`; const old = Image && known.get(k);
    if (old && Image) return { id, bitmap: new Image(old.bitmap, new Uint8Array(old.bitmap.data)), metrics: old.metrics };
    const g = draw.call(this, entry, stack, id); Image ??= g.bitmap.constructor as unknown as typeof Image;
    if (!known.has(k) && g.bitmap.data.length === g.bitmap.width * g.bitmap.height) { known.set(k, { bitmap: { width: g.bitmap.width, height: g.bitmap.height, data: g.bitmap.data.slice() }, metrics: g.metrics }); fresh.set(k, { ...g, bitmap: known.get(k)!.bitmap }); clearTimeout(timer); timer = window.setTimeout(() => void save().catch(() => undefined), 3000); }
    return g;
  };
}
