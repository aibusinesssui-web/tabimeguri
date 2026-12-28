import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import type { Dataset } from '../lib/data';
import { distanceKm, formatDistance } from '../lib/geo';
import { ownName, ownStop, sortOwn } from '../lib/own';
import { actions, shopCopy, spotStop, today, useStore, type Mark } from '../lib/store';
import { addDays, clock, dateLabel, dayText, duration, fromInput, newDay, pointOf, relink, schedule, toInput, uid, yen, type Day, type Move, type Plan, type RoadLookup, type Slot, type Stop, type Trip } from '../lib/trip';
import type { LatLon, Station } from '../lib/types';
import { gaps } from '../lib/meals';
import { placedAt } from '../lib/address';
import { useAddress, type What } from '../lib/places';
import { useFound } from './useFound';
import type { EatTarget } from './EatPanel';
import { ShowLine } from './Shows';
import { useKept } from '../lib/offline';
import { daySky, hourSky, useWeather } from '../lib/weather';
import { DayWeather, HourWeather, Incoming, KeepRow, PasteTrip, SendTrip } from './TripTools';
import { bestOrder } from '../lib/suggest';
import { press } from '../lib/stamp';
import { undoTrip } from '../lib/merge';
import { NewTrip } from './AddToTrip';
import { ANY_COLOR } from './colors';
import { TripCover } from './TripCover';
import { OwnDot } from './Own';
import { PLAIN } from './plain';
import { IconCheck, ShopIcon, AnyIcon, IconCar, IconDown, IconFlag, IconLocate, IconPin, IconPlan, IconPlus, IconShare, IconSwap, IconTrain, IconTrash, IconUp, IconWalk } from './icons';
import { LegEditor, NumField, rideText } from './LegEditor';

export interface TripSel { trip: string; day: string }
interface Common { roads: RoadLookup; ds: Dataset; stations: Station[]; marks: Record<string, Mark>; kmh: number; me: LatLon | null; onOpen: (id: string) => void; onShow: (p: LatLon) => void; onSuggest: (target?: TripSel) => void; onEat: (what: What, target: EatTarget) => void }
/** after は変更した直後の旅程。戻すまでに別の端末から届いた変更と見分ける */
interface Undo { text: string; trip: Trip; at: number; after?: Trip }

const span = (t: Trip) => `${dateLabel(t.date)}${t.days.length > 1 ? `〜${dateLabel(addDays(t.date, t.days.length - 1))}` : ''}`;
const MODE_TEXT = { walk: '徒歩', transit: '電車・バス', car: '車' } as const;
const ModeIcon = ({ m }: { m: Move['mode'] }) => (m === 'walk' ? <IconWalk size={18} /> : m === 'car' ? <IconCar size={18} /> : <IconTrain size={18} />);

