// 暗号にして分けて置いた、公開していない時刻表を開く。鍵(raw)と目次は _closed/ にあり、作るのは closed/seal.py
const WIDE = 2; const text = new TextEncoder(); const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const block = (cell) => { const [y, x] = cell.split('_').map(Number); return `t/${Math.floor(y / WIDE)}_${Math.floor(x / WIDE)}`; };
/** fetcher(ファイル名) は中身(ArrayBuffer)か null を返す。検索ごとに作り、開き終わった中身だけを棚(shelf)に置いて、次の検索でも使う */
export function chest(raw, fetcher, shelf = new Map(), keep = 60) {
  const b = bytes(raw); const aes = crypto.subtle.importKey('raw', b.slice(0, 32), 'AES-GCM', false, ['decrypt']); const mac = crypto.subtle.importKey('raw', b.slice(32), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const get = async (at) => {
    const n = [...new Uint8Array(await crypto.subtle.sign('HMAC', await mac, text.encode(`name\0${at}`)))].slice(0, 16).map((v) => v.toString(16).padStart(2, '0')).join('');
    const f = await fetcher(`${n}.bin`); if (!f) return null;
    const z = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: f.slice(0, 12), additionalData: text.encode(at) }, await aes, f.slice(12));
    return new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
  };
  const going = new Map(); const open = async (at) => {
    if (shelf.has(at)) { const v = shelf.get(at); shelf.delete(at); shelf.set(at, v); return v; }
    if (!going.has(at)) going.set(at, get(at).catch(() => null)); const v = await going.get(at); if (v !== null) { shelf.set(at, v); while (shelf.size > keep) shelf.delete(shelf.keys().next().value); } return v;
  };
  return async (kind, k) => (kind === 'p' ? open(`p/${k}`) : (await open(block(k)))?.[k] ?? null);
}
