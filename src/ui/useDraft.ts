import { useEffect, useRef, useState } from 'react';
import { arrive } from '../lib/draft';

/** 書いたものを自動で保存する欄。入力が止まったとき、画面を離れるとき、アプリを閉じるときに保存する。
 *  開いている間に別の端末から文が届いたら、欄にも出す */
export function useDraft(stored: string, save: (text: string) => void, gap = '\n') {
  const [text, setText] = useState(stored); const d = useRef({ now: stored, kept: stored }); const to = useRef(save); to.current = save;
  const flush = useRef(() => { const x = d.current; if (x.now !== x.kept) { x.kept = x.now; to.current(x.now); } }).current;
  useEffect(() => { const n = arrive(d.current, stored, gap); if (n) { d.current = n; setText(n.now); } }, [stored, gap]);
  useEffect(() => { const t = setTimeout(flush, 600); return () => clearTimeout(t); }, [text, flush]);
  useEffect(() => {
    const hide = () => { if (document.visibilityState === 'hidden') flush(); };
    addEventListener('pagehide', flush); document.addEventListener('visibilitychange', hide);
    return () => { removeEventListener('pagehide', flush); document.removeEventListener('visibilitychange', hide); flush(); };
  }, [flush]);
  return { text, flush, type: (t: string) => { d.current.now = t; setText(t); }, drop: () => { d.current.kept = d.current.now; } };
}
