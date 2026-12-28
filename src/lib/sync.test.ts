import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
// @ts-expect-error 配信元で動くJavaScript
import { onRequest } from '../../functions/api/sync.js';
import { initialState } from './store';
import { idOf, newCode, readCode, seal, showCode, unseal } from './sync';

/** D1 と同じ呼び方で使える SQLite */
function d1() {
  const db = new DatabaseSync(':memory:');
  return { prepare: (sql: string) => { let v: (string | number)[] = []; const q = { bind: (...x: (string | number)[]) => { v = x; return q; }, first: async () => db.prepare(sql).get(...v) ?? null, run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...v).changes) } }) }; return q; } };
}
const id = 'a'.repeat(64); const data = 'x'.repeat(40);
const call = async (DB: unknown, method: string, x: { id?: string; body?: unknown; rev?: string; site?: string } = {}) => {
  const r: Response = await onRequest({ env: { DB }, request: new Request('https://e.test/api/sync', { method, headers: { 'x-sync-id': x.id ?? id, ...(x.rev ? { 'x-sync-rev': x.rev } : {}), ...(x.site ? { 'sec-fetch-site': x.site } : {}) }, body: x.body === undefined ? undefined : JSON.stringify(x.body) }) }); return [r.status, await r.json()];
};

describe('預かり所', () => {
  it('表がなくても作り、書いて読め、古い版からの上書きは断る', async () => {
    const DB = d1(); expect(await call(DB, 'GET')).toEqual([404, { error: 'none' }]); expect(await call(DB, 'PUT', { body: { base: 0, data } })).toEqual([200, { rev: 1 }]); expect(await call(DB, 'PUT', { body: { base: 0, data } })).toEqual([409, { error: 'conflict', rev: 1 }]);
    expect(await call(DB, 'PUT', { body: { base: 1, data: `${data}y` } })).toEqual([200, { rev: 2 }]); expect(await call(DB, 'PUT', { body: { base: 1, data } })).toEqual([409, { error: 'conflict', rev: 2 }]);
    expect(await call(DB, 'GET')).toEqual([200, { rev: 2, data: `${data}y` }]); expect(await call(DB, 'GET', { rev: '2' })).toEqual([200, { rev: 2 }]); expect(await call(DB, 'DELETE')).toEqual([200, { ok: true }]); expect(await call(DB, 'PUT', { body: { base: 2, data } })).toEqual([404, { error: 'none' }]);
  });
  it('設定前、よそのサイトから、形の違うものは受け付けない', async () => {
    const DB = d1(); expect((await call(undefined, 'GET'))[0]).toBe(503); expect((await call(DB, 'GET', { site: 'cross-site' }))[0]).toBe(403); expect((await call(DB, 'GET', { id: 'x' }))[0]).toBe(400);
    expect((await call(DB, 'PUT', { body: { base: 0, data: '<script>' } }))[0]).toBe(400); expect((await call(DB, 'PUT', { body: { base: 0, data: 'a'.repeat(1_500_000) } }))[0]).toBe(413); expect((await call(DB, 'POST', { body: {} }))[0]).toBe(405);
  });
  it('預かる件数に上限がある', async () => { const DB = d1(); for (let i = 0; i < 200; i++) await call(DB, 'PUT', { id: i.toString(16).padStart(64, '0'), body: { base: 0, data } }); expect((await call(DB, 'PUT', { body: { base: 0, data } }))[0]).toBe(507); });
});
describe('コードと暗号', () => {
  it('コードは写し間違えやすい文字とリンクを読める', () => { const c = newCode(); expect(c).toHaveLength(24); expect(readCode(showCode(c))).toBe(c); expect(readCode(` ${showCode(c).toLowerCase()} `)).toBe(c); expect(readCode(`https://e.test/#sync=${c}`)).toBe(c); expect(readCode('ABC')).toBeNull(); expect(readCode('O'.repeat(23) + 'l')).toBe('0'.repeat(23) + '1'); });
  it('同じコードでだけ開け、中身も鍵も外からは見えない', async () => {
    const c = newCode(); const s = { ...initialState(), trips: [{ id: 't', title: '秘密の旅', date: '2027-01-01', days: [{ id: 'd', start: 540, stops: [] }] }] }; const z = await seal(c, s); expect(z).toMatch(/^[\w-]+$/); expect(z).not.toContain('秘密');
    expect((await unseal(c, z))!.trips[0]!.title).toBe('秘密の旅'); expect(await unseal(newCode(), z)).toBeNull(); expect(await unseal(c, `${z.slice(0, -4)}AAAA`)).toBeNull(); expect(await idOf(c)).toMatch(/^[0-9a-f]{64}$/); expect(await idOf(c)).not.toContain(c.toLowerCase());
  });
});
