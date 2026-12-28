import { useEffect, useRef, useState } from 'react';
import { canKeep, dropTrip, keepTrip, signature, useKept, useOnline } from '../lib/offline';
import { readLink, tripLink } from '../lib/share';
import { atPrivate } from '../lib/own';
import { useStore } from '../lib/store';
import { PLAIN } from './plain';
import { addDays, dateLabel, type Trip } from '../lib/trip';
import type { Spot } from '../lib/types';
import type { DaySky, HourSky, Look } from '../lib/weather';
import { IconSave, IconShare, IconSky } from './icons';

/** 旅程のまわりの地図・説明・写真を端末に残す */
export function KeepRow({ trip, spots }: { trip: Trip; spots: readonly Spot[] }) {
  const k = useKept()[trip.id]; const online = useOnline(); const [at, setAt] = useState<number | null>(null); const [msg, setMsg] = useState(''); const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  const go = async () => {
    if (!canKeep()) { setMsg('このブラウザでは、まだ保存の準備ができていません。いちど開き直してから試してください。'); return; }
    stop.current = new AbortController(); setAt(0); setMsg('');
    try { const r = await keepTrip(trip, spots, setAt, stop.current.signal); if (r.missed) setMsg('一部は読み込めませんでした。通信のよい所で保存し直すと、残りも入ります。'); }
    catch (e) { if ((e as Error).name !== 'AbortError') setMsg((e as Error).name === 'QuotaExceededError' ? '端末の空きが足りず、保存できませんでした。' : '保存できませんでした。通信状況を確かめて、もう一度試してください。'); }
    finally { setAt(null); }
  };
  const old = k && k.sig !== signature(trip);
  return <div className="keep">
    {at !== null ? <div className="keep-run" role="status"><span>地図と説明を保存しています {Math.round(at * 100)}%</span><button className="link" onClick={() => stop.current?.abort()}>やめる</button><progress value={at} max={1} aria-label="保存の進み具合" /></div>
      : k ? <><p className="keep-done"><IconSave size={20} /><span>圏外でも見られます<small>{dateLabel(new Date(k.at + 9 * 3_600_000).toISOString().slice(0, 10))}に保存、地図{k.mb}MB{old ? '。そのあと場所が変わりました' : ''}</small></span></p>
          <div className="btns small">{online && <button className={old ? 'solid' : 'ghost'} onClick={() => void go()}>保存し直す</button>}<button className="ghost" onClick={() => void dropTrip(trip.id)}>保存を消す</button></div></>
      : online && <button className="suggest-row" onClick={() => void go()}><IconSave size={20} />圏外でも見られるように保存する</button>}
    {msg && <p className="hint" role="status">{msg}</p>}
  </div>;
}

