/** 公開の住所データ(町名ごとの番号と位置)を取り次ぐ。ファイルの一部だけを読む指定(Range)が、配信元では他サイトの画面から使えない端末があるため。
 *  受け取るのは都道府県名、市区町村名のファイル名だけで、番地は送られてこない */
const FROM = 'https://japanese-addresses-v2.geoloniamaps.com/api/ja';
const no = (status) => new Response(null, { status, headers: { 'cache-control': 'no-store' } });
export async function onRequestGet({ request }) {
  const path = decodeURIComponent(new URL(request.url).pathname).replace(/^\/api\/addr\/ja/, '');
  if (!/^(?:\.json|\/[一-龥]{2,4}[都道府県]\/[一-龥ぁ-んァ-ヶ々ー]{1,20}(?:\.json|-(?:住居表示|地番)\.txt))$/.test(path)) return no(404);
  const range = request.headers.get('range'); if (range && !/^bytes=\d{1,9}-\d{1,9}$/.test(range)) return no(416);
  try {
    const r = await fetch(FROM + encodeURI(path), { headers: { 'accept-encoding': 'identity', ...(range ? { range } : {}) }, signal: AbortSignal.timeout(12_000) }); if (!r.ok) return no(r.status === 404 ? 404 : 502);
    const h = { 'content-type': path.endsWith('.json') ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=86400, no-transform', 'x-content-type-options': 'nosniff', vary: 'range' };
    for (const k of ['content-range', 'content-length']) { const v = r.headers.get(k); if (v) h[k] = v; }
    return new Response(r.body, { status: r.status, headers: h });
  } catch { return no(502); }
}
