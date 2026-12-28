import { useMemo, useState } from 'react';
import type { Dataset } from '../lib/data';
import { formatDistance } from '../lib/geo';
import { actions, today, type Mark } from '../lib/store';
import { learnTaste, lunchFits, propose, replacePick, type Ask, type Known, type Proposal, type Style } from '../lib/suggest';
import { clock, dateLabel, duration, fromInput, schedule, toInput, type Day } from '../lib/trip';
import { GROUPS, type LatLon, type Station } from '../lib/types';
import type { Show, Signal } from '../lib/store';
import { GroupIcon, IconCar, IconSwap, IconTrain, IconWalk } from './icons';
import { GROUP_COLOR } from './colors';
import { PlaceField } from './PlaceField';
import { ShowLine } from './Shows';
import { isOn, showsOf, useShowBox, wentTo } from '../lib/shows';
import type { TripSel } from './Trips';

export interface Form extends Omit<Ask, 'origin' | 'originName'> { origin: LatLon | null; originName: string; date: string }
export interface SuggestState { form: Form; list: Proposal[] | null; at: number; shown: string[]; banned: string[]; target?: TripSel }

const LABEL: Record<Style, string> = { best: 'おすすめ', near: '近くをゆっくり', deep: '穴場めぐり', far: '少し遠くへ' };
export function startSuggest(origin: { p: LatLon; name: string } | null, target?: TripSel, date = today(), start?: number): SuggestState {
  const n = new Date(); const now = Math.ceil((n.getHours() * 60 + n.getMinutes()) / 15) * 15; const live = date === today() && now >= 360 && now <= 16 * 60;
  const from = start ?? (live ? now : 540); const hours = live && start === undefined ? Math.min(8, Math.max(2, Math.floor((17 * 60 - from) / 60))) : 8;
  return { form: { origin: origin?.p ?? null, originName: origin?.name ?? '', date, start: from, minutes: hours * 60, mode: 'transit', groups: [], depth: 'mix', back: true, lunch: true }, list: null, at: 0, shown: [], banned: [], target };
}

