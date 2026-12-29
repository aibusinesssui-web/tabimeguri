import { useEffect, useState } from 'react';
import { hillGate, span, type Hub } from '../lib/bus';
import { distanceKm } from '../lib/geo';
import { useMissing } from '../lib/missing';
import { clockOf, daysText, editLine, newLine } from '../lib/lines';
import type { RailAsk, RailState } from '../lib/rail';
import type { LatLon } from '../lib/types';
import { useStore } from '../lib/store';
import { GoogleLink } from './GooglePanel';
import { IconBus, IconCable } from './icons';
import { LineEdit } from './LineForm';

/** まだ載っていないバスで行けそうなとき、便の一覧の上で知らせ、同じ区間のGoogleの経路をすぐ開けるようにする */
export function MissingBus({ from, to, fromName, toName, answer }: { from: LatLon; to: LatLon; fromName: string; toName: string; answer: RailState['answer'] }) {
  const m = useMissing(from, to, answer); const { lines = [] } = useStore(); if (!m) return null;
  // もう登録してある路線なら、登録をすすめず、走らない日や時間だと伝える
  const has = m.on && m.off ? lines.find((l) => { const i = l.stops.findIndex((s) => s.name === m.on); return i >= 0 && l.stops.slice(i + 1).some((s) => s.name === m.off); }) : undefined;
  if (has) return <div className="nobus" role="status"><IconBus size={20} /><div><b>登録した「{has.name}」は、この時間には便がありません</b><p>{has.runs.map((r) => `${daysText(r.days)} ${clockOf(r.deps[0]!)}〜${clockOf(r.deps.at(-1)!)}`).join('、')}に{has.stops[0]!.name}を出ます</p><LineEdit id={has.id} /></div></div>;
  return <div className="nobus" role="status"><IconBus size={20} /><div>
    <b>まだ載っていないバスがありそうです</b>
    <p>{m.on && m.off ? <>{m.op} {m.line}<br />{m.on} → {m.off}</> : `${m.op}の停留所「${m.off ?? m.on}」が、${m.off ? '目的地' : '出発地'}から約${m.far}mにあります`}</p>
    <GoogleLink className="nobus-go" v={{ view: 'route', to, name: toName, from, fromName, mode: 'transit' }}>バスの時刻をGoogleで見る</GoogleLink>
    <button className="nobus-go" onClick={() => { const one = !(m.on && m.off); const known = m.at.map((s) => ({ ...s, min: 0 })); editLine(newLine({ name: m.line, op: m.op.replace(/のバス$/, ''), stops: one && m.off ? [] : known }), one && m.off ? from : m.at[0]!, one && m.off ? m.at[0] : undefined); }}>この路線の時刻を登録する</button>
  </div></div>;
}

/** ふもとまでの便が見つからなくても、ケーブルカーやロープウェイの時刻は分かっているとき、そこだけを開けるようにする */
export function HillGate({ ask, answer, onPick }: { ask: RailAsk; answer: RailState['answer']; onPick: (side: 'from' | 'to', h: Hub) => void }) {
  const [g, set] = useState<{ side: 'from' | 'to'; h: Hub } | null>(null); const key = [ask.from.lat, ask.from.lon, ask.to.lat, ask.to.lon, ask.at, ask.by].join();
  useEffect(() => {
    let on = true; set(null); const trips = typeof answer === 'object' ? answer.trips : []; if (!answer || answer === 'net' || answer === 'busy' || trips.some((t) => t.walk < 25 || t.legs.some((l) => l.icon === 'cable' || l.icon === 'rope'))) return;
    const [t0, t1] = span(ask); void (async () => { for (const side of ['to', 'from'] as const) { const h = await hillGate(ask[side], side, t0, t1, ask.kmh, ask.blur?.[side]); if (h && distanceKm(h, side === 'to' ? ask.from : ask.to) > 1) { if (on) set({ side, h }); return; } } })(); return () => { on = false; };
  }, [key, answer]);
  if (!g) return null; const up = g.side === 'to';
  return <div className="nobus" role="status"><IconCable size={20} /><div><b>{g.h.by}の時刻は分かります</b><p>{up ? `${g.h.name}までの行き方は、下の「同じ区間をGoogleで見る」で確かめてください` : `${g.h.name}で降りたあとの行き方は、下の「同じ区間をGoogleで見る」で確かめてください`}</p>
    <button className="nobus-go" onClick={() => onPick(g.side, g.h)}>{up ? `${g.h.name}からの時刻を見る` : `${g.h.name}までの時刻を見る`}</button></div></div>;
}
