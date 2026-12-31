// 経路検索(Transitous)に入っていないバスの便をさがす。時刻表そのものは返さず、頼まれた区間の便だけを返す
import { direct, hubs, linked, overlay } from '../_lib/bus.js';
import { chest } from '../_lib/shut.js';

const kept = new Map(); const ROOTS = ['/data/bus/'];
const loader = (env, url, root) => (path) => {
  const k = root + path; let p = kept.get(k); if (!p) { p = env.ASSETS.fetch(new URL(k, url)).then((r) => (r.ok && /json/.test(r.headers.get('content-type') ?? '') ? r.json() : null)).catch(() => null); kept.set(k, p); if (kept.size > 60) kept.delete(kept.keys().next().value); p.then((v) => { if (v === null) kept.delete(k); }); } return p;
};
/** 公開していない路線。目次(bus.js)と鍵(key.js)と合言葉の控え(pass.js)は公開用のリポジトリにはなく、そのときは無いものとして動く */
const closed = async () => { try { return [(await import('../_closed/bus.js')).default, (await import('../_closed/pass.js')).default, (await import('../_closed/key.js')).default]; } catch { return null; } };
const sha = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
/** 合言葉が合っているときだけ、公開していない路線のデータを返す */
const shelf = new Map(); async function opened(request, env, url) { const w = (request.headers.get('x-pass') ?? '').toLowerCase().replace(/[^a-z0-9]/g, ''); if (w.length < 12 || w.length > 60) return null; const c = await closed(); if (!c || (await sha(w)) !== c[1]) return null;
  const read = chest(c[2], (n) => env.ASSETS.fetch(new URL(`/data/shut/${n}`, url)).then((r) => (r.ok ? r.arrayBuffer() : null)), shelf); return { ...c[0], read }; }
const say = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': status === 200 ? 'private, max-age=600' : 'no-store', vary: 'x-pass' } });
/** 直通より10分以上早いか、歩く長さが10分以上短い乗り継ぎだけを残す */
function useful(l, d) {
  const ends = d.trips.map(([w, t, o]) => { const x = d.ways[w]; return { dep: t - x.wa * 60_000, arr: t + (o.at(-1) + x.wb) * 60_000, walk: x.wa + x.wb }; });
  return { ...l, joins: l.joins.filter(([a, t, , b, u, o]) => { const x = l.ways[a]; const y = l.ways[b]; const dep = t - x.wa * 60_000; const arr = u + (o.at(-1) + y.wb) * 60_000; return !ends.some((e) => e.dep >= dep - 300_000 && e.arr < arr + 600_000 && e.walk < x.wa + y.wb + 10); }) };
}
const spot = (s) => { const m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(s ?? ''); const p = m && { lat: +m[1], lon: +m[2] }; return p && p.lat > 20 && p.lat < 46 && p.lon > 122 && p.lon < 154 ? p : null; };
export async function onRequestGet({ env, request }) {
  const u = new URL(request.url); const q = u.searchParams; const more = await opened(request, env, u);
  if (q.get('open') === '1') return new Response(JSON.stringify(more ? { lines: Object.values(more.feeds).map((f) => f.n), full: Object.values(more.feeds).flatMap((f) => (Array.isArray(f.f) ? f.f : f.f ? [f.o] : [])) } : { error: 'pass' }), { status: more ? 200 : 403, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  const from = spot(q.get('from')); const to = spot(q.get('to')); const at = spot(q.get('at')); const t0 = Number(q.get('t0')); const t1 = Number(q.get('t1')); const reach = q.get('far') === '1' ? 1500 : 1000; const kmh = Math.min(7, Math.max(2, Number(q.get('kmh')) || 4.8));
  if (!(t0 > 0 && t1 >= t0 && t1 - t0 <= 26 * 3_600_000) || !(at || (from && to))) return say({ error: 'bad' }, 400);
  const by = q.get('by') === 'arr' ? 'arr' : 'dep'; const via = q.get('via') === '1';
  // 直通が少ないか、直通だと長く歩くとき(ロープウェイの乗り場まで駅から歩くなど)だけ、2本の乗り継ぎも調べる
  const both = async (load) => { const o = { from, to, t0, t1, kmh, reach, by }; const d = await direct(load, o); if (!via || d.trips.filter(([w]) => d.ways[w].wa + d.ways[w].wb < 15).length >= 6) return [d]; const l = useful(await linked(load, o), d);
    // 時間の幅より後に出る直通のほうが楽な乗り継ぎ(乗り換えで長く待つものなど)も外す
    const late = by === 'dep' ? Math.max(0, ...l.joins.map((x) => x[4])) : 0; return [d, late > t1 ? useful(l, await direct(load, { ...o, t0: t1, t1: late })) : l]; };
  const each = await Promise.all(ROOTS.map((r) => { const plain = loader(env, u, r); const load = more && r === ROOTS[0] ? overlay(plain, more) : plain; return at ? hubs(load, { at, side: q.get('side') === 'from' ? 'from' : 'to', t0, t1, kmh, reach }) : both(load); }));
  if (at) return say({ hubs: each.flat().sort((x, y) => y.n - x.n).slice(0, 6) });
  const out = { ways: [], trips: [], joins: [], feeds: [] }; for (const e of each.flat()) { const w = out.ways.length; const f = out.feeds.length; out.ways.push(...e.ways.map((x) => ({ ...x, i: x.i + f }))); out.trips.push(...(e.trips ?? []).map(([i, ...r]) => [i + w, ...r])); out.joins.push(...(e.joins ?? []).map(([i, t, o, j, ...r]) => [i + w, t, o, j + w, ...r])); out.feeds.push(...(e.feeds ?? [])); }
  return say(out);
}
