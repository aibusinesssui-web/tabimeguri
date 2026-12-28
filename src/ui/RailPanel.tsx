import { useEffect, useMemo, useState } from 'react';
import { atMinute, bestOf, dayOf, edgeOf, fromField, hm, inkOn, minutes, tagsOf, toField, useNow, type RailAnswer, type RailFail, type RailLeg, type RailState, type RailTrip } from '../lib/rail';
import { formatDistance } from '../lib/geo';
import { yahooTransit } from '../lib/transit';
import { duration } from '../lib/trip';
import { IconBus, IconOut, IconTrain, IconWalk } from './icons';

export interface RailWhen { at: number; by: 'dep' | 'arr'; /** どう選んだか */ kind: 'now' | 'time' | 'first' | 'last' }
export const nowWhen = (): RailWhen => ({ at: Math.floor(Date.now() / 60_000) * 60_000, by: 'dep', kind: 'now' });
const WEEK = '日月火水木金土'; const dayText = (t: number) => { const d = new Date(`${dayOf(t)}T00:00:00Z`); return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日(${WEEK[d.getUTCDay()]})`; };
export const pickTrip = (a: RailAnswer | RailFail | undefined, by: 'dep' | 'arr', id?: string): RailTrip | undefined => (typeof a === 'object' ? a.trips.find((t) => t.id === id) ?? bestOf(a.trips, by) : undefined);
const changes = (t: RailTrip) => (t.changes ? `乗り換え${t.changes}回` : '乗り換えなし');

/** 折りたたんだままでも、何時に出て何時に着くかが分かる見出し */
export function RailHead({ state, trip }: { state: RailState; trip: RailTrip | undefined }) {
  const now = useNow(); const a = state.answer; if (!trip) return <div className="count"><h1>{a === 'none' ? '便が見つかりません' : a && typeof a !== 'object' ? '時刻を調べられません' : '時刻を調べています'}</h1></div>;
  const ride = trip.legs.find((l) => !l.walk)!; const left = minutes(now, ride.from.t);
  return <div className="count rail-head"><h1>{hm(trip.dep)} → {hm(trip.arr)}</h1><p><b>{duration(minutes(trip.dep, trip.arr))}</b>、{changes(trip)}{ride.from.t > now && left <= 60 ? `、発車まで${left}分` : ''}</p></div>;
}

const Badge = ({ l }: { l: RailLeg }) => <span className="rail-badge" style={{ background: l.color, color: inkOn(l.color) }}>{l.icon === 'bus' ? <IconBus size={14} /> : <IconTrain size={14} />}{l.line}</span>;
const toward = (l: RailLeg) => (l.head ? (/(回り|方面|行|ゆき)$/.test(l.head) ? l.head : `${l.head}行き`) : '');

function Steps({ t, start, goal }: { t: RailTrip; start: string; goal: string }) {
  const [open, setOpen] = useState<number | null>(null);
  return <ol className="rail-steps">
    {t.legs.map((l, i) => { const prev = t.legs[i - 1]; const next = t.legs[i + 1];
      if (l.walk) {
        const min = minutes(l.from.t, l.to.t); const inside = !!prev && !!next; if (inside && !min) return null;
        return <li key={i} className="walk"><time>{prev ? '' : hm(l.from.t)}</time><i aria-hidden /><div>{!prev && <b>{start}</b>}<p><IconWalk size={17} />{inside && prev.to.name === next.from.name ? `乗り換え ${min}分` : `歩く ${min}分${l.metres >= 50 ? `(${formatDistance(l.metres / 1000)})` : ''}`}</p></div></li>;
      }
      const same = prev && !prev.walk && prev.to.name === l.from.name; const wait = prev ? minutes(prev.to.t, l.from.t) : 0; const nextRides = next && !next.walk;
      return <li key={i} className="ride" style={{ '--c': l.color } as React.CSSProperties}><time>{hm(l.from.t)}</time><i aria-hidden /><div>
        <b>{l.from.name}</b>{(wait >= 5 || same) && <small>{wait}分待つ</small>}
        <p className="rail-line"><Badge l={l} />{l.sub && <span>{l.sub}</span>}{l.paid && <em>別料金</em>}</p>
        {l.head && <p>{toward(l)}</p>}
        {l.mid.length ? <button className="link" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>{l.mid.length + 1}駅目で降りる({minutes(l.from.t, l.to.t)}分)</button> : <p>次で降りる({minutes(l.from.t, l.to.t)}分)</p>}
        {open === i && <ul className="rail-mid">{l.mid.map((s, j) => <li key={j}><time>{hm(s.t)}</time>{s.name}</li>)}</ul>}
        {!(nextRides && next.from.name === l.to.name) && <p className="rail-off"><time>{hm(l.to.t)}</time><b>{l.to.name}</b></p>}
      </div></li>; })}
    <li className="goal"><time>{hm(t.arr)}</time><i aria-hidden /><div><b>{goal}</b></div></li>
  </ol>;
}

const WHY: Record<RailFail, string> = { net: '時刻を調べられませんでした。通信状況を確かめるか、少し待ってからもう一度お試しください。', none: 'この条件では便が見つかりませんでした。時刻を変えるか、近くの駅を指定してみてください。', out: 'この日の時刻表は、まだ用意されていません。2か月ほど先までの日付で調べられます。' };
/** 便の一覧。選んだ便は、その場で乗り換えの順に開く */
export function RailList({ state, trip, onPick, start, goal, tools, onUse, useLabel }: { state: RailState; trip: RailTrip | undefined; onPick: (id: string) => void; start: string; goal: string; tools: React.ReactNode; onUse?: (t: RailTrip) => void; useLabel?: string }) {
  const now = useNow(); const a = state.answer; const trips = typeof a === 'object' ? a.trips : []; const tags = useMemo(() => tagsOf(trips), [a]); const [shut, setShut] = useState(false);
  useEffect(() => setShut(false), [trip?.id]);
  const bar = (prev: boolean) => <div className="rail-tools">{tools}{prev && <button className="link" disabled={state.busy} onClick={() => state.more('prev')}>前の便</button>}</div>;
  if (!a) return <div className="rail-box">{bar(false)}<div className="rail-wait" role="status"><span className="sr">時刻を調べています</span>{[0, 1, 2].map((i) => <i key={i} aria-hidden />)}</div></div>;
  if (typeof a !== 'object') return <div className="rail-box">{bar(false)}<div className="notice" role="status"><p>{WHY[a]}</p>{a === 'net' && <button className="solid" onClick={state.again}>もう一度調べる</button>}</div></div>;
  let day = dayOf(trips[0]?.dep ?? now); const today = dayOf(now);
  return <div className="rail-box">
    {bar(!!a.prev && !a.old)}
    {a.old && <p className="notice flat" role="status">通信できないため、前に調べた便を出しています。</p>}
    {a.onlyPaid && <p className="notice flat" role="status">この時間は、新幹線や特急を使わない便が見つかりませんでした。別料金の便を出しています。</p>}
    <ul className="rail-list">{trips.map((t, i) => { const on = t.id === trip?.id && !shut; const r = t.legs.filter((l) => !l.walk); const d = dayOf(t.dep); const head = (i === 0 && d !== today) || d !== day; day = d;
      return <li key={t.id} className={`${on ? 'on' : ''}${r[0]!.from.t < now ? ' gone' : ''}`}>{head && <h3>{dayText(t.dep)}</h3>}
        <button className="rail-trip" aria-expanded={on} onClick={() => (on ? setShut(true) : (setShut(false), onPick(t.id)))}>
          <span className="rail-time"><b>{hm(t.dep)} → {hm(t.arr)}</b><span>{duration(minutes(t.dep, t.arr))}</span></span>
          <span className="rail-lines">{r.map((l, j) => <Badge key={j} l={l} />)}</span>
          <small>{[r[0]!.from.t < now ? '出発済み' : '', changes(t), t.walk ? `歩き${t.walk}分` : '', t.paid ? '別料金あり' : ''].filter(Boolean).join('、')}{tags.has(t.id) && <em>{tags.get(t.id)}</em>}</small>
        </button>
        {on && <><Steps key={t.id} t={t} start={start} goal={goal} />{onUse && <button className="solid wide-btn" onClick={() => onUse(t)}>{useLabel}</button>}
          <Fare t={t} /></>}
      </li>; })}</ul>
    {a.next && !a.old && <button className="rail-more" disabled={state.busy} onClick={() => state.more('next')}>{state.busy ? '調べています' : '次の便'}</button>}
    {trip && trip.walk >= 25 && <p className="hint">歩く時間が長い経路です。京都市バスなど、この時刻表に入っていないバスもあるので、下のGoogleの経路も見比べてください。</p>}
  </div>;
}
/** 運賃はこの時刻表に入っていないので、同じ駅と時刻で調べられるようにする */
function Fare({ t }: { t: RailTrip }) {
  const r = t.legs.filter((l) => !l.walk && l.icon === 'train'); const a = r[0]; const b = r.at(-1); if (!a || !b) return null; const date = dayOf(a.from.t);
  return <a className="textlink rail-fare" href={yahooTransit(a.from.name, b.to.name, date, Math.round((a.from.t - atMinute(date, 0)) / 60_000))} target="_blank" rel="noreferrer">運賃と遅れをYahoo!で見る<IconOut size={15} /></a>;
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
