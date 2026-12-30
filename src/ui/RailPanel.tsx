import { createElement, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Fare } from '../lib/fare';
import { atMinute, beside, bestOf, dayOf, edgeOf, fromField, hm, inkOn, inTime, minutes, sortTrips, tagsOf, toField, useNow, type RailAnswer, type RailFail, type RailLeg, type RailSort, type RailState, type RailTrip } from '../lib/rail';
import { carKey, carWhen, findCar, writeCar, type CarKey } from '../lib/cars';
import { platformsFor } from '../lib/platform';
import { actions, useStore } from '../lib/store';
import { formatDistance } from '../lib/geo';
import { yahooTransit } from '../lib/transit';
import { duration, yen } from '../lib/trip';
import { LineEdit } from './LineForm';
import { PLAIN } from './plain';
import { IconBack, IconBus, IconCable, IconOut, IconRope, IconShip, IconTrain, IconWalk } from './icons';

export interface RailWhen { at: number; by: 'dep' | 'arr'; /** どう選んだか */ kind: 'now' | 'time' | 'first' | 'last' }
export const nowWhen = (): RailWhen => ({ at: Math.floor(Date.now() / 60_000) * 60_000, by: 'dep', kind: 'now' });
const WEEK = '日月火水木金土'; const dayText = (t: number) => { const d = new Date(`${dayOf(t)}T00:00:00Z`); return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日(${WEEK[d.getUTCDay()]})`; };
/** 自分で選んだ便。まだなら、並べ方に合ういちばんの便 */
export const pickTrip = (a: RailAnswer | RailFail | undefined, w: { by: 'dep' | 'arr'; at: number }, id: string | undefined, sort: RailSort, fares: Fares): RailTrip | undefined => (typeof a !== 'object' ? undefined : a.trips.find((t) => t.id === id) ?? (sort === 'dep' ? bestOf(a.trips, w.by, w.at) : sortTrips(inTime(a.trips, w.by, w.at), sort, fares)[0]));
const changes = (t: RailTrip) => (t.changes ? `乗り換え${t.changes}回` : '乗り換えなし');

type Fares = ReadonlyMap<string, Fare>;
/** 約1,230円。バスのように運賃の分からない乗り物が混ざるときは、そのことも書く */
export const fareText = (f: Fare | undefined) => (f?.yen ? `約${yen(f.yen)}${f.miss ? '〜(一部不明)' : ''}` : f && !f.miss ? '無料' : '');

/** 前の便、次の便へ1つずつ動く。端まで来たら続きを調べ、届いたらそのまま動く */
export function useStep(state: RailState, trip: RailTrip | undefined, onPick: (id: string) => void): (dir: 'prev' | 'next') => void {
  const want = useRef<{ dir: 'prev' | 'next'; id: string } | null>(null); const a = typeof state.answer === 'object' ? state.answer : null;
  useEffect(() => { const w = want.current; if (!w || state.busy) return; want.current = null; const t = a && w.id === trip?.id && beside(a.trips, w.id, w.dir); if (t) onPick(t.id); }, [a, state.busy]);
  return useCallback((dir) => { if (!a || !trip) return; const t = beside(a.trips, trip.id, dir); if (t) { onPick(t.id); return; } want.current = { dir, id: trip.id }; state.more(dir); }, [a, trip?.id, state.more, onPick]);
}
/** いちばん端の便で、その先も調べられないとき */
const stuck = (state: RailState, trip: RailTrip, dir: 'prev' | 'next') => typeof state.answer !== 'object' || (!beside(state.answer.trips, trip.id, dir) && (!state.answer[dir] || !!state.answer.old));

/** 折りたたんだままでも、何時に出て何時に着くかが分かり、前後の便に変えられる見出し */
export function RailHead({ state, trip, fares, onStep }: { state: RailState; trip: RailTrip | undefined; fares: Fares; onStep: (dir: 'prev' | 'next') => void }) {
  const now = useNow(); const a = state.answer; if (!trip) return <div className="count"><h1>{a === 'none' ? '便が見つかりません' : a && typeof a !== 'object' ? '時刻を調べられません' : '時刻を調べています'}</h1></div>;
  const ride = trip.legs.find((l) => !l.walk)!; const left = minutes(now, ride.from.t); const soon = ride.from.t > now && left <= 60; const cost = fareText(fares.get(trip.id));
  const button = (dir: 'prev' | 'next') => <button className={`step-${dir}`} aria-label={dir === 'prev' ? '前の便' : '次の便'} disabled={state.busy || stuck(state, trip, dir)} onClick={() => onStep(dir)}><IconBack size={20} /><span aria-hidden>{dir === 'prev' ? '前の便' : '次の便'}</span></button>;
  return <div className="rail-head">{button('prev')}<div aria-live="polite"><h1>{hm(trip.dep)} → {hm(trip.arr)}</h1><p><b>{duration(minutes(trip.dep, trip.arr))}</b>{soon && <span>あと{left}分</span>}{cost && <span>{cost.replace('(一部不明)', '')}</span>}<span>{changes(trip)}</span></p></div>{button('next')}</div>;
}

const KIND = { bus: IconBus, ferry: IconShip, cable: IconCable, rope: IconRope, train: IconTrain, walk: IconWalk };
const Badge = ({ l }: { l: RailLeg }) => <span className="rail-badge" style={{ background: l.color, color: inkOn(l.color) }}>{createElement(KIND[l.icon], { size: 14 })}{l.line}</span>;
const toward = (l: RailLeg) => (l.head ? (/(回り|方面|行き?|ゆき)$/.test(l.head) ? l.head : `${l.head}行き`) : '');

/** ふだんの番線。分からない所は null */
function usePlatforms(t: RailTrip | undefined): readonly (string | null)[] {
  const [got, setGot] = useState<{ id: string; l: (string | null)[] } | null>(null);
  useEffect(() => { if (!t) return; let on = true; void platformsFor(t.legs).then((l) => on && setGot({ id: t.id, l })); return () => { on = false; }; }, [t]);
  return got && got.id === t?.id ? got.l : [];
}
/** 乗り換えに楽だった号車。自分で書き残したものを、次に同じ乗り換えをするときに出す */
function CarNote({ k }: { k: CarKey }) {
  const cars = useStore().cars; const c = findCar(cars, k); const [text, setText] = useState<string | null>(null); const save = (s: string) => { actions.setCars(writeCar(cars, k, s)); setText(null); };
  if (text === null) return c ? <button className="car-note" onClick={() => setText(c.text)}><span className="sr">号車のメモ: </span><b>{c.text}</b><small>{carWhen(k)}</small></button> : <button className="link car-add" onClick={() => setText('')}>楽だった号車を書き残す</button>;
  return <form className="car-form" onSubmit={(e) => { e.preventDefault(); save(text); }}>
    <label><span>{carWhen(k)}に楽な号車</span><input {...PLAIN} autoFocus value={text} maxLength={60} placeholder="例: 6号車のいちばん後ろのドア" onChange={(e) => setText(e.target.value)} /></label>
    <div><button type="submit" className="solid" disabled={!text.trim()}>保存</button><button type="button" className="link" onClick={() => setText(null)}>やめる</button>{c && <button type="button" className="link" onClick={() => save('')}>消す</button>}</div>
  </form>;
}

function Steps({ t, bans, start, goal, open, setOpen }: { t: RailTrip; bans: readonly (string | null)[]; start: string; goal: string; /** 途中の駅を開いているか。便を変えても開いたままにする */ open: boolean; setOpen: (v: boolean) => void }) {
  return <ol className="rail-steps">
    {t.legs.map((l, i) => { const prev = t.legs[i - 1]; const next = t.legs[i + 1];
      if (l.walk) {
        const min = minutes(l.from.t, l.to.t); const inside = !!prev && !!next; if (!min && (inside || (!prev && next && l.metres < 30))) return null;
        return <li key={i} className="walk"><time>{prev ? '' : hm(l.from.t)}</time><i aria-hidden /><div>{!prev && <b>{start}</b>}<p><IconWalk size={17} />{inside && prev.to.name === next.from.name ? `乗り換え ${min}分` : `歩く ${min}分${l.metres >= 50 ? `(${formatDistance(l.metres / 1000)})` : ''}`}</p></div></li>;
      }
      const same = prev && !prev.walk && prev.to.name === l.from.name; const wait = prev ? minutes(prev.to.t, l.from.t) : 0; const nextRides = next && !next.walk; const key = carKey(t.legs, i);
      return <li key={i} className="ride" style={{ '--c': l.color } as React.CSSProperties}><time>{hm(l.from.t)}</time><i aria-hidden /><div>
        <b>{l.from.name}</b>{bans[i] && <span className="rail-ban">{bans[i]}番線</span>}{(wait >= 5 || same) && <small>{wait}分待つ</small>}
        <p className="rail-line"><Badge l={l} />{l.sub && <span>{l.sub}</span>}{l.paid && <em>別料金</em>}{l.book && <em>要予約</em>}{l.mine && <em>自分で登録</em>}</p>{l.mine && <LineEdit id={l.mine} />}
        {l.head && <p>{toward(l)}</p>}{key && <CarNote k={key} />}
        {l.mid.length ? <button className="rail-via" aria-expanded={open} onClick={() => setOpen(!open)}><span>途中の{l.mid.length}{l.icon === 'bus' || l.icon === 'ferry' ? 'か所' : '駅'}{open ? 'を閉じる' : 'を見る'}</span><small>{minutes(l.from.t, l.to.t)}分</small></button> : <p>次{l.icon === 'bus' || l.icon === 'ferry' ? '' : 'の駅'}で降りる({minutes(l.from.t, l.to.t)}分)</p>}
        {open && l.mid.length > 0 && <ul className="rail-mid">{l.mid.map((m, j) => <li key={j}><time>{hm(m.t)}</time>{m.name}</li>)}</ul>}
        {!(nextRides && next.from.name === l.to.name) && <p className="rail-off"><time>{hm(l.to.t)}</time><b>{l.to.name}</b></p>}
      </div></li>; })}
    <li className="goal"><time>{hm(t.arr)}</time><i aria-hidden /><div><b>{goal}</b></div></li>
  </ol>;
}

const WHY: Record<RailFail, string> = { net: '時刻を調べられませんでした。通信状況を確かめるか、少し待ってからもう一度お試しください。', none: 'この条件では便が見つかりませんでした。時刻を変えるか、近くの駅を指定してみてください。', busy: '問い合わせが混み合っていて、いまは調べられません。数分待ってからもう一度お試しください。それまでは下のGoogleの経路で調べられます。', out: 'この日の時刻表は、まだ用意されていません。2か月ほど先までの日付で調べられます。' };
const SORTS: [RailSort, string][] = [['dep', '時刻順'], ['fast', '最短'], ['cheap', '最安'], ['few', '乗換少'], ['walk', '徒歩少']];
/** 便の一覧。選んだ便は、その場で乗り換えの順に開く */
export function RailList({ state, when, trip, fares, sort, onSort, onStep, onPick, start, goal, tools, onUse, useLabel }: { state: RailState; when: { by: 'dep' | 'arr'; at: number }; trip: RailTrip | undefined; fares: Fares; sort: RailSort; onSort: (s: RailSort) => void; onStep: (dir: 'prev' | 'next') => void; onPick: (id: string) => void; start: string; goal: string; tools: React.ReactNode; onUse?: (t: RailTrip) => void; useLabel?: string }) {
  const now = useNow(); const a = state.answer; const trips = typeof a === 'object' ? a.trips : []; const tags = useMemo(() => tagsOf(trips), [a]); const [shut, setShut] = useState(false); const [via, setVia] = useState(false); const bans = usePlatforms(shut ? undefined : trip);
  const shown = useMemo(() => (sort === 'dep' ? trips : sortTrips(inTime(trips, when.by, when.at), sort, fares)), [a, sort, fares, when.by, when.at]); useEffect(() => setShut(false), [trip?.id]);
  if (!a) return <div className="rail-box">{tools}<div className="rail-wait" role="status"><span className="sr">時刻を調べています</span>{[0, 1, 2].map((i) => <i key={i} aria-hidden />)}</div></div>;
  if (typeof a !== 'object') return <div className="rail-box">{tools}<div className="notice" role="status"><p>{WHY[a]}</p>{(a === 'net' || a === 'busy') && <button className="solid" onClick={state.again}>もう一度調べる</button>}</div></div>;
  let day = dayOf(shown[0]?.dep ?? now); const today = dayOf(now); const timed = sort === 'dep'; const guess = shown.some((t) => fares.get(t.id)?.yen);
  const more = (dir: 'prev' | 'next') => a[dir] && !a.old && <button className={`rail-more ${dir}`} disabled={state.busy} onClick={() => state.more(dir)}>{state.busy ? '調べています' : dir === 'prev' ? '前の便をもっと見る' : '次の便をもっと見る'}</button>;
  return <div className="rail-box">
    <div className="seg five" role="group" aria-label="並べ方">{SORTS.map(([k, l]) => <button key={k} aria-pressed={sort === k} onClick={() => onSort(k)}><span data-t={l}>{l}</span></button>)}</div>
    {a.old && <p className="notice flat" role="status">いまは調べられないため、前に調べた便を出しています。</p>}
    {a.onlyPaid && <p className="notice flat" role="status">この時間は、新幹線や特急を使わない便が見つかりませんでした。別料金の便を出しています。</p>}
    {sort === 'cheap' && shown.some((t) => t.paid || fares.get(t.id)?.miss) && <p className="hint">特急料金やバス代がかかる便は、金額が出ないため後ろに並べています。</p>}
    {timed && more('prev')}
    <ul className="rail-list">{shown.map((t, i) => { const on = t.id === trip?.id && !shut; const r = t.legs.filter((l) => !l.walk); const d = dayOf(t.dep); const head = timed && ((i === 0 && d !== today) || d !== day); day = d; const cost = fareText(fares.get(t.id));
      return <li key={t.id} className={`${on ? 'on' : ''}${r[0]!.from.t < now ? ' gone' : ''}`}>{head && <h3>{dayText(t.dep)}</h3>}
        <button className="rail-trip" aria-expanded={on} onClick={() => (on ? setShut(true) : (setShut(false), onPick(t.id)))}>
          <span className="rail-time"><b>{hm(t.dep)} → {hm(t.arr)}</b><span>{duration(minutes(t.dep, t.arr))}</span></span>
          <span className="rail-lines">{r.map((l, j) => <Badge key={j} l={l} />)}</span>
          <small>{cost && <b>{cost}{t.paid ? '+特急料金など' : ''}</b>}{[r[0]!.from.t < now ? '出発済み' : '', changes(t), t.walk ? `歩き${t.walk}分` : '', t.paid && !cost ? '別料金あり' : ''].filter(Boolean).join('、')}{tags.has(t.id) && <em>{tags.get(t.id)}</em>}</small>
        </button>
        {on && <><Steps t={t} bans={bans} start={start} goal={goal} open={via} setOpen={setVia} />
          <div className="rail-pager"><button disabled={state.busy || stuck(state, t, 'prev')} onClick={() => onStep('prev')}><IconBack size={18} />前の便</button><button disabled={state.busy || stuck(state, t, 'next')} onClick={() => onStep('next')}>次の便<IconBack size={18} /></button></div>
          {onUse && <button className="solid wide-btn" onClick={() => onUse(t)}>{useLabel}</button>}
          <FareLink t={t} /><BusCredit t={t} />{bans.some(Boolean) && <PlatformCredit />}</>}
      </li>; })}</ul>
    {timed && more('next')}
    {tools}
    {guess && <p className="hint">運賃は大人1人の片道きっぷの目安です。乗り継ぎの割引や定期券は入っていません。</p>}
    {trip && trip.walk >= 25 && <p className="hint">歩く時間が長い経路です。下のGoogleの経路も見比べてください。</p>}
  </div>;
}
const OwnCredit = () => <p className="hint">「自分で登録」の便は、登録した時刻のとおりに出しています。年末年始やダイヤの改正では変わることがあるので、乗る前に公式の案内で確かめてください。</p>;
/** 公式ページを見て入れた時刻表。確かめた日と、運休などの注意を書く */
const HandCredit = ({ h, yen }: { h: NonNullable<RailLeg['hand']>; /** 運賃も載せてある */ yen: boolean }) => <p className={h.changed ? 'notice flat' : 'hint'}>{h.changed ? `${h.name}は、公式の時刻表が変わったようです。乗る前に確かめてください。` : `${h.name}の${yen ? '時刻と運賃' : '時刻'}は、${h.at.replaceAll('-', '.')}に公式サイトで確かめたものです。`}{h.note || '天候や点検で運休することがあります。'}<a href={h.url} target="_blank" rel="noreferrer">公式の時刻表</a></p>;
/** 予約のいるバスの注意と、時刻表の出どころ。正しさの保証がないことも書く */
function BusCredit({ t }: { t: RailTrip }) {
  const src = [...new Set(t.legs.flatMap((l) => (l.src && !l.hand ? [l.src] : [])))]; const hand = [...new Map(t.legs.flatMap((l) => (l.hand ? [[l.hand.name, l.hand] as const] : []))).values()]; const mine = t.legs.some((l) => l.mine); if (!src.length && !hand.length) return mine ? <OwnCredit /> : null;
  return <>{t.legs.some((l) => l.book) && <p className="notice flat">要予約の便を含みます。乗る前に、運行する会社や市町村の案内で予約の方法を確かめてください。</p>}
    {hand.map((h) => <HandCredit key={h.name} h={h} yen={t.legs.some((l) => l.hand?.name === h.name && l.yen != null)} />)}{src.length > 0 && <p className="hint">{hand.length ? 'ほかの' : ''}時刻は{src.join('、')}の公開データを加工したものです。臨時の変更などで、実際と違うことがあります。</p>}{mine && <OwnCredit />}</>;
}
const PlatformCredit = () => <p className="hint">番線は、ふだん使われているものです。変わることがあるので、乗る日の駅の案内で確かめてください。<a href="https://ja.wikipedia.org/" target="_blank" rel="noreferrer">ウィキペディア</a>の各駅の記事をもとにしています(<a href="https://creativecommons.org/licenses/by-sa/4.0/deed.ja" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>)。</p>;
/** 目安の運賃と特急料金を、同じ駅と時刻で確かめられるようにする */
function FareLink({ t }: { t: RailTrip }) {
  const r = t.legs.filter((l) => !l.walk && l.icon === 'train'); const a = r[0]; const b = r.at(-1); if (!a || !b) return null; const date = dayOf(a.from.t);
  return <a className="textlink rail-fare" href={yahooTransit(a.from.name, b.to.name, date, Math.round((a.from.t - atMinute(date, 0)) / 60_000))} target="_blank" rel="noreferrer">{t.paid ? '特急料金と遅れ' : '正確な運賃と遅れ'}をYahoo!で見る<IconOut size={15} /></a>;
}
export const RailCredit = () => <p className="hint">時刻は<a href="https://transitous.org/sources/" target="_blank" rel="noreferrer">Transitous</a>が集めた時刻表によるもので、遅れや運休、臨時の変更は入っていません。大事な移動の前には、鉄道会社の案内でも確かめてください。</p>;

/** いつ出るか、いつまでに着くか */
export const LocalSwitch = ({ on, set }: { on: boolean; set: (v: boolean) => void }) => <label className="switch"><input id="rail-local" type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} /><span>新幹線・特急を使わない</span></label>;
export function RailWhenBar({ when, onWhen }: { when: RailWhen; onWhen: (w: RailWhen) => void }) {
  const timed = when.kind === 'time'; const base = when.kind === 'last' || when.kind === 'first' ? Date.now() : when.at;
  const edge = (kind: 'first' | 'last') => onWhen({ ...edgeOf(when.kind === 'now' ? Date.now() : when.kind === 'time' ? when.at : when.kind === 'last' ? when.at - 86_400_000 : when.at, kind), kind });
  return <div className="rail-when">
    <div className="seg wrap" role="group" aria-label="時刻の決め方">
      <button aria-pressed={when.kind === 'now'} onClick={() => onWhen(nowWhen())}>いま</button>
      <button aria-pressed={timed && when.by === 'dep'} onClick={() => onWhen({ at: base, by: 'dep', kind: 'time' })}>出発</button>
      <button aria-pressed={timed && when.by === 'arr'} onClick={() => onWhen({ at: timed ? base : base + 3_600_000, by: 'arr', kind: 'time' })}>到着</button>
      <button aria-pressed={when.kind === 'first'} onClick={() => edge('first')}>始発</button>
      <button aria-pressed={when.kind === 'last'} onClick={() => edge('last')}>終電</button>
    </div>
    {timed && <label className="field"><span className="sr">{when.by === 'dep' ? '出発する日時' : '着きたい日時'}</span><input id="rail-at" type="datetime-local" value={toField(when.at)} onChange={(e) => { const t = fromField(e.target.value); if (t !== null) onWhen({ ...when, at: t }); }} /></label>}
    {when.at > Date.now() + 60 * 86_400_000 && <p className="hint">2か月より先の日付は、時刻表がそろっていないことがあります。</p>}
  </div>;
}
