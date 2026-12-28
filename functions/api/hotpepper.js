/** ホットペッパーグルメの検索を取り次ぐ。相手がブラウザからの直接の呼び出しに対応していないため。
 *  キーは利用者の端末から送られたものをそのまま使い、ここには保存も記録もしない。 */
const PASS = { lat: /^\d{2}(\.\d{1,6})?$/, lng: /^\d{3}(\.\d{1,6})?$/, range: /^[1-5]$/, count: /^\d{1,3}$/, is_open_time: /^(now|\d{2}:\d{2})$/, lunch: /^1$/, private_room: /^1$/, child: /^1$/, parking: /^1$/ };
const reply = (body, status = 200) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });

export async function onRequestGet({ request }) {
  const site = request.headers.get('sec-fetch-site'); if (site && site !== 'same-origin') return reply({ error: 'origin' }, 403);
  const key = request.headers.get('x-hotpepper-key') ?? ''; if (!/^[\w-]{8,64}$/.test(key)) return reply({ error: 'key' }, 400);
  const from = new URL(request.url).searchParams; const q = new URLSearchParams({ key, format: 'json' });
  for (const [k, ok] of Object.entries(PASS)) { const v = from.get(k); if (v === null) continue; if (!ok.test(v)) return reply({ error: k }, 400); q.set(k, v); }
  if (!q.has('lat') || !q.has('lng')) return reply({ error: 'lat' }, 400);
  try {
    const r = await fetch(`https://webservice.recruit.co.jp/hotpepper/gourmet/v1/?${q}`, { signal: AbortSignal.timeout(9000) });
    return r.ok ? reply(await r.text()) : reply({ error: 'upstream' }, 502);
  } catch { return reply({ error: 'upstream' }, 502); }
}
