import { useEffect, useMemo, useRef, useState } from 'react';
import type { Dataset } from '../lib/data';
import { distanceKm, formatDistance } from '../lib/geo';
import { addRecent, ask, farWay, minutesOf, recentPlaces, setFarWay, useToll, type Answer, type NavView, type Want, type Way } from '../lib/nav';
import type { Fare } from '../lib/fare';
import { localFirst, type RailSort, type RailState, type RailAsk, type RailTrip } from '../lib/rail';
import { LocalSwitch, nowWhen, RailCredit, RailList, RailWhenBar, type RailWhen } from './RailPanel';
import { placedAt } from '../lib/address';
import { plainName, useAddress } from '../lib/places';
import type { Move } from '../lib/road';
import { ownName, PRIVATE, sortOwn } from '../lib/own';
import { useStore, type Mark } from '../lib/store';
import { clock, duration } from '../lib/trip';
import type { LatLon, Station } from '../lib/types';
import { GoogleLink } from './GooglePanel';
import { HillGate, MissingBus } from './MissingBus';
import { PLAIN } from './plain';
import { sameWord, useFound } from './useFound';
import { IconBack, IconClock, IconFlag, IconLocate, IconMap, IconPin, IconSwap, IconTrain, OwnIcon, ShopIcon } from './icons';

export type End = 'from' | 'to';
export interface NavState { from: LatLon | null; fromName: string; to: LatLon | null; toName: string; mode: Way; chose?: boolean; /** 電車で行く時刻。なければ今 */ when: RailWhen; /** 新幹線・特急を使わない。選んでいなければ近場だけ外す */ local?: boolean; /** 選んでいる便 */ trip?: string; sort?: RailSort; toll?: boolean; edit: End | null; text: string; /** 案内中 */ go?: boolean }
const LIVE = '現在地';
/** 移動手段を選んでいなければ、近ければ徒歩、遠ければ前に使った手段(はじめは電車)にする */
const settle = (s: NavState): NavState => ({ ...s, mode: !s.chose && s.from && s.to ? (distanceKm(s.from, s.to) > 2 ? farWay() : 'walk') : s.mode });
export const startNav = (v: NavView, me: LatLon | null): NavState => {
  const from = v.from ?? (me ? { lat: me.lat, lon: me.lon } : null);
  return settle({ from, fromName: v.from ? v.fromName ?? '前の場所' : from ? LIVE : '', to: v.to, toName: v.name, mode: v.mode ?? 'walk', chose: !!v.mode, when: nowWhen(), edit: !v.to ? 'to' : !from ? 'from' : null, text: '' });
};
/** 現在地があとから分かったとき。ほかの出発地を選んでいたら変えない */
export const located = (s: NavState, me: LatLon): NavState => (s.from ? s : settle({ ...s, from: { lat: me.lat, lon: me.lon }, fromName: LIVE, edit: s.edit === 'from' && !s.text ? (s.to ? null : 'to') : s.edit }));
const setEnd = (s: NavState, end: End, p: LatLon, name: string): NavState => {
  const n = { ...s, go: false, text: '', trip: undefined, local: undefined, when: s.when.kind === 'now' ? nowWhen() : s.when, ...(end === 'from' ? { from: p, fromName: name } : { to: p, toName: name }) }; return settle({ ...n, edit: !n.to ? 'to' : !n.from ? 'from' : null });
};
const flip = (s: NavState): NavState => ({ ...s, go: false, trip: undefined, from: s.to, fromName: s.toName, to: s.from, toName: s.fromName, text: '', edit: !s.from ? 'to' : !s.to ? 'from' : null });

type Set = (f: (s: NavState) => NavState) => void; type Answers = Partial<Record<Move, Answer | undefined>>;