export function Suggest({ state, set, day, ds, stations, marks, signals, shows, learn, kmh, me, center, locating, onLocate, onOpen, onMade }: {
  state: SuggestState; set: (f: (s: SuggestState) => SuggestState) => void; day: Day | null; ds: Dataset; stations: Station[]; marks: Record<string, Mark>; signals: Signal[]; shows: Show[]; learn: boolean; kmh: number;
  me: LatLon | null; center: LatLon | null; locating: boolean; onLocate: (then: (p: LatLon) => void) => void; onOpen: (id: string) => void; onMade: (trip: string, day: string) => void;
}) {
  const { form: f, list } = state; const put = (p: Partial<Form>) => set((s) => ({ ...s, form: { ...s.form, ...p } }));
  const [none, setNone] = useState(false);
  const box = useShowBox(); const byId = useMemo(() => new Map(ds.spots.map((s) => [s.id, s])), [ds]);
  // 行った場所は、その日にまだ見ていない催しがあるときだけ候補に戻す
  const showing = useMemo(() => new Map([...new Set([...Object.keys(box.k), ...shows.map((s) => s.spot.id)])].flatMap((id) => { const s = showsOf(id, box, shows).find((x) => isOn(x, f.date) && !wentTo(x, marks[id])); return s ? [[id, `${s.title}を開催中`] as const] : []; })), [box, shows, marks, f.date]);
  const known = useMemo<Known>(() => ({ showing, spots: ds.spots, genreOf: ds.genreOf, marks, kmh, taste: learnTaste(learn ? signals : [], ds.genreOf) }), [ds, marks, kmh, signals, learn, showing]);
  const run = (again: boolean) => {
    if (!f.origin) return;
    const { date: _, ...ask } = f; const shown = again ? [...state.shown, ...(list ?? []).flatMap((p) => p.picks.map((s) => s.id))] : [];
    let r = propose({ ...ask, origin: f.origin }, known, new Set(shown)); setNone(!r.length);
    if (!r.length && again) r = list ?? [];
    set((s) => ({ ...s, list: r.length ? r : null, at: 0, shown, banned: again ? s.banned : [] }));
  };
  const swap = (id: string) => set((x) => {
    const list = x.list!.map((y, i) => (i === x.at ? replacePick(y, id, known, new Set(x.banned)) : y)); const gone = !list[x.at]!.picks.length; const left = list.filter((y) => y.picks.length);
    return { ...x, banned: [...x.banned, id], list: left.length ? left : null, at: gone ? 0 : x.at };
  });
  const make = () => {
    if (!day) return; const body = { start: day.start, stops: day.stops };
    if (state.target && actions.trip(state.target.trip)) { actions.editDay(state.target.trip, state.target.day, (d) => ({ ...d, ...body })); onMade(state.target.trip, state.target.day); return; }
    const name = f.originName === '現在地' || f.originName === '地図の中心' ? `${dateLabel(f.date)}の旅` : `${f.originName.replace(/駅$/, '')}からの旅`;
    const id = actions.addTrip(name, f.date, 1); const d = actions.trip(id)!.days[0]!.id; actions.editDay(id, d, (x) => ({ ...x, ...body })); onMade(id, d);
  };

  if (list && day) {
    const p = list[state.at]!; const plan = schedule(day, kmh);
    return (
      <div className="trips suggest">
        <div className="plans" role="group" aria-label="提案">{list.map((x, i) => <button key={x.style} aria-pressed={i === state.at} onClick={() => set((s) => ({ ...s, at: i }))}><b>{LABEL[x.style]}</b><small>{x.picks.length}か所</small></button>)}</div>
        <p className="sum-line"><b>{clock(day.start)}〜{clock(plan.end)}</b><span>{f.mode === 'walk' || plan.walkKm >= 0.05 ? `歩く距離 ${formatDistance(plan.walkKm)}` : 'ほとんど歩きません'}</span></p>
        <ol className="line">{plan.slots.map((s) => {
          const id = s.stop.spot?.id; const m = s.move;
          return <li key={s.stop.id}>
            {m && m.min !== null && !(m.min === 0) && <div className={`leg ${m.mode}`}><span className="rail">{m.mode === 'walk' ? <IconWalk size={18} /> : m.mode === 'car' ? <IconCar size={18} /> : <IconTrain size={18} />}</span><span className="row-main"><small>{{ walk: '徒歩', transit: '電車・バス 約', car: '車 約' }[m.mode]}{m.mode === 'walk' ? ' ' : ''}{duration(m.min)}</small></span></div>}
            <div className="pickrow"><time>{clock(s.start)}</time><span className="num">{plan.slots.indexOf(s) + 1}</span>
              {id ? <button className="row-main" onClick={() => onOpen(id)}><b>{s.stop.name}</b><small>{ds.genreOf.get(s.stop.spot!.genre)?.label}<i />{duration(s.stop.stay)}</small><small className="extra">{p.reasons[id]}</small>{!p.reasons[id]?.endsWith('を開催中') && <ShowLine spot={byId.get(id)} date={f.date} spots={ds.spots} />}</button>
                : <span className="row-main"><b>{s.stop.name}</b>{s.stop.stay > 0 && <small>{duration(s.stop.stay)}</small>}</span>}
              {id && <button className="swap" aria-label={`${s.stop.name}を別の場所に替える`} onClick={() => swap(id)}><IconSwap size={18} />替える</button>}
            </div></li>;
        })}</ol>
        <button className="solid" onClick={make}>{state.target ? 'この案を旅程に入れる' : 'この案で旅程を作る'}</button>
        <div className="btns small"><button className="ghost" onClick={() => run(true)}>ほかの案を見る</button><button className="ghost" onClick={() => set((s) => ({ ...s, list: null }))}>条件を変える</button></div>
        {none && <p className="hint" role="status">これ以上、条件に合う案が見つかりませんでした。</p>}
        <p className="hint">移動時間は距離からの目安です。開館や拝観の時間、定休日は計算に入れていないので、行く前に確認してください。「興味なし」の場所は除き、行った場所はまだ見ていない特別展などがあるときだけ入れています。</p>
      </div>
    );
  }
  return (
    <form className="form suggest" onSubmit={(e) => { e.preventDefault(); run(false); }}>
      <div className="field"><span>出発する場所</span>
        {f.origin ? <p className="from"><b>{f.originName}</b><button type="button" className="link" onClick={() => put({ origin: null, originName: '' })}>変える</button></p> : <>
          <PlaceField ds={ds} stations={stations} me={me} center={center} locating={locating} onLocate={onLocate} onPick={(p, name) => put({ origin: p, originName: name })} />
        </>}</div>
      <div className="pair">{!state.target && <label><span>日にち</span><input id="s-date" type="date" required value={f.date} onChange={(e) => e.target.value && put({ date: e.target.value })} /></label>}
        <label><span>出発時刻</span><input id="s-start" type="time" required value={toInput(f.start)} onChange={(e) => { const t = fromInput(e.target.value); if (t !== undefined) put({ start: t }); }} /></label>
        <label><span>使える時間</span><select id="s-len" value={f.minutes} onChange={(e) => put({ minutes: Number(e.target.value) })}>{[2, 3, 4, 5, 6, 7, 8, 10, 12].map((h) => <option key={h} value={h * 60}>{h}時間({clock(f.start + h * 60)}まで)</option>)}</select></label></div>
      <div className="field"><span>移動</span><div className="seg wrap" role="group" aria-label="移動">{([['transit', '電車・バス'], ['walk', '徒歩だけ'], ['car', '車']] as const).map(([k, l]) => <button type="button" key={k} aria-pressed={f.mode === k} onClick={() => put({ mode: k })}>{l}</button>)}</div></div>
      <div className="field"><span>行き先の傾向</span><div className="seg wrap" role="group" aria-label="行き先の傾向">{([['known', '有名どころ'], ['mix', 'ほどよく'], ['deep', '穴場']] as const).map(([k, l]) => <button type="button" key={k} aria-pressed={f.depth === k} onClick={() => put({ depth: k })}>{l}</button>)}</div></div>
      <div className="field"><span>ジャンル(選ばなければおまかせ)</span><div className="chips">{GROUPS.map((g) => { const on = f.groups.includes(g.id); return <button type="button" key={g.id} className="chip" aria-pressed={on} style={{ '--c': GROUP_COLOR[g.id] } as React.CSSProperties} onClick={() => put({ groups: on ? f.groups.filter((x) => x !== g.id) : [...f.groups, g.id] })}><GroupIcon g={g.id} size={17} />{g.label}</button>; })}</div></div>
      <div className="checks"><label className="switch"><input id="s-back" type="checkbox" checked={f.back} onChange={(e) => put({ back: e.target.checked })} /><span>出発した場所に戻る</span></label>
        {lunchFits(f.start, f.minutes) && <label className="switch"><input id="s-lunch" type="checkbox" checked={f.lunch} onChange={(e) => put({ lunch: e.target.checked })} /><span>昼食に1時間とる</span></label>}</div>
      <button className="solid" disabled={!f.origin}>提案を見る</button>
      {none && <p className="notice" role="status">この条件で回れる場所が見つかりませんでした。使える時間を延ばすか、ジャンルや移動の手段を変えてみてください。</p>}
    </form>
  );
}
