// 経路検索(Transitous)に入っていないバスの便をさがす。時刻表そのものは返さず、頼まれた区間の便だけを返す
import { direct, hubs, linked } from '../_lib/bus.js';

const kept = new Map(); const ROOTS = ['/data/bus/'];
const loader = (env, url, root) => (path) => {
  const k = root + path; let p = kept.get(k); if (!p) { p = env.ASSETS.fetch(new URL(k, url)).then((r) => (r.ok && /json/.test(r.headers.get('content-type') ?? '') ? r.json() : null)).catch(() => null); kept.set(k, p); if (kept.size > 60) kept.delete(kept.keys().next().value); p.then((v) => { if (v === null) kept.delete(k); }); } return p;
};
const say = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': status === 200 ? 'private, max-age=600' : 'no-store' } });
/** 直通より10分以上早いか、歩く長さが10分以上短い乗り継ぎだけを残す */
function useful(l, d) {
  const ends = d.trips.map(([w, t, o]) => { const x = d.ways[w]; return { dep: t - x.wa * 60_000, arr: t + (o.at(-1) + x.wb) * 60_000, walk: x.wa + x.wb }; });
  return { ...l, joins: l.joins.filter(([a, t, , b, u, o]) => { const x = l.ways[a]; const y = l.ways[b]; const dep = t - x.wa * 60_000; const arr = u + (o.at(-1) + y.wb) * 60_000; return !ends.some((e) => e.dep >= dep - 300_000 && e.arr < arr + 600_000 && e.walk < x.wa + y.wb + 10); }) };
}
const spot = (s) => { const m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(s ?? ''); const p = m && { lat: +m[1], lon: +m[2] }; return p && p.lat > 20 && p.lat < 46 && p.lon > 122 && p.lon < 154 ? p : null; };
export async function onRequestGet({ env, request }) {
  const u = new URL(request.url); const q = u.searchParams; const from = spot(q.get('from')); const to = spot(q.get('to')); const at = spot(q.get('at')); const t0 = Number(q.get('t0')); const t1 = Number(q.get('t1')); const reach = q.get('far') === '1' ? 1500 : 1000; const kmh = Math.min(7, Math.max(2, Number(q.get('kmh')) || 4.8));
  if (!(t0 > 0 && t1 >= t0 && t1 - t0 <= 26 * 3_600_000) || !(at || (from && to))) return say({ error: 'bad' }, 400);
  const by = q.get('by') === 'arr' ? 'arr' : 'dep'; const via = q.get('via') === '1';
  // 直通が少ないときだけ、2本の乗り継ぎも調べる
  const both = async (load) => { const o = { from, to, t0, t1, kmh, reach, by }; const d = await direct(load, o); return via && d.trips.length < 6 ? [d, useful(await linked(load, o), d)] : [d]; };
  const each = await Promise.all(ROOTS.map((r) => { const load = loader(env, u, r); return at ? hubs(load, { at, side: q.get('side') === 'from' ? 'from' : 'to', t0, t1, kmh, reach }) : both(load); }));
  if (at) return say({ hubs: each.flat().sort((x, y) => y.n - x.n).slice(0, 6) });
  const out = { ways: [], trips: [], joins: [], feeds: [] }; for (const e of each.flat()) { const w = out.ways.length; const f = out.feeds.length; out.ways.push(...e.ways.map((x) => ({ ...x, i: x.i + f }))); out.trips.push(...(e.trips ?? []).map(([i, ...r]) => [i + w, ...r])); out.joins.push(...(e.joins ?? []).map(([i, t, o, j, ...r]) => [i + w, t, o, j + w, ...r])); out.feeds.push(...(e.feeds ?? [])); }
  return say(out);
}
