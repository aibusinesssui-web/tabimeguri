import { useEffect, useMemo, useState } from 'react';
import { checkShows, isOn, period, readPasted, showsOf, stale, useShowBox, type Item } from '../lib/shows';
import { actions, today, useStore, type SpotCopy } from '../lib/store';
import type { Spot } from '../lib/types';
import { IconFlag, IconOut, IconPlus, IconSearch } from './icons';
import { PLAIN } from './plain';

const CARE = '会期は公式サイトの文章から自動で読み取っています。行く前に公式サイトで確かめてください。';
/** 特別展を開くことが多い種類。開いたときに自動で調べる */
export const showy = (s: Pick<Spot, 'group' | 'web'>) => s.group === 'museum' && !!s.web;
/** 特別拝観や特別公開のある種類。静かに調べ、見つかったときだけ出す */
const RARE_GROUPS: Spot['group'][] = ['temple', 'shrine', 'castle', 'garden', 'historic'];
export const huntable = (g: Spot['group']) => g === 'museum' || RARE_GROUPS.includes(g);
export const watchable = (s: Pick<Spot, 'group' | 'web'>) => !!s.web && huntable(s.group);
/** 詳細に欄を出すかどうか。寺社などは開いたときに調べ、催しがあれば出す */
export function useShowable(spot: Spot, spots: readonly Spot[]): boolean {
  const box = useShowBox(); const st = useStore(); const quiet = watchable(spot) && !showy(spot);
  useEffect(() => { if (quiet) void checkShows(spot, spots); }, [spot.id]);
  return showy(spot) || showsOf(spot.id, box, st.shows).length > 0;
}

/** 1つの催し。旗を押すと「行きたい」催しとして残る */
function One({ s, spot, onOpen, where }: { s: Item; spot: SpotCopy; onOpen?: (id: string) => void; where?: string }) {
  const [sure, setSure] = useState(false); const text = <><b>{s.title}</b><small className={isOn(s, today()) ? 'on' : undefined}>{period(s)}</small>{where && <small>{where}</small>}</>;
  // 自分で書いて登録したものは、外すと戻せないので一度たずねる
  const flag = () => { if (!s.mine) { actions.addShow({ spot, title: s.title, from: s.from, to: s.to, ...(s.url ? { url: s.url } : {}) }); return; } if (sure) actions.removeShow(s.mine); else setSure(true); };
  return <li className="show">
    {onOpen ? <button className="row-main" onClick={() => onOpen(spot.id)}>{text}</button> : <div className="row-main">{text}</div>}
    {s.url && <a className="icon" href={s.url} target="_blank" rel="noreferrer" aria-label={`${s.title}の公式ページ`}><IconOut size={19} /></a>}
    {!s.usual && <button className="icon flag" aria-pressed={!!s.mine} aria-label={s.mine ? `${s.title}を行きたい催しから外す` : `${s.title}を行きたい催しに入れる`} onClick={flag}><IconFlag size={20} /></button>}
    {sure && s.mine && <div className="sure"><span>行きたい催しから外しますか</span><button className="link" onClick={flag}>外す</button><button className="link" onClick={() => setSure(false)}>残す</button></div>}
  </li>;
}
export interface Placed { s: Item; spot: SpotCopy }
/** 多いときは max 件だけ出し、残りは押したときに広げる */
export function ShowList({ list, onOpen, area, max = 6 }: { list: Placed[]; onOpen: (id: string) => void; area?: boolean; max?: number }) {
  const [all, setAll] = useState(false); const cut = !all && list.length > max + 1;
  return <><ul className="showlist">{(cut ? list.slice(0, max) : list).map(({ s, spot }) => <One key={`${spot.id}${s.mine ?? s.title}`} s={s} spot={spot} onOpen={onOpen} where={area === false ? undefined : [spot.name, spot.area].filter(Boolean).join(' / ')} />)}</ul>{cut && <button className="more" onClick={() => setAll(true)}>ほか{list.length - max}件を見る</button>}</>;
}

function ShowForm({ spot, onDone }: { spot: SpotCopy; onDone: () => void }) {
  const [v, setV] = useState({ title: '', from: '', to: '', url: '' }); const [msg, setMsg] = useState(''); const put = (p: Partial<typeof v>) => setV((x) => ({ ...x, ...p }));
  const paste = (t: string) => { if (t.trim().length < 6) { setMsg(''); return; } const r = readPasted(t); if (!r?.title && !r?.url) { setMsg('名前と会期を読み取れませんでした。下に直接入れてください。'); return; } put({ ...(r.title ? { title: r.title, from: r.from!, to: r.to! } : {}), ...(r.url ? { url: r.url } : {}) }); setMsg(r.title ? '読み取りました。合っているか確かめてください。' : ''); };
  return <form className="editor form" onSubmit={(e) => { e.preventDefault(); if (v.to < v.from) { setMsg('終わりの日が、始まりの日より前になっています。'); return; } actions.addShow({ spot, title: v.title.trim(), from: v.from, to: v.to, ...(/^https?:\/\/\S+$/.test(v.url.trim()) ? { url: v.url.trim() } : {}) }); onDone(); }}>
    <label className="field"><span>公式サイトやちらしの文を貼り付け(なくてもよい)</span><textarea {...PLAIN} id="show-paste" rows={2} placeholder="特別展「○○」 2027年1月9日(土)〜3月7日(日)" onChange={(e) => paste(e.target.value)} /></label>
    {msg && <p className="hint" role="status">{msg}</p>}
    <label><span>催しのタイトル</span><input {...PLAIN} id="show-label" required maxLength={80} value={v.title} onChange={(e) => put({ title: e.target.value })} /></label>
    <div className="pair"><label><span>始まり</span><input id="show-from" type="date" required value={v.from} onChange={(e) => put({ from: e.target.value, ...(v.to ? {} : { to: e.target.value }) })} /></label><label><span>終わり</span><input id="show-to" type="date" required value={v.to} onChange={(e) => put({ to: e.target.value })} /></label></div>
    <div className="btns"><button className="solid" disabled={!v.title.trim()}>登録する</button><button type="button" className="ghost" onClick={onDone}>やめる</button></div>
  </form>;
}

