/* 圏外でも開けるようにする係。ビルドのときに、版の番号とファイルの一覧が入る(vite.config.ts) */
const BUILD = '__BUILD__'; const CORE = __CORE__; const ASSETS = new Set(__ASSETS__);
const APP = `app-${BUILD}`; const DATA = 'data'; const FONT = 'fonts'; const MAP = 'saved-map'; const INFO = 'info'; const PHOTO = 'photos'; const SEEN = 'seen-map'; const FIND = 'find';

self.addEventListener('install', (e) => e.waitUntil(caches.open(APP).then((c) => c.addAll(CORE.map((u) => new Request(u, { cache: 'reload' }))))));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('app-') && k !== APP) await caches.delete(k);
  const f = await caches.open(FONT); for (const r of await f.keys()) { const u = new URL(r.url); if (u.origin === location.origin && !ASSETS.has(u.pathname.split('/').pop())) await f.delete(r); }
  await self.clients.claim();
  // 初めて開いた回は、この係が動く前にデータを読み終えている。次に圏外で開けるよう、ここで控える
  const d = await caches.open(DATA); for (const f of ['spots', 'curated', 'stations']) { const u = new URL(`./data/${f}.json`, location.href).href; if (!(await d.match(u))) { const r = await fetch(u).catch(() => null); if (r?.ok) await d.put(u, r); } }
})()));

const late = (ms) => new Promise((_, no) => setTimeout(() => no(new Error('late')), ms));
const keep = async (name, key, r, max) => { const c = await caches.open(name); await c.put(key, r); if (max) { const k = await c.keys(); for (const x of k.slice(0, Math.max(0, k.length - max))) await c.delete(x); } };
const from = async (name, key) => (await caches.open(name)).match(key);
/** まず通信し、遅いか失敗なら控えを出す。控えがなければ通信を待つ */
async function fresh(e, name, ms, max) {
  const net = fetch(e.request).then((r) => { if (r.ok) e.waitUntil(keep(name, e.request, r.clone(), max).catch(() => undefined)); return r; }); net.catch(() => undefined);
  try { const r = await Promise.race([net, late(ms)]); if (r.ok) return r; return (await from(name, e.request)) ?? r; } catch { return (await from(name, e.request)) ?? net; }
}
/** 控えがあれば出す。なければ通信して控える */
async function first(e, name, req = e.request, max) {
  const old = await from(name, e.request); if (old) return old;
  const r = await fetch(req); if (r.ok) e.waitUntil(keep(name, e.request, r.clone(), max).catch(() => undefined)); return r;
}

/** 一度見た地図は、次からすぐ出す。版(v)が変わっていたら、出したあとで新しいものに替えておく */
async function seen(e, key, v) {
  const old = await from(SEEN, key);
  const net = async () => { const r = await fetch(e.request); if (r.ok && r.type !== 'opaque') e.waitUntil(store(key, v, r.clone()).catch(() => undefined)); return r; };
  if (!old) return net(); if (old.headers.get('x-v') !== v) e.waitUntil(net().catch(() => undefined)); return old;
}
async function store(key, v, r) {
  const c = await caches.open(SEEN); await c.put(key, new Response(await r.blob(), { headers: { 'content-type': r.headers.get('content-type') ?? '', 'x-v': v } }));
  if (Math.random() < 0.03) { // この係は途中で止められて数を覚えていられないので、ときどき片付ける
    const k = await c.keys(); for (const x of k.slice(0, Math.max(0, k.length - 700))) await c.delete(x); }
}
/** 控えが新しければすぐ出し、裏で更新する。古ければ通信を先にする */
async function quick(e, name, age) {
  const c = await caches.open(name); const at = Number(await (await c.match(`${e.request.url}?at`))?.text() ?? 0); const old = Date.now() - at < age ? await c.match(e.request) : undefined;
  const mark = () => c.put(`${e.request.url}?at`, new Response(String(Date.now()))).catch(() => undefined);
  if (old) { e.waitUntil(fetch(e.request).then(async (r) => { if (r.ok) { await c.put(e.request, r); await mark(); } }).catch(() => undefined)); return old; }
  const r = await fresh(e, name, 5000, 500); if (r.ok) e.waitUntil(mark()); return r;
}

self.addEventListener('fetch', (e) => {
  const { request: q } = e; if (q.method !== 'GET') return; const u = new URL(q.url);
  if (u.origin === location.origin) {
    if (q.mode === 'navigate') { if (u.pathname === new URL('./', location.href).pathname) e.respondWith((async () => { try { const r = await Promise.race([fetch(q), late(4000)]); if (r.ok) return r; } catch { /* 控えを出す */ } return (await from(APP, './')) ?? fetch(q); })()); return; }
    if (u.pathname.includes('/assets/') || CORE.includes(`.${u.pathname}`)) { e.respondWith((async () => (await from(APP, q)) ?? (u.pathname.endsWith('.woff2') ? first(e, FONT) : fetch(q)))()); return; }
    // 全国の場所を探すためのデータ。一覧は新しいものを先にし、ほかは版の番号が付いて変わらないので、控えがあればそのまま使う
    if (u.pathname.includes('/data/find/')) { e.respondWith(u.pathname.endsWith('/index.json') ? fresh(e, FIND, 2500) : first(e, FIND, q, 240)); return; }
    // データは控えをすぐ出し、裏で新しいものに替えておく(次に開いたときに反映)
    if (u.pathname.includes('/data/') && u.pathname.endsWith('.json')) e.respondWith((async () => {
      const old = await from(DATA, q); const net = fetch(q, { cache: 'no-cache' }).then(async (r) => { if (r.ok) await keep(DATA, q, r.clone()).catch(() => undefined); return r; });
      if (old) { e.waitUntil(net.catch(() => undefined)); return old; } return net;
    })());
    return;
  }
  if (u.hostname === 'tiles.openfreemap.org') {
    // 地図の版が新しくなっても、保存した地図は場所の番号で引ける
    const t = u.pathname.match(/^\/planet\/[^/]+\/(\d+\/\d+\/\d+)\.pbf$/);
    if (t) e.respondWith((async () => (await from(MAP, `https://${u.hostname}/saved/${t[1]}`)) ?? seen(e, `https://${u.hostname}/seen/${t[1]}`, u.pathname.split('/')[2]))());
    else if (u.pathname === '/planet') e.respondWith(quick(e, INFO, 2 * 864e5));
    else if (u.pathname.startsWith('/fonts/')) e.respondWith(first(e, FONT));
    return;
  }
  if (u.hostname === 's3.amazonaws.com' || u.hostname === 'tiles.maps.eox.at' || (u.hostname === 'cyberjapandata.gsi.go.jp' && q.mode === 'cors')) { e.respondWith(seen(e, q.url, '1')); return; }
  if (u.hostname === 'ja.wikipedia.org' || u.hostname === 'commons.wikimedia.org') { e.respondWith(quick(e, INFO, 7 * 864e5)); return; } // 説明と写真の一覧。一度見た場所はすぐ出し、裏で新しくする
  if (u.hostname === 'upload.wikimedia.org' || u.hostname === 'thumb.wikimedia.org') e.respondWith((async () => (await from(MAP, q.url)) ?? first(e, PHOTO, new Request(q.url, { mode: 'cors', credentials: 'omit' }), 300))().catch(() => Response.error()));
});
