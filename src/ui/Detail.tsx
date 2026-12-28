import { useEffect, useMemo, useState } from 'react';
import { distanceKm, formatDistance } from '../lib/geo';
import { loadStations, type Dataset } from '../lib/data';
import { nearestStation } from '../lib/filter';
import { googleMaps, imageSearch, webSearch } from '../lib/links';
import { actions, spotStop, today, type Mark } from '../lib/store';
import type { LatLon, Spot } from '../lib/types';
import { press } from '../lib/stamp';
import { fetchSpotInfo, shorten, type Photo, type SpotInfo } from '../lib/wiki';
import { showNav } from '../lib/nav';
import { GoogleLink } from './GooglePanel';
import { AddToTrip } from './AddToTrip';
import { ShopIcon, GroupIcon, IconCheck, IconFlag, IconHide, IconOut, IconPlan, IconRoute, IconStreet, IconTrain } from './icons';
import { ShowSection, showy, useShowable } from './Shows';
import { SpotRow } from './SpotRow';
import { Visits } from './Visits';
import { useDraft } from './useDraft';
import { spotHours } from '../lib/hours';
import { useLoad } from '../lib/places';
import { HoursTable } from './Hours';
import { PLAIN } from './plain';

/** 小さな写真を先に出し、大きいほうが届いたら重ねる */
function Shot({ p, name, first, onDone, onBad }: { p: Photo; name: string; first: boolean; onDone: () => void; onBad: () => void }) {
  const [sharp, setSharp] = useState(false);
  return (
    <figure className="shot">
      {p.small && !sharp && <img className="soft" src={p.small} alt="" fetchPriority={first ? 'high' : 'low'} onLoad={onDone} />}
      <img className={sharp || !p.small ? '' : 'wait'} src={p.src} alt={p.nearby ? `${name}の付近で撮影された写真: ${p.title}` : `${name}の写真`} loading={first ? 'eager' : 'lazy'} onLoad={() => { setSharp(true); onDone(); }} onError={onBad} />
      <figcaption>{p.nearby && <span>付近の写真 </span>}<a href={p.page} target="_blank" rel="noreferrer">{p.credit} / {p.license}</a></figcaption>
    </figure>
  );
}
/** 場所の写真。1枚目が見えてから残りを読む。写真がない場所では欄ごとたたむ */
function Shots({ list, name, busy }: { list: Photo[]; name: string; busy: boolean }) {
  const [seen, setSeen] = useState(false); const [bad, setBad] = useState<readonly string[]>([]); const good = list.filter((p) => !bad.includes(p.src)); const none = !good.length && !busy;
  return (
    <div className={`shots${none ? ' gone' : ''}`} tabIndex={none ? -1 : 0} aria-hidden={none} aria-label="写真(横にスクロールできます)">
      {!good.length && <div className="shot skeleton" />}
      {(seen ? good : good.slice(0, 1)).map((p, i) => <Shot key={p.src} p={p} name={name} first={i === 0} onDone={() => setSeen(true)} onBad={() => { setBad((b) => [...b, p.src]); }} />)}
    </div>
  );
}

type Load = { s: 'loading'; info?: SpotInfo } | { s: 'ok'; info: SpotInfo } | { s: 'error' };

/** パネルの見出し。中身を送っても、どこを見ているかが分かるように残す */
export function SpotHead({ spot, genre, me }: { spot: Spot; genre: string; me: LatLon | null }) {
  return <div className="head"><h1>{spot.name}</h1><p><span className="kind" style={{ color: `var(--g-${spot.group})` }}><GroupIcon g={spot.group} size={15} />{genre}</span>{me && <span>{formatDistance(distanceKm(me, spot))}</span>}<span className="clip">{spot.area}</span></p></div>;
}

