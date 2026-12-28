/** 公式サイトのページを取り次ぐ。ブラウザは他サイトの文章を直接読めないため。
 *  読めるのは収録スポットの公式サイト(data/sites.txt)だけで、robots.txt が断っているページは読まない。
 *  同じページは12時間は取り直さず、相手のサイトに負担をかけない。 */
const UA = 'Mozilla/5.0 (compatible; TravelPlannerBot/1.0)'; const BOT = 'travelplannerbot'; const MAX = 3_000_000;
const no = (error, status) => new Response(JSON.stringify({ error }), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
const bare = (h) => h.toLowerCase().replace(/^www\d?\./, '');
const plain = (u) => /^https?:$/.test(u.protocol) && !u.port && !u.username && /^[a-z0-9.-]+\.[a-z][a-z0-9-]+$/i.test(u.hostname) && !/\.(?:local|internal|localhost|arpa)$/i.test(u.hostname);

/** robots.txt の規則。自分あての段落があればそれを、なければ全員あてを使い、いちばん長く一致したものに従う */
export function allowed(txt, path) {
  const sets = {}; let who = []; let open = false;
  for (const raw of txt.split(/\r?\n/).slice(0, 2000)) {
    const m = raw.replace(/#.*/, '').match(/^\s*(user-agent|allow|disallow)\s*:\s*(.*?)\s*$/i); if (!m) continue; const k = m[1].toLowerCase();
    if (k === 'user-agent') { if (!open) who = []; who.push(m[2].toLowerCase()); open = true; for (const w of who) sets[w] ??= []; continue; }
    open = false; if (m[2]) for (const w of who) sets[w].push([k === 'allow', m[2]]);
  }
  const mine = Object.keys(sets).find((w) => w !== '*' && w && BOT.includes(w)); let best = [true, -1];
  for (const [ok, rule] of sets[mine ?? '*'] ?? []) {
    const rx = new RegExp(`^${rule.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*+/g, '.*').replace(/\\\$$/, '$')}`);
    if (rx.test(path) && (rule.length > best[1] || (rule.length === best[1] && ok))) best = [ok, rule.length];
  }
  return best[0];
}

const get = (u, ttl, ms) => fetch(u, { redirect: 'manual', headers: { 'user-agent': UA, 'accept-language': 'ja', accept: 'text/html,*/*;q=0.5' }, signal: AbortSignal.timeout(ms), cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': ttl, '300-399': 3600, '400-599': 0 } } });
async function robots(u, memo) {
  memo[u.origin] ??= (async () => {
    try { let r = await get(`${u.origin}/robots.txt`, 86400, 5000); const to = r.headers.get('location'); if (r.status >= 300 && r.status < 400 && to) { const n = new URL(to, u); if (plain(n)) r = await get(n.href, 86400, 5000); }
      return r.status >= 500 ? 'User-agent: *\nDisallow: /' : r.ok && !/html/i.test(r.headers.get('content-type') ?? '') ? (await r.text()).slice(0, 200_000) : ''; } catch { return ''; }
  })();
  return allowed(await memo[u.origin], u.pathname + u.search);
}
async function open(start, memo) {
  let u = start;
  for (let i = 0; i < 5; i++) {
    if (!plain(u)) return { error: 'address' }; if (!(await robots(u, memo))) return { error: 'robots' };
    const r = await get(u.href, 43_200, 9000); const to = r.headers.get('location');
    if (r.status >= 300 && r.status < 400 && to) { u = new URL(to, u); continue; }
    return { r, u };
  }
  return { error: 'redirect' };
}

let list;
export async function onRequestGet({ request, env }) {
  const from = request.headers.get('sec-fetch-site'); if (from && from !== 'same-origin') return no('origin', 403);
  const q = new URL(request.url).searchParams; let site; let page;
  try { site = new URL(q.get('u') ?? ''); page = q.get('p') ? new URL(q.get('p')) : null; } catch { return no('address', 400); }
  if (!plain(site) || (page && !plain(page))) return no('address', 400);
  list ??= env.ASSETS.fetch(new URL('/data/sites.txt', request.url)).then((r) => (r.ok ? r.text() : '')).catch(() => ''); const known = await list; if (!known) list = undefined;
  if (!known.includes(`\n${site.hostname.toLowerCase()}\n`)) return no('unknown', 403);
  try {
    const memo = {};
    // 中のページは、公式サイトと同じ場所(転送先を含む)にあるものだけ
    if (page && bare(page.hostname) !== bare(site.hostname)) { const x = await open(site, memo); if (!x.u || bare(x.u.hostname) !== bare(page.hostname)) return no('outside', 403); }
    const x = await open(page ?? site, memo); if (x.error) return no(x.error, 403);
    const type = x.r.headers.get('content-type') ?? '';
    if (!x.r.ok || !x.r.body) return no('upstream', 502); if (type && !/html|xml|text\/plain/i.test(type)) return no('type', 415); if (Number(x.r.headers.get('content-length') ?? 0) > MAX) return no('size', 413);
    let n = 0; const cut = new TransformStream({ transform(b, c) { n += b.byteLength; if (n > MAX) c.terminate(); else c.enqueue(b); } });
    return new Response(x.r.body.pipeThrough(cut), { headers: { 'content-type': 'application/octet-stream', 'x-site-type': type.replace(/[^\x20-\x7e]/g, ''), 'x-site-url': x.u.href, 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox", 'cache-control': 'private, max-age=43200' } });
  } catch { return no('upstream', 502); }
}
