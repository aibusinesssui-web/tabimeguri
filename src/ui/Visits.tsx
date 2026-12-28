import { useState } from 'react';
import { isOn } from '../lib/shows';
import { actions, useStore, type Mark, type SpotCopy } from '../lib/store';
import { dateLabel } from '../lib/trip';
import { Stamp } from './Stamp';
import { useDraft } from './useDraft';
import { PLAIN } from './plain';

function One({ spot, date, text }: { spot: SpotCopy; date: string; text: string }) {
  const [sure, setSure] = useState(false); const st = useStore(); const seen = st.shows.filter((s) => s.spot.id === spot.id && isOn(s, date));
  const memo = useDraft(text, (t) => actions.setLog(spot, date, t), ' '); const v = memo.text;
  const drop = () => { if (v && !sure) { setSure(true); return; } memo.drop(); actions.removeVisit(spot, date); };
  return <li className="visit"><Stamp spot={spot} date={date} /><b>{date.slice(0, 4)}年{dateLabel(date)}</b><button className="icon" aria-label={`${date} の記録を消す`} onClick={drop}>×</button>
    {seen.map((s) => <small key={s.id}>{s.title}</small>)}
    <input {...PLAIN} id={`log-${spot.id}-${date}`} value={v} maxLength={200} aria-label={`${date} のひとこと`} placeholder="ひとこと残す" onChange={(e) => memo.type(e.target.value)} onBlur={memo.flush} />
    {sure && <div className="sure"><span>ひとことも消えます</span><button className="link" onClick={drop}>消す</button><button className="link" onClick={() => setSure(false)}>残す</button></div>}</li>;
}
export const Visits = ({ spot, mark }: { spot: SpotCopy; mark?: Mark }) => (mark?.been?.length ? <ul className="visits2">{[...mark.been].reverse().map((d) => <One key={d} spot={spot} date={d} text={mark.log?.[d] ?? ''} />)}</ul> : null);
