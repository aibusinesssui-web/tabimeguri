import { parseTrips, type Stop, type Trip } from './trip';

/** 旅程をリンクの中に入れて送る。サーバーには何も置かない(#より後ろは送信されない) */
const MARK = 'trip='; const MAX = 400_000;
const pipe = async (b: Uint8Array<ArrayBuffer>, s: CompressionStream | DecompressionStream, max = Infinity) => {
  const r = new Blob([b]).stream().pipeThrough(s).getReader(); const out: Uint8Array[] = []; let n = 0;
  for (;;) { const { done, value } = await r.read(); if (done) break; n += value.byteLength; if (n > max) { await r.cancel(); throw new Error('size'); } out.push(value); }
  const all = new Uint8Array(n); let i = 0; for (const x of out) { all.set(x, i); i += x.length; } return all;
};
const to64 = (b: Uint8Array) => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const from64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const r5 = (n: number) => Math.round(n * 1e5) / 1e5;

/** notes を外すと、予約番号などを書いたメモを含めない */
export async function tripLink(trip: Trip, notes: boolean, /** 位置を外す場所。自宅など */ secret: (s: Stop) => boolean = () => false, base = `${location.origin}${location.pathname}`): Promise<string> {
  const slim = { ...trip, days: trip.days.map((d) => ({ start: d.start, stops: d.stops.map(({ id: _, note, spot, lat, lon, ...s }) => ({ ...s, /* 線には自宅の場所が残るので入れない */ leg: { ...s.leg, way: undefined }, ...(secret({ ...s, lat, lon } as Stop) ? {} : lat !== undefined && lon !== undefined ? { lat: r5(lat), lon: r5(lon) } : {}), ...(notes && note ? { note } : {}), ...(spot ? { spot: { ...spot, ...(spot.name === s.name ? { name: undefined } : {}), lat: spot.lat === lat ? undefined : spot.lat, lon: spot.lon === lon ? undefined : spot.lon } } : {}) })) })) };
  return `${base}#${MARK}${to64(await pipe(new TextEncoder().encode(JSON.stringify(slim)), new CompressionStream('deflate-raw')))}`;
}
/** 届いたリンク(またはリンクを含む文)から旅程を取り出す。読めなければ null */
export async function readLink(text: string): Promise<Trip | null> {
  const m = text.match(/#trip=([\w-]+)/); if (!m || m[1]!.length > MAX) return null;
  try {
    const j = JSON.parse(new TextDecoder().decode(await pipe(from64(m[1]!), new DecompressionStream('deflate-raw'), 2_000_000))) as { days?: { stops?: Record<string, unknown>[] }[] };
    for (const d of j.days ?? []) for (const s of d.stops ?? []) if (s.spot && typeof s.spot === 'object') s.spot = { name: s.name, lat: s.lat, lon: s.lon, ...s.spot };
    return parseTrips([j])[0] ?? null;
  } catch { return null; }
}
