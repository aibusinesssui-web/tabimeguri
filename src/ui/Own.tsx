import { useEffect, useState } from 'react';
import type { Level } from '../lib/address';
import { distanceKm, formatDistance } from '../lib/geo';
import { showNav } from '../lib/nav';
import { addressAt, newOwn, OWN, ownLabel, ownName, ownStop, PRIVATE, sortOwn, type OwnKind } from '../lib/own';
import { useAddress, useLoad } from '../lib/places';
import { actions, useStore, type Own } from '../lib/store';
import { useSync } from '../lib/sync';
import type { LatLon } from '../lib/types';
import { AddToTrip } from './AddToTrip';
import { OWN_COLOR } from './colors';
import { GoogleLink } from './GooglePanel';
import { IconLayers, IconLocate, IconMap, IconMove, IconPin, IconPlan, IconPlus, IconRoute, IconStreet, OwnIcon } from './icons';
import { PLAIN } from './plain';
import { useDraft } from './useDraft';

const tint = (k: OwnKind) => ({ '--c': OWN_COLOR[k] }) as React.CSSProperties;
export const OwnDot = ({ k }: { k: OwnKind }) => <span className="ic" style={{ background: OWN_COLOR[k] }}><OwnIcon k={k} size={19} /></span>;

export function OwnHead({ own, saved, me }: { own: Own; saved: boolean; me: LatLon | null }) {
  return <div className="head"><h1>{saved ? ownName(own) : own.addr || 'ピンを立てた場所'}</h1><p><span className="kind" style={tint(own.kind)}><OwnIcon k={own.kind} size={15} />{saved ? (own.name ? ownLabel(own.kind) : own.addr || ownLabel(own.kind)) : 'まだ残していません'}</span>{me && <span>{formatDistance(distanceKm(me, own))}</span>}</p></div>;
}

/** 立てたピンや自宅の中身。残すまでは仮のピンで、閉じると消える */
export function OwnCard({ own, saved, moving, placed, locating, onHere, onMoving, onChange, onGone, onGo }: { own: Own; saved: boolean; moving: boolean; /** 住所から位置がどこまで分かったか */ placed: Level | null; locating: boolean; onHere: () => void; onMoving: (v: boolean) => void; onChange: (p: Partial<Own>) => void; onGone: (o: Own) => void; onGo: (trip: string, day: string) => void }) {
  const [plan, setPlan] = useState(false); const put = onChange; const photo = useStore().settings.base === 'photo';
  const name = useDraft(own.name, (t) => put({ name: t.trim().slice(0, 60) })); const note = useDraft(own.note ?? '', (t) => put({ note: t.trim() ? t : undefined }));
  const at = `${own.lat.toFixed(5)},${own.lon.toFixed(5)}`; const found = useLoad(own.addr ? null : at, async () => ({ at, text: await addressAt(own) }), 250);
  // 指で動かした直後は、前の位置の答えが残っている。いまの位置のものだけを使う
  useEffect(() => { if (!own.addr && found.data?.at === at && found.data.text) put({ addr: found.data.text }); }, [found.data, at]);
  const keep = () => { name.drop(); note.drop(); actions.putOwn({ ...own, name: name.text.trim().slice(0, 60), note: note.text.trim() ? note.text : undefined }); };
  return (
    <article className="detail own">
      <div className="acts">
        {!saved && <button className="act go" onClick={keep}><IconPin size={22} />ピンを残す</button>}
        <button className={`act${saved ? ' go' : ''}`} onClick={() => showNav({ to: { lat: own.lat, lon: own.lon }, name: saved || own.name ? ownName(own) : own.addr || 'ピンの場所' })}><IconRoute size={22} />経路</button>
        <button className="act" aria-expanded={plan} onClick={() => setPlan(!plan)}><IconPlan size={22} />旅程</button>
        {saved && <button className="act" aria-pressed={moving} onClick={() => onMoving(!moving)}><IconMove size={22} />{moving ? '決定' : '位置を直す'}</button>}
      </div>
      {(moving || !saved) && <p className="hint" role="status">{saved ? `${placed === 4 ? 'ずれていたら、' : placed === 3 ? 'いまは番地のあたりです。' : placed === null ? '' : 'いまは町のおおよその位置です。'}建物の上を押すとピンが動きます。合ったら「決定」。` : 'ピンは指で動かせます。残さずに閉じると消えます。'}</p>}
      {moving && saved && <div className="btns small fix-at"><button className="ghost" onClick={onHere}><IconLocate size={18} />{locating ? '調べています' : 'いまいる場所'}</button><button className="ghost" onClick={() => actions.setting({ base: photo ? 'map' : 'photo' })}><IconLayers size={18} />{photo ? '地図に戻す' : '航空写真'}</button></div>}
      <AddToTrip ask={plan} setAsk={setPlan} onGo={onGo} make={() => { const s = ownStop({ ...own, name: name.text.trim() }); return saved || name.text.trim() ? s : { ...s, name: own.addr || 'ピンの場所' }; }} />
      <div className="chips kinds" role="group" aria-label="ピンの種類">{OWN.map((o) => <button key={o.id} className="chip" style={tint(o.id)} aria-pressed={own.kind === o.id} onClick={() => put({ kind: o.id })}><OwnIcon k={o.id} size={17} />{o.label}</button>)}</div>
      <label className="field"><span>呼び方</span><input {...PLAIN} id="own-call" type="search" enterKeyHint="done" maxLength={60} value={name.text} placeholder={ownLabel(own.kind)} onChange={(e) => name.type(e.target.value)} onBlur={name.flush} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur(); }} /></label>
      <label className="field"><span>メモ</span><textarea {...PLAIN} id="own-memo" rows={2} value={note.text} placeholder="入口、待ち合わせの時間など" onChange={(e) => note.type(e.target.value)} onBlur={note.flush} /></label>
      {(own.addr || found.state !== 'loading') && <p className="where">{own.addr || (found.state === 'error' ? '通信できないため、このあたりの地名は出せません。' : '')}</p>}
      <ul className="links"><li><GoogleLink v={{ view: 'street', to: own, name: ownName(own) }}><IconStreet size={19} /><span>ストリートビュー<small>まわりの様子を見る</small></span></GoogleLink></li></ul>
      {saved && <button className="ghost warn wide-btn" onClick={() => onGone(own)}>{PRIVATE.includes(own.kind) ? 'この登録を消す' : 'このピンを消す'}</button>}
    </article>
  );
}

