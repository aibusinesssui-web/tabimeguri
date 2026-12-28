import { useState } from 'react';
import { distanceKm, formatDistance } from '../lib/geo';
import { nowText, openAt, parseHours, payText, type PayKind } from '../lib/hours';
import type { What } from '../lib/places';
import type { Shop } from '../lib/shops';
import { addDays, dateLabel, yen } from '../lib/trip';
import type { LatLon } from '../lib/types';
import { SHOP_COLOR } from './colors';
import { IconClose, ShopIcon } from './icons';

/** 旅程から探しに来たとき、選んだ店を入れる場所 */
export interface EatTarget { trip: string; day: string; after: string; label: string; at: LatLon }
export interface EatState { what: What; text: string; groups: string[]; noChain: boolean; open: boolean; lunch: boolean; budget: number; date: string; adults: number; vacant: boolean; target?: EatTarget;
  /** 距離(km)と、測りはじめる場所。0 は、見えている範囲すべて */ within: number; at?: LatLon; atName?: string; pay: PayKind | null; /** 電話か公式サイトがある */ contact: boolean; /** 宿の1泊の上限と、評価の下限 */ max: number; star: number; sort: 'near' | 'cheap' | 'star' }
export const EASY = { groups: [] as string[], noChain: false, open: false, lunch: false, budget: 0, vacant: false, within: 0, at: undefined, atName: undefined, pay: null, contact: false, max: 0, star: 0, sort: 'near' as const };
export const countEat = (e: EatState) => e.groups.length + [e.noChain, e.open, e.lunch, e.budget, e.vacant, e.within, e.pay, e.contact, e.max, e.star, e.sort !== 'near'].filter(Boolean).length;
export const startEat = (what: What, date: string, target?: EatTarget): EatState => ({ ...EASY, what, text: '', date, adults: 2, target });
export const priceText = (s: Shop) => (s.rk?.price ? `${yen(s.rk.price)}〜` : s.rk?.min ? `${yen(s.rk.min)}〜` : s.hp?.budget ?? '');

/** 登録された営業時間から、いま開いているか */
export const nowOf = (s: Shop) => { const h = s.hours ? parseHours(s.hours) : null; return h ? openAt(h, new Date()) : null; };
export function ShopRow({ s, from, pay, via, onOpen }: { s: Shop; via?: string; from: LatLon | null; /** 決済方法で絞っているとき、使えるものも出す */ pay?: boolean; onOpen: (s: Shop) => void }) {
  const now = s.hp?.open ? null : nowOf(s);
  const photo = s.hp?.photo ?? s.rk?.photo; const [bad, setBad] = useState(false); const price = priceText(s);
  return (
    <li><button className="row shop" onClick={() => onOpen(s)}>
      {photo && !bad ? <img className="thumb" src={photo} alt="" loading="lazy" width={64} height={64} onError={() => setBad(true)} /> : <span className="ic" style={{ background: SHOP_COLOR[s.kind] }}><ShopIcon k={s.kind} size={18} /></span>}
      <span className="row-main"><b>{s.name}{via && <span className="via">{via}</span>}</b><small>{s.label}{s.area && <><i />{s.area}</>}{price && <><i />{price}</>}{s.rk?.star && <><i />評価 {s.rk.star.toFixed(1)}({(s.rk.reviews ?? 0).toLocaleString('ja-JP')}件)</>}</small>
        {s.hp?.open && <small className="clip">{s.hp.open}</small>}{now && <small className={now.open ? 'open' : 'shut'}>{nowText(now)}</small>}{pay && s.pay && <small className="clip">{payText(s.pay)}</small>}</span>
      {from && <span className="row-side"><span>{formatDistance(distanceKm(from, s))}</span></span>}
    </button></li>
  );
}

