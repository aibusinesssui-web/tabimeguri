import { useEffect, useRef, useState } from 'react';
import type { Dataset } from '../lib/data';
import { formatDistance, distanceKm } from '../lib/geo';
import { clockOf, DAYS, daysText, editLine, keepLine, lineLack, lineOf, newLine, readTimes, reversed, timesText, tidyStops, useLineForm, WEEK, type LineDraft, type LineOpen, type LineStop } from '../lib/lines';
import { stopsNamed } from '../lib/missing';
import { useLoad } from '../lib/places';
import { actions, useStore, type OwnLine } from '../lib/store';
import { useSync } from '../lib/sync';
import type { LatLon, Station } from '../lib/types';
import { IconBus, IconClose, IconOut, IconPin, IconPlus, IconShip, IconTrain } from './icons';
import { PLAIN } from './plain';
import { useFound } from './useFound';

const KINDS = [['bus', 'バス', IconBus], ['ferry', '船', IconShip], ['train', '電車', IconTrain]] as const;
const LineIcon = ({ k, size }: { k: OwnLine['kind']; size: number }) => { const I = KINDS.find((x) => x[0] === k)![2]; return <I size={size} />; };

/** 停留所を名前で探して足す */
function StopField({ first, near, ds, stations, onPick }: { first: boolean; near: LatLon | null; ds: Dataset; stations: Station[]; onPick: (s: Omit<LineStop, 'min'>) => void }) {
  const [text, setText] = useState(''); const t = text.trim(); const found = useFound(text, near, ds, stations);
  const stops = useLoad(t && near ? `${t}|${near.lat.toFixed(2)},${near.lon.toFixed(2)}` : null, () => stopsNamed(t, near!), 200); const listed = t ? stops.data ?? [] : [];
  const others = t ? found.hits.filter((h) => !listed.some((s) => distanceKm(s, h) < 0.15 && s.name === h.name)).slice(0, 8) : [];
  const pick = (s: Omit<LineStop, 'min'>) => { onPick(s); setText(''); };
  return <div>
    <label className="field"><span>{first ? '乗る停留所をさがす' : '次の停留所をさがす'}</span><input {...PLAIN} id="line-stop" type="search" enterKeyHint="search" value={text} placeholder="停留所、駅、港、施設" onChange={(e) => setText(e.target.value)} /></label>
    {listed.map((s, i) => <button type="button" key={`s${i}`} className="pick" onClick={() => pick({ name: s.name, lat: s.lat, lon: s.lon })}><IconBus size={19} /><span className="row-main"><b>{s.name}</b><small>{s.op}の停留所{near ? `、${formatDistance(distanceKm(near, s))}` : ''}</small></span></button>)}
    {others.map((h, i) => <button type="button" key={`h${i}`} className="pick" onClick={() => pick({ name: h.name.slice(0, 60), lat: h.lat, lon: h.lon })}><IconPin size={19} /><span className="row-main"><b>{h.name}</b><small>{h.spot?.area || [h.place?.label, h.place?.area].filter(Boolean).join('、')}</small></span></button>)}
    {t && !listed.length && !others.length && <p className="hint">{found.loading || stops.state === 'loading' ? '探しています' : '見つかりませんでした。近くの施設や交差点の名前でも登録できます。'}</p>}
  </div>;
}

