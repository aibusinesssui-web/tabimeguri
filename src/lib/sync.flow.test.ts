import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error 配信元で動くJavaScript
import { onRequest } from '../../functions/api/sync.js';
import type { SpotCopy, State } from './store';

/** サーバー1つと、保存場所が別々の端末を並べて、実際の手順のまま動かす */
const spot = (id: string, area = ''): SpotCopy => ({ id, name: id, lat: 35, lon: 135, genre: 'temple', group: 'temple', area, pop: 0, stay: 60 });
const KEY = 'tabimeguri:v1';
function server() {
  const db = new DatabaseSync(':memory:'); const log: string[] = [];
  const DB = { prepare: (sql: string) => { let v: (string | number)[] = []; const q = { bind: (...x: (string | number)[]) => { v = x; return q; }, first: async () => db.prepare(sql).get(...v) ?? null, run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...v).changes) } }) }; return q; } };
  return { log, ask: async (init: RequestInit) => { const r: Response = await onRequest({ env: { DB }, request: new Request('https://e.test/api/sync', init) }); log.push(`${init.method} ${r.status}`); return r; } };
}
type Net = ReturnType<typeof server>;
function disk() { const m = new Map<string, string>(); let max = Infinity; let only = KEY; return { m, limit: (n: number, k = KEY) => { max = n; only = k; }, getItem: (k: string) => m.get(k) ?? null, removeItem: (k: string) => void m.delete(k), setItem: (k: string, v: string) => { if (v.length > max && k === only) throw new Error('QuotaExceededError'); m.set(k, v); } }; }
/** 端末(またはタブ)を開く。同じ disk を渡せば同じブラウザの別のタブになる */
async function open(net: Net, d = disk()) {
  let lose = false; const use = () => { vi.stubGlobal('localStorage', d); vi.stubGlobal('fetch', async (_: string, init: RequestInit) => { const r = await net.ask(init); if (lose && init.method === 'PUT') throw new TypeError('network'); return r; }); };
  vi.resetModules(); use(); const sync = await import('./sync'); const store = await import('./store'); sync.startSync();
  const on = <T>(f: () => T) => { use(); return f(); };
  return { d, store, state: () => store.getState(), do: (f: (a: typeof store.actions) => void) => on(() => f(store.actions)), sync: () => on(() => sync.syncNow()), join: (c: string | null) => on(() => sync.connect(c)), code: () => (JSON.parse(d.getItem('tabimeguri:sync')!) as { code: string }).code, lose: (x: boolean) => { lose = x; } };
}
vi.stubGlobal('document', { visibilityState: 'hidden', addEventListener: () => undefined }); vi.stubGlobal('window', { addEventListener: () => undefined, setTimeout: () => 0 }); vi.stubGlobal('addEventListener', () => undefined); vi.stubGlobal('setInterval', () => 0);
const names = (s: State) => Object.keys(s.marks).sort().join(); afterEach(() => vi.clearAllMocks());