/** 家族などへ送る。文章か、相手の旅めぐりでそのまま開けるリンク */
export function SendTrip({ trip, dayName, onText, onClose }: { trip: Trip; dayName: string; onText: () => void; onClose: () => void }) {
  const [notes, setNotes] = useState(false); const [msg, setMsg] = useState(''); const has = trip.days.some((d) => d.stops.some((s) => s.note)); const [link, setLink] = useState('');
  const { own = [] } = useStore(); const homes = trip.days.some((d) => d.stops.some((s) => atPrivate(s, own))); const [where, setWhere] = useState(false);
  // 共有の画面は、押した直後でないと開けない端末がある。リンクは先に作っておく
  useEffect(() => { let on = true; tripLink(trip, notes, where ? undefined : (s) => atPrivate(s, own)).then((l) => { if (on) setLink(l); }).catch(() => { if (on) setLink('x'); }); return () => { on = false; }; }, [trip, notes, where, own]);
  const send = async () => {
    if (link === 'x') { setMsg('この端末ではリンクを作れません。ブラウザを新しくするか、文章で送ってください。'); return; }
    if (navigator.share) { try { await navigator.share({ title: trip.title, text: `${trip.title}(${dateLabel(trip.date)}から)の旅程です。`, url: link }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(link); setMsg('リンクをコピーしました。LINEやメールに貼り付けて送ってください。'); } catch { setMsg('コピーできませんでした。'); }
  };
  return <div className="editor boxed">
    <button className="solid wide-btn" disabled={!link} onClick={() => void send()}><IconShare size={18} />旅程をリンクで送る</button>
    <p className="hint">受け取った人は、リンクを開くと自分の旅めぐりに旅程を入れられます。あとで直したら、もう一度送ってください。相手の画面は自動では変わりません。</p>
    {has && <label className="switch small"><input id="send-notes" type="checkbox" checked={notes} onChange={(e) => setNotes(e.target.checked)} /><span>予約番号などのメモも入れる</span></label>}
    {homes && <label className="switch small"><input id="send-homes" type="checkbox" checked={where} onChange={(e) => setWhere(e.target.checked)} /><span>自宅など、登録した場所の位置も入れる</span></label>}
    <button className="ghost wide-btn" onClick={onText}>{dayName}の予定を文章で送る</button>
    {msg && <p className="hint" role="status">{msg}</p>}
    <button className="link" onClick={onClose}>閉じる</button>
  </div>;
}

/** 届いた旅程を確かめてから入れる */
export function Incoming({ trip, mine, onTake, onClose }: { trip: Trip; mine: Trip | undefined; onTake: (replace: boolean) => void; onClose: () => void }) {
  const n = trip.days.reduce((x, d) => x + d.stops.length, 0); const names = trip.days.flatMap((d) => d.stops.map((s) => s.name));
  return <div className="confirm" role="alertdialog" aria-label="届いた旅程"><p><b>「{trip.title}」が届きました</b></p><p>{dateLabel(trip.date)}{trip.days.length > 1 ? `〜${dateLabel(addDays(trip.date, trip.days.length - 1))}` : ''}、{n}か所。{names.slice(0, 4).join('、')}{n > 4 ? 'など' : ''}</p>
    {mine && <p>同じ旅程がすでにあります。置き換えると、こちらで直した内容は届いたものに変わります。</p>}
    <div className="btns">{mine ? <><button className="solid" onClick={() => onTake(true)}>置き換える</button><button className="ghost" onClick={() => onTake(false)}>別に入れる</button></> : <button className="solid" onClick={() => onTake(false)}>旅程に入れる</button>}<button className="ghost" onClick={onClose}>入れない</button></div></div>;
}
/** ホーム画面のアプリとブラウザは記録が別なので、リンクを貼り付けて受け取れるようにする */
export function PasteTrip({ onGot }: { onGot: (t: Trip) => void }) {
  const [open, setOpen] = useState(false); const [msg, setMsg] = useState('');
  const take = async (t: string) => { if (!t.trim()) { setMsg(''); return; } const x = await readLink(t); if (x) { setOpen(false); setMsg(''); onGot(x); } else setMsg('旅程のリンクとして読めませんでした。届いた文をそのまま貼り付けてください。'); };
  return open ? <div className="editor boxed"><label className="field"><span>届いたリンクを貼り付け</span><textarea {...PLAIN} id="paste-trip" rows={2} onChange={(e) => void take(e.target.value)} /></label>{msg && <p className="hint" role="status">{msg}</p>}<button className="link" onClick={() => setOpen(false)}>閉じる</button></div>
    : <button className="link plus-link" onClick={() => setOpen(true)}>届いた旅程のリンクを貼り付ける</button>;
}

export const SkyIcon = ({ k, size = 18 }: { k: Look; size?: number }) => <span className={`sky ${k}`}><IconSky k={k} size={size} /></span>;
export const DayWeather = ({ s, at, t }: { s: DaySky; at: string; t: number }) => <div className="wx"><SkyIcon k={s.look} size={26} /><p><b>{s.text}</b>{s.hi !== null && s.lo !== null && <span>{s.hi}° / {s.lo}°</span>}{s.rain !== null && <span>降水{s.rain}%</span>}<small>{at}の予報{Date.now() - t > 6 * 3_600_000 ? `(${new Date(t).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: 'numeric' })}に取得)` : ''}{s.rough ? '(先なので変わりやすい)' : ''}{s.sunset && `、日の入り${s.sunset}`}</small>{s.warn && <small className="warn">{s.warn}。<a href="https://www.jma.go.jp/bosai/warning/" target="_blank" rel="noreferrer">気象庁の警報を見る</a></small>}</p></div>;
export const HourWeather = ({ s }: { s: HourSky }) => <span className="wx-h" aria-label={`着くころの天気 ${s.text}`}><SkyIcon k={s.look} size={15} />{s.deg !== null && `${s.deg}°`}{s.rain !== null && s.rain >= 30 && ` ${s.rain}%`}</span>;
