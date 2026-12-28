import { useMemo } from 'react';
import { hoursText, nowText, openAt, parseHours, payText } from '../lib/hours';

const ym = (d: string) => `${Number(d.slice(0, 4))}年${Number(d.slice(5, 7))}月`;
/** 営業時間と決済方法の表。分からないものは推測せず「情報なし」とする */
export function HoursTable({ hours, pay, asOf, open, card, blank, place }: { hours?: string; pay?: string; asOf?: string; /** ホットペッパーの営業時間。あればこちらを出す */ open?: string; card?: boolean; /** 分からないときも行を出す */ blank?: boolean; place: '店' | '施設' | '宿' }) {
  const h = useMemo(() => (hours && !open ? parseHours(hours) : null), [hours, open]); const now = h && openAt(h, new Date()); const paid = pay ? payText(pay) : card ? 'クレジットカード' : '';
  if (!h && !paid && !(blank && !open)) return null; const from = asOf && (h || pay);
  return <section className="hours">
    <dl className="facts">
      {!open && (h || blank) && <div><dt>{place === '施設' ? '開く時間' : '営業時間'}</dt><dd>{h ? <>{now && <b className={now.open ? 'open' : 'shut'}>{nowText(now, place === '施設')}</b>}{hoursText(h).map(([d, t], i) => <span key={i} className="when"><span>{d}</span><span>{t}</span></span>)}</> : <span className="faint">情報なし</span>}</dd></div>}
      {(paid || blank) && <div><dt>支払い</dt><dd>{paid || <span className="faint">情報なし</span>}</dd></div>}
    </dl>
    {from && <p className="source">{h ? (place === '施設' ? '開く時間' : '営業時間') : ''}{h && pay ? 'と' : ''}{pay ? '支払い方法' : ''}は、OpenStreetMapに{ym(asOf)}時点で登録されていた内容です。臨時の休みや変更は反映されないので、行く前に{place}の案内で確かめてください。</p>}
  </section>;
}
