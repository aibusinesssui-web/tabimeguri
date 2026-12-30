import { useEffect, useState } from 'react';
import { showNav } from '../lib/nav';
import { board, hm, inkOn, linesAt, minutes, useNow, type Board } from '../lib/rail';
import type { Shop } from '../lib/shops';
import { actions, shopCopy, spotStop, type Mark } from '../lib/store';
import { AddToTrip } from './AddToTrip';
import { IconFlag, IconOut, IconPlan, IconRoute, IconTrain } from './icons';

const toward = (h: string) => (/(回り|方面|行き?|ゆき)$/.test(h) ? h : `${h}行き`);
/** 駅の画面。ここからの経路とここまでの経路、これから出る電車、通っている路線 */
export function StationCard({ shop, mark, onGo }: { shop: Shop; mark?: Mark; onGo: (trip: string, day: string) => void }) {
  const [list, setList] = useState<Board[] | 'net' | null>(null); const [lines, setLines] = useState<string[]>([]); const [plan, setPlan] = useState(false); const [all, setAll] = useState(false); const [turn, setTurn] = useState(0); const now = useNow(); const copy = shopCopy(shop); const p = { lat: shop.lat, lon: shop.lon };
  useEffect(() => { let on = true; setList(null); board(p).then((l) => on && setList(l), () => on && setList('net')); return () => { on = false; }; }, [shop.id, turn]);
  useEffect(() => { let on = true; void linesAt(shop.name).then((l) => on && setLines(l)); return () => { on = false; }; }, [shop.id]);
  const rows = Array.isArray(list) ? list.map((b) => ({ ...b, times: b.times.filter((t) => t > now - 30_000) })).filter((b) => b.times.length).sort((a, b) => a.times[0]! - b.times[0]!) : [];
  return <article className="detail">
    <div className="acts">
      <button className="act go" onClick={() => showNav({ to: p, name: shop.name, mode: 'rail' })}><IconRoute size={22} />ここまで</button>
      <button className="act go" onClick={() => showNav({ to: null, name: '', from: p, fromName: shop.name, mode: 'rail' })}><IconTrain size={22} />ここから</button>
      <button className="act" aria-pressed={!!mark?.want} onClick={() => actions.toggleWant(copy)}><IconFlag size={22} />行きたい</button>
      <button className="act" aria-expanded={plan} aria-label="旅程に入れる" onClick={() => setPlan(!plan)}><IconPlan size={22} />旅程</button>
    </div>
    <AddToTrip ask={plan} setAsk={setPlan} onGo={onGo} make={() => spotStop(copy)} />
    <h2 className="board-title">これから出る電車</h2>
    {list === null ? <div className="rail-wait" role="status"><span className="sr">時刻を調べています</span>{[0, 1, 2].map((i) => <i key={i} aria-hidden />)}</div>
      : list === 'net' ? <div className="notice" role="status"><p>時刻を調べられませんでした。通信状況を確かめてください。</p><button className="solid" onClick={() => setTurn(turn + 1)}>もう一度調べる</button></div>
      : !rows.length ? <p className="text faint">このあと出る電車が見つかりませんでした。終電のあとか、時刻表に入っていない駅です。</p>
      : <><ul className="board">{rows.slice(0, all ? 60 : 8).map((b) => { const left = minutes(now, b.times[0]!); return <li key={b.key}>
        <span className="rail-badge" style={{ background: b.color, color: inkOn(b.color) }}>{b.line}</span><time>{hm(b.times[0]!)}</time>
        <p><b>{toward(b.head)}</b>{b.sub && <small> {b.sub}</small>}</p><small>{left < 60 ? (left ? `あと${left}分` : 'まもなく') : ''}{b.times.length > 1 ? `${left < 60 ? '、' : ''}次は${b.times.slice(1, 3).map(hm).join('、')}` : ''}</small>
      </li>; })}</ul>{rows.length > 8 && !all && <button className="more" onClick={() => setAll(true)}>ほかの行き先も見る</button>}</>}
    {lines.length > 0 && <dl className="facts"><div><dt>路線</dt><dd>{lines.join('、')}</dd></div></dl>}
    <ul className="links"><li><a href={`https://www.google.com/maps/search/${encodeURIComponent(shop.name)}/@${shop.lat},${shop.lon},18z`} target="_blank" rel="noreferrer"><IconOut size={19} /><span>出口や構内を見る<small>Googleマップで確認</small></span></a></li></ul>
    <p className="source">時刻は<a href="https://transitous.org/sources/" target="_blank" rel="noreferrer">Transitous</a>が集めた時刻表によるもので、遅れや運休は入っていません。</p>
  </article>;
}
