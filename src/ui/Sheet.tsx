import { useEffect, useLayoutEffect, useRef, type PointerEvent as Press, type ReactNode } from 'react';
import { landing, rubber, speed, step, type Point } from '../lib/motion';

export type Snap = 'peek' | 'half' | 'full';
const ORDER: Snap[] = ['peek', 'half', 'full'];
const RIDE = '.app:not(.wide) .tool:not(.base),.app:not(.wide) .maplibregl-ctrl-bottom-left';
/** いちばん低いときの高さ。地図の一覧では見出しだけにして、地図を広く見せる */
export const PEEK = 150; export const PEEK_MAP = 66;
export const snapHeight = (s: Snap, vh: number, peek = PEEK) => (s === 'peek' ? peek : s === 'half' ? Math.round(vh * 0.46) : vh - 76);

/** スマホ用の、3段階に引き出せるパネル。広い画面では左の固定パネルになる */
export function Sheet({ snap, onSnap, wide, vh, peek, label, page, header, children }: {
  snap: Snap; onSnap: (s: Snap) => void; wide: boolean; vh: number; peek: number; label: string; page: string; header?: ReactNode; children: ReactNode;
}) {
  const drag = useRef<{ y: number; h: number; moved: boolean; path: Point[] } | null>(null);
  const h = snapHeight(snap, vh, peek);
  const off = useRef<() => void>(() => undefined);
  useEffect(() => () => off.current(), []);
  const box = useRef<HTMLElement>(null); const scroll = useRef<HTMLDivElement>(null);
  const dragged = useRef(false); const pressed = useRef(false);
  const prev = useRef(page); const tops = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const from = prev.current; prev.current = page;
    if (from === page) return;
    // 詳細から一覧へ戻ったら、見ていた位置から続けられるようにする
    if (from.startsWith('spot:') && !page.startsWith('spot:')) scroll.current!.scrollTop = tops.current.get(page) ?? 0;
    // 押したボタンが画面の切り替えで消えたら、操作位置をパネルに引き継ぐ
    if (pressed.current && (!document.activeElement || document.activeElement === document.body)) box.current!.focus({ preventScroll: true });
    pressed.current = false;
  }, [page]);
  // 高さは React を通さず直接動かす。at はいま見えている高さで、途中でつかんでもここから続ける
  const at = useRef(h); const moving = useRef(false); const v = useRef(0); const goal = useRef(h); const frame = useRef(0);
  const put = (x: number) => {
    at.current = x; const el = box.current; if (!el) return; el.style.height = `${x}px`;
    // 現在地のボタンと縮尺は、パネルの上端についていく。半分より上では、検索欄に重なる前に薄れて消える
    const half = snapHeight('half', vh, peek); const by = x - (snap === 'full' ? half : h); const seen = Math.max(0, Math.min(1, 1 - (x - half - 24) / 110));
    for (const r of el.closest('.app')?.querySelectorAll<HTMLElement>(RIDE) ?? []) { r.style.transform = Math.abs(by) < 0.5 ? '' : `translateY(${-by}px)`; r.style.opacity = seen === 1 ? '' : String(seen); }
  };
  const draw = useRef(put); draw.current = put;
  const settle = (to: number, damping: number) => {
    cancelAnimationFrame(frame.current); goal.current = to; if (matchMedia('(prefers-reduced-motion:reduce)').matches) { v.current = 0; draw.current(to); return; }
    let last = performance.now();
    const tick = (now: number) => {
      const s = step({ x: at.current - goal.current, v: v.current }, now - last, damping); last = now; const done = Math.abs(s.x) < 0.4 && Math.abs(s.v) < 12;
      v.current = done ? 0 : s.v; draw.current(done ? goal.current : goal.current + s.x); moving.current = !done; if (!done) frame.current = requestAnimationFrame(tick);
    };
    moving.current = true; frame.current = requestAnimationFrame(tick);
  };
  const shown = useRef(false);
  useLayoutEffect(() => {
    if (wide) { cancelAnimationFrame(frame.current); shown.current = false; box.current!.style.height = ''; return; }
    if (!shown.current) { shown.current = true; goal.current = h; put(h); return; }
    if (drag.current?.moved) return; put(at.current); if (goal.current !== h) settle(h, 1);
  }, [h, wide, snap, vh, peek]);
  useEffect(() => () => { cancelAnimationFrame(frame.current); for (const r of document.querySelectorAll<HTMLElement>(RIDE)) { r.style.transform = ''; r.style.opacity = ''; } }, []);

  const begin = (y: number) => { cancelAnimationFrame(frame.current); moving.current = false; drag.current = { y, h: at.current, moved: false, path: [{ y, t: performance.now() }] }; };
  const follow = (y: number) => {
    const d = drag.current; if (!d) return; const t = performance.now(); d.path = [...d.path.filter((p) => t - p.t < 160), { y, t }];
    if (!d.moved && Math.abs(d.y - y) < 6) return;
    if (!d.moved) { d.moved = true; v.current = 0; box.current!.classList.add('dragging'); }
    const max = snapHeight('full', vh); const x = d.h + d.y - y; draw.current(x > max ? max + rubber(x - max) : x < peek ? peek - rubber(peek - x) : x);
  };
  const quit = () => { const d = drag.current; drag.current = null; box.current?.classList.remove('dragging'); if (d) settle(h, 1); };
  const finish = () => {
    const d = drag.current; if (!d?.moved) { quit(); return; }
    drag.current = null; box.current!.classList.remove('dragging'); const up = -speed(d.path, performance.now()); const stops = ORDER.map((s) => snapHeight(s, vh, peek));
    const next = landing(stops, at.current, up); dragged.current = true; setTimeout(() => { dragged.current = false; }, 100);
    v.current = up * 1000; settle(stops[next]!, Math.abs(up) > 0.3 ? 0.82 : 1); onSnap(ORDER[next]!); // 弾いたときだけ、わずかに行き過ぎてから止まる
  };
  const down = (e: Press) => {
    dragged.current = false;
    if (wide || (e.target as HTMLElement).closest('input,select,a')) return;
    begin(e.clientY);
    // 素早い動きでつまみから外れても追えるよう、画面全体で受け取る
    const move = (x: PointerEvent) => follow(x.clientY);
    const stop = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', cancel); };
    const end = () => { stop(); finish(); };
    const cancel = () => { stop(); quit(); };
    off.current(); off.current = stop;
    addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', cancel);
  };
  // つまみだけでなく中身からも動かせる。いちばん低いときは上下どちらも、それ以外は先頭まで戻ってから下へ引いたとき
  const act = useRef({ begin, follow, finish, quit, snap }); act.current = { begin, follow, finish, quit, snap };
  useEffect(() => {
    const el = scroll.current; if (!el || wide) return;
    let from: { x: number; y: number } | null = null; let mine: boolean | null = null;
    const start = (e: TouchEvent) => {
      if (mine) act.current.quit();
      mine = null; const t = e.touches[0]!; from = e.touches.length === 1 && !(e.target as HTMLElement).closest('input,select,textarea') ? { x: t.clientX, y: t.clientY } : null;
      if (from && moving.current) { mine = true; act.current.begin(from.y); } // 動いている途中は、中身のどこを触ってもつかめる
    };
    const move = (e: TouchEvent) => {
      if (!from) return; const t = e.touches[0]!; const dx = t.clientX - from.x; const dy = t.clientY - from.y;
      if (mine === null) {
        if (!dx && !dy) return;
        mine = Math.abs(dy) > Math.abs(dx) && (act.current.snap === 'peek' || (dy > 0 && el.scrollTop <= 0));
        if (mine) act.current.begin(from.y);
      }
      if (mine) { if (e.cancelable) e.preventDefault(); act.current.follow(t.clientY); }
    };
    const end = () => { if (mine) act.current.finish(); from = null; mine = null; };
    const cancel = () => { if (mine) act.current.quit(); from = null; mine = null; };
    el.addEventListener('touchstart', start, { passive: true }); el.addEventListener('touchmove', move, { passive: false }); el.addEventListener('touchend', end); el.addEventListener('touchcancel', cancel);
    return () => { el.removeEventListener('touchstart', start); el.removeEventListener('touchmove', move); el.removeEventListener('touchend', end); el.removeEventListener('touchcancel', cancel); };
  }, [page, wide]);
  return (
    <section ref={box} tabIndex={-1} onClickCapture={() => { pressed.current = true; }} className="sheet" aria-label={label}>
      <div className="grab" onClickCapture={(e) => { if (dragged.current) { dragged.current = false; e.stopPropagation(); e.preventDefault(); } }} onPointerDown={down}>
        {!wide && <button className="handle" aria-label={snap === 'full' ? 'パネルを下げる' : 'パネルを広げる'} onClick={() => onSnap(snap === 'full' ? 'half' : snap === 'half' ? 'full' : 'half')}><i /></button>}
        {header}
      </div>
      {/* 検索欄に打っている最中に候補を押したとき、先に欄から離れるとパネルの高さが変わり、押した場所がずれる。押し終わるまで離れないようにする */}
      <div className="scroll" key={page} ref={scroll} onMouseDown={(e) => { const a = document.activeElement; if (a instanceof HTMLInputElement && !box.current?.contains(a) && !(e.target as Element).closest('input, textarea, select')) e.preventDefault(); }} onScroll={(e) => tops.current.set(page, e.currentTarget.scrollTop)}>{children}</div>
    </section>
  );
}