type Run = { days: number; text: string };
function Times({ r, n, at, only, onChange, onGone }: { r: Run; /** はじめの停留所 */ at: string; n: number; only: boolean; onChange: (r: Run) => void; onGone: () => void }) {
  const { deps, bad } = readTimes(r.text);
  return <fieldset className="line-run"><legend className="sr">時刻の組{n + 1}</legend>
    <div className="chips">{DAYS.map(([l, v]) => <button type="button" key={l} className="chip" aria-pressed={r.days === v} onClick={() => onChange({ ...r, days: v })}>{l}</button>)}</div>
    <div className="week" role="group" aria-label="走る曜日">{WEEK.map(([l, v]) => <button type="button" key={l} aria-pressed={!!(r.days & v)} onClick={() => onChange({ ...r, days: r.days ^ v })}>{l}</button>)}</div>
    <label className="field"><span>{at || 'はじめの停留所'}を出る時刻</span><textarea {...PLAIN} id={`line-times-${n}`} rows={4} inputMode="text" value={r.text} placeholder={'8:10 9:40 11:10\nまたは時刻表の形で\n8 10 45\n9 20 50'} onChange={(e) => onChange({ ...r, text: e.target.value })} /></label>
    {deps.length > 0 && <p className="line-read" role="status"><b>{daysText(r.days) || '曜日なし'} {deps.length}本</b><span>{deps.map(clockOf).join('、')}</span></p>}
    {bad.length > 0 && <p className="hint warn" role="status">読めなかったもの: {bad.slice(0, 6).join('、')}{bad.length > 6 ? ' ほか' : ''}</p>}
    {!only && <button type="button" className="link" onClick={onGone}>この曜日の時刻を外す</button>}
  </fieldset>;
}

