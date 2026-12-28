import { memo } from 'react';
import { distanceKm, formatDistance } from '../lib/geo';
import type { Mark, SpotCopy } from '../lib/store';
import type { LatLon } from '../lib/types';
import { ANY_COLOR } from './colors';
import { AnyIcon, IconCheck, IconFlag } from './icons';

export const SpotRow = memo(function SpotRow({ spot, genre, mark, from, onOpen, extra, via }: {
  spot: SpotCopy; genre: string; mark?: Mark; from: LatLon | null; onOpen: (id: string) => void; extra?: string; /** 別の呼び名で見つかったとき、その呼び名 */ via?: string;
}) {
  return (
    <li>
      <button className="row" onClick={() => onOpen(spot.id)}>
        <span className={`ic${spot.pop ? ' big' : ''}`} style={{ background: ANY_COLOR(spot.group) }}><AnyIcon g={spot.group} size={spot.pop ? 24 : 18} /></span>
        <span className="row-main">
          <b>{spot.name}{via && <span className="via">{via}</span>}</b>
          <small>{genre}{genre && spot.area && <i />}{spot.area}</small>
          {extra && <small className="extra">{extra}</small>}
        </span>
        <span className="row-side">
          {mark?.want ? <em className="want"><IconFlag size={16} /><span className="sr">行きたい</span></em> : mark?.been ? <em><IconCheck size={16} /><span className="sr">行った</span></em> : null}
          {from && <span>{formatDistance(distanceKm(from, spot))}</span>}
        </span>
      </button>
    </li>
  );
});