export function Detail({ spot, ds, spots, marks, mark, onOpen, onGo, onEat }: { onEat: (what: 'food' | 'inn') => void;
  spot: Spot; ds: Dataset; spots: Spot[]; marks: Record<string, Mark>; mark?: Mark; onOpen: (id: string) => void; onGo: (trip: string, day: string) => void;
}) {
  const [load, setLoad] = useState<Load>({ s: 'loading' });
  const [retry, setRetry] = useState(0);
  const [station, setStation] = useState<{ name: string; km: number } | null>(null);
  const [date, setDate] = useState(today());
  const [asking, setAsking] = useState(false); const [more, setMore] = useState(false); const [plan, setPlan] = useState(false);
  const note = useDraft(mark?.note ?? '', (t) => actions.setNote(spot, t));

  useEffect(() => {
    const ac = new AbortController(); let on = true;
    setLoad({ s: 'loading' });
    const t = setTimeout(() => {
      fetchSpotInfo(spot, ac.signal, false, (i) => { if (on) setLoad((l) => (l.s === 'loading' ? { s: 'loading', info: i } : l)); }).then((info) => { if (on) setLoad({ s: 'ok', info }); }).catch(() => { if (on) setLoad({ s: 'error' }); });
    }, 40);
    return () => { on = false; clearTimeout(t); ac.abort(); };
  }, [spot, retry]);
  useEffect(() => {
    let on = true;
    // しばらく見ていたら「興味を持った」とみなす
    const t = setTimeout(() => actions.viewed(spot), 2500);
    loadStations().then((s) => { const n = nearestStation(s, spot); if (on && n) setStation({ name: n.station.name, km: n.km }); }).catch(() => undefined);
    return () => { on = false; clearTimeout(t); };
  }, [spot]);

  const nearby = useMemo(() => spots
    .filter((s) => s.id !== spot.id && Math.abs(s.lat - spot.lat) < 0.03 && Math.abs(s.lon - spot.lon) < 0.035 && !marks[s.id]?.hide)
    .map((s) => ({ s, v: distanceKm(spot, s) - s.pop * 0.35 - s.fame * 0.05 - (s.genre === spot.genre ? 0.25 : 0) }))
    .sort((a, b) => a.v - b.v).slice(0, 6).map((e) => e.s), [spot, spots, marks]);

  const known = useLoad(spot.id, () => spotHours(spot.id)); const times = known.state === 'ok' ? known.data : null;
  const info = load.s === 'error' ? null : load.info ?? null;
  const a = info?.article;
  const photos = [...(a?.photo ? [a.photo] : []), ...(info?.photos ?? [])].slice(0, 9);
  const been = mark?.been ?? [];
  const web = spot.web; const hasShow = useShowable(spot, spots);

  return (
    <article className="detail">
      <div className="acts">
        <button className="act go" onClick={() => showNav({ to: { lat: spot.lat, lon: spot.lon }, name: spot.name })}><IconRoute size={22} />経路</button>
        <button className="act" aria-pressed={!!mark?.want} onClick={() => actions.toggleWant(spot)}><IconFlag size={22} />行きたい</button>
        <button className="act" aria-pressed={been.length > 0} aria-expanded={asking} onClick={() => setAsking(!asking)}><IconCheck size={22} />行った</button>
        <button className="act" aria-expanded={plan} aria-label="旅程に入れる" onClick={() => setPlan(!plan)}><IconPlan size={22} />旅程</button>
      </div>
      {asking && (
        <div className="visits">
          <form onSubmit={(e) => { e.preventDefault(); press([spot], date); setAsking(false); }}>
            <label className="sr" htmlFor="visit-date">訪れた日</label>
            <input id="visit-date" type="date" value={date} max={today()} required onChange={(e) => setDate(e.target.value)} /><button className="solid">この日に行った</button>
          </form>
        </div>
      )}

      <Visits spot={spot} mark={mark} />
      <AddToTrip ask={plan} setAsk={setPlan} spotId={spot.id} make={() => spotStop(spot)} onGo={onGo} />

      <Shots key={spot.id} list={photos} name={spot.name} busy={load.s === 'loading'} />

      {spot.desc && <p className="lead">{spot.desc}。</p>}
      {a && a.extract && <p className="text">{shorten(a.extract)} <a href={a.url} target="_blank" rel="noreferrer">Wikipedia「{a.title}」</a></p>}
      {load.s === 'loading' && !a && <p className="text faint" role="status">説明と写真を探しています</p>}
      {load.s === 'error' && <p className="text faint" role="status">説明と写真を読み込めませんでした。<button className="link" onClick={() => setRetry(retry + 1)}>もう一度読み込む</button></p>}
      {load.s === 'ok' && !a && !spot.desc && <p className="text faint">この場所の解説記事は見つかりませんでした。下のWeb検索から調べられます。</p>}

      {times && <HoursTable {...times} place="施設" />}

      {(more || hasShow) && <ShowSection spot={spot} spots={spots} auto={showy(spot) || more} />}

      <ul className="links">
        {web && <li><a href={web} target="_blank" rel="noreferrer" onClick={() => actions.openedSite(spot)}><IconOut size={19} /><span>公式・関連サイト<small>{new URL(web).hostname.replace(/^www\./, '')}</small></span></a></li>}
        <li><GoogleLink v={{ view: 'street', to: spot, name: spot.name }}><IconStreet size={19} /><span>ストリートビュー<small>まわりの様子を見る</small></span></GoogleLink></li>
        <li><button onClick={() => onEat('food')}><ShopIcon k="food" size={19} /><span>近くの食事<small>店を近い順にさがす</small></span></button></li>
        <li><button onClick={() => onEat('inn')}><ShopIcon k="inn" size={19} /><span>近くの宿<small>旅館、ホテル、民宿など</small></span></button></li>
        {!more && !hasShow && <li><button onClick={() => setMore(true)}><IconFlag size={19} /><span>特別拝観・祭り<small>{web ? '公式サイトで調べる、登録する' : '日程を登録する'}</small></span></button></li>}
        {station && <li className="plain"><IconTrain size={19} /><span>{station.name}駅<small>最寄り駅 直線で{formatDistance(station.km)}</small></span></li>}
        <li><a href={googleMaps(spot)} target="_blank" rel="noreferrer"><IconOut size={19} /><span>営業時間・口コミ<small>Googleマップで確認</small></span></a></li>
        <li><a href={webSearch(spot)} target="_blank" rel="noreferrer"><IconOut size={19} /><span>Webで調べる<small>{spot.name}</small></span></a></li>
        <li><a href={imageSearch(spot)} target="_blank" rel="noreferrer"><IconOut size={19} /><span>画像をもっと見る<small>Google画像検索</small></span></a></li>
        <li><button aria-pressed={!!mark?.hide} onClick={() => actions.toggleHide(spot)}><IconHide size={19} /><span>{mark?.hide ? '興味なしにしています' : '興味なし'}<small>{mark?.hide ? '押すと元に戻します' : '地図とおすすめに出さない'}</small></span></button></li>
      </ul>

      <label className="note"><span>メモ</span>
        <textarea {...PLAIN} id="spot-note" rows={2} value={note.text} placeholder="御朱印の受付時間、見たいもの、同行者の希望など" onChange={(e) => note.type(e.target.value)} onBlur={note.flush} />
      </label>

      {nearby.length > 0 && <><h3>歩いて寄れる近くの場所</h3><ul className="rows">{nearby.map((s) => <SpotRow key={s.id} spot={s} genre={ds.genreOf.get(s.genre)?.label ?? ''} mark={marks[s.id]} from={spot} onOpen={onOpen} />)}</ul></>}
      {spot.conf < 2 && <p className="source">位置と分類は公開データによるもので、確かさは{spot.conf === 1 ? '中くらい' : '低め'}です。訪れる前に地図や公式サイトで確認してください。</p>}
    </article>
  );
}
