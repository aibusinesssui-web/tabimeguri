/** 端末どうしで記録をそろえるための預かり所。
 *  届くのは端末で暗号にした文字列だけで、ここでは中身を読めない。鍵は送られてこない。
 *  保存先は Cloudflare D1。Pages の設定で、変数名 DB として結び付ける。 */
const MAX = 1_400_000; const ROOM = 200; // 1件の大きさと、預かる件数の上限
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
const TABLE = 'CREATE TABLE IF NOT EXISTS vault (id TEXT PRIMARY KEY, rev INTEGER NOT NULL, data TEXT NOT NULL, at INTEGER NOT NULL)';

/** 表がまだなければ作り、もう一度試す */
async function ready(db, f) { try { return await f(); } catch (e) { if (!/no such table/i.test(String(e?.message ?? e))) throw e; await db.prepare(TABLE).run(); return f(); } }

export async function onRequest({ request, env }) {
  const site = request.headers.get('sec-fetch-site'); if (site && site !== 'same-origin') return reply({ error: 'origin' }, 403);
  const id = request.headers.get('x-sync-id') ?? ''; if (!/^[0-9a-f]{64}$/.test(id)) return reply({ error: 'id' }, 400);
  const db = env.DB; if (!db) return reply({ error: 'setup' }, 503);
  try {
    if (request.method === 'GET') {
      const row = await ready(db, () => db.prepare('SELECT rev, data FROM vault WHERE id = ?').bind(id).first()); if (!row) return reply({ error: 'none' }, 404);
      return reply(String(row.rev) === request.headers.get('x-sync-rev') ? { rev: row.rev } : { rev: row.rev, data: row.data });
    }
    if (request.method === 'PUT') {
      if (Number(request.headers.get('content-length') ?? 0) > MAX + 200) return reply({ error: 'size' }, 413);
      const text = await request.text(); if (text.length > MAX + 200) return reply({ error: 'size' }, 413);
      let j; try { j = JSON.parse(text); } catch { return reply({ error: 'body' }, 400); }
      const { base, data } = j ?? {}; if (!Number.isSafeInteger(base) || base < 0 || typeof data !== 'string' || !/^[\w-]{20,}$/.test(data)) return reply({ error: 'body' }, 400);
      // 読んでから書くまでの間に別の端末が書いていたら、上書きせずに断る
      const r = await ready(db, () => (base === 0
        ? db.prepare('INSERT INTO vault (id, rev, data, at) SELECT ?1, 1, ?2, ?3 WHERE (SELECT COUNT(*) FROM vault) < ?4 ON CONFLICT (id) DO NOTHING').bind(id, data, Date.now(), ROOM)
        : db.prepare('UPDATE vault SET rev = rev + 1, data = ?2, at = ?3 WHERE id = ?1 AND rev = ?4').bind(id, data, Date.now(), base)).run());
      if (r.meta.changes) return reply({ rev: base + 1 });
      const now = await db.prepare('SELECT rev FROM vault WHERE id = ?').bind(id).first(); return now ? reply({ error: 'conflict', rev: now.rev }, 409) : reply({ error: base === 0 ? 'full' : 'none' }, base === 0 ? 507 : 404);
    }
    if (request.method === 'DELETE') { await ready(db, () => db.prepare('DELETE FROM vault WHERE id = ?').bind(id).run()); return reply({ ok: true }); }
    return reply({ error: 'method' }, 405);
  } catch { return reply({ error: 'store' }, 500); }
}