export interface EatView { list: Shop[]; total: number; /** 情報が登録されている店の数 */ known: { hours: number; pay: number }; state: 'loading' | 'error' | 'ok' | 'wide'; extra: 'off' | 'loading' | 'ok' | 'error' | 'key'; onlyListed: boolean; /** 予約サイトに聞ける広さより、見ている範囲が広い */ far: boolean }
const PAYS: [PayKind, string][] = [['card', 'カード'], ['ic', '交通系IC・電子マネー'], ['code', 'PayPay・コード決済']];
const far = (km: number) => (km < 1 ? `${km * 1000}m` : `${km}km`);
/** いま付いている条件と、外すときの変更 */
const chosen = (e: EatState): { t: string; off: Partial<EatState> }[] => [
  ...(e.within ? [{ t: `${e.atName ?? '中心'}から${far(e.within)}以内`, off: { within: 0, at: undefined, atName: undefined } }] : []), ...(e.open ? [{ t: 'いま営業中', off: { open: false } }] : []), ...(e.lunch ? [{ t: '昼に営業', off: { lunch: false } }] : []),
  ...(e.pay ? [{ t: `${PAYS.find((p) => p[0] === e.pay)![1]}が使える`, off: { pay: null } }] : []), ...(e.budget ? [{ t: `夜 ${yen(e.budget)}まで`, off: { budget: 0 } }] : []), ...(e.vacant ? [{ t: `${dateLabel(e.date)}に空き`, off: { vacant: false } }] : []), ...(e.max ? [{ t: `1泊 ${yen(e.max)}まで`, off: { max: 0 } }] : []), ...(e.star ? [{ t: `評価 ${e.star}以上`, off: { star: 0 } }] : []),
  ...(e.contact ? [{ t: '電話かサイトがある', off: { contact: false } }] : []), ...(e.noChain ? [{ t: 'チェーン店を除く', off: { noChain: false } }] : []), ...(e.sort !== 'near' ? [{ t: e.sort === 'cheap' ? '安い順' : '評価の高い順', off: { sort: 'near' as const } }] : [])];
/** 情報が登録されている店からしか選べない条件 */
const needs = (e: EatState) => [e.open || e.lunch ? '営業時間' : '', e.pay ? '支払い方法' : '', e.budget ? '夜の予算' : '', e.max || e.sort === 'cheap' ? '料金' : '', e.star || e.sort === 'star' ? '評価' : ''].filter(Boolean).join('と');

