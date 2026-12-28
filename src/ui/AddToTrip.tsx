import { useEffect, useState } from 'react';
import { actions, today, useStore } from '../lib/store';
import { addDays, dateLabel, type Stop, type Trip } from '../lib/trip';
import { PLAIN } from './plain';

export function NewTrip({ onMake, onCancel }: { onMake: (id: string) => void; onCancel?: () => void }) {
  const [title, setTitle] = useState(''); const [date, setDate] = useState(today()); const [days, setDays] = useState(1);
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); onMake(actions.addTrip(title.trim() || `${dateLabel(date)}の旅`, date, days)); }}>
      <label><span>旅のタイトル</span><input {...PLAIN} id="trip-new" value={title} maxLength={60} placeholder="例: 京都と奈良の古寺" onChange={(e) => setTitle(e.target.value)} /></label>
      <div className="pair"><label><span>出発する日</span><input id="trip-date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label><span>日数</span><select id="trip-days" value={days} onChange={(e) => setDays(Number(e.target.value))}>{Array.from({ length: 14 }, (_, i) => <option key={i} value={i + 1}>{i ? `${i}泊${i + 1}日` : '日帰り'}</option>)}</select></label></div>
      <div className="btns"><button className="solid">旅程を作る</button>{onCancel && <button type="button" className="ghost" onClick={onCancel}>やめる</button>}</div>
    </form>
  );
}

/** 場所の詳細から、どの旅程の何日目に入れるかを選ぶ */
export function AddToTrip({ make, spotId, onGo, ask, setAsk }: { make: () => Stop; spotId?: string; onGo: (trip: string, day: string) => void; ask: boolean; setAsk: (v: boolean) => void }) {
  const { trips } = useStore();
  const [fresh, setFresh] = useState(false); const [done, setDone] = useState<{ trip: string; day: string; text: string } | null>(null);
  useEffect(() => { if (ask) { setDone(null); setFresh(!trips.length); } }, [ask]);
  const put = (t: Trip, i: number) => {
    const day = t.days[i]!.id; actions.editDay(t.id, day, (d) => ({ ...d, stops: [...d.stops, make()] }));
    setDone({ trip: t.id, day, text: `「${t.title}」の${i + 1}日目に入れました。` }); setAsk(false); setFresh(false);
  };
  const inside = spotId ? trips.flatMap((t) => t.days.flatMap((d, i) => (d.stops.some((s) => s.spot?.id === spotId) ? [{ trip: t.id, day: d.id, text: `「${t.title}」の${i + 1}日目に入っています。` }] : []))) : [];
  const said = done ?? inside[0]; if (!ask && !said) return null;
  const sorted = [...trips].sort((a, b) => (a.date < b.date ? 1 : -1));
  return (
    <div className="addtrip">
      {said && !ask && <p className="hint" role="status">{said.text}<button className="link" onClick={() => onGo(said.trip, said.day)}>旅程を見る</button></p>}
      {ask && !fresh && <div className="pickday">
        {sorted.map((t) => <div key={t.id}><b>{t.title}</b><div className="chips">{t.days.map((d, i) => <button key={d.id} className="chip" onClick={() => put(t, i)}>{i + 1}日目 {dateLabel(addDays(t.date, i))}</button>)}</div></div>)}
        <button className="ghost" onClick={() => setFresh(true)}>新しい旅程を作って入れる</button>
      </div>}
      {ask && fresh && <NewTrip onMake={(id) => { const t = actions.trip(id); if (t) put(t, 0); }} onCancel={() => { setFresh(false); setAsk(trips.length > 0); }} />}
    </div>
  );
}
