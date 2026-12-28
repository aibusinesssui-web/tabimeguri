import { useSyncExternalStore } from 'react';
import { key, merge, shared } from './merge';
import { actions, getState, lostAtStart, parseState, parseText, refresh, subscribe as onStore, type State } from './store';

/** 端末どうしの同期。記録は端末の中で暗号にしてから預ける。合言葉になるコードはサーバーに送らない */
const CONF = 'tabimeguri:sync'; const BASE = 'tabimeguri:sync-base';
const ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; const LEN = 24;
export type Trouble = 'setup' | 'net' | 'none' | 'gone' | 'key' | 'full' | 'size' | 'space';
/** sent は、預けようとした中身の印。返事が届かなかったとき、自分が送ったものだと見分ける */
interface Conf { code: string; rev: number; at: number; sent?: string }
export interface SyncView { code: string | null; at: number; busy: boolean; trouble: Trouble | null }

export const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(LEN)), (n) => ABC[n % 32]).join('');
/** 手で写したコードも、送られてきたリンクも読む。まぎらわしい文字は読み替える */
export function readCode(text: string): string | null {
  const t = (/#sync=([^&\s]+)/.exec(text)?.[1] ?? text).normalize('NFKC').toUpperCase().replace(/[\s\-ー‐–—]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1'); return t.length === LEN && [...t].every((c) => ABC.includes(c)) ? t : null;
}
export const showCode = (c: string) => c.match(/.{4}/g)!.join('-');
export const syncLink = (c: string) => `${location.origin}${location.pathname}#sync=${c}`;

const utf = new TextEncoder(); const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (n) => n.toString(16).padStart(2, '0')).join('');
export const idOf = async (code: string) => hex(await crypto.subtle.digest('SHA-256', utf.encode(`sync-id:${code}`)));
async function secret(code: string) {
  const k = await crypto.subtle.importKey('raw', utf.encode(code), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: utf.encode('sync-key') }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const through = async (b: Uint8Array<ArrayBuffer>, s: CompressionStream | DecompressionStream) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(s)).arrayBuffer());
const to64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, ''); };
const from64 = (t: string) => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
export async function seal(code: string, s: State): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12)); const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await secret(code), await through(utf.encode(JSON.stringify(s)), new CompressionStream('gzip'))));
  const out = new Uint8Array(12 + body.length); out.set(iv); out.set(body, 12); return to64(out);
}
export async function unseal(code: string, t: string): Promise<State | null> {
  try { const b = from64(t); const z = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, await secret(code), b.slice(12))); return parseText(new TextDecoder().decode(await through(z, new DecompressionStream('gzip')))); } catch { return null; }
}

let conf: Conf | null = null; let view: SyncView = { code: null, at: 0, busy: false, trouble: null }; const subs = new Set<() => void>();
const show = (p: Partial<SyncView>) => { view = { ...view, ...p }; subs.forEach((f) => f()); };
export const useSync = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => view);
function readConf() { try { const j = JSON.parse(localStorage.getItem(CONF) ?? 'null') as Conf | null; conf = j && readCode(String(j.code)) && Number.isSafeInteger(j.rev) ? j : null; } catch { conf = null; } }
const readBase = (): State | null => { try { const t = localStorage.getItem(BASE); return t ? parseText(t) : null; } catch { return null; } };
/** 端末に書けてから、つながった扱いにする */
function write(c: Conf, base?: State) {
  try { if (base) localStorage.setItem(BASE, JSON.stringify(base)); localStorage.setItem(CONF, JSON.stringify(c)); } catch { if (!conf) forget(); throw new Stop('space'); } conf = c;
}
function keep(c: Conf, base: State) { write({ code: c.code, rev: c.rev, at: c.at }, base); show({ code: c.code, at: c.at, trouble: null }); }
function forget(trouble: Trouble | null = null) { conf = null; try { localStorage.removeItem(CONF); localStorage.removeItem(BASE); } catch { /* 次に開いたときにやり直す */ } show({ code: null, at: 0, trouble }); }

class Stop extends Error { constructor(readonly why: Trouble) { super(why); } }
async function call(method: string, id: string, x: { rev?: number; body?: unknown } = {}): Promise<{ status: number; rev: number; data?: string }> {
  let r: Response; try { r = await fetch('/api/sync', { method, cache: 'no-store', headers: { 'x-sync-id': id, ...(x.rev ? { 'x-sync-rev': String(x.rev) } : {}), ...(x.body ? { 'content-type': 'application/json' } : {}) }, body: x.body ? JSON.stringify(x.body) : undefined, signal: AbortSignal.timeout(20_000) }); } catch { throw new Stop('net'); }
  const j = (await r.json().catch(() => null)) as { rev?: number; data?: string; error?: string } | null; if (!j) throw new Stop(r.ok ? 'setup' : 'net');
  if (r.ok || r.status === 409 || (r.status === 404 && j.error === 'none')) return { status: r.status, rev: j.rev ?? 0, data: j.data };
  throw new Stop(j.error === 'setup' ? 'setup' : r.status === 507 ? 'full' : r.status === 413 ? 'size' : 'net');
}
const print = async (s: State) => hex(await crypto.subtle.digest('SHA-256', utf.encode(key(s))));
const mineNow = () => parseState(getState())!; // 書き出しと同じ形にそろえて比べる

