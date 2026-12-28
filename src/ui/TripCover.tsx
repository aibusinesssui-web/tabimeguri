import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Dataset } from '../lib/data';
import { today } from '../lib/store';
import type { Trip } from '../lib/trip';
import { fetchSpotInfo, type Photo } from '../lib/wiki';

/** 出発までの日数。旅の途中と終わったあとは言い方を変える */
export function when(t: Pick<Trip, 'date' | 'days'>, now = today()): string {
  const n = Math.round((Date.parse(t.date) - Date.parse(now)) / 864e5); return n > 1 ? `あと${n}日` : n === 1 ? '明日から' : n === 0 && t.days.length === 1 ? '今日' : n > -t.days.length ? `${1 - n}日目` : '';
}
/** 旅程の表紙。立ち寄る中でいちばん有名な場所の写真を使い、写真がなければ題名だけにする */
export function TripCover({ trip, ds, children }: { trip: Trip; ds: Dataset; children: ReactNode }) {
  const spot = useMemo(() => { const ids = new Set(trip.days.flatMap((d) => d.stops.flatMap((s) => (s.spot ? [s.spot.id] : [])))); return ids.size ? ds.spots.filter((s) => ids.has(s.id)).sort((a, b) => b.pop - a.pop || b.fame - a.fame)[0] : undefined; }, [trip, ds]);
  const [photo, setPhoto] = useState<Photo | null>(null); const [bad, setBad] = useState(false);
  useEffect(() => {
    setPhoto(null); setBad(false); if (!spot) return; const ac = new AbortController();
    fetchSpotInfo(spot, ac.signal).then((i) => { if (!ac.signal.aborted) setPhoto(i.article?.photo ?? i.photos.find((p) => !p.nearby) ?? null); }).catch(() => undefined); return () => ac.abort();
  }, [spot]);
  const left = when(trip);
  if (!photo || bad) return <span className="cover none">{left && <em>{left}</em>}<span className="over">{children}</span></span>;
  return <span className="cover" style={photo.small ? { backgroundImage: `url("${photo.small}")` } : undefined}><img src={photo.src} alt="" loading="lazy" onError={() => setBad(true)} />{left && <em>{left}</em>}<span className="over">{children}</span><cite>{photo.credit} / {photo.license}</cite></span>;
}