/** 出発地と目的地の欄。地図の上にいつも出ていて、どちらもすぐ打ち直せる */
export function RouteBar({ s, set, answers, rail, kmh, onClose }: { s: NavState; set: Set; answers: Answers; /** 電車の所要時間 */ rail: string; kmh: number; onClose: () => void }) {
  const refs = { from: useRef<HTMLInputElement>(null), to: useRef<HTMLInputElement>(null) };
  useEffect(() => { if (s.edit) refs[s.edit].current?.focus({ preventScroll: true }); else { refs.from.current?.blur(); refs.to.current?.blur(); } }, [s.edit]);
  const box = (end: End, label: string, name: string) => <label className={`end ${end}${s.edit === end ? ' on' : ''}`}><i aria-hidden /><input ref={refs[end]} {...PLAIN} id={`nav-${end}`} type="search" enterKeyHint="search" aria-label={label} placeholder={s.edit === end && name ? name : label} value={s.edit === end ? s.text : name}
    onFocus={() => { if (s.edit !== end) set((x) => ({ ...x, edit: end, text: '' })); }} onChange={(e) => { const text = e.target.value; set((x) => ({ ...x, edit: end, text })); }} /></label>;
  const time = (m: Move) => { const a = answers[m]; return typeof a === 'object' ? duration(minutesOf(a, m, kmh)) : a ? '―' : s.from && s.to ? '…' : ''; };
  return <div className="route-bar">
    <button className="icon" aria-label={s.edit && s.from && s.to ? '選び直すのをやめる' : '経路を閉じる'} onClick={() => { if (s.edit && s.from && s.to) set((x) => ({ ...x, edit: null, text: '' })); else onClose(); }}><IconBack /></button>
    <div className="ends">{box('from', '出発地', s.fromName)}{box('to', '目的地', s.toName)}</div>
    <button className="icon" aria-label="出発地と目的地を入れ替える" disabled={!s.from && !s.to} onClick={() => set(flip)}><IconSwap /></button>
    {s.from && s.to && !s.edit && <div className="modes" role="group" aria-label="移動手段">
      {([['rail', '電車・バス'], ['walk', '徒歩'], ['car', '車']] as const).map(([k, l]) => <button key={k} aria-pressed={s.mode === k} onClick={() => { setFarWay(k); set((x) => ({ ...x, mode: k, chose: true })); }}>{l}<b>{k === 'rail' ? rail : time(k)}</b></button>)}
    </div>}
  </div>;
}

