import { useEffect, useRef } from 'react';
import { JAPAN, JAPAN_BOX } from '../lib/japan';
import { prefOf } from '../lib/diary';
import { isShopKind } from '../lib/shops';
import { closePressed, edge, lines, tilt, usePressed } from '../lib/stamp';
import type { SpotCopy } from '../lib/store';
import { dateLabel } from '../lib/trip';
import { GROUP_PATH, SHOP_PATH } from './icons';

/** 駅の記念スタンプのように、名前と日付と記号を一つにまとめた印 */
export function Stamp({ spot, date }: { spot: SpotCopy; date: string }) {
  const g = spot.group; const l = lines(spot.name); const max = Math.max(...l.map((x) => [...x].length)); const size = l.length === 1 ? Math.min(20, 92 / max) : Math.min(14, 88 / max);
  const place = prefOf(spot.area) || (isShopKind(g) ? spot.genre : '');
  return <svg className="stamp" viewBox="0 0 120 120" style={{ color: isShopKind(g) ? 'var(--g-shop)' : `var(--g-${g})`, rotate: `${tilt(spot.id + date)}deg` }} aria-hidden>
    <path d={edge(g, 56)} fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" /><path d={edge(g, 51)} fill="none" stroke="currentColor" strokeWidth="1" strokeLinejoin="round" />
    <path transform="translate(42 14) scale(1.5)" d={isShopKind(g) ? SHOP_PATH[g] : GROUP_PATH[g]} fill="currentColor" fillRule="evenodd" />
    <g fill="currentColor" textAnchor="middle">
      {l.map((x, i) => <text key={i} x="60" y={l.length === 1 ? 72 : 66 + i * 15} fontSize={size} className="name">{x}</text>)}
      <path d="M22 86h76v0.900H22z" /><text x="60" y="96.500" fontSize="9.500" className="date">{date.replaceAll('-', '.')}</text>{place && <text x="60" y="106" fontSize="7" className="place">{place.slice(0, 8)}</text>}
    </g>
  </svg>;
}

/** 行った都道府県を塗った日本地図。訪れた数で濃さが変わる */
export function Japan({ n, fresh = [], pick, onPick }: { n: ReadonlyMap<string, number>; fresh?: readonly string[]; pick?: string; onPick?: (p: string) => void }) {
  return <svg className={`japan${pick ? ' picking' : ''}`} viewBox={`-2 -2 ${JAPAN_BOX[0] + 4} ${JAPAN_BOX[1] + 4}`} role="img" aria-label={`行った都道府県は${n.size}。${[...n.keys()].join('、')}`}>
    {JAPAN.map(([name, , , d]) => { const k = n.get(name) ?? 0; return <path key={name} d={d} className={`${k ? `on${k >= 6 ? ' many' : k >= 3 ? ' some' : ''}` : ''}${fresh.includes(name) ? ' fresh' : ''}${pick === name ? ' pick' : ''}`} onClick={k && onPick ? () => onPick(name) : undefined} />; })}
  </svg>;
}

/** 「行った」を記録した瞬間に、スタンプ帳に押して見せる */
export function StampMoment({ onBook }: { onBook: () => void }) {
  const p = usePressed(); const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = box.current; if (!p || !d) return; if (!d.open) d.showModal(); d.focus(); const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
    const t = calm ? 0 : window.setTimeout(() => navigator.vibrate?.(18), 420); return () => clearTimeout(t);
  }, [p]);
  if (!p) return null;
  const shown = p.spots.slice(0, 6); const one = p.spots.length === 1; const first = p.fresh[0];
  const close = () => { box.current?.close(); closePressed(); };
  return <dialog ref={box} className="moment" tabIndex={-1} aria-labelledby="moment-t" onClose={closePressed} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
    <div className="page">
      <div className={`press n${Math.min(shown.length, 3)}`}>{shown.map((s, i) => <span key={s.id} style={{ '--i': i } as React.CSSProperties}><Stamp spot={s} date={p.date} /></span>)}</div>
      <div className="said"><h2 id="moment-t">{first ? `はじめての${p.fresh.join('、')}` : one ? p.spots[0]!.name : `${p.spots.length}か所を記録しました`}</h2>
        <p>{first ? <>47都道府県のうち <b>{p.prefs.size}</b></> : p.pref && one ? <>{p.pref}で <b>{p.nth}</b> か所め</> : dateLabel(p.date)}</p></div>
      {p.pref && <Japan n={p.prefs} fresh={p.fresh} />}
      <div className="btns"><button className="ghost" onClick={() => { close(); onBook(); }}>スタンプ帳を見る</button><button className="solid" onClick={close}>閉じる</button></div>
    </div>
  </dialog>;
}
