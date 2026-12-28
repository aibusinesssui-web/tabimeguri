import type { Travel } from './google';
import type { LatLon, Spot } from './types';

const enc = encodeURIComponent;
type Place = Pick<Spot, 'name' | 'area' | 'lat' | 'lon'>;
export const googleMaps = (s: Place) => `https://www.google.com/maps/search/?api=1&query=${enc(`${s.name} ${s.area}`)}`;
export const googleRoute = (s: LatLon, mode: Travel, from?: LatLon, fromText?: string) =>
  `https://www.google.com/maps/dir/?api=1${from ? `&origin=${from.lat},${from.lon}` : fromText ? `&origin=${enc(fromText)}` : ''}&destination=${s.lat},${s.lon}&travelmode=${mode}`;
export const googleStreet = (p: LatLon) => `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${p.lat},${p.lon}`;
export const webSearch = (s: Place) => `https://www.google.com/search?q=${enc(`${s.name} ${s.area}`)}`;
export const imageSearch = (s: Place) => `https://www.google.com/search?tbm=isch&q=${enc(`${s.name} ${s.area}`)}`;