export function Trips({ trips, sel, onSel, incoming, onIncoming, ...c }: Common & { incoming: Trip | null; onIncoming: (t: Trip | null) => void; trips: Trip[]; sel: TripSel | null; onSel: (s: TripSel | null) => void }) {
  const kept = useKept(); const [making, setMaking] = useState(false); const [undo, setUndo] = useState<Undo | null>(null);
  useEffect(() => { if (!undo) return; const t = setTimeout(() => setUndo(null), 9000); return () => clearTimeout(t); }, [undo]);
  const trip = sel ? trips.find((t) => t.id === sel.trip) : undefined;
  // 変更の直前に呼ばれる。変更した後の形は、いまの処理が終わったところで控える
  const keep = (t: Trip, text: string) => { const u: Undo = { text, trip: t, at: trips.findIndex((x) => x.id === t.id) }; queueMicrotask(() => { u.after = actions.trip(t.id); }); setUndo(u); };
  const list = [...trips].sort((a, b) => { const p = (t: Trip) => addDays(t.date, t.days.length - 1) < today(); return Number(p(a)) - Number(p(b)) || (a.date < b.date ? -1 : 1) * (p(a) ? -1 : 1); }); // 近い旅から順に、終わった旅はその後ろに
  const take = (replace: boolean) => {
    const t = incoming!; const at = trips.findIndex((x) => x.id === t.id); const x = at >= 0 && !replace ? { ...t, id: uid() } : t;
    if (at >= 0 && replace) { keep(trips[at]!, `「${t.title}」を届いた内容に置き換えました。`); actions.editTrip(t.id, () => x); } else actions.putTrip(x, 0);
    onIncoming(null); onSel({ trip: x.id, day: x.days[0]!.id });
  };
  return (
    <div className="trips">
      {incoming && <Incoming trip={incoming} mine={trips.find((t) => t.id === incoming.id)} onTake={take} onClose={() => onIncoming(null)} />}
      {trip ? <TripView key={trip.id} trip={trip} dayId={sel!.day} onDay={(day) => onSel({ trip: trip.id, day })} onGone={() => onSel(null)} keep={keep} {...c} /> : <>
        {!making && !incoming && <button className="offer" onClick={() => c.onSuggest()}><IconPlan size={24} /><span><b>おすすめの巡り方から作る</b><small>日にちと時間から、3つの案を出します</small></span></button>}
        {trips.length === 0 && !making && !incoming && <div className="empty"><p>行きたい場所を並べると、到着と出発の時刻、歩く距離、費用の合計が自動で決まります。電車の時刻も1本ずつ入れられます。</p></div>}
        {incoming ? null : making || !trips.length ? <NewTrip onMake={(id) => { setMaking(false); onSel({ trip: id, day: actions.trip(id)!.days[0]!.id }); }} onCancel={trips.length ? () => setMaking(false) : undefined} />
          : <button className="ghost" onClick={() => setMaking(true)}>自分で場所を選んで作る</button>}
        <ul className="albums">{list.map((t) => { const n = t.days.reduce((k, d) => k + d.stops.length, 0); return <li key={t.id}><button className="album" onClick={() => onSel({ trip: t.id, day: t.days[0]!.id })}><TripCover trip={t} ds={c.ds}><b>{t.title}</b><small>{span(t)}<i />{n}か所{kept[t.id] && <><i />圏外でも可</>}</small></TripCover></button></li>; })}</ul>
        {!making && !incoming && <PasteTrip onGot={onIncoming} />}
      </>}
      {undo && <div className="undo" role="status"><span>{undo.text}</span><button onClick={() => { actions.putTrip(undoTrip(undo.after, undo.trip, actions.trip(undo.trip.id)), Math.max(0, undo.at)); setUndo(null); }}>元に戻す</button></div>}
    </div>
  );
}

