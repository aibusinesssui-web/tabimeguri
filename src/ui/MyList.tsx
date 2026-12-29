import type { Level } from '../lib/address';
import { useEffect, useMemo, useState } from 'react';
import type { Dataset } from '../lib/data';
import { diary, prefOf } from '../lib/diary';
import { distanceKm } from '../lib/geo';
import { again, checkShows, isOn, markSeen, newsKey, showsOf, stale, useShowBox, wentTo } from '../lib/shows';
import { isShopKind } from '../lib/shops';
import type { OwnKind } from '../lib/own';
import { today, useStore, type Mark, type Own, type Show } from '../lib/store';
import { dateLabel } from '../lib/trip';
import type { LatLon, Spot } from '../lib/types';
import { ShowList, watchable, type Placed } from './Shows';
import { LineList } from './LineForm';
import { OwnPlaces } from './Own';
import { SpotRow } from './SpotRow';
import { Japan, Stamp } from './Stamp';

export type ListTab = 'want' | 'been' | 'own' | 'show' | 'hide';
const TABS: [ListTab, string][] = [['want', '行きたい'], ['been', '行った'], ['own', '登録'], ['show', '催し'], ['hide', '興味なし']];
const EMPTY: Record<ListTab, string> = {
  want: '地図で気になる場所を開き、「行きたい」を押すとここに並びます。',
  been: '訪れた場所で「行った」を押すと、日付とひとことが残ります。旅程からは、1日分をまとめて記録できます。',
  own: '',
  show: '「行った」「行きたい」に入れた場所で特別展や特別拝観があると、ここに出ます。場所の詳細から、自分で登録することもできます。',
  hide: '「興味なし」にした場所は、地図と一覧に出なくなります。ここから元に戻せます。',
};
const dots = (d: string) => d.replaceAll('-', '.');

function Been({ marks, shows, genre, onOpen }: { marks: Record<string, Mark>; shows: Show[]; genre: (m: Mark) => string; onOpen: (id: string) => void }) {
  const d = useMemo(() => diary(marks, today()), [marks]); const n = useMemo(() => new Map(d.prefs), [d]); const [all, setAll] = useState(false); const [as, setAs] = useState<'stamp' | 'list'>('stamp'); const [at, setAt] = useState('');
  const pref = n.has(at) ? at : ''; const pick = (p: string) => setAt(pref === p ? '' : p);
  const hit = pref ? d.months.map((x) => ({ ...x, list: x.list.filter((e) => !isShopKind(e.m.spot.group) && prefOf(e.m.spot.area) === pref) })).filter((x) => x.list.length) : d.months; const months = all ? hit : hit.slice(0, 12);
  return <>
    <section className="book"><Japan n={n} pick={pref} onPick={pick} />
      <p className="big"><b>{d.prefs.length}</b><span>/47</span><small>都道府県</small></p>
      <dl><div><dt>行った場所</dt><dd>{d.places}</dd></div><div><dt>ことし</dt><dd>{d.year}</dd></div></dl></section>
    {d.prefs.length > 1 && <div className="chips opts">{d.prefs.map(([p, k]) => <button key={p} className="chip" aria-pressed={pref === p} onClick={() => pick(p)}>{p.replace(/[都府県]$/, '')}<small>{k}</small></button>)}</div>}
    <div className="seg" role="group" aria-label="見せ方"><button aria-pressed={as === 'stamp'} onClick={() => setAs('stamp')}>スタンプ帳</button><button aria-pressed={as === 'list'} onClick={() => setAs('list')}>ひとことと一緒に</button></div>
    {months.map((x) => <section key={x.label} className="month"><h3>{x.label}</h3>{as === 'stamp'
      ? <ul className="stamps">{x.list.map((e) => <li key={e.m.spot.id + e.date}><button aria-label={`${e.m.spot.name} ${dateLabel(e.date)}`} onClick={() => onOpen(e.m.spot.id)}><Stamp spot={e.m.spot} date={e.date} /></button></li>)}</ul>
      : <ul className="rows">{x.list.map((e) => <SpotRow key={e.m.spot.id + e.date} spot={e.m.spot} genre={genre(e.m)} from={null} onOpen={onOpen}
        extra={[dateLabel(e.date), ...shows.filter((s) => s.spot.id === e.m.spot.id && isOn(s, e.date)).map((s) => s.title), e.text].filter(Boolean).join(' / ')} />)}</ul>}</section>)}
    {!all && hit.length > 12 && <button className="more" onClick={() => setAll(true)}>もっと前を見る</button>}
  </>;
}