interface Hit { p: LatLon; name: string; sub: string; icon: React.ReactNode }
/** 欄を触ったときに出る候補。打つ前は、現在地、最近使った場所、行きたい場所 */
export function RoutePicker({ s, set, ds, stations, marks, me, center, locating, onLocate }: { s: NavState; set: Set; ds: Dataset; stations: Station[]; marks: Record<string, Mark>; me: LatLon | null; center: LatLon | null; locating: boolean; onLocate: (then: (p: LatLon) => void) => void }) {
  const end = s.edit ?? 'to'; const text = s.text.trim(); const base = center ?? me;
  const pick = (p: LatLon, name: string) => { if (name !== LIVE) addRecent({ lat: p.lat, lon: p.lon, name }); set((x) => setEnd(x, end, { lat: p.lat, lon: p.lon }, name)); };
  const found = useFound(text, base, ds, stations);
  const homes = useAddress(text); const { own = [] } = useStore();
  const hits = useMemo<Hit[]>(() => {
    const mine = sortOwn(own).filter((o) => !text || plainName(ownName(o)).includes(plainName(text)) || (!!o.addr && plainName(o.addr).includes(plainName(text)))).map((o) => ({ p: o, name: ownName(o), sub: o.addr || '自分のピン', icon: <OwnIcon k={o.kind} size={20} />, first: PRIVATE.includes(o.kind) }));
    if (!text) {
      const seen = new Set<string>(); const saved = Object.values(marks).filter((m) => m.want).sort((a, b) => b.want! - a.want!).slice(0, 8);
      return [...mine.filter((o) => o.first), ...recentPlaces().map((r) => ({ p: r, name: r.name, sub: '最近使った場所', icon: <IconClock size={19} /> })), ...saved.map((m) => ({ p: m.spot, name: m.spot.name, sub: `行きたい${m.spot.area ? `、${m.spot.area}` : ''}`, icon: <IconFlag size={19} /> })), ...mine.filter((o) => !o.first)].filter((h) => !seen.has(h.name) && seen.add(h.name));
    }
    const far = (p: LatLon) => (me ? `、${formatDistance(distanceKm(me, p))}` : '');
    const l: Hit[] = found.hits.slice(0, 30).map((h) => ({ p: h, name: h.name, sub: `${h.via ? `${h.via}、` : ''}${h.spot ? h.spot.area : [h.place!.label, h.place!.area].filter(Boolean).join('、')}${far(h)}`, icon: h.place?.label === '駅' ? <IconTrain size={19} /> : h.place ? <ShopIcon k={h.place.kind} size={19} /> : <IconPin size={19} /> }));
    return [...mine, ...homes.map((h) => ({ p: h, name: h.name, sub: placedAt(h), icon: <IconPin size={19} /> })), ...l];
  }, [text, marks, found.hits, homes, own, me]);
  // キーボードの「検索」を押したら、いちばん上の候補にする。まだ探している途中なら、名前がそのまま合うとき以外は終わるまで待つ
  const [go, setGo] = useState(''); const top = hits[0];
  useEffect(() => { if (!go) return; if (go !== text) { setGo(''); return; } if (top && (!found.loading || sameWord(top.name, text))) { setGo(''); pick(top.p, top.name); } else if (!found.loading) setGo(''); }, [go, text, top, found.loading]);
  useEffect(() => { const f = (e: KeyboardEvent) => { if (e.key === 'Enter' && !e.isComposing && text && (e.target as HTMLElement).id === `nav-${end}`) { e.preventDefault(); setGo(text); } }; addEventListener('keydown', f); return () => removeEventListener('keydown', f); });
  const other = end === 'from' ? s.toName : s.fromName;
  return <div className="route-pick">
    {!text && <>{other !== LIVE && <button className="pick" onClick={() => (me ? pick(me, LIVE) : onLocate((p) => pick(p, LIVE)))}><IconLocate size={20} /><span className="row-main"><b>{locating ? '現在地を調べています' : LIVE}</b></span></button>}
      {center && <button className="pick" onClick={() => pick(center, '地図で見ていた場所')}><IconMap size={20} /><span className="row-main"><b>地図で見ていた場所</b><small>いま表示している地図の中心</small></span></button>}</>}
    {hits.map((h, i) => <button key={i} className="pick" onClick={() => pick(h.p, h.name)}>{h.icon}<span className="row-main"><b>{h.name}</b><small>{h.sub}</small></span></button>)}
    {text && !hits.length && <p className="empty">{found.loading ? '探しています' : found.failed ? '通信できないため、全国の場所を探せませんでした。' : '見つかりませんでした。駅、場所、店、住所で探せます。'}</p>}
  </div>;
}

