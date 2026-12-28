import { useEffect, useMemo, useState } from 'react';
import { parseTransit, reachStation, stationsNear, yahooTransit, type Route } from '../lib/transit';
import { alignRides, clock, DAY, duration, fromInput, pointOf, roughMinutes, toInput, yen, type Leg, type LegMode, type Ride, type Slot } from '../lib/trip';
import type { LatLon, Station } from '../lib/types';
import { showNav, useToll } from '../lib/nav';
import { atMinute, hm, localFirst, toMove, useFares, useRailSorted, type RailAsk, type RailSort, type RailTrip } from '../lib/rail';
import { GoogleLink } from './GooglePanel';
import type { Fare } from '../lib/fare';
import { MissingBus } from './MissingBus';
import { LocalSwitch, pickTrip, RailCredit, RailList, useStep } from './RailPanel';
import { IconClose, IconOut } from './icons';
import { PLAIN } from './plain';

export function NumField({ id, label, unit, value, onChange, max = 9_999_999, step = 1, placeholder }: { id: string; label: string; unit: string; value: number | undefined; onChange: (v: number | undefined) => void; max?: number; step?: number; placeholder?: string }) {
  return (
    <label className="field"><span>{label}</span><span className="unit"><input id={id} type="number" inputMode="numeric" min={0} max={max} step={step} value={value ?? ''} placeholder={placeholder}
      onChange={(e) => { const n = e.target.value === '' ? undefined : Math.round(Number(e.target.value)); onChange(n === undefined || !Number.isFinite(n) ? undefined : Math.min(max, Math.max(0, n))); }} />{unit}</span></label>
  );
}
export const rideText = (r: Ride) => `${clock(r.dep)} ${r.from} → ${clock(r.arr)} ${r.to}`;
const MODES: [LegMode, string][] = [['auto', 'おまかせ'], ['walk', '徒歩'], ['transit', '電車・バス'], ['car', '車']];

/** 前の場所を出る時刻(着きたい時刻が決まっていれば、その時刻)で便を探し、選んだ便をそのまま旅程に入れる */
function RailFor({ from, to, at, by, kmh, start, goal, onUse }: { from: LatLon; to: LatLon; at: number; by: 'dep' | 'arr'; kmh: number; start: string; goal: string; onUse: (t: RailTrip, fare?: Fare) => void }) {
  const [on, setOn] = useState(false); const [local, setLocal] = useState(() => localFirst(from, to)); const [id, setId] = useState<string>(); const [sort, setSort] = useState<RailSort>('dep');
  const want = useMemo<RailAsk | null>(() => (on ? { from, to, at, by, local, kmh } : null), [on, from.lat, from.lon, to.lat, to.lon, at, by, local, kmh]); const state = useRailSorted(want, sort); useEffect(() => setId(undefined), [at, by, local]);
  const fares = useFares(typeof state.answer === 'object' ? state.answer.trips : undefined); const trip = pickTrip(state.answer, { by, at }, id, sort, fares); const step = useStep(state, trip, setId);
  if (!on) return <button className="solid" onClick={() => setOn(true)}>{hm(at)}{by === 'arr' ? 'までに着く便' : '以降の便'}を調べる</button>;
  return <><MissingBus from={from} to={to} fromName={start} toName={goal} answer={state.answer} /><RailList tools={<LocalSwitch on={local} set={setLocal} />} state={state} when={{ by, at }} trip={trip} fares={fares} sort={sort} onSort={(k) => { setSort(k); setId(undefined); }} onStep={step} start={start} goal={goal} onPick={setId} onUse={(t) => { onUse(t, fares.get(t.id)); setOn(false); }} useLabel="この便を旅程に入れる" /><RailCredit /></>;
}

