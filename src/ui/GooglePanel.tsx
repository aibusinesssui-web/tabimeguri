import { useEffect, useRef, useState } from 'react';
import { embedRoute, embedStreet, showGoogle, useGoogleKey, useGoogleView, type GoogleView, type Travel } from '../lib/google';
import { googleRoute, googleStreet } from '../lib/links';
import type { LatLon } from '../lib/types';
import { IconClose, IconOut } from './icons';
import { PLAIN } from './plain';

const MODES: [Travel, string][] = [['transit', '電車・バス'], ['walking', '徒歩'], ['driving', '車'], ['bicycling', '自転車']];

/** キーがあればアプリ内で開き、なければ今までどおり Google マップを別に開く */
export function GoogleLink({ v, className, children }: { v: GoogleView; className?: string; children: React.ReactNode }) {
  const key = useGoogleKey();
  return key ? <button className={className} onClick={() => showGoogle(v)}>{children}</button>
    : <a className={className} href={v.view === 'street' ? googleStreet(v.to) : googleRoute(v.to, v.mode ?? 'transit', v.from)} target="_blank" rel="noreferrer">{children}</a>;
}

export function GooglePanel({ photo, me, locating, onLocate }: { photo: boolean; me: LatLon | null; locating: boolean; onLocate: () => void }) {
  const v = useGoogleView(); const key = useGoogleKey();
  return v && key ? <Panel key={`${v.view}${v.to.lat},${v.to.lon}`} v={v} photo={photo} apiKey={key} me={me} locating={locating} onLocate={onLocate} /> : null;
}

function Panel({ v, photo, apiKey, me, locating, onLocate }: { v: GoogleView; photo: boolean; apiKey: string; me: LatLon | null; locating: boolean; onLocate: () => void }) {
  const ref = useRef<HTMLDialogElement>(null); const [view, setView] = useState(v.view); const [mode, setMode] = useState<Travel>(v.mode ?? 'transit');
  // 開いたときの現在地で固定する。動くたびに地図を読み込み直さないため
  const [from, setFrom] = useState<LatLon | string | null>(v.from ?? me); const [text, setText] = useState(''); const [edit, setEdit] = useState(false); const [wait, setWait] = useState(false);
  useEffect(() => { const d = ref.current!; d.showModal(); return () => d.close(); }, []);
  useEffect(() => { if (wait && me) { setFrom(me); setWait(false); setEdit(false); } }, [wait, me]);
  const fromName = typeof from === 'string' ? from : from && from === v.from ? v.fromName ?? '前の場所' : '現在地';
  const asking = view === 'route' && (!from || edit);
  const src = view === 'street' ? embedStreet(apiKey, v.to) : from ? embedRoute(apiKey, from, v.to, mode, photo) : '';
  return (
    <dialog ref={ref} className="gmap" aria-label={view === 'street' ? `${v.name}のストリートビュー` : `${v.name}への経路`} onClose={() => showGoogle(null)}>
      <div className="gmap-head">
        <div className="gmap-title"><h2>{v.name}</h2>{view === 'route' && from && !edit && <p>{fromName}から<button className="link" onClick={() => setEdit(true)}>変える</button></p>}</div>
        <button className="icon" aria-label="閉じる" onClick={() => ref.current?.close()}><IconClose /></button>
        <div className="seg" role="group" aria-label="表示の切り替え">{MODES.map(([k, l]) => <button key={k} aria-pressed={view === 'route' && mode === k} onClick={() => { setMode(k); setView('route'); }}>{l}</button>)}<button aria-pressed={view === 'street'} onClick={() => setView('street')}>ストリートビュー</button></div>
      </div>
      {asking ? <form className="form gmap-ask" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { setFrom(text.trim()); setEdit(false); setWait(false); } }}>
        <label><span>どこから出発しますか</span><input {...PLAIN} id="g-from" value={text} placeholder="駅や宿" enterKeyHint="go" onChange={(e) => setText(e.target.value)} /></label>
        <div className="btns"><button className="solid" type="submit" disabled={!text.trim()}>経路を見る</button>
          <button className="ghost" type="button" onClick={() => { if (me) { setFrom(me); setEdit(false); } else { setWait(true); onLocate(); } }}>現在地から</button>
          {from && <button className="ghost" type="button" onClick={() => setEdit(false)}>やめる</button>}</div>
        {wait && <p className="hint" role="status">{locating ? '現在地を調べています。' : '現在地がわかりませんでした。出発地を入力してください。'}</p>}
      </form>
        : <iframe key={src} title={view === 'street' ? 'Google ストリートビュー' : 'Google マップの経路'} src={src} referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />}
      <p className="gmap-foot">{view === 'route' ? <a href={typeof from === 'string' ? googleRoute(v.to, mode, undefined, from) : googleRoute(v.to, mode, from ?? undefined)} target="_blank" rel="noreferrer">Googleマップで開く(時刻の指定も可)<IconOut size={15} /></a>
        : <a href={googleStreet(v.to)} target="_blank" rel="noreferrer">Googleマップで開く<IconOut size={15} /></a>}{view === 'route' && !asking && <small>1本指なら、右下のボタンの矢印で動かせます。</small>}</p>
    </dialog>
  );
}
