import { useSyncExternalStore } from 'react';

/** 外部サービスのキー。記録とは別に保存し、バックアップのファイルには含めない */
function store<T>(name: string, read: (x: unknown) => T | null) {
  const KEY = `tabimeguri:${name}`; const subs = new Set<() => void>(); let v: T | null = null;
  try { v = read(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { /* 読めなければ未設定として扱う */ }
  return {
    get: () => v,
    /** 保存できなかったときは false(開いている間だけ使える) */
    set(x: T | null): boolean { v = x; subs.forEach((f) => f()); try { if (x) localStorage.setItem(KEY, JSON.stringify(x)); else localStorage.removeItem(KEY); return true; } catch { return false; } },
    use: () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => v),
  };
}
const token = (x: unknown, min: number) => { const t = typeof x === 'string' ? x.trim() : ''; return new RegExp(`^[\\w.-]{${min},120}$`).test(t) ? t : null; };
export const readHpKey = (x: unknown) => token(x, 8);
export interface RakutenKey { app: string; access: string }
export const readRakutenKey = (x: unknown): RakutenKey | null => {
  const o = (typeof x === 'object' && x ? x : {}) as Record<string, unknown>; const app = token(o.app, 8); const access = token(o.access, 8); return app && access ? { app, access } : null;
};
/** 公開していない路線の時刻を見るための合言葉。区切りの棒や大文字は気にしない */
export const readPass = (x: unknown) => { const t = typeof x === 'string' ? x.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]/g, '') : ''; return t.length >= 12 && t.length <= 60 ? t : null; };
export const pass = store('pass', readPass);
export const hpKey = store('hotpepper-key', readHpKey);
export const rakutenKey = store('rakuten-key', readRakutenKey);