export function LegEditor({ prev, slot, date, stations, kmh, onChange }: { prev: Slot; slot: Slot; date: string; stations: Station[]; kmh: number; onChange: (f: (l: Leg) => Leg) => void }) {
  const { leg } = slot.stop; const move = slot.move!; const a = pointOf(prev.stop); const b = pointOf(slot.stop); const key = slot.stop.id;
  const [text, setText] = useState(''); const [found, setFound] = useState<Route[] | null>(null); const [hand, setHand] = useState(false); const [clip, setClip] = useState(''); const [warn, setWarn] = useState('');
  const fromList = useMemo(() => (a ? stationsNear(stations, a, kmh) : []), [stations, a?.lat, a?.lon, kmh]);
  const toList = useMemo(() => (b ? stationsNear(stations, b, kmh) : []), [stations, b?.lat, b?.lon, kmh]);
  const [from, setFrom] = useState(''); const [to, setTo] = useState('');
  useEffect(() => { setFrom((x) => x || fromList[0]?.name || ''); }, [fromList]);
  useEffect(() => { setTo((x) => x || toList[0]?.name || ''); }, [toList]);
  const set = (p: Partial<Leg>) => onChange((l) => { const n = { ...l, ...p }; for (const k of Object.keys(p) as (keyof Leg)[]) if (p[k] === undefined) delete n[k]; return n; });
  const walkOut = fromList.find((s) => s.name === from)?.min ?? 0; const walkIn = toList.find((s) => s.name === to)?.min ?? 0;
  // 着きたい時刻が決まっている場所へは、到着時刻から逆算して調べる
  const arriveBy = slot.stop.at !== undefined && slot.stop.at - walkIn > 0;
  const when = arriveBy ? slot.stop.at! - walkIn : prev.leave + walkOut;

  const take = (r: Route) => {
    const rides = alignRides(r.rides, prev.leave);
    const x = reachStation(stations, rides[0]!.from, a, kmh); const y = reachStation(stations, rides.at(-1)!.to, b, kmh);
    set({ mode: 'transit', rides, min: undefined, way: undefined, fare: r.fare, access: x?.min ?? 0, egress: y?.min ?? 0, accessRide: x?.ride || undefined, egressRide: y?.ride || undefined });
    // 離れた駅から乗る便のときは、駅までの移動が別に要ることを伝える
    const far = [x?.ride && `「${rides[0]!.from}」は前の場所から約${Math.round(x.km)}km離れています。駅までの移動は約${x.min}分の目安で入れました。`, y?.ride && `「${rides.at(-1)!.to}」は次の場所から約${Math.round(y.km)}km離れています。駅からの移動は約${y.min}分の目安で入れました。`, a && !x && rides[0]!.from && `「${rides[0]!.from}」の位置がわからないため、駅までの時間を入れてください。`, b && !y && rides.at(-1)!.to && `「${rides.at(-1)!.to}」の位置がわからないため、駅からの時間を入れてください。`].filter(Boolean).join('');
    setWarn(far);
    setFound(null); setText(''); setHand(false);
  };
  const read = (t: string) => { setText(t); setClip(''); if (!t.trim()) { setFound(null); return; } const r = parseTransit(t); if (r.length === 1) take(r[0]!); else setFound(r); };
  const paste = async () => {
    try { const t = await navigator.clipboard.readText(); if (t.trim()) read(t); else setClip('コピーされた文章がありません。'); } catch { setClip('自動で読み取れませんでした。下の欄を長押しして貼り付けてください。'); }
  };
  const rides = leg.rides ?? [];
  const edit = (i: number, p: Partial<Ride>) => set({ ...('from' in p || 'to' in p ? { way: undefined } : {}), rides: alignRides(rides.map((r, j) => (j === i ? { ...r, ...p } : r)), prev.leave) });
  const addRide = () => { const last = rides.at(-1); const dep = last ? last.arr + 5 : when; set({ mode: 'transit', min: undefined, way: undefined, rides: [...rides, { line: '', from: last?.to ?? from, to: last ? '' : to, dep, arr: dep + 30 }], ...(last ? {} : { access: walkOut, egress: walkIn }) }); setHand(true); };

  return (
    <div className="editor">
      <div className="seg wrap" role="group" aria-label="移動手段">{MODES.map(([k, l]) => <button key={k} aria-pressed={leg.mode === k} onClick={() => set({ mode: k })}>{l}</button>)}</div>
      {move.mode === 'transit' ? <>
        {rides.length > 0 && <div className="rides">
          {rides.map((r, i) => hand ? (
            <fieldset key={i}><legend className="sr">{i + 1}本目</legend>
              <div className="pair"><label className="field"><span>発車</span><input id={`dep-${key}-${i}`} type="time" value={toInput(r.dep)} onChange={(e) => { const t = fromInput(e.target.value); if (t !== undefined) edit(i, { dep: t }); }} /></label>
                <label className="field"><span>到着</span><input id={`arr-${key}-${i}`} type="time" value={toInput(r.arr)} onChange={(e) => { const t = fromInput(e.target.value); if (t !== undefined) edit(i, { arr: t }); }} /></label></div>
              <div className="pair"><label className="field"><span>乗る駅</span><input {...PLAIN} id={`from-${key}-${i}`} value={r.from} onChange={(e) => edit(i, { from: e.target.value })} /></label>
                <label className="field"><span>降りる駅</span><input {...PLAIN} id={`to-${key}-${i}`} value={r.to} onChange={(e) => edit(i, { to: e.target.value })} /></label></div>
              <label className="field"><span>路線や便</span><input {...PLAIN} id={`line-${key}-${i}`} value={r.line} onChange={(e) => edit(i, { line: e.target.value })} /></label>
              <button className="link" onClick={() => set({ way: undefined, rides: rides.length > 1 ? rides.filter((_, j) => j !== i) : undefined })}>この便を消す</button>
            </fieldset>
          ) : <p key={i}><b>{rideText(r)}</b><small>{r.line || '路線は未記入'}・{duration(r.arr - r.dep)}</small></p>)}
          {warn && <p className="notice flat" role="status">{warn}</p>}
          <div className="trio"><NumField id={`access-${key}`} label={leg.accessRide ? '駅までの移動' : '駅まで歩く'} unit="分" max={600} value={leg.access} placeholder="0" onChange={(v) => set({ access: v })} />
            <NumField id={`egress-${key}`} label={leg.egressRide ? '駅からの移動' : '駅から歩く'} unit="分" max={600} value={leg.egress} placeholder="0" onChange={(v) => set({ egress: v })} />
            <NumField id={`fare-${key}`} label="運賃" unit="円" value={leg.fare} placeholder="0" onChange={(v) => set({ fare: v })} /></div>
          <div className="btns small"><button className="ghost" onClick={() => setHand(!hand)}>{hand ? '編集を終える' : '便を直す'}</button>{hand && <button className="ghost" onClick={addRide}>乗り継ぎを足す</button>}<button className="ghost" onClick={() => { set({ rides: undefined, way: undefined, access: undefined, egress: undefined, accessRide: undefined, egressRide: undefined, fare: undefined }); setHand(false); setWarn(''); }}>時刻を消す</button></div>
        </div>}
        <div className="lookup">
          <h4>{rides.length ? '別の便を調べる' : '実際の時刻を調べる'}</h4>
          {a && b && <RailFor from={a} to={b} at={atMinute(date, slot.stop.at ?? prev.leave)} by={slot.stop.at !== undefined ? 'arr' : 'dep'} kmh={kmh} start={prev.stop.name} goal={slot.stop.name} onUse={(t, f) => { set({ min: undefined, fare: undefined, accessRide: undefined, egressRide: undefined, ...toMove(t, date, f) }); setHand(false); setWarn(''); }} />}
          <details className="other-ways"><summary>ほかの調べ方(運賃つき、バス、手で入力)</summary>
          <div className="stations2">
            <label className="field"><span>乗る駅</span>{fromList.length ? <select id={`sfrom-${key}`} value={from} onChange={(e) => setFrom(e.target.value)}>{fromList.map((s) => <option key={s.name} value={s.name}>{s.name}(徒歩{s.min}分)</option>)}</select> : <input {...PLAIN} id={`sfrom-${key}`} value={from} placeholder="駅やバス停" onChange={(e) => setFrom(e.target.value)} />}</label>
            <label className="field"><span>降りる駅</span>{toList.length ? <select id={`sto-${key}`} value={to} onChange={(e) => setTo(e.target.value)}>{toList.map((s) => <option key={s.name} value={s.name}>{s.name}(徒歩{s.min}分)</option>)}</select> : <input {...PLAIN} id={`sto-${key}`} value={to} placeholder="駅やバス停" onChange={(e) => setTo(e.target.value)} />}</label>
          </div>
          {from && to && (from === to ? <p className="hint">最寄り駅が同じです。別の駅を選ぶか、徒歩にしてください。</p>
            : <a className="solid link-btn" href={yahooTransit(from, to, date, when, arriveBy)} target="_blank" rel="noreferrer">{clock(when)}{arriveBy ? 'までに着く便' : '以降の便'}をYahoo!乗換案内で見る<IconOut size={17} /></a>)}
          {(walkOut >= 20 || walkIn >= 20) && <p className="hint">最寄り駅まで歩くと長いので、バスのほうが便利かもしれません。</p>}
          {a && b && <GoogleLink className="textlink" v={{ view: 'route', to: b, name: slot.stop.name, from: a, fromName: prev.stop.name, mode: 'transit' }}>バスも含めた経路を地図で見る</GoogleLink>}
          <p className="hint">乗る便が決まったら、Yahoo!の画面の文字か「ルート共有」の文章をコピーして取り込めます。</p>
          <div className="btns small"><button className="ghost" onClick={() => void paste()}>コピーした結果を取り込む</button><button className="ghost" onClick={() => (rides.length ? setHand(true) : addRide())}>手で入力</button></div>
          {clip && <p className="hint" role="status">{clip}</p>}
          <label className="field"><span className="sr">乗換案内の文章</span><textarea {...PLAIN} id={`paste-${key}`} rows={2} value={text} placeholder="ここに貼り付けても取り込めます" onChange={(e) => read(e.target.value)} /></label>
          {found && (found.length ? <div className="found"><p className="hint" role="status">{found.length}つの候補を読み取りました。乗る便を選んでください。</p>{found.map((r, i) => <button key={i} onClick={() => take(r)}><b>{clock(r.rides[0]!.dep)} → {clock(r.rides.at(-1)!.arr)}</b><span>{r.rides.map((x) => x.line).filter(Boolean).join('、') || '路線名なし'}</span>{r.fare !== undefined && <em>{yen(r.fare)}</em>}</button>)}</div>
            : <div className="notice"><p>この文章からは時刻を読み取れませんでした。「手で入力」から記入できます。</p><button className="link" onClick={() => { setText(''); setFound(null); }}><IconClose size={14} />消す</button></div>)}
          </details>
        </div>
      </> : <>
        <div className="pair"><NumField id={`min-${key}`} label="所要時間" unit="分" max={DAY} value={leg.min} placeholder={move.km === null ? '未定' : `${move.road === undefined ? '目安' : '道順から'} ${leg.min === undefined && move.min !== null ? move.min : roughMinutes(move.mode, move.km, kmh)}`} onChange={(v) => set({ min: v })} />
          <NumField id={`fare-${key}`} label={move.mode === 'car' ? '高速・駐車・ガソリン' : '費用'} unit="円" value={leg.fare} placeholder="0" onChange={(v) => set({ fare: v })} /></div>
        {move.mode === 'car' && a && b && <label className="switch"><input id={`toll-${key}`} type="checkbox" checked={useToll({ from: a, to: b, mode: 'car', toll: leg.toll })} onChange={(e) => set({ toll: e.target.checked })} /><span>有料道路を使う</span></label>}
        {a && b && <button className="textlink" onClick={() => showNav({ to: b, name: slot.stop.name, from: a, fromName: prev.stop.name, mode: move.mode === 'car' ? 'car' : 'walk' })}>道順を地図で大きく見る</button>}
      </>}
    </div>
  );
}
