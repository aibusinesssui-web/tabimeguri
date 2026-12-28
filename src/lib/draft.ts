/** 書きかけの文(now)と、最後に保存した文(kept) */
export interface Draft { now: string; kept: string }
const norm = (s: string) => (s.trim() ? s : ''); // 空白だけの文は、保存されると空になる

/** 保存されている文が変わったときの下書き。自分の保存なら null。
 *  書きかけでなければ届いた文にし、書きかけなら両方を残す */
export function arrive(d: Draft, stored: string, gap: string): Draft | null {
  if (norm(d.kept) === stored) return null;
  const now = d.now === d.kept || d.now === stored || stored.includes(d.now) ? stored : !stored || d.now.includes(stored) ? d.now : `${stored}${gap}${d.now}`;
  return { now, kept: stored };
}