function TripView({ trip, dayId, onDay, onGone, keep, ...c }: Common & { trip: Trip; dayId: string; onDay: (id: string) => void; onGone: () => void; keep: (t: Trip, text: string) => void }) {
  const index = Math.max(0, trip.days.findIndex((d) => d.id === dayId)); const day = trip.days[index]!; const date = addDays(trip.date, index);
  const [edit, setEdit] = useState<string | null>(null); const [adding, setAdding] = useState(day.stops.length === 0); const [setup, setSetup] = useState(false); const [sending, setSending] = useState(false); const [msg, setMsg] = useState('');
  useEffect(() => { setEdit(null); setAdding(day.stops.length === 0); setMsg(''); }, [day.id]);
  const plans = useMemo(() => trip.days.map((d) => schedule(d, c.kmh, c.roads)), [trip.days, c.kmh, c.roads]);
  const plan = plans[index] as Plan; const total = plans.reduce((n, p) => n + p.cost, 0);
  const spotOf = useMemo(() => new Map(c.ds.spots.map((s) => [s.id, s])), [c.ds]);
  // 出かけた日の場所を、まとめて「行った」に残す
  const fresh = date <= today() ? day.stops.flatMap((s) => (s.spot && !c.marks[s.spot.id]?.been?.includes(date) ? [s.spot] : [])) : [];
  const holes = useMemo(() => gaps(plan, index < trip.days.length - 1), [plan, index, trip.days.length]);
  const lookNear = (s: Stop, what: What) => { const at = pointOf(s); if (at) c.onEat(what, { trip: trip.id, day: day.id, after: s.id, label: s.name, at }); };
  const put = (f: (d: Day) => Day) => actions.editDay(trip.id, day.id, f);
  const patch = (id: string, f: (s: Stop) => Stop) => put((d) => ({ ...d, stops: d.stops.map((s) => (s.id === id ? f(s) : s)) }));
  const arrange = (after: Stop[]) => put((d) => ({ ...d, stops: relink(d.stops, after) }));
  const shift = (i: number, by: number) => {
    const s = [...day.stops]; const [x] = s.splice(i, 1); s.splice(i + by, 0, x!); const after = relink(day.stops, s);
    if (day.stops.some((o) => o.leg.rides && !after.find((n) => n.id === o.id)?.leg.rides)) keep(trip, '順番を変え、合わなくなった便の時刻を消しました。');
    arrange(s);
  };
  const tidy = () => {
    const b = bestOrder(day, c.kmh); if (!b) { setMsg('いまより早く回れる順番は見つかりませんでした。'); return; }
    keep(trip, b.saved > 0 ? `順番を変え、約${duration(b.saved)}短くなりました。` : '決めた時刻に間に合う順番に変えました。'); arrange(b.stops); setEdit(null); setMsg('');
  };
  const remove = (s: Stop) => { keep(trip, `「${s.name}」を外しました。`); arrange(day.stops.filter((x) => x.id !== s.id)); setEdit(null); };
  const moveTo = (s: Stop, to: string) => {
    keep(trip, `「${s.name}」を${trip.days.findIndex((d) => d.id === to) + 1}日目へ移しました。`);
    actions.editTrip(trip.id, (t) => ({ ...t, days: t.days.map((d) => (d.id === day.id ? { ...d, stops: relink(d.stops, d.stops.filter((x) => x.id !== s.id)) } : d.id === to ? { ...d, stops: [...d.stops, { ...s, leg: { mode: 'auto' } }] } : d)) }));
    setEdit(null);
  };
  // 天気は、着く時刻のその場所の予報を出す。1日の見出しは、いちばん長くいる場所のもの
  const spotted = plan.slots.flatMap((s) => { const p = pointOf(s.stop); return p ? [{ s, p }] : []; }); const sky = useWeather(spotted.map((x) => x.p), date);
  const base = [...spotted].sort((a, b) => b.s.stop.stay - a.s.stop.stay)[0]; const baseSky = base && sky(base.p); const today1 = baseSky && daySky(baseSky, date);
  const hourOf = (s: Slot) => { const p = pointOf(s.stop); const k = p && sky(p); const h = k && !today1?.rough ? hourSky(k, date, s.start) : null; return h ? <HourWeather s={h} /> : null; };
  const share = async () => {
    const text = dayText(trip, index, c.kmh, c.roads);
    if (navigator.share) { try { await navigator.share({ title: trip.title, text }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(text); setMsg('この日の予定をコピーしました。'); } catch { setMsg('コピーできませんでした。'); }
  };

  return <>
    <div className="days" role="group" aria-label="日にち">
      {trip.days.map((d, i) => <button key={d.id} aria-pressed={d.id === day.id} onClick={() => onDay(d.id)}><b>{i + 1}日目</b><small>{dateLabel(addDays(trip.date, i))}</small></button>)}
      {trip.days.length < 30 && <button className="plus" aria-label="1日増やす" onClick={() => { const d = newDay(); actions.editTrip(trip.id, (t) => ({ ...t, days: [...t.days, d] })); onDay(d.id); }}><IconPlus size={20} /></button>}
    </div>
    {today1 && <DayWeather s={today1} at={base!.s.stop.name} t={baseSky!.t} />}
    {day.stops.length > 0 && <dl className="sums">
      <div><dt>出発</dt><dd><input id="day-start" type="time" aria-label="この日の出発時刻" value={toInput(day.start)} onChange={(e) => { const t = fromInput(e.target.value); if (t !== undefined) put((d) => ({ ...d, start: t })); }} /></dd></div>
      <div><dt>終わり</dt><dd>{clock(plan.end)}</dd></div><div><dt>歩く</dt><dd>{plan.walkKm < 0.05 ? '0km' : formatDistance(plan.walkKm)}</dd></div><div><dt>費用</dt><dd>{yen(plan.cost)}</dd></div>
    </dl>}
    {(trip.budget !== undefined || trip.days.length > 1) && total > 0 && <p className={`budget${trip.budget !== undefined && total > trip.budget ? ' over' : ''}`}>旅全体の費用 {yen(total)}{trip.budget !== undefined && (total > trip.budget ? `(予算を${yen(total - trip.budget)}超えています)` : `(予算の残り ${yen(trip.budget - total)})`)}</p>}

    <ol className="line">
      {plan.slots.map((s, i) => <li key={s.stop.id}>
        {s.move && <LegRow slot={s} open={edit === `leg:${s.stop.id}`} onToggle={() => setEdit(edit === `leg:${s.stop.id}` ? null : `leg:${s.stop.id}`)}>
          <LegEditor prev={plan.slots[i - 1]!} slot={s} date={date} stations={c.stations} kmh={c.kmh} onChange={(f) => patch(s.stop.id, (x) => ({ ...x, leg: f(x.leg) }))} />
        </LegRow>}
        <StopRow sky={hourOf(s)} show={s.stop.spot && <ShowLine spot={spotOf.get(s.stop.spot.id)} date={date} spots={c.ds.spots} />} slot={s} n={i + 1} open={edit === s.stop.id} onToggle={() => setEdit(edit === s.stop.id ? null : s.stop.id)}>
          <div className="editor">
            <div className="pair"><NumField id={`stay-${s.stop.id}`} label="滞在" unit="分" max={1440} step={5} value={s.stop.stay || undefined} placeholder="0" onChange={(v) => patch(s.stop.id, (x) => ({ ...x, stay: v ?? 0 }))} />
              <NumField id={`cost-${s.stop.id}`} label="入場料・食事など" unit="円" value={s.stop.cost} placeholder="0" onChange={(v) => patch(s.stop.id, ({ cost: _, ...x }) => (v === undefined ? x : { ...x, cost: v }))} /></div>
            <label className="field"><span>始まる時刻が決まっている場合(予約、開門など)</span><span className="unit"><input id={`at-${s.stop.id}`} type="time" value={s.stop.at === undefined ? '' : toInput(s.stop.at)} onChange={(e) => { const t = fromInput(e.target.value); patch(s.stop.id, ({ at: _, ...x }) => (t === undefined ? x : { ...x, at: t })); }} />{s.stop.at !== undefined && <button className="link" onClick={() => patch(s.stop.id, ({ at: _, ...x }) => x)}>決めない</button>}</span></label>
            <label className="field"><span>メモ</span><textarea {...PLAIN} id={`memo-${s.stop.id}`} rows={2} value={s.stop.note ?? ''} placeholder="予約番号、見たいものなど" onChange={(e) => { const v = e.target.value; patch(s.stop.id, ({ note: _, ...x }) => (v ? { ...x, note: v } : x)); }} /></label>
            <div className="btns small"><button className="ghost" disabled={i === 0} onClick={() => shift(i, -1)}><IconUp size={17} />前へ</button><button className="ghost" disabled={i === day.stops.length - 1} onClick={() => shift(i, 1)}><IconDown size={17} />後へ</button><button className="ghost warn" onClick={() => remove(s.stop)}><IconTrash size={17} />外す</button></div>
            {trip.days.length > 1 && <label className="field"><span>別の日へ移す</span><select id={`to-${s.stop.id}`} value={day.id} onChange={(e) => moveTo(s.stop, e.target.value)}>{trip.days.map((d, k) => <option key={d.id} value={d.id}>{k + 1}日目 {dateLabel(addDays(trip.date, k))}</option>)}</select></label>}
            {s.stop.spot ? <button className="link" onClick={() => c.onOpen(s.stop.spot!.id)}>この場所の説明と写真を見る</button> : pointOf(s.stop) && <button className="link" onClick={() => c.onShow(pointOf(s.stop)!)}>地図で見る</button>}
            {pointOf(s.stop) && <div className="btns small"><button className="ghost" onClick={() => lookNear(s.stop, 'food')}><ShopIcon k="food" size={17} />近くの食事</button><button className="ghost" onClick={() => lookNear(s.stop, 'inn')}><ShopIcon k="inn" size={17} />近くの宿</button></div>}
          </div>
        </StopRow>
        {holes.filter((h) => h.after === s.stop.id).map((h) => <button key={h.label} className="gap" onClick={() => lookNear(s.stop, h.what)}><ShopIcon k={h.what} size={17} />{h.what === 'inn' ? '泊まる宿' : `${h.label}の店`}をこの近くでさがす</button>)}
      </li>)}
    </ol>

    {day.stops.length === 0 && <button className="ghost" onClick={() => c.onSuggest({ trip: trip.id, day: day.id })}>おすすめの巡り方から選ぶ</button>}
    {adding ? <AddStop day={day} onAdd={(s) => { put((d) => ({ ...d, stops: [...d.stops, s] })); }} onDone={() => setAdding(false)} {...c} />
      : <button className="solid add" onClick={() => setAdding(true)}><IconPlus size={20} />場所を足す</button>}

    <div className="btns small trip-foot">{day.stops.length > 2 && <button className="ghost" onClick={tidy}><IconSwap size={17} />早く回れる順にする</button>}{day.stops.length > 0 && <button className="ghost" aria-expanded={sending} onClick={() => setSending(!sending)}><IconShare size={17} />送る</button>}<button className="ghost" aria-expanded={setup} onClick={() => setSetup(!setup)}>名前・日付・予算</button></div>
    {sending && <SendTrip trip={trip} dayName={trip.days.length > 1 ? `${index + 1}日目` : 'この日'} onText={() => void share()} onClose={() => setSending(false)} />}
    {day.stops.length > 0 && <KeepRow trip={trip} spots={c.ds.spots} />}
    {fresh.length > 0 && <button className="suggest-row" onClick={() => { press(fresh, date); }}><IconCheck size={20} />この日の{fresh.length}か所を「行った」に記録する</button>}
    {msg && <p className="hint" role="status">{msg}</p>}
    {setup && <div className="editor boxed">
      <label className="field"><span>旅のタイトル</span><input {...PLAIN} id="trip-label" value={trip.title} maxLength={60} onChange={(e) => { const v = e.target.value; actions.editTrip(trip.id, (t) => ({ ...t, title: v })); }} /></label>
      <div className="pair"><label className="field"><span>出発する日</span><input id="edit-date" type="date" value={trip.date} onChange={(e) => { const v = e.target.value; if (v) actions.editTrip(trip.id, (t) => ({ ...t, date: v })); }} /></label>
        <NumField id="edit-budget" label="予算(旅全体)" unit="円" value={trip.budget} placeholder="未定" onChange={(v) => actions.editTrip(trip.id, ({ budget: _, ...t }) => (v === undefined ? t : { ...t, budget: v }))} /></div>
      {trip.days.some((d) => d.stops.some((s) => s.leg.rides)) && <p className="hint">日付を変えると、平日と休日で便の時刻が変わることがあります。入れた便は確かめ直してください。</p>}
      <div className="btns small">{trip.days.length > 1 && <button className="ghost warn" onClick={() => { keep(trip, `${index + 1}日目を消しました。`); const rest = trip.days.filter((d) => d.id !== day.id); actions.editTrip(trip.id, (t) => ({ ...t, days: rest })); onDay(rest[Math.min(index, rest.length - 1)]!.id); }}>{index + 1}日目を消す</button>}
        <button className="ghost warn" onClick={() => { keep(trip, `「${trip.title}」を消しました。`); actions.removeTrip(trip.id); onGone(); }}>旅程ごと消す</button></div>
    </div>}
  </>;
}

function StopRow({ slot: s, n, open, onToggle, show, sky, children }: { sky: React.ReactNode; show: React.ReactNode; slot: Slot; n: number; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  return <>
    <button className="stop" aria-expanded={open} onClick={onToggle}>
      <time>{clock(s.start)}{s.stop.stay > 0 && <small>{clock(s.leave)}</small>}</time><span className="num">{n}</span>
      <span className="row-main"><b>{s.stop.name}</b><small>{s.stop.stay ? `滞在 ${duration(s.stop.stay)}` : '通過・起点'}{s.stop.cost ? <><i />{yen(s.stop.cost)}</> : null}{sky && <><i />{sky}</>}</small>
        {s.wait > 0 && <small>{clock(s.arrive)}に着き、{duration(s.wait)}待ちます</small>}{s.late > 0 && <small className="warn">決めた時刻に{duration(s.late)}遅れます</small>}{s.stop.note && <small className="extra">{s.stop.note}</small>}{show}</span>
    </button>{open && children}
  </>;
}
function LegRow({ slot, open, onToggle, children }: { slot: Slot; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  const m = slot.move!; const { leg } = slot.stop;
  return <>
    <button className={`leg ${m.mode}`} aria-expanded={open} onClick={onToggle}><span className="rail"><ModeIcon m={m.mode} /></span>
      <span className="row-main">{m.timed ? <>
        {leg.rides!.map((r, i) => <span key={i} className="ride"><b>{rideText(r)}</b>{r.line && <small>{r.line}</small>}</span>)}
        {m.spare < 0 ? <small className="warn">この便には{duration(-m.spare)}足りません</small> : <small>{clock(m.out)}に出れば間に合います{m.spare > 0 ? `(余裕 ${duration(m.spare)})` : ''}{leg.fare ? <><i />{yen(leg.fare)}</> : null}</small>}
      </> : <><span>{MODE_TEXT[m.mode]}{m.min === null ? '' : ` ${m.rough && m.mode !== 'walk' ? '約' : ''}${duration(m.min)}`}{m.road !== undefined ? <small> {formatDistance(m.road)}</small> : m.km !== null && <small> 直線{formatDistance(m.km)}</small>}</span>
        {m.min === null ? <small className="warn">所要時間を入れてください</small> : m.mode === 'transit' ? <small className="todo">距離からの目安です。押して時刻を調べる</small> : leg.fare ? <small>{yen(leg.fare)}</small> : null}</>}</span>
    </button>{open && children}
  </>;
}

function AddStop({ ds, stations, marks, me, day, onAdd, onDone }: Common & { day: Day; onAdd: (s: Stop) => void; onDone: () => void }) {
  const [text, setText] = useState(''); const q = useDeferredValue(text.trim()); const [said, setSaid] = useState('');
  const last = [...day.stops].reverse().map(pointOf).find(Boolean) ?? me; const used = new Set(day.stops.map((s) => s.spot?.id));
  const want = useMemo(() => Object.values(marks).filter((m) => m.want).map((m) => m.spot).sort((a, b) => (last ? distanceKm(last, a) - distanceKm(last, b) : 0)), [marks, last?.lat, last?.lon]);
  const found = useFound(q, last, ds, stations); const homes = useAddress(q);
  const add = (s: Stop) => { onAdd(s); setSaid(`「${s.name}」を足しました。`); setText(''); };
  const own = sortOwn(useStore().own ?? []).filter((o) => !q || ownName(o).includes(q)).slice(0, 8); const list = q ? [] : want.filter((s) => !used.has(s.id)).slice(0, 12);
  return (
    <section className="adder" aria-label="場所を足す">
      <div className="add-head"><h3>場所を足す</h3>{day.stops.length > 0 && <button className="link" onClick={onDone}>閉じる</button>}</div>
      <label className="sr" htmlFor="add-q">場所や駅を探す</label><input {...PLAIN} id="add-q" type="search" enterKeyHint="search" placeholder="場所や駅を探す" value={text} onChange={(e) => { setText(e.target.value); setSaid(''); }} />
      {said && <p className="hint" role="status">{said}</p>}
      {!q && me && <button className="pick" onClick={() => add({ id: uid(), name: '現在地', lat: me.lat, lon: me.lon, stay: 0, leg: { mode: 'auto' } })}><span className="ic st"><IconLocate size={18} /></span><span className="row-main"><b>現在地</b></span><IconPlus size={20} /></button>}
      {!q && <p className="hint">{list.length ? '「行きたい」に入れた場所' : '最初に出発する駅や宿を足し、続けて行きたい場所を足してください。「行きたい」に入れた場所は、ここに並びます。'}</p>}
      {own.map((o) => <button key={o.id} className="pick" onClick={() => add(ownStop(o))}><OwnDot k={o.kind} /><span className="row-main"><b>{ownName(o)}</b><small>{o.addr || '自分のピン'}</small></span><IconPlus size={20} /></button>)}
      {homes.map((h) => <button key={h.name} className="pick" onClick={() => add({ id: uid(), name: h.name, lat: h.lat, lon: h.lon, stay: 0, leg: { mode: 'auto' } })}><span className="ic st"><IconPin size={18} /></span><span className="row-main"><b>{h.name}</b><small>{placedAt(h)}</small></span><IconPlus size={20} /></button>)}
      {found.hits.slice(0, 30).map((h) => { const p = h.place; const at = last && <><i />{formatDistance(distanceKm(last, h))}</>;
        if (h.spot) { const s = h.spot; return <button key={h.key} className="pick" onClick={() => add(spotStop(s))}><span className="ic" style={{ background: ANY_COLOR(s.group) }}><AnyIcon g={s.group} size={18} /></span><span className="row-main"><b>{s.name}</b><small>{s.area}{at}</small></span><IconPlus size={20} /></button>; }
        if (p!.label === '駅' || p!.label === 'のりば' || p!.label === '地名') return <button key={h.key} className="pick" onClick={() => add({ id: uid(), name: h.name, lat: h.lat, lon: h.lon, stay: 0, leg: { mode: 'auto' } })}><span className="ic st"><IconTrain size={18} /></span><span className="row-main"><b>{h.name}</b><small>{p!.area}{at}</small></span><IconPlus size={20} /></button>;
        return <button key={h.key} className="pick" onClick={() => add(spotStop(shopCopy(p!)))}><span className="ic" style={{ background: ANY_COLOR(p!.kind) }}><AnyIcon g={p!.kind} size={18} /></span><span className="row-main"><b>{h.name}</b><small>{[p!.label, p!.area].filter(Boolean).join('、')}{at}</small></span><IconPlus size={20} /></button>; })}
      {q && !found.hits.length && found.loading && <p className="hint" role="status">探しています</p>}
      {list.map((s) => <button key={s.id} className="pick" onClick={() => add(spotStop(s))}><span className="ic" style={{ background: ANY_COLOR(s.group) }}>{q ? <AnyIcon g={s.group} size={18} /> : <IconFlag size={17} />}</span><span className="row-main"><b>{s.name}</b><small>{s.area}{last && <><i />{formatDistance(distanceKm(last, s))}</>}</small></span><IconPlus size={20} /></button>)}
      {q && <button className="pick" onClick={() => add({ id: uid(), name: q, stay: 60, leg: { mode: 'auto' } })}><span className="ic st"><IconPlus size={18} /></span><span className="row-main"><b>「{q}」をそのまま足す</b><small>地図の位置なし。宿や待ち合わせなどに</small></span></button>}
    </section>
  );
}