/** 1回分の同期。まず向こうの新しい記録を取り込み、こちらに違いがあれば預ける */
async function round(c: Conf, first: 'make' | 'join' | null) {
  const id = await idOf(c.code); let { rev } = c; let base = first ? null : readBase();
  // 本体が失われていたら、控えとの違いを「消した」とみなさず、初めてつなぐときと同じように合わせる
  const ready = () => { const r = refresh(); if (r === 'full') throw new Stop('space'); if (r === 'lost') base = null; if (!base) rev = 0; return r === 'ok'; }; ready();
  for (let i = 0; i < 5; i++) {
    const got = await call('GET', id, { rev }); if (got.status === 404 && first !== 'make') throw new Stop(first === 'join' ? 'none' : 'gone');
    if (got.status === 200 && !got.data && got.rev !== rev) throw new Stop('net');
    let theirs = base; if (got.data) { theirs = await unseal(c.code, got.data); if (!theirs) throw new Stop('key'); }
    if (conf !== c && !first) return; // 待っている間に同期をやめていた
    if (!ready() && !got.data && got.status === 200) continue; // 待っている間に本体が失われた。全部を受け取り直す
    if (got.data && c.sent && theirs && (await print(shared(theirs))) === c.sent) { base = shared(theirs); if (conf !== c && !first) return; } // 返事が届かなかっただけで、自分が送ったもの
    const mine = mineNow(); const next = theirs && got.data ? merge(base, mine, theirs) : mine;
    if (key(next) !== key(mine)) { if (!actions.restore(next)) throw new Stop('space'); }
    // 取り込みが済んだことを先に残す。このあと送れなくても、次に同じ違いを二重に取り込まないため
    if (theirs && got.data) { keep({ ...c, rev: got.rev, at: c.at || Date.now() }, shared(theirs)); c = conf!; first = null; }
    const send = shared(next); if (theirs && key(send) === key(shared(theirs))) { keep({ ...c, rev: got.rev, at: Date.now() }, send); return; }
    const body = await seal(c.code, send); const sent = await print(send); if (conf !== c && !first) return; if (!first) { write({ ...c, sent }); c = conf!; }
    const put = await call('PUT', id, { body: { base: got.status === 404 ? 0 : got.rev, data: body } });
    if (put.status === 200) { if (conf !== c && !first) return; keep({ ...c, rev: put.rev, at: Date.now() }, send); return; }
    base = theirs ? shared(theirs) : null; rev = base ? got.rev : 0; if (first === 'make') first = 'join'; // 先を越されたら、取り込んだところからやり直す
  }
  throw new Stop('net');
}
let running: Promise<void> | null = null; let again = false;
function run(c: Conf, first: 'make' | 'join' | null = null): Promise<void> {
  const job = async () => { show({ busy: true }); try { await round(c, first); } catch (e) { const why = e instanceof Stop ? e.why : 'net'; if (why === 'gone') forget('gone'); else show({ trouble: why }); if (first && !conf) throw e; } finally { show({ busy: false }); } };
  const one = () => (navigator.locks ? navigator.locks.request('tabimeguri-sync', async () => { if (!first) { readConf(); if (!conf) { forget(); return; } c = conf; } await job(); }) : job()) as Promise<void>;
  return one();
}
export function syncNow(): Promise<void> {
  if (!conf) return Promise.resolve(); if (running) { again = true; return running; }
  running = run(conf).catch(() => undefined).finally(() => { running = null; if (again) { again = false; void syncNow(); } }); return running;
}
/** 新しく始める、または別の端末のコードで加わる。うまくいかなければ理由を返し、何も変えない */
export async function connect(code: string | null): Promise<Trouble | null> {
  const c = code ?? newCode();
  try { await run({ code: c, rev: 0, at: 0 }, code ? 'join' : 'make'); return null; } catch (e) {
    const why = e instanceof Stop ? e.why : 'net'; show({ trouble: null });
    if (!code && why === 'space') await idOf(c).then((id) => call('DELETE', id)).catch(() => undefined); // 預けたものを、誰も開けないまま残さない
    return why;
  }
}
export const disconnect = () => forget();
export async function erase(): Promise<boolean> { if (!conf) return true; try { await call('DELETE', await idOf(conf.code)); forget(); return true; } catch { return false; } }

let started = false;
export function startSync() {
  if (started) return; started = true; readConf(); if (conf && lostAtStart()) try { localStorage.removeItem(BASE); } catch { /* 同期の直前にも確かめる */ }
  if (conf) show({ code: conf.code, at: conf.at });
  let t = 0; onStore(() => { if (!conf) return; clearTimeout(t); t = window.setTimeout(() => { if (key(shared(mineNow())) !== key(readBase())) void syncNow(); }, 2000); });
  const look = () => { if (document.visibilityState === 'visible') void syncNow(); };
  document.addEventListener('visibilitychange', () => { clearTimeout(t); void syncNow(); }); addEventListener('online', look); setInterval(look, 60_000); look();
  addEventListener('storage', (e) => { if (e.key === CONF) { readConf(); show({ code: conf?.code ?? null, at: conf?.at ?? 0 }); } });
}