describe('同期の手順', () => {
  it('記録の本体だけが壊れても、別の端末の記録は消えず、この端末にも戻る', async () => {
    for (const bad of [null, '{"v":1,"marks":{"a']) {
      const net = server(); const a = await open(net); a.do((x) => { x.toggleWant(spot('a')); x.addTrip('旅', '2027-01-01', 1); }); expect(await a.join(null)).toBeNull(); const b = await open(net); expect(await b.join(a.code())).toBeNull();
      if (bad === null) a.d.removeItem(KEY); else a.d.setItem(KEY, bad); const again = await open(net, a.d); await again.sync(); await b.sync(); expect(names(b.state())).toBe('a'); expect(b.state().trips).toHaveLength(1); expect(names(again.state())).toBe('a');
    }
  });
  it('背景で止まっていた古いタブが、別のタブで足した記録を消さない', async () => {
    const net = server(); const a = await open(net); a.do((x) => x.toggleWant(spot('a'))); await a.join(null); const old = await open(net, a.d); a.do((x) => x.toggleWant(spot('b'))); await a.sync(); await old.sync(); await a.sync(); expect(names(JSON.parse(a.d.getItem(KEY)!) as State)).toBe('a,b'); expect(names(old.state())).toBe('a,b');
  });
  it('送った返事だけが届かなくても、旅程は二重にならず、消した場所も戻らない', async () => {
    const net = server(); const a = await open(net); let id = ''; a.do((x) => { id = x.addTrip('旅', '2027-01-01', 1); }); await a.join(null); a.lose(true);
    a.do((x) => { x.editTrip(id, (t) => ({ ...t, title: '旅1' })); x.toggleWant(spot('a')); }); await a.sync(); a.do((x) => { x.editTrip(id, (t) => ({ ...t, title: '旅2' })); x.toggleWant(spot('a')); }); a.lose(false); await a.sync();
    expect(a.state().trips.map((t) => t.title)).toEqual(['旅2']); expect(names(a.state())).toBe('');
  });
  it('端末に保存できなかった記録を、消したものとして送らない', async () => {
    const net = server(); const a = await open(net); a.do((x) => { for (let i = 0; i < 30; i++) x.toggleWant(spot(`s${i}`)); }); await a.join(null); const b = await open(net); b.do((x) => x.toggleWant(spot('b'))); b.d.limit(1500); await b.join(a.code());
    b.d.limit(Infinity); const again = await open(net, b.d); await again.sync(); await a.sync(); expect(Object.keys(a.state().marks).length).toBeGreaterThanOrEqual(30);
  });
  it('同じ場所の写しが端末で違っても、書き直し合いが続かない', async () => {
    const net = server(); const a = await open(net); a.do((x) => x.toggleWant(spot('a', '京都市'))); await a.join(null); const b = await open(net); b.do((x) => x.toggleWant(spot('a', '京都府京都市'))); await b.join(a.code()); for (let i = 0; i < 3; i++) { await a.sync(); await b.sync(); } net.log.length = 0; for (let i = 0; i < 3; i++) { await a.sync(); await b.sync(); } expect(net.log.filter((x) => x.startsWith('PUT'))).toEqual([]);
  });
  it('「行きたい」と「興味なし」は、新しいほうだけが残る', async () => {
    const net = server(); const a = await open(net); await a.join(null); const b = await open(net); await b.join(a.code()); a.do((x) => x.toggleWant(spot('a'))); await new Promise((r) => setTimeout(r, 5)); b.do((x) => x.toggleHide(spot('a'))); await a.sync(); await b.sync(); await a.sync(); for (const d of [a, b]) { expect(d.state().marks.a!.want).toBeUndefined(); expect(d.state().marks.a!.hide).toBeTruthy(); }
  });
  it('保存容量が足りないときは「つながった」とせず、預けたものも残さない', async () => {
    for (const k of ['tabimeguri:sync-base', 'tabimeguri:sync']) { const net = server(); const a = await open(net); a.do((x) => x.toggleWant(spot('a'))); a.d.limit(10, k); expect(await a.join(null)).toBe('space'); expect(net.log.at(-1)).toBe('DELETE 200'); expect([a.d.getItem('tabimeguri:sync'), a.d.getItem('tabimeguri:sync-base')]).toEqual([null, null]); a.d.limit(Infinity); expect(await a.join(null)).toBeNull(); expect(names(a.state())).toBe('a'); }
  });
  it('保存できない間は止まり、空きができたら続きから合う', async () => {
    const net = server(); const a = await open(net); await a.join(null); const b = await open(net); await b.join(a.code()); a.do((x) => x.toggleWant(spot('a'))); await a.sync(); b.d.limit(10); await b.sync(); expect(JSON.parse(b.d.getItem(KEY)!).marks).toEqual({}); b.d.limit(Infinity); await b.sync(); await a.sync(); expect(names(JSON.parse(b.d.getItem(KEY)!) as State)).toBe('a'); expect(names(a.state())).toBe('a');
  });
});
