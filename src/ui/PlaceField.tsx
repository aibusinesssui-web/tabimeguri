import { useState } from 'react';
import type { Dataset } from '../lib/data';
import { ownName, sortOwn } from '../lib/own';
import { placedAt } from '../lib/address';
import { useAddress } from '../lib/places';
import { useStore } from '../lib/store';
import type { LatLon, Station } from '../lib/types';
import { IconLocate, IconMap, OwnIcon } from './icons';
import { PLAIN } from './plain';
import { useFound } from './useFound';

/** 出発地を選ぶ欄。現在地、地図の中心、駅や場所の名前から */
export function PlaceField({ ds, stations, me, center, locating, onLocate, onPick }: { ds: Dataset; stations: Station[]; me: LatLon | null; center: LatLon | null; locating: boolean; onLocate: (then: (p: LatLon) => void) => void; onPick: (p: LatLon, name: string) => void }) {
  const own = sortOwn(useStore().own ?? []); const [text, setText] = useState(''); const here = (p: LatLon) => onPick({ lat: p.lat, lon: p.lon }, '現在地');
  const found = useFound(text, me ?? center, ds, stations); const homes = useAddress(text);
  const hits = [...homes.map((h) => ({ name: h.name, sub: placedAt(h), p: { lat: h.lat, lon: h.lon } })), ...found.hits.slice(0, 12).map((h) => ({ name: h.name, sub: h.spot?.area || [h.place?.label, h.place?.area].filter(Boolean).join('、'), p: { lat: h.lat, lon: h.lon } }))];
  return <>
    <div className="btns small"><button type="button" className="ghost" onClick={() => (me ? here(me) : onLocate(here))}><IconLocate size={17} />{locating ? '調べています' : '現在地'}</button>
      {center && <button type="button" className="ghost" onClick={() => onPick(center, '地図の中心')}><IconMap size={17} />地図の中心</button>}
      {own.slice(0, 6).map((o) => <button type="button" key={o.id} className="ghost" onClick={() => onPick({ lat: o.lat, lon: o.lon }, ownName(o))}><OwnIcon k={o.kind} size={17} />{ownName(o)}</button>)}</div>
    <input {...PLAIN} id="s-start-at" type="search" value={text} aria-label="駅や場所を探す" placeholder="駅や場所を探す" onChange={(e) => setText(e.target.value)} />
    {hits.map((h, i) => <button type="button" key={i} className="pick" onClick={() => { onPick(h.p, h.name); setText(''); }}><span className="row-main"><b>{h.name}</b><small>{h.sub}</small></span></button>)}
  </>;
}
