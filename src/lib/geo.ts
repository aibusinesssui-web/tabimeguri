import type { LatLon } from './types';

const R = 6371;
const rad = (d: number) => (d * Math.PI) / 180;

/** 2点間の直線距離(km)。国内の距離なら平面近似で十分な精度になる */
export function distanceKm(a: LatLon, b: LatLon): number {
  const x = rad(b.lon - a.lon) * Math.cos(rad((a.lat + b.lat) / 2));
  return R * Math.hypot(x, rad(b.lat - a.lat));
}

export function formatDistance(km: number): string {
  if (km < 1) return `${Math.max(10, Math.round(km * 100) * 10)}m`;
  return km < 10 ? `${km.toFixed(1)}km` : `${Math.round(km).toLocaleString('ja-JP')}km`;
}

export interface Bounds { south: number; west: number; north: number; east: number }

export function boundsAround(c: LatLon, km: number): Bounds {
  const dLat = km / 111.19;
  const dLon = dLat / Math.cos(rad(c.lat));
  return { south: c.lat - dLat, north: c.lat + dLat, west: c.lon - dLon, east: c.lon + dLon };
}

export const inBounds = (p: LatLon, b: Bounds) =>
  p.lat >= b.south && p.lat <= b.north && p.lon >= b.west && p.lon <= b.east;

export function circlePolygon(c: LatLon, km: number, steps = 96): GeoJSON.Feature<GeoJSON.Polygon> {
  const b = boundsAround(c, km);
  const ring = Array.from({ length: steps + 1 }, (_, i) => {
    const t = (i / steps) * 2 * Math.PI;
    return [c.lon + (b.east - c.lon) * Math.cos(t), c.lat + (b.north - c.lat) * Math.sin(t)];
  });
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } };
}

/** 地図タイル上の位置(小数つき) */
export function tileXY(p: LatLon, z: number): { x: number; y: number } {
  const n = 2 ** z;
  return {
    x: ((p.lon + 180) / 360) * n,
    y: ((1 - Math.asinh(Math.tan(rad(p.lat))) / Math.PI) / 2) * n,
  };
}