/** 町名と番地、いまの場所、地図から、自宅などを登録する */
function Register({ kind, me, locating, onLocate, onDone, onMap, onClose }: { kind: OwnKind; me: LatLon | null; locating: boolean; onLocate: (then: (p: LatLon) => void) => void; onDone: (o: Own, level?: Level) => void; onMap: () => void; onClose: () => void }) {
  const [text, setText] = useState(''); const hits = useAddress(text, true); const typed = text.trim().length >= 3;
  const put = (p: LatLon, addr?: string, level?: Level) => { const o = newOwn({ lat: p.lat, lon: p.lon }, { kind, ...(addr ? { addr } : {}) }); actions.putOwn(o); onDone(o, level); };
  return <div className="editor boxed">
    <div className="add-head"><h4>{ownLabel(kind)}の場所</h4><button className="link" onClick={onClose}>やめる</button></div>
    <label className="field"><span>市区町村から番号まで</span><input {...PLAIN} id="own-find" type="search" enterKeyHint="search" value={text} placeholder="例: 新宿区西新宿2-8-1" onChange={(e) => setText(e.target.value)} /></label>
    {hits.map((h) => <button key={h.name + (h.building ?? '')} className="pick" onClick={() => put(h, h.name, h.level)}><IconPin size={20} /><span className="row-main"><b>{h.name}</b>{/[0-9０-９]/.test(h.name) && <small>{h.building ? `建物「${h.building}」の位置` : h.exact ? '号まで分かりました' : h.level === 3 ? '番地のあたりまで。次に地図でピンを建物に合わせてください' : `${h.level === 2 ? '丁目' : '町'}の真ん中です。番地の位置のデータがないので、次に地図で合わせてください`}</small>}</span></button>)}
    {typed && !hits.length && <p className="hint">市区町村から番号まで入れると見つかります。マンション名や部屋の番号は、なくてもかまいません。</p>}
    <div className="btns small"><button className="ghost" onClick={() => (me ? put(me) : onLocate((p) => put(p)))}><IconLocate size={17} />{locating ? '調べています' : 'いまいる場所'}</button><button className="ghost" onClick={onMap}><IconMap size={17} />地図で選ぶ</button></div>
  </div>;
}

export function OwnPlaces({ me, locating, only, onLocate, onOpen, onMap }: { me: LatLon | null; locating: boolean; /** 自宅、職場、実家だけを出す */ only?: boolean; onLocate: (then: (p: LatLon) => void) => void; onOpen: (o: Own, check?: boolean | Level) => void; onMap: (kind: OwnKind) => void }) {
  const { own = [] } = useStore(); const [adding, setAdding] = useState<OwnKind | null>(null); const syncing = !!useSync().code;
  const list = sortOwn(own).filter((o) => !only || PRIVATE.includes(o.kind)); const lack = (['home', 'work', ...(only ? ['kin' as const] : [])] as const).filter((k) => !own.some((o) => o.kind === k));
  return <div className="ownlist">
    <ul className="rows">{list.map((o) => <li key={o.id}><button className="row" onClick={() => onOpen(o)}><OwnDot k={o.kind} /><span className="row-main"><b>{ownName(o)}</b><small>{o.addr || ownLabel(o.kind)}</small>{o.note && <small className="extra">{o.note}</small>}</span>{me && <span className="row-side"><span>{formatDistance(distanceKm(me, o))}</span></span>}</button></li>)}
      {lack.filter((k) => k !== adding).map((k) => <li key={k}><button className="row add" onClick={() => setAdding(k)}><span className="ic st"><OwnIcon k={k} size={19} /></span><span className="row-main"><b>{ownLabel(k)}を登録する</b></span><IconPlus size={20} /></button></li>)}</ul>
    {adding && <Register key={adding} kind={adding} me={me} locating={locating} onLocate={onLocate} onClose={() => setAdding(null)} onMap={() => { setAdding(null); onMap(adding); }} onDone={(o, level) => { setAdding(null); onOpen(o, level ?? true); }} />}
    {!only && <p className="hint">地図を長く押すと、好きな所にピンを立てられます。</p>}
    <p className="hint">登録した場所は{syncing ? '、暗号にしたうえで同期している端末にも入ります' : 'この端末の中だけに保存します'}。登録のために位置を調べるときと、ピンの地名を出すときだけ、公開の地図サービス(国土地理院とGeolonia)に問い合わせます。</p>
  </div>;
}