/** 場所の詳細に出す欄 */
export function ShowSection({ spot, spots, auto }: { spot: Spot; spots: readonly Spot[]; auto: boolean }) {
  const box = useShowBox(); const st = useStore(); const [form, setForm] = useState(false); const [busy, setBusy] = useState(false); const kept = box.k[spot.id];
  const look = (force = false) => { setBusy(true); void checkShows(spot, spots, force).finally(() => setBusy(false)); };
  useEffect(() => { if (auto && spot.web && stale(spot.id)) look(); }, [spot.id]);
  // 登録した催しは、件数が多くても隠れないよう先頭に置く
  const list = showsOf(spot.id, box, st.shows).sort((a, b) => Number(!!b.mine) - Number(!!a.mine)); const read = list.some((s) => !s.mine);
  return <section className="shows" aria-label="催し">
    <h3>{spot.group === 'museum' ? '特別展と催し' : '特別拝観と催し'}</h3>
    {list.length > 0 && <ShowList list={list.map((s) => ({ s, spot }))} onOpen={() => undefined} area={false} max={3} />}
    {busy ? <p className="text faint" role="status">公式サイトを調べています</p>
      : !spot.web ? !list.length && <p className="hint">公式サイトの登録がないため、自動では調べられません。</p>
      : kept?.s === 'ng' ? <p className="hint" role="status">公式サイトを読めませんでした。<button className="link" onClick={() => look(true)}>もう一度調べる</button></p>
      : kept && !read ? <p className="hint">公式サイトの文章からは、会期のある催しを見つけられませんでした。画像だけで案内している場合は読み取れません。</p> : null}
    {read && !busy && <p className="hint">{CARE}</p>}
    {!busy && !read && <a className="link find" href={`https://www.google.com/search?q=${encodeURIComponent(`${spot.name} ${spot.group === 'museum' ? '特別展' : '特別拝観 特別公開'} ${today().slice(0, 4)}`)}`} target="_blank" rel="noreferrer"><IconSearch size={17} />Webで{spot.group === 'museum' ? '特別展' : '特別拝観'}をさがす</a>}
    {form ? <ShowForm spot={spot} onDone={() => setForm(false)} /> : <button className="link plus-link" onClick={() => setForm(true)}><IconPlus size={16} />自分で登録する</button>}
  </section>;
}

/** 一覧に並ぶ館の公式サイトを、押したときだけまとめて調べる */
export function ShowHunt({ spots, all, onOpen }: { spots: readonly Spot[]; all: readonly Spot[]; onOpen: (id: string) => void }) {
  const box = useShowBox(); const st = useStore(); const [run, setRun] = useState<{ n: number; done: number } | null>(null);
  const near = useMemo(() => spots.filter(watchable).slice(0, 20), [spots]); const todo = near.filter((s) => stale(s.id, box));
  const list = useMemo(() => spots.flatMap((spot) => showsOf(spot.id, box, st.shows).filter((s) => !s.usual).slice(0, 4).map((s) => ({ s, spot }))).sort((a, b) => Number(isOn(b.s, today())) - Number(isOn(a.s, today()))), [spots, box, st.shows]);
  if (!near.length) return null; const art = near.every(showy); const unit = art ? '館' : 'か所';
  const go = () => { setRun({ n: todo.length, done: 0 }); void Promise.all(todo.map((s) => checkShows(s, all).then(() => setRun((r) => (r ? { ...r, done: r.done + 1 } : r))))).then(() => setRun(null)); };
  return <section className="hunt" aria-label="催し">
    {list.length > 0 && <><h3>{art ? '特別展と催し' : '特別拝観と催し'}</h3><ShowList list={list} onOpen={onOpen} max={4} /></>}
    {run ? <p className="hint" role="status">公式サイトを調べています({run.done}/{run.n}{unit})</p>
      : todo.length > 0 ? <button className="suggest-row" onClick={go}><IconSearch size={20} />{todo.length}{unit}の公式サイトで{art ? '特別展' : '特別拝観や催し'}を調べる</button>
      : list.length ? <p className="hint">{CARE}</p> : <p className="hint">この範囲の公式サイトからは、会期のある催しを見つけられませんでした。</p>}
  </section>;
}

/** 旅程やおすすめの中で、その日に開かれている催しを1行で添える */
export function ShowLine({ spot, date, spots }: { spot: Spot | undefined; date: string; spots: readonly Spot[] }) {
  const box = useShowBox(); const st = useStore();
  useEffect(() => { if (spot && watchable(spot) && date >= today()) void checkShows(spot, spots); }, [spot?.id]);
  const s = spot && showsOf(spot.id, box, st.shows).find((x) => isOn(x, date)); return s ? <small className="extra">{s.title}({period(s, date).replace(/^開催中 /, '').replace(/\(.*?\)$/, '')})</small> : null;
}