function Form({ o, near, ds, stations, onDirty, onSaved, onGone }: { o: LineOpen; near: LatLon | null; ds: Dataset; stations: Station[]; onDirty: () => void; onSaved: (l: OwnLine) => void; onGone: () => void }) {
  const { d } = o;
  const [v, setV] = useState(d); const [runs, setRuns] = useState<Run[]>(() => d.runs.map((r, i) => ({ days: r.days, text: o.texts?.[i] ?? timesText(r.deps) }))); const [tried, setTried] = useState(false); const [sure, setSure] = useState(false); const [end, setEnd] = useState(o.end);
  const first = useRef(true); useEffect(() => { if (first.current) { first.current = false; return; } onDirty(); keepLine({ d: { ...v, runs: runs.map((r) => ({ days: r.days, deps: [] })) }, near, ...(end ? { end } : {}), texts: runs.map((r) => r.text) }); }, [v, runs, end]);
  const put = (p: Partial<LineDraft>) => setV((x) => ({ ...x, ...p })); const { stops } = v; const now: LineDraft = { ...v, runs: runs.map((r) => ({ days: r.days, deps: readTimes(r.text).deps })) }; const lack = lineLack(now);
  const at = (i: number, p: Partial<LineStop>) => put({ stops: stops.map((s, j) => (j === i ? { ...s, ...p } : s)) }); const drop = (i: number) => put({ stops: i ? stops.filter((_, j) => j !== i) : tidyStops(stops.slice(1)) });
  const save = () => { setTried(true); if (lack) return; const l = lineOf(now); actions.putLine(l); onSaved(l); };
  const look = [v.op, v.name, stops[0]?.name, '時刻表'].filter(Boolean).join(' ');
  return <form className="line-form" onSubmit={(e) => { e.preventDefault(); save(); }}>
    <section>
      <div className="seg" role="group" aria-label="乗り物">{KINDS.map(([k, l]) => <button type="button" key={k} aria-pressed={v.kind === k} onClick={() => put({ kind: k })}>{l}</button>)}</div>
      <label className="field"><span>路線の呼び方</span><input {...PLAIN} id="line-call" value={v.name} maxLength={60} placeholder="例: 8系統、書写山ロープウェイ行き" onChange={(e) => put({ name: e.target.value })} /></label>
      <label className="field"><span>運行する会社(なくてもよい)</span><input {...PLAIN} id="line-op" value={v.op ?? ''} maxLength={60} onChange={(e) => put({ op: e.target.value || undefined })} /></label>
    </section>
    <section><h3>停留所</h3>
      {!stops.length && end && <p className="hint">降りる停留所は「{end.name}」です。乗る停留所を選んでください。</p>}
      {stops.length > 0 && <ol className="line-stops">{stops.map((s, i) => <li key={`${i}${s.name}`}><i aria-hidden /><b>{s.name}</b>{i ? <label><span className="sr">{stops[0]!.name}から{s.name}まで</span><input id={`line-min-${i}`} type="number" inputMode="numeric" min={1} max={2880} value={s.min || ''} placeholder="?" onChange={(e) => at(i, { min: Math.min(2880, Math.max(0, Math.round(Number(e.target.value)) || 0)) })} />分後</label> : <small>出発</small>}<button type="button" className="icon" aria-label={`${s.name}を外す`} onClick={() => drop(i)}><IconClose size={17} /></button></li>)}</ol>}
      {stops.length > 1 && <p className="hint">「分後」は、{stops[0]!.name}を出てから着くまでの時間です。</p>}
      <StopField first={!stops.length} near={stops.at(-1) ?? near} ds={ds} stations={stations} onPick={(s) => { put({ stops: [...stops, { ...s, min: 0 }, ...(!stops.length && end ? [{ ...end, min: 0 }] : [])] }); setEnd(undefined); }} />
    </section>
    <section><h3>時刻</h3>
      <a className="textlink" href={`https://www.google.com/search?q=${encodeURIComponent(look)}`} target="_blank" rel="noreferrer">公式の時刻表をさがす<IconOut size={15} /></a>
      {runs.map((r, i) => <Times key={i} r={r} n={i} at={stops[0]?.name ?? ''} only={runs.length < 2} onChange={(x) => setRuns(runs.map((y, j) => (j === i ? x : y)))} onGone={() => setRuns(runs.filter((_, j) => j !== i))} />)}
      <button type="button" className="ghost" onClick={() => { const used = runs.reduce((a, r) => a | r.days, 0); setRuns([...runs, { days: 255 & ~used || 129, text: '' }]); }}><IconPlus size={17} />別の曜日の時刻を足す</button>
    </section>
    <section><h3>運賃</h3>
      <label className="field"><span>終点までの大人1人の額(分かれば)</span><span className="unit"><input id="line-yen" type="number" inputMode="numeric" min={0} max={999999} value={v.yen ?? ''} onChange={(e) => put({ yen: e.target.value === '' ? undefined : Math.min(999999, Math.max(0, Math.round(Number(e.target.value)) || 0)) })} />円</span></label>
      {stops.length > 2 && <label className="switch"><input id="line-flat" type="checkbox" checked={!!v.flat} onChange={(e) => put({ flat: e.target.checked || undefined })} /><span>どこまで乗っても同じ額</span></label>}
      <details className="steps" open={!!(v.from || v.to || v.note)}><summary>走る期間とメモ</summary>
        <div className="pair"><label className="field"><span>始まり</span><input id="line-from" type="date" value={v.from ?? ''} onChange={(e) => put({ from: e.target.value || undefined })} /></label><label className="field"><span>終わり</span><input id="line-to" type="date" value={v.to ?? ''} onChange={(e) => put({ to: e.target.value || undefined })} /></label></div>
        <label className="field"><span>メモ</span><textarea {...PLAIN} id="line-memo" rows={2} maxLength={500} value={v.note ?? ''} placeholder="のりば、予約のしかたなど" onChange={(e) => put({ note: e.target.value || undefined })} /></label></details>
      <p className="hint">年末年始やお盆は、別の時刻で走ることがあります。乗る日の時刻は公式の案内でも確かめてください。</p>
    </section>
    {d.id && (sure ? <div className="sure"><span>この路線を消しますか</span><button type="button" className="link" onClick={() => { actions.removeLine(d.id!); onGone(); }}>消す</button><button type="button" className="link" onClick={() => setSure(false)}>残す</button></div> : <button type="button" className="ghost warn wide-btn" onClick={() => setSure(true)}>この路線を消す</button>)}
    <div className="line-save">{tried && lack && <p role="alert">{lack}</p>}<button type="submit" className="solid">{d.id ? '直した内容を保存' : '登録する'}</button></div>
  </form>;
}