const WHY = { far: '遠いため、この地図では道順を出せません。上の「電車・バス」で調べてください。', none: '道がつながっていません。船で渡る場所か、近くまで道がない場所のようです。', net: '道のデータを読み込めませんでした。通信状況を確認してください。' };
/** パネルの見出し。たたんだままでも、時間と着く時刻が分かる */
export function RouteHead({ s, answer, kmh, onGo }: { s: NavState; answer: Answer | undefined; kmh: number; onGo: () => void }) {
  const [now, setNow] = useState(() => new Date()); useEffect(() => { const t = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(t); }, []);
  if (s.edit) return <div className="count"><h1>{s.edit === 'from' ? '出発地を選ぶ' : '目的地を選ぶ'}</h1></div>;
  if (typeof answer !== 'object') return <div className="count"><h1>{answer ? '道順を出せません' : '道順を調べています'}</h1></div>;
  if (s.mode === 'rail') return null; const min = minutesOf(answer, s.mode, kmh); return <div className="count route-head"><h1>{s.mode === 'car' ? '約' : ''}{duration(min)}</h1><p><b>{formatDistance(answer.km)}</b>、いま出ると{clock(now.getHours() * 60 + now.getMinutes() + min)}ごろ着</p><button className="end-guide go" onClick={onGo}>案内</button></div>;
}
/** 電車で行くとき。時刻の決め方、便の一覧、乗り換えの順 */
export function RailNav({ s, set, ask, state, trip, fares, onStep }: { s: NavState; set: Set; ask: RailAsk | null; state: RailState; trip: RailTrip | undefined; fares: ReadonlyMap<string, Fare>; onStep: (dir: 'prev' | 'next') => void }) {
  if (!s.from || !s.to) return null; const local = s.local ?? localFirst(s.from, s.to);
  return <div className="nav">
    <RailWhenBar when={s.when} onWhen={(when) => set((x) => ({ ...x, when, trip: undefined }))} />
    <MissingBus from={s.from} to={s.to} fromName={s.fromName} toName={s.toName} answer={state.answer} />
    {ask && <HillGate ask={ask} answer={state.answer} onPick={(side, h) => set((x) => ({ ...x, [side === 'to' ? 'from' : 'to']: { lat: h.lat, lon: h.lon }, [side === 'to' ? 'fromName' : 'toName']: h.name, trip: undefined }))} />}
    <RailList state={state} when={s.when} trip={trip} fares={fares} onStep={onStep} sort={s.sort ?? 'dep'} onSort={(sort) => set((x) => ({ ...x, sort, trip: undefined }))} tools={<LocalSwitch on={local} set={(v) => set((x) => ({ ...x, local: v, trip: undefined }))} />} start={s.fromName} goal={s.toName} onPick={(id) => set((x) => ({ ...x, trip: id }))} />
    <GoogleLink className="textlink" v={{ view: 'route', to: s.to, name: s.toName, from: s.from, fromName: s.fromName, mode: 'transit' }}>同じ区間をGoogleで見る</GoogleLink>
    <RailCredit />
  </div>;
}
export function NavPanel({ s, set, want, answer, me }: { s: NavState; set: Set; want: Want | null; answer: Answer | undefined; me: LatLon | null }) {
  const p = typeof answer === 'object' ? answer : null; if (!want || !s.to) return null;
  return (
    <div className="nav">
      {!s.go && s.fromName === LIVE && s.from && me && distanceKm(s.from, me) > 0.06 && <button className="ghost" onClick={() => set((x) => ({ ...x, from: { lat: me.lat, lon: me.lon } }))}>いまの場所から引き直す</button>}
      {p ? <>
        {p.stairs >= 5 && <p className="eta">途中に階段があります(約{p.stairs}m)</p>}{p.toll && <p className="eta">有料道路を通ります</p>}
        {(p.gap ?? 0) > 90 && <p className="eta">目的地は、{s.mode === 'car' ? '車で行ける道' : '地図にある道'}から約{Math.round(p.gap! / 10) * 10}m離れています。入口や駐車場は現地で確かめてください</p>}
      </> : answer ? <div className="notice" role="status"><p>{WHY[answer as keyof typeof WHY]}</p>{answer === 'net' && <button className="solid" onClick={() => ask(want, true)}>もう一度読み込む</button>}</div> : null}
      {s.mode === 'car' && answer !== 'far' && <label className="switch"><input id="nav-toll" type="checkbox" checked={useToll(want)} onChange={(e) => { const toll = e.target.checked; set((x) => ({ ...x, toll })); }} /><span>有料道路を使う</span></label>}
      {p && s.go && <p className="hint">画面を消したり、ほかのアプリに移ったりすると案内は止まります。戻ると続きから案内します。</p>}
      {p && <p className="hint">{s.mode === 'car' ? '時間は、信号とふだんの混み具合を見込んだ目安です。通行止めや時間帯の規制は反映していません。' : '坂道や工事は計算に入れていません。'}</p>}
      <GoogleLink className="textlink" v={{ view: 'route', to: s.to, name: s.toName, from: s.from ?? undefined, fromName: s.fromName, mode: s.mode === 'car' ? 'driving' : 'walking' }}>同じ区間をGoogleで見る</GoogleLink>
    </div>
  );
}