function Showing({ marks, shows, byId, spots, onOpen }: { marks: Record<string, Mark>; shows: Show[]; byId: ReadonlyMap<string, Spot>; spots: readonly Spot[]; onOpen: (id: string) => void }) {
  const box = useShowBox(); const now = today(); const [run, setRun] = useState<{ n: number; done: number } | null>(null);
  const back = useMemo(() => Object.values(marks).flatMap((m) => again(m, box, shows, now).slice(0, 3).map((s): Placed => ({ s, spot: m.spot }))).sort((a, b) => Number(isOn(b.s, now)) - Number(isOn(a.s, now)) || (a.s.to < b.s.to ? -1 : 1)), [marks, box, shows, now]);
  const mine = shows.filter((s) => s.to >= now && !back.some((b) => b.s.mine === s.id) && !wentTo(s, marks[s.spot.id])).sort((a, b) => (a.to < b.to ? -1 : 1)).map((s): Placed => ({ s: { ...s, url: s.url ?? '', mine: s.id }, spot: s.spot }));
  const want = Object.values(marks).filter((m) => m.want && !m.been?.length).flatMap((m) => showsOf(m.spot.id, box, shows, now).filter((s) => !s.mine && !s.usual).slice(0, 3).map((s): Placed => ({ s, spot: m.spot })));
  const old = shows.filter((s) => s.to < now || wentTo(s, marks[s.spot.id])).sort((a, b) => (a.to < b.to ? 1 : -1));
  useEffect(() => markSeen(back.map((b) => newsKey(b.spot.id, b.s))), [back]);
  const targets = Object.values(marks).filter((m) => m.been?.length || m.want).flatMap((m) => { const s = byId.get(m.spot.id); return s && watchable(s) ? [s] : []; }); const todo = targets.filter((s) => stale(s.id, box));
  const go = (l: Spot[], force: boolean) => { const t = l.slice(0, 30); setRun({ n: t.length, done: 0 }); void Promise.all(t.map((s) => checkShows(s, spots, force).then(() => setRun((r) => (r ? { ...r, done: r.done + 1 } : r))))).then(() => setRun(null)); };
  useEffect(() => { if (todo.length) go(todo, false); }, []);
  const none = !back.length && !mine.length && !want.length;
  return <>
    {back.length > 0 && <section className="month"><h3>前に行った場所で、また行きたくなる催し</h3><ShowList list={back} onOpen={onOpen} /></section>}
    {mine.length > 0 && <section className="month"><h3>行きたい催し</h3><ShowList list={mine} onOpen={onOpen} /></section>}
    {want.length > 0 && <section className="month"><h3>「行きたい」に入れた場所の催し</h3><ShowList list={want} onOpen={onOpen} /></section>}
    {none && !run && <p className="empty">{targets.length ? '「行った」「行きたい」に入れた場所では、いま会期のある催しを見つけられませんでした。' : EMPTY.show}</p>}
    {run ? <p className="hint" role="status">公式サイトを調べています({run.done}/{run.n}か所)</p> : targets.length > 0 && <p className="hint">「行った」「行きたい」に入れた{targets.length}か所の公式サイトを、3日に1度ほど調べます。読み取り違いもあるので、行く前に確かめてください。<button className="link" onClick={() => go(targets, true)}>いま調べ直す</button></p>}
    {old.length > 0 && <details className="steps"><summary>行った催し、終わった催し({old.length})</summary><ul className="olds">{old.map((s) => <li key={s.id}><button className="link" onClick={() => onOpen(s.spot.id)}>{s.title}</button><small>{s.spot.name} {dots(s.from)}〜{dots(s.to)}</small></li>)}</ul></details>}
  </>;
}

export function MyList({ marks, shows, ds, byId, me, tab, setTab, news, onOpen, ...o }: { locating: boolean; onLocate: (then: (p: LatLon) => void) => void; onOwn: (o: Own, check?: boolean | Level) => void; onMap: (k: OwnKind) => void; marks: Record<string, Mark>; shows: Show[]; ds: Dataset; byId: ReadonlyMap<string, Spot>; me: LatLon | null; tab: ListTab; setTab: (t: ListTab) => void; news: boolean; onOpen: (id: string) => void }) {
  const { own = [], lines = [] } = useStore(); const [near, setNear] = useState(false); const all = Object.values(marks); const n = (t: ListTab) => (t === 'show' ? 0 : t === 'own' ? own.length + lines.length : all.filter((m) => m[t]).length); const genre = (m: Mark) => ds.genreOf.get(m.spot.genre)?.label ?? m.spot.genre;
  const list = useMemo(() => (tab === 'show' || tab === 'own' ? [] : Object.values(marks).filter((m) => m[tab]).sort((a, b) => (near && me ? distanceKm(me, a.spot) - distanceKm(me, b.spot) : tab === 'been' ? 0 : (b[tab] as number) - (a[tab] as number)))), [marks, tab, near, me]);
  return (
    <div className="mylist">
      <div className="seg wrap" role="group" aria-label="リストの種類">{TABS.map(([k, l]) => <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>{l}{k === 'show' ? news && <i className="dot" aria-label="新しい催しがあります" /> : n(k) > 0 && <small>{n(k)}</small>}</button>)}</div>
      {tab === 'show' ? <Showing marks={marks} shows={shows} byId={byId} spots={ds.spots} onOpen={onOpen} /> : tab === 'own' ? <><OwnPlaces me={me} locating={o.locating} onLocate={o.onLocate} onOpen={o.onOwn} onMap={o.onMap} /><LineList me={me} /></> : list.length === 0 ? <p className="empty">{EMPTY[tab]}</p> : <>
        {me && tab !== 'been' && <label className="switch small"><input id="sort-near" type="checkbox" checked={near} onChange={(e) => setNear(e.target.checked)} /><span>近い順に並べる</span></label>}
        {tab === 'been' ? <Been marks={marks} shows={shows} genre={genre} onOpen={onOpen} /> : <ul className="rows">{list.map((m) => <SpotRow key={m.spot.id} spot={m.spot} genre={genre(m)} from={me} onOpen={onOpen}
          extra={m.note || undefined} />)}</ul>}
      </>}
    </div>
  );
}
