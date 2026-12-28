import { useMemo, useState } from 'react';
import { searchHp, searchRakuten, type Stay } from '../lib/booking';
import { findKey, placesNear } from '../lib/find';
import { distanceKm, formatDistance } from '../lib/geo';
import { hpKey, rakutenKey } from '../lib/keys';
import { webSearch } from '../lib/links';
import { showNav } from '../lib/nav';
import { around, merge, placesIn, useLoad } from '../lib/places';
import type { Shop } from '../lib/shops';
import { actions, shopCopy, spotStop, today, type Mark } from '../lib/store';
import { press } from '../lib/stamp';
import { relink, yen } from '../lib/trip';
import type { LatLon } from '../lib/types';
import { AddToTrip } from './AddToTrip';
import { SHOP_COLOR } from './colors';
import { Visits } from './Visits';
import { Credit, type EatTarget } from './EatPanel';
import { GoogleLink } from './GooglePanel';
import { HoursTable } from './Hours';
import { IconCheck, IconFlag, IconOut, IconPlan, IconRoute, IconStreet, IconTel, IconTrain, ShopIcon } from './icons';

const tel = (t: string) => (/^(0[5789]0|0120)/.test(t) ? t.replace(/^(0120|\d{3})(\d{3,4})(\d{3,4})$/, '$1-$2-$3') : /^0[36]/.test(t) ? t.replace(/^(\d\d)(\d{4})(\d{4})$/, '$1-$2-$3') : t);

export function ShopHead({ shop, me }: { shop: Shop; me: LatLon | null }) {
  return <div className="head"><h1>{shop.name}</h1><p><span className="kind" style={{ '--c': SHOP_COLOR[shop.kind] } as React.CSSProperties}>{shop.label === '駅' ? <IconTrain size={15} /> : <ShopIcon k={shop.kind} size={15} />}{shop.label}{shop.chain && '(チェーン店)'}</span>{shop.area && <span>{shop.area}</span>}{me && <span>{formatDistance(distanceKm(me, shop))}</span>}</p></div>;
}

