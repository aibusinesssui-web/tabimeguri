import { useMissing } from '../lib/missing';
import type { RailState } from '../lib/rail';
import type { LatLon } from '../lib/types';
import { GoogleLink } from './GooglePanel';
import { IconBus } from './icons';

/** まだ載っていないバスで行けそうなとき、便の一覧の上で知らせ、同じ区間のGoogleの経路をすぐ開けるようにする */
export function MissingBus({ from, to, fromName, toName, answer }: { from: LatLon; to: LatLon; fromName: string; toName: string; answer: RailState['answer'] }) {
  const m = useMissing(from, to, answer); if (!m) return null;
  return <div className="nobus" role="status"><IconBus size={20} /><div>
    <b>まだ載っていないバスがありそうです</b>
    <p>{m.on && m.off ? <>{m.op} {m.line}<br />{m.on} → {m.off}</> : `${m.op}の停留所「${m.off ?? m.on}」が、${m.off ? '目的地' : '出発地'}から約${m.far}mにあります`}</p>
    <GoogleLink className="nobus-go" v={{ view: 'route', to, name: toName, from, fromName, mode: 'transit' }}>バスの時刻をGoogleで見る</GoogleLink>
  </div></div>;
}