/** 店や宿の条件をまとめて決める画面 */
export function EatFilter({ e, set, view, kinds, kmh, base, onDone, onSetup }: { e: EatState; set: (p: Partial<EatState>) => void; view: EatView; kinds: [string, string][]; kmh: number; /** 距離を測りはじめる場所 */ base: { p: LatLon; name: string } | null; onDone: () => void; onSetup: () => void }) {
  const food = e.what === 'food'; const on = view.extra !== 'off'; const c = SHOP_COLOR[food ? 'food' : 'inn']; const min = (km: number) => Math.round((km * 1.3 * 60) / kmh); const what = food ? '店' : '宿';
  const reach = (km: number) => set(km ? { within: km, ...(e.at ? {} : { at: base?.p, atName: base?.name }) } : { within: 0, at: undefined, atName: undefined });
  const Pick = <T,>({ all, now, put }: { all: [T, string][]; now: T; put: (v: T) => void }) => <div className="chips">{all.map(([v, l]) => <button key={l} className="chip" aria-pressed={now === v} onClick={() => put(v)}>{l}</button>)}</div>;
  return <div className="filters">
    <fieldset><legend>{e.atName ?? base?.name ?? '地図の中心'}からの距離</legend>
      <Pick all={[[0, '指定なし'], ...(food ? [0.3, 0.5, 1, 2, 5] : [1, 3, 5, 10, 20]).map((k): [number, string] => [k, far(k)])]} now={e.within} put={reach} />
      {food && e.within > 0 && e.within <= 2 && <p className="hint">歩いて{min(e.within)}分ほどまでの範囲です。</p>}</fieldset>
    <fieldset><legend>{food ? '料理の種類' : '宿の種類'}</legend><div className="chips">{kinds.map(([g, l]) => <button key={g} className="chip" aria-pressed={e.groups.includes(g)} style={{ '--c': c } as React.CSSProperties} onClick={() => set({ groups: e.groups.includes(g) ? e.groups.filter((x) => x !== g) : [...e.groups, g] })}>{l}</button>)}</div></fieldset>
    {food && <fieldset><legend>営業時間</legend><div className="chips"><button className="chip" aria-pressed={e.open} onClick={() => set({ open: !e.open })}>いま営業中</button><button className="chip" aria-pressed={e.lunch} onClick={() => set({ lunch: !e.lunch })}>昼に営業</button></div>
      <p className="hint">{view.known.hours ? `この範囲で営業時間が分かるのは${view.known.hours.toLocaleString('ja-JP')}件です。` : 'この範囲には、営業時間が分かる店がありません。'}</p></fieldset>}
    {food && <fieldset><legend>支払い</legend><Pick all={[[null, '指定なし'], ...PAYS] as [PayKind | null, string][]} now={e.pay} put={(pay) => set({ pay })} />
      <p className="hint">{view.known.pay ? `この範囲で支払い方法が分かるのは${view.known.pay.toLocaleString('ja-JP')}件です。` : 'この範囲には、支払い方法が分かる店がありません。'}</p></fieldset>}
    {food && on && <fieldset><legend>夜の予算</legend><Pick all={[0, 1000, 2000, 3000, 4000, 5000, 7000, 10000].map((v): [number, string] => [v, v ? `${yen(v)}まで` : '指定なし'])} now={e.budget} put={(budget) => set({ budget })} /></fieldset>}
    {!food && on && <>
      <fieldset><legend>空室</legend><label className="switch"><input id="stay-free" type="checkbox" checked={e.vacant} onChange={(x) => set({ vacant: x.target.checked })} /><span>空いている宿だけ</span></label>
        {e.vacant && <div className="pair stay"><label className="field"><span>泊まる日</span><input id="stay-date" type="date" value={e.date} onChange={(x) => { if (x.target.value) set({ date: x.target.value }); }} /></label>
          <label className="field"><span>大人</span><select id="stay-adults" value={e.adults} onChange={(x) => set({ adults: Number(x.target.value) })}>{[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}人</option>)}</select></label></div>}</fieldset>
      <fieldset><legend>1泊の料金</legend><Pick all={[0, 5000, 8000, 12000, 20000, 30000].map((v): [number, string] => [v, v ? `${yen(v)}まで` : '指定なし'])} now={e.max} put={(max) => set({ max })} /></fieldset>
      <fieldset><legend>評価</legend><Pick all={[[0, '指定なし'], [3.5, '3.5以上'], [4, '4.0以上'], [4.5, '4.5以上']]} now={e.star} put={(star) => set({ star })} /></fieldset>
      <fieldset><legend>並び順</legend><Pick all={[['near', '近い順'], ['cheap', '安い順'], ['star', '評価の高い順']] as [EatState['sort'], string][]} now={e.sort} put={(sort) => set({ sort })} /></fieldset></>}
    <div className="checks">{food && <label className="switch"><input id="eat-chain" type="checkbox" checked={e.noChain} onChange={(x) => set({ noChain: x.target.checked })} /><span>チェーン店を除く</span></label>}
      <label className="switch"><input id="eat-contact" type="checkbox" checked={e.contact} onChange={(x) => set({ contact: x.target.checked })} /><span>電話かサイトがある{what}だけ</span></label></div>
    {!on && <p className="hint">{food ? '夜の予算でも絞り、営業時間が分かる店を増やすには、ホットペッパーの無料のキーを登録します。' : '料金、評価、空室でも絞るには、楽天トラベルの無料のキーを登録します。'}<button className="link" onClick={onSetup}>登録のしかた</button></p>}
    <div className="foot"><button className="ghost" onClick={() => set(EASY)}>条件をすべて外す</button><button className="solid" onClick={onDone}>{view.state === 'loading' ? '調べています' : `${view.list.length.toLocaleString('ja-JP')}件を見る`}</button></div>
  </div>;
}
export function EatPanel({ e, set, view, from, limit, onMore, onOpen, onRetry, onZoom, onWiden, onSetup }: { e: EatState; set: (p: Partial<EatState>) => void; view: EatView; from: LatLon | null; limit: number; onMore: () => void; onOpen: (s: Shop) => void; onRetry: () => void; onZoom: () => void; onWiden: () => void; onSetup: () => void }) {
  const food = e.what === 'food'; const on = view.extra !== 'off'; const name = food ? 'ホットペッパー' : '楽天トラベル';
  const on2 = chosen(e); return <>
    {on2.length > 0 && <div className="active eat-on" role="group" aria-label="いまの条件">{on2.map((x) => <button key={x.t} aria-label={`${x.t}の条件を外す`} onClick={() => set(x.off)}>{x.t}<IconClose size={14} /></button>)}</div>}
    {view.extra === 'error' && <p className="hint" role="status">{name}の情報を読み込めませんでした。店の一覧はそのまま使えます。</p>}
    {view.extra === 'key' && <p className="hint warn" role="alert">{name}のキーが受け付けられませんでした。<button className="link" onClick={onSetup}>設定で確かめる</button></p>}
    {needs(e) && view.state === 'ok' && <p className="hint">{needs(e)}が分かる{food ? '店' : '宿'}だけから探しています。載っていない{food ? '店' : '宿'}にも、条件に合う所があるかもしれません。</p>}
    {view.onlyListed && view.state === 'ok' && (view.far || e.vacant) && <p className="hint">{view.far && `${name}で調べられるのは、中心から3kmまでです。`}{!food && e.vacant && `金額は${dateLabel(e.date)}から${dateLabel(addDays(e.date, 1))}の1泊、大人${e.adults}人で探した最安です。`}</p>}

    {view.state === 'wide' ? <div className="empty"><p>範囲が広すぎます。地図を拡大すると、{food ? '店' : '宿'}が出ます。</p><button className="solid" onClick={onZoom}>この中心で拡大する</button></div>
      : view.state === 'error' ? <div className="empty"><p>{food ? '店' : '宿'}のデータを読み込めませんでした。通信状況を確認してください。</p><button className="solid" onClick={onRetry}>もう一度読み込む</button></div>
      : view.state === 'loading' && !view.list.length ? <ul className="rows" aria-busy>{Array.from({ length: 5 }, (_, i) => <li key={i} className="ghost-row" />)}</ul>
      : !view.list.length ? <div className="empty"><p>この範囲には、条件に合う{food ? '店' : '宿'}がありません。地図を動かすか、条件をゆるめてみてください。</p><button className="solid" onClick={onWiden}>範囲を広げる</button></div>
      : <ul className="rows">{view.list.slice(0, limit).map((s) => <ShopRow key={s.id} s={s} from={from} pay={!!e.pay} onOpen={onOpen} />)}</ul>}
    {view.list.length > limit && <button className="more" onClick={onMore}>さらに表示</button>}
    {!on && view.state === 'ok' && <p className="hint tail">{food ? 'もっと多くの店の営業時間や予算、写真を出すには、ホットペッパーの無料のキーを登録します。' : '料金、評価、空室も出すには、楽天トラベルの無料のキーを登録します。'}<button className="link" onClick={onSetup}>登録のしかた</button></p>}
    {on && <Credit what={e.what} />}
  </>;
}
export const Credit = ({ what }: { what: What }) => (what === 'food'
  ? <p className="source">Powered by <a href="http://webservice.recruit.co.jp/" target="_blank" rel="noreferrer">ホットペッパーグルメ Webサービス</a>【画像提供：ホットペッパー グルメ】</p>
  : <p className="source"><a href="https://webservice.rakuten.co.jp/" target="_blank" rel="noreferrer">Supported by Rakuten Developers</a></p>);