/** 路線の登録。全面に開く */
export function LineForm({ ds, stations, me }: { ds: Dataset; stations: Station[]; me: LatLon | null }) {
  const o = useLineForm(); return o && <LineDialog key={o.n} o={o} near={o.near ?? me} ds={ds} stations={stations} />;
}
function LineDialog({ o, near, ds, stations }: { o: LineOpen; near: LatLon | null; ds: Dataset; stations: Station[] }) {
  const ref = useRef<HTMLDialogElement>(null); const [done, setDone] = useState<OwnLine | null>(null); useEffect(() => { const x = ref.current!; x.showModal(); return () => x.close(); }, []); const syncing = !!useSync().code; const { d } = o;
  const [dirty, setDirty] = useState(!!o.texts); const [asking, setAsking] = useState(false); const close = () => { if (dirty && !done) setAsking(true); else editLine(null); };
  return <dialog ref={ref} className="line-dialog" aria-labelledby="line-title" onCancel={(e) => { if (e.target !== e.currentTarget) return; e.preventDefault(); close(); }}>
    <div className="line-top"><h2 id="line-title">{done ? '登録しました' : d.id ? '登録した路線' : '路線を登録する'}</h2><button className="link" onClick={close}>{done ? '閉じる' : 'やめる'}</button>{asking && !done && <div className="sure" role="alert"><span>書いた内容を捨てますか</span><button className="link" onClick={() => editLine(null)}>捨てる</button><button className="link" onClick={() => setAsking(false)}>続ける</button></div>}</div>
    {done ? <div className="line-form"><p className="line-read"><b>{done.name}</b><span>{done.stops[0]!.name} → {done.stops.at(-1)!.name}</span><span>{done.runs.map((r) => `${daysText(r.days)} ${r.deps.length}本`).join('、')}</span></p>
      <p>この区間を通る経路を調べると、便の一覧に出ます。電車との乗り継ぎにも使います。{syncing ? '同期している端末にも入ります。' : ''}</p>
      <div className="btns"><button className="solid" onClick={() => editLine(null)}>閉じる</button><button className="ghost" onClick={() => editLine(reversed(done), done.stops.at(-1)!)}>逆向きも登録する</button></div></div>
      : <Form o={o} near={near} onDirty={() => setDirty(true)} ds={ds} stations={stations} onSaved={(l) => { keepLine(null); setDone(l); }} onGone={() => editLine(null)} />}
  </dialog>;
}

/** 便の詳細から、登録した路線を直す */
export function LineEdit({ id }: { id: string }) { const l = useStore().lines?.find((x) => x.id === id); return l ? <button className="link line-edit" onClick={() => editLine(l, l.stops[0])}>登録した時刻を見る、直す</button> : null; }

/** 登録した路線の一覧。マイリストに置く */
export function LineList({ me }: { me: LatLon | null }) {
  const { lines = [] } = useStore();
  return <section className="line-list"><h3>自分で登録した路線</h3>
    <ul className="rows">{[...lines].sort((a, b) => b.t - a.t).map((l) => <li key={l.id}><button className="row" onClick={() => editLine(l, l.stops[0])}><span className="ic st"><LineIcon k={l.kind} size={19} /></span><span className="row-main"><b>{l.name}</b><small>{l.stops[0]!.name} → {l.stops.at(-1)!.name}</small><small>{[l.op, l.runs.map((r) => `${daysText(r.days)}${r.deps.length}本`).join('、')].filter(Boolean).join('、')}</small></span></button></li>)}
      <li><button className="row add" onClick={() => editLine(newLine(), me)}><span className="ic st"><IconBus size={19} /></span><span className="row-main"><b>路線を登録する</b><small>検索に出てこないバスや船の時刻を入れておけます</small></span><IconPlus size={20} /></button></li></ul>
  </section>;
}