export function ShopCard({ shop: given, mark, stay, target, onGo }: { shop: Shop; mark?: Mark; stay?: Stay; target?: EatTarget; onGo: (trip: string, day: string) => void }) {
  const hk = hpKey.use(); const rk = rakutenKey.use(); const inn = given.kind === 'inn'; const eat = given.kind === 'food' || given.kind === 'cafe' || given.kind === 'bar'; const [bad, setBad] = useState(false); const [plan, setPlan] = useState(false);
  // 地図や旅程から開いた店にも、電話や営業時間を重ねる
  const other = !inn && !eat; const station = given.label === '駅' || given.label === 'のりば' || given.label === '地名'; const it = inn ? '宿' : eat || given.kind === 'buy' ? '店' : '施設';
  const base = useLoad(!given.tel && !given.web && !given.asOf && !station ? given.id : null, async (): Promise<Shop[]> => (other ? (await placesNear(given, 0.15, 3)).filter((x) => findKey(x.name) === findKey(given.name)) : (await placesIn(around(given, 0.15), inn ? 'inn' : 'food')) ?? []));
  const more = useLoad(inn ? (rk && !given.rk ? `r${given.id}` : null) : eat && hk && !given.hp ? `h${given.id}` : null, () => (inn ? searchRakuten(rk!, given, 0.3, stay) : searchHp(hk!, given, 0.3)));
  const shop = useMemo(() => {
    const [a] = merge([given], base.data ?? []); const [b] = merge([a!], more.data ?? []); return { ...b!, id: given.id, name: given.name, kind: given.kind, web: b!.web } as Shop;
  }, [given, base.data, more.data]);
  const { hp } = shop; const r = shop.rk; const copy = shopCopy(given); const been = mark?.been ?? []; const photo = hp?.photo ?? r?.photo; const url = hp?.url ?? r?.url;
  const make = () => ({ ...spotStop(copy), ...(r?.price ? { cost: r.price } : {}), ...(hp?.budget && !r ? { note: `予算の目安(夜) ${hp.budget}` } : {}) });
  const put = () => { if (!target) return; actions.editDay(target.trip, target.day, (d) => { const i = d.stops.findIndex((s) => s.id === target.after); const n = [...d.stops]; n.splice(i < 0 ? n.length : i + 1, 0, make()); return { ...d, stops: relink(d.stops, n) }; }); onGo(target.trip, target.day); };
  const facts: [string, string][] = [...(hp ? [['営業時間', hp.open], ['休み', hp.close], ['夜の予算', hp.budget], ['設備など', hp.facts.join('、')], ['行き方', hp.access]] as [string, string][] : []),
    ...(r ? [['料金', r.price ? `${yen(r.price)}〜(選んだ日の最安)` : r.min ? `${yen(r.min)}〜(掲載中の最安)` : ''], ['評価', r.star ? `${r.star.toFixed(2)}(${(r.reviews ?? 0).toLocaleString('ja-JP')}件)` : ''], ['行き方', r.access]] as [string, string][] : [])].filter((f) => f[1]) as [string, string][];
  const near = `https://www.google.com/maps/search/${encodeURIComponent(shop.name)}/@${shop.lat},${shop.lon},18z`;
  return (
    <article className="detail">
      {target && <button className="act wide-act fill" onClick={put}><IconPlan size={20} />「{target.label}」の次に入れる</button>}
      <div className="acts">
        <button className="act go" onClick={() => showNav({ to: { lat: shop.lat, lon: shop.lon }, name: shop.name })}><IconRoute size={22} />経路</button>
        <button className="act" aria-pressed={!!mark?.want} onClick={() => actions.toggleWant(copy)}><IconFlag size={22} />行きたい</button>
        <button className="act" aria-pressed={been.includes(today())} onClick={() => (been.includes(today()) ? actions.removeVisit(copy, today()) : press([copy], today()))}><IconCheck size={22} />今日行った</button>
        {!target && <button className="act" aria-expanded={plan} aria-label="旅程に入れる" onClick={() => setPlan(!plan)}><IconPlan size={22} />旅程</button>}
      </div>
      <Visits spot={copy} mark={mark} />
      {!target && <AddToTrip ask={plan} setAsk={setPlan} onGo={onGo} make={make} />}
      {photo && !bad && <img className="shop-photo" src={photo} alt={`${shop.name}の写真`} onError={() => setBad(true)} />}
      {(hp?.catch || r?.about) && <p className="lead">{hp?.catch || r?.about}</p>}
      {more.state === 'loading' && (inn ? rk && !given.rk : eat && hk && !given.hp) && <p className="text faint" role="status">{inn ? '料金と評価' : '営業時間と予算'}を調べています</p>}
      {(eat || shop.hours || shop.pay) && <HoursTable hours={shop.hours} pay={shop.pay} asOf={shop.asOf} open={hp?.open} card={hp?.facts.includes('カード可')} blank={eat && base.state !== 'loading' && !(hk && more.state === 'loading' && !given.hp)} place={it === '宿' ? '宿' : '店'} />}
      {facts.length > 0 && <dl className="facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      <ul className="links">
        {url && <li><a href={url} target="_blank" rel="noreferrer"><IconOut size={19} /><span>{r ? '料金と予約' : '予約・メニュー'}<small>{r ? '楽天トラベル' : 'ホットペッパーグルメ'}</small></span></a></li>}
        {shop.tel && <li><a href={`tel:${shop.tel}`}><IconTel size={19} /><span>電話をかける<small>{tel(shop.tel)}</small></span></a></li>}
        {shop.web && <li><a href={shop.web} target="_blank" rel="noreferrer"><IconOut size={19} /><span>{other ? '公式サイト' : `${it}のサイト`}<small>{new URL(shop.web).hostname.replace(/^www\./, '')}</small></span></a></li>}
        <li><a href={near} target="_blank" rel="noreferrer"><IconOut size={19} /><span>{station ? '地図で見る' : other ? '開いている時間・口コミ' : '営業時間・口コミ'}<small>Googleマップで確認</small></span></a></li>
        <li><GoogleLink v={{ view: 'street', to: shop, name: shop.name }}><IconStreet size={19} /><span>ストリートビュー<small>まわりの様子を見る</small></span></GoogleLink></li>
        <li><a href={webSearch({ ...shop, area: station ? '' : shop.area ?? '' })} target="_blank" rel="noreferrer"><IconOut size={19} /><span>Webで調べる<small>{shop.name}</small></span></a></li>
      </ul>
      {!station && <p className="source">{other ? '場所' : '店と宿'}の情報は Overture Maps と OpenStreetMap によるものです。閉店や移転が反映されていないことがあるので、行く前に{other ? '開いているか' : '営業を'}確認してください。</p>}
      {hp && <Credit what="food" />}{r && <Credit what="inn" />}
    </article>
  );
}
