import maplibregl, { type FilterSpecification, type GeoJSONSource, type LayerSpecification, type Map as MlMap } from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';
import { circlePolygon, type Bounds } from '../lib/geo';
import { JP, keepGlyphs } from '../lib/glyphs';
import { markDrawn, markShown } from '../lib/shown';
import { OWN } from '../lib/own';
import type { Mark, Own } from '../lib/store';
import { SHOPS, toShop, type Shop, type ShopKind } from '../lib/shops';
import { GROUPS, type LatLon, type Spot } from '../lib/types';
import { GROUP_COLOR, BRAND, OWN_COLOR, SHOP_COLOR } from './colors';
import { GROUP_PATH, OWN_PATH, SHOP_PATH } from './icons';
import { buildStyle, type Base } from './mapStyle';

export interface View { bounds: Bounds; center: LatLon; zoom: number }
export interface Fly { jump?: boolean; /** 案内中の追従。進む向きを上にし、現在地を下寄りに置く */ course?: number; lat: number; lon: number; zoom?: number; radiusKm?: number; fit?: LatLon[]; key: number }
export interface Me extends LatLon { accuracy: number }
const GUESS = ['in', ['get', 'k'], ['literal', ['guess']]]; const FOOT = ['==', ['get', 'k'], 'step']; const SOLID = ['!', ['in', ['get', 'k'], ['literal', ['guess', 'step']]]]; const RAIL = ['==', ['get', 'k'], 'rail'];
export interface RouteStop extends LatLon { id: string; n: number | string; name: string }
export interface RoutePart { line: [number, number][]; kind: 'walk' | 'car' | 'guess' | 'step' | 'rail'; /** 電車の路線の色 */ color?: string }
/** 乗っている電車が通る駅。big は乗り降りする駅 */
export interface Via extends LatLon { name: string; big?: boolean }
export interface Chosen extends LatLon { id: string; name: string; group: string }
interface Props {
  base: Base; dark: boolean; spots: Spot[]; marks: Record<string, Mark>; selected: Chosen | null; route: RouteStop[]; parts: RoutePart[]; shops: boolean; quiet: boolean;
  circle: { center: LatLon; km: number } | null; me: Me | null; course: number | null; fly: Fly | null; pad: { bottom: number; left: number; top: number };
  own: Own[]; onOwn: (id: string) => void; /** 地図を長く押した所 */ onHold: (p: LatLon) => void;
  eats: Shop[] | null; onEat: (id: string) => void;
  onPick: (id: string | null) => void; onShop: (s: Shop) => void; onStop: (id: string) => void; vias: Via[]; /** 駅の印を押した */ onStation: (name: string, p: LatLon) => void; onView: (v: View) => void; onMove: () => void; /** 選んだピンを指で動かした先。渡さなければ動かせない */ onDrag?: (p: LatLon) => void; /** 位置を直している間。地図を押した所へもピンを動かす */ placing?: boolean; zoomer: React.RefObject<((d: number) => void) | null>;
}

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
type P = { i: string; g: string; n: string; k: number; f: number };
const feature = (s: Pick<Spot, 'id' | 'name' | 'lon' | 'lat' | 'pop'> & { group: string; fame?: number; local?: boolean }): GeoJSON.Feature<GeoJSON.Point, P> => ({
  type: 'Feature', geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
  properties: { i: s.id, g: s.group, n: s.name, k: s.local ? 60 : -(s.pop * 10 + (s.fame ?? 0)), f: s.fame ?? 0, ...(s.local ? { l: 1 } : {}) },
});
const collection = (s: Parameters<typeof feature>[0][]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features: s.map(feature) });

/** 地図の部品は、名前の漢字を全部作り終えるまで印も出さない。開いてすぐは印だけの層(quick)を出し、名前つきのピンが出たら引っ込める */
const NAMED = ['cur', 'open', 'open-local', 'open-dot']; const QUICK = ['quick-cur', 'quick'];

/** ピンの画像。記号は GROUP_PATH と共通。fill は面、ink は記号とふちの色 */
function badge(color: string, path: string, size: number, shape: 'dot' | 'pin', o: { fill?: string; ink?: string; ring?: string } = {}): ImageData {
  const r = 3; const pad = 3; const w = size + pad * 2; const h = shape === 'pin' ? size * 1.26 + pad * 2 : w;
  const cv = document.createElement('canvas'); cv.width = w * r; cv.height = Math.ceil(h) * r;
  const x = cv.getContext('2d')!; x.scale(r, r);
  const c = w / 2; const R = size / 2;
  x.shadowColor = 'rgba(10,16,20,.3)'; x.shadowBlur = 2.6 * r; x.shadowOffsetY = 0.8 * r;
  x.beginPath();
  if (shape === 'pin') {
    const a = 0.62; const tip = h - pad;
    x.arc(c, c, R, Math.PI / 2 + a, Math.PI / 2 - a); x.lineTo(c, tip); x.closePath();
  } else x.arc(c, c, R, 0, Math.PI * 2);
  x.fillStyle = o.ring ?? '#fff'; x.fill(); x.shadowColor = 'transparent';
  x.beginPath(); x.arc(c, c, R - (size > 24 ? 2 : 1.4), 0, Math.PI * 2); x.fillStyle = o.fill ?? color; x.fill();
  const g = size * 0.62; x.translate(c - g / 2, c - g / 2); x.scale(g / 24, g / 24); x.fillStyle = o.ink ?? '#fff'; x.fill(new Path2D(path), 'evenodd');
  return x.getImageData(0, 0, cv.width, cv.height);
}
const TRAIN = 'M6.600 4h4.800a1.600 1.600 0 0 1 1.600 1.600v4.800a1.600 1.600 0 0 1-1.300 1.570l1.100 1.530h-1.500L10.300 12H7.700l-1 1.500H5.200l1.100-1.530A1.600 1.600 0 0 1 5 10.400V5.600A1.600 1.600 0 0 1 6.600 4zM6.300 5.500v2.600h5.400V5.500zM7.100 9.400a.8.8 0 1 0 0 1.600.8.8 0 0 0 0-1.600zm3.800 0a.8.8 0 1 0 0 1.600.8.8 0 0 0 0-1.600z';
/** 駅の印。角の丸い四角にして、場所の丸い印と見分ける */
function station(dark: boolean): ImageData {
  const cv = document.createElement('canvas'); cv.width = cv.height = 54; const x = cv.getContext('2d')!; x.scale(3, 3);
  x.beginPath(); x.roundRect(1, 1, 16, 16, 4.5); x.fillStyle = dark ? '#1a1d1f' : '#fff'; x.fill(); x.beginPath(); x.roundRect(2, 2, 14, 14, 3.6); x.fillStyle = '#2f68b0'; x.fill();
  x.fillStyle = '#fff'; x.fill(new Path2D(TRAIN), 'evenodd');
  return x.getImageData(0, 0, 54, 54);
}
const PINS: Record<string, [string, string]> = Object.fromEntries([...GROUPS.map((g) => [g.id, [GROUP_COLOR[g.id], GROUP_PATH[g.id]]]), ...SHOPS.map((k) => [k.id, [SHOP_COLOR[k.id], SHOP_PATH[k.id]]]), ...OWN.map((o) => [`own-${o.id}`, [OWN_COLOR[o.id], OWN_PATH[o.id]]])] as [string, [string, string]][]);
/** 選んだ場所の大きなピン。上から落ちてくるように、地図の絵とは別に重ねる */
function pinElement(group: string): HTMLDivElement {
  const el = document.createElement('div'); el.className = 'drop'; const rail = group === 'station'; const [color, path] = rail ? ['#2f68b0', TRAIN] : PINS[group] ?? [BRAND, ''];
  el.innerHTML = `<i></i><svg viewBox="0 0 52 66" width="52" height="66" aria-hidden="true"><path d="M26 63 12.600 44.600a23 23 0 1 1 26.800 0z" fill="#fff"/><circle cx="26" cy="26" r="20.500" fill="${color}"/><path transform="${rail ? 'translate(5.750 6.600) scale(2.250)' : 'translate(11.600 11.600) scale(1.2)'}" d="${path}" fill="#fff" fill-rule="evenodd"/></svg>`; return el;
}
/** 歩く道に並べる点 */
function footDot(): ImageData {
  const cv = document.createElement('canvas'); cv.width = cv.height = 36; const x = cv.getContext('2d')!; x.scale(3, 3); x.beginPath(); x.arc(6, 6, 5.2, 0, 7); x.fillStyle = '#fff'; x.shadowColor = 'rgba(10,30,60,.45)'; x.shadowBlur = 2; x.fill(); x.shadowColor = 'transparent';
  x.beginPath(); x.arc(6, 6, 3.9, 0, 7); x.fillStyle = '#1f6fea'; x.fill(); return x.getImageData(0, 0, 36, 36);
}
const FLAG = 'M5 22V3.500c4.500-2.300 8 2.300 14 0V14c-6 2.300-9.500-2.300-11.500-.6V22z';

const SHOP_FILTER = ['all', ['match', ['get', 'class'], SHOPS.flatMap((k) => [...k.classes]), true, false], ['any', ['has', 'name'], ['==', ['get', 'class'], 'toilets']]] as unknown as FilterSpecification;

function decorate(map: MlMap, dark: boolean) {
  const night = dark && !map.getSource('photo');
  // 普通の店は白地に色の記号。色で塗った見どころより、一段控えめに見せる
  const soft = (k: ShopKind) => (night ? { fill: '#3b4046', ring: '#555c63', ink: '#d5dade' } : { fill: '#fff', ring: '#fff', ink: SHOP_COLOR[k] });
  map.addImage('station', station(night), { pixelRatio: 3 }); map.addImage('foot', footDot(), { pixelRatio: 3 }); map.addImage('space', new ImageData(46, 58)); // 選んだピンの分だけ、ほかの地名をよける透明な印
  for (const g of GROUPS) {
    map.addImage(`s-${g.id}`, badge(GROUP_COLOR[g.id], GROUP_PATH[g.id], 22, 'dot'), { pixelRatio: 3 });
    map.addImage(`l-${g.id}`, badge(GROUP_COLOR[g.id], GROUP_PATH[g.id], 32, 'dot'), { pixelRatio: 3 });
    // 行った場所は、スタンプ帳の印と同じく白地に色のふち
    map.addImage(`b-${g.id}`, badge(GROUP_COLOR[g.id], GROUP_PATH[g.id], 28, 'dot', { fill: '#fff', ink: GROUP_COLOR[g.id], ring: GROUP_COLOR[g.id] }), { pixelRatio: 3 });
  }
  for (const k of SHOPS) {
    map.addImage(`k-${k.id}`, badge(SHOP_COLOR[k.id], SHOP_PATH[k.id], 19, 'dot', soft(k.id)), { pixelRatio: 3 });
    map.addImage(`e-${k.id}`, badge(SHOP_COLOR[k.id], SHOP_PATH[k.id], 27, 'dot'), { pixelRatio: 3 });
    map.addImage(`b-${k.id}`, badge(SHOP_COLOR[k.id], SHOP_PATH[k.id], 26, 'dot', { fill: '#fff', ink: SHOP_COLOR[k.id], ring: SHOP_COLOR[k.id] }), { pixelRatio: 3 });
  }
  for (const o of OWN) map.addImage(`own-${o.id}`, badge(OWN_COLOR[o.id], OWN_PATH[o.id], 31, 'pin'), { pixelRatio: 3 });
  map.addImage('want', badge(BRAND, FLAG, 32, 'pin'), { pixelRatio: 3 });
  const photo = !!map.getSource('photo');
  const text = { 'text-color': photo || dark ? '#ffffff' : '#222b28', 'text-halo-color': photo || dark ? 'rgba(8,16,20,.85)' : 'rgba(255,255,255,.95)', 'text-halo-width': 1.6 };
  const gj = (tolerance = 0) => ({ type: 'geojson' as const, data: EMPTY, tolerance, buffer: 64, maxzoom: 15 });
  map.addSource('circle', gj()); map.addSource('quick', gj()); map.addSource('open', gj()); map.addSource('cur', gj()); map.addSource('marks', gj()); map.addSource('eat', gj()); map.addSource('own', gj()); map.addSource('sel', gj()); map.addSource('route', gj()); map.addSource('route-line', gj()); map.addSource('via', gj());
  const color = ['match', ['get', 'g'], ...GROUPS.flatMap((g) => [g.id, GROUP_COLOR[g.id]]), '#666'];
  const label = (from: number, size: number) => ({
    'text-field': ['step', ['zoom'], '', from, ['get', 'n']], 'text-font': ['Noto Sans Bold'], 'text-size': size, 'text-max-width': 8,
    'text-variable-anchor': ['top', 'bottom', 'right', 'left'], 'text-radial-offset': size > 12 ? 1.45 : 1.15, 'text-justify': 'auto', 'text-optional': true,
  });
  const layers = [
    { id: 'circle-fill', type: 'fill', source: 'circle', paint: { 'fill-color': '#2f62a8', 'fill-opacity': photo ? 0.16 : 0.07 } },
    { id: 'circle-line', type: 'line', source: 'circle', paint: { 'line-color': photo || dark ? '#f3b6c8' : BRAND, 'line-width': 1.6, 'line-dasharray': [3, 2] } },
    // 実際の道順は、車が実線、徒歩が丸い点。直線は、道順がまだ分からない区間と電車・バス
    // 経路は、白いふち、濃い縁、明るい青の3枚重ね。どんな地図や写真の上でも1本の線に見えるようにする
    { id: 'route-halo', type: 'line', source: 'route-line', layout: { 'line-cap': 'round', 'line-join': 'round' }, filter: SOLID, paint: { 'line-color': '#ffffff', 'line-opacity': photo ? 0.95 : dark ? 0.25 : 0.9, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 8, 14, 13, 18, 19] } },
    { id: 'route-edge', type: 'line', source: 'route-line', layout: { 'line-cap': 'round', 'line-join': 'round' }, filter: SOLID, paint: { 'line-color': ['case', RAIL, 'rgba(18,26,38,.62)', '#0b47a1'], 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 5.5, 14, 9.5, 18, 15] } },
    { id: 'route-road', type: 'line', source: 'route-line', layout: { 'line-cap': 'round', 'line-join': 'round' }, filter: SOLID, paint: { 'line-color': ['get', 'c'], 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 3.8, 14, 6.8, 18, 11.5] } },
    { id: 'route-guess', type: 'line', source: 'route-line', layout: { 'line-join': 'round', 'line-cap': 'round' }, filter: GUESS, paint: { 'line-color': photo || dark ? '#e4eefc' : '#4a6fa5', 'line-width': 3.2, 'line-opacity': 0.85, 'line-dasharray': [0.1, 2.2] } },
    // 駅まで歩く道は、白いふちの付いた青い点を並べる。線の点線だと、曲がり角でつぶれて見える
    { id: 'route-foot', type: 'symbol', source: 'route-line', filter: FOOT, layout: { 'symbol-placement': 'line', 'symbol-spacing': ['interpolate', ['linear'], ['zoom'], 9, 8, 14, 12, 18, 17], 'icon-image': 'foot', 'icon-size': ['interpolate', ['linear'], ['zoom'], 9, 0.62, 14, 0.9, 18, 1.25], 'icon-rotation-alignment': 'viewport', 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-padding': 0 } },
    // 普通の店は、街なかまで拡大したときだけ出す。見どころの印と重なるときは見どころを優先する
    { id: 'shop', type: 'symbol', source: 'omt', 'source-layer': 'poi', minzoom: 15.4,
      filter: SHOP_FILTER,
      layout: { visibility: 'none', 'icon-image': ['match', ['get', 'class'], ...SHOPS.filter((k) => k.classes.length).flatMap((k) => [[...k.classes], `k-${k.id}`]), 'k-buy'], 'icon-padding': ['interpolate', ['linear'], ['zoom'], 15, 7, 17.5, 1],
        'text-field': ['step', ['zoom'], '', 16, ['coalesce', ['get', 'name:ja'], ['get', 'name'], '']], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-max-width': 8, 'text-variable-anchor': ['top', 'bottom', 'right', 'left'], 'text-radial-offset': 1.05, 'text-justify': 'auto', 'text-optional': true, 'symbol-sort-key': ['coalesce', ['get', 'rank'], 999] },
      paint: { ...text, 'text-color': photo || dark ? '#e8ece9' : '#55605c' } },
    // 食事や宿を探しているときの店。重なるものは小さな点にして、拡大すると印と名前になる
    { id: 'eat-dot', type: 'circle', source: 'eat', paint: { 'circle-color': ['match', ['get', 'g'], ...SHOPS.flatMap((k) => [k.id, SHOP_COLOR[k.id]]), '#666'], 'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 2, 16, 4], 'circle-stroke-color': photo || dark ? '#0b1418' : '#ffffff', 'circle-stroke-width': 1 } },
    { id: 'eat', type: 'symbol', source: 'eat', layout: { 'icon-image': ['concat', 'e-', ['get', 'g']], 'icon-padding': ['interpolate', ['linear'], ['zoom'], 12, 14, 15, 5, 17, 1], 'symbol-sort-key': ['get', 'k'], ...label(14, 11.5) }, paint: text },
    { id: 'quick', type: 'symbol', source: 'quick', minzoom: 11.5, filter: ['all', ['!', ['has', 'l']], ['>', ['get', 'k'], -10]], layout: { 'icon-image': ['concat', 's-', ['get', 'g']], 'icon-padding': ['interpolate', ['linear'], ['zoom'], 12, 18, 14.5, 9, 17, 1], 'symbol-sort-key': ['get', 'k'] } },
    { id: 'quick-cur', type: 'symbol', source: 'quick', filter: ['<=', ['get', 'k'], -10], layout: { 'icon-image': ['concat', 'l-', ['get', 'g']], 'icon-size': ['interpolate', ['linear'], ['zoom'], 5, 0.66, 9, 1], 'icon-padding': 1, 'symbol-sort-key': ['get', 'k'] } },
    { id: 'open-dot', type: 'circle', source: 'open', minzoom: 14.5, paint: {
      'circle-color': color, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, ['case', ['has', 'l'], 0.8, 1.3], 13, ['case', ['has', 'l'], 1.3, 2.2], 16, ['case', ['has', 'l'], 2.6, 3.6]], 'circle-opacity': ['interpolate', ['linear'], ['zoom'], 8, ['case', ['has', 'l'], 0.25, 0.5], 13, ['case', ['has', 'l'], 0.4, 0.7], 15, ['case', ['has', 'l'], 0.6, 0.9]],
      'circle-stroke-color': photo || dark ? '#0b1418' : '#ffffff', 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 10, 0, 12, 1] } },
    // 地元の人が訪れる寺社は、じゅうぶん拡大してから小さく出す
    { id: 'open-local', type: 'symbol', source: 'open', minzoom: 16.4, filter: ['has', 'l'], layout: { 'icon-image': ['concat', 's-', ['get', 'g']], 'icon-size': 0.68, 'icon-padding': 5, 'symbol-sort-key': ['get', 'k'], ...label(17.2, 10) }, paint: { ...text, 'icon-opacity': 0.75, 'text-opacity': 0.8 } },
    { id: 'open', type: 'symbol', source: 'open', minzoom: 11.5, filter: ['!', ['has', 'l']], layout: { 'icon-image': ['concat', 's-', ['get', 'g']], 'icon-padding': ['interpolate', ['linear'], ['zoom'], 12, 18, 14.5, 9, 17, 1], 'symbol-sort-key': ['get', 'k'], ...label(14, 11) }, paint: text },
    { id: 'cur', type: 'symbol', source: 'cur', layout: { 'icon-image': ['concat', 'l-', ['get', 'g']], 'icon-size': ['interpolate', ['linear'], ['zoom'], 5, 0.66, 9, 1], 'icon-padding': 1, 'symbol-sort-key': ['get', 'k'], ...label(8, 12.5) }, paint: text },
    { id: 'marks', type: 'symbol', source: 'marks', layout: { 'icon-image': ['get', 'm'], 'icon-anchor': ['match', ['get', 'm'], 'want', 'bottom', 'center'], 'icon-allow-overlap': true, 'icon-size': ['interpolate', ['linear'], ['zoom'], 5, 0.7, 10, 1], 'text-field': ['step', ['zoom'], '', 9, ['get', 'n']], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-anchor': 'top', 'text-offset': ['match', ['get', 'm'], 'want', ['literal', [0, 0.2]], ['literal', [0, 1.2]]], 'text-max-width': 8, 'text-optional': true }, paint: text },
    { id: 'own', type: 'symbol', source: 'own', layout: { 'icon-image': ['concat', 'own-', ['get', 'g']], 'icon-anchor': 'bottom', 'icon-allow-overlap': true, 'icon-size': ['interpolate', ['linear'], ['zoom'], 5, 0.7, 10, 1], 'text-field': ['step', ['zoom'], '', 9, ['get', 'n']], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-anchor': 'top', 'text-offset': [0, 0.2], 'text-max-width': 8, 'text-optional': true }, paint: text },
    { id: 'via-dot', type: 'circle', source: 'via', minzoom: 8, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, ['case', ['has', 'b'], 3.5, 1.4], 12, ['case', ['has', 'b'], 5.5, 3], 16, ['case', ['has', 'b'], 6.5, 4.5]], 'circle-color': '#ffffff', 'circle-stroke-color': '#2a2f36', 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 8, ['case', ['has', 'b'], 2, 0.6], 12, ['case', ['has', 'b'], 2.5, 1.4]] } },
    { id: 'via-name', type: 'symbol', source: 'via', minzoom: 10.5, layout: { 'text-field': ['get', 'n'], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-variable-anchor': ['right', 'left', 'top', 'bottom'], 'text-radial-offset': 0.9, 'text-justify': 'auto', 'text-max-width': 9 }, paint: { ...text, 'text-halo-width': 2 } },
    { id: 'route-dot', type: 'circle', source: 'route', layout: { 'circle-sort-key': ['length', ['get', 't']] }, paint: { 'circle-radius': ['step', ['length', ['get', 't']], 5.5, 1, 14, 3, 17], 'circle-color': ['case', ['==', ['get', 't'], ''], '#ffffff', BRAND], 'circle-stroke-color': ['case', ['==', ['get', 't'], ''], '#2a2f36', '#ffffff'], 'circle-stroke-width': 2.5 } },
    { id: 'route', type: 'symbol', source: 'route', layout: { 'text-field': ['get', 't'], 'text-font': ['Noto Sans Bold'], 'text-size': ['step', ['length', ['get', 't']], 14, 3, 12, 4, 10], 'text-allow-overlap': true, 'text-ignore-placement': true }, paint: { 'text-color': '#ffffff' } },
    { id: 'route-name', type: 'symbol', source: 'route', layout: { 'text-field': ['get', 'n'], 'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-variable-anchor': ['top', 'bottom', 'right', 'left'], 'text-radial-offset': 1.5, 'text-justify': 'auto', 'text-max-width': 9 }, paint: { ...text, 'text-halo-width': 2.2 } },
    { id: 'sel', type: 'symbol', source: 'sel', layout: { 'icon-image': 'space', 'icon-anchor': 'bottom', 'icon-allow-overlap': true, 'text-field': ['get', 'n'], 'text-font': ['Noto Sans Bold'], 'text-size': 14, 'text-anchor': 'top', 'text-offset': [0, 0.25], 'text-max-width': 9, 'text-allow-overlap': true }, paint: { ...text, 'text-halo-width': 2.2 } },
  ];
  // 経路の線は地名の下に敷き、文字を隠さない
  const names = map.getStyle().layers.find((l) => l.type === 'symbol')?.id;
  for (const l of layers) map.addLayer(l as unknown as LayerSpecification, l.id.startsWith('route-') && l.id !== 'route-dot' && l.id !== 'route-n' ? names : undefined);
}

const VIEW = 'tabimeguri:view';
function lastView(): { c: [number, number]; z: number; fresh: boolean } | null {
  try {
    const v = JSON.parse(localStorage.getItem(VIEW) ?? 'null') as { c: [number, number]; z: number; t?: number } | null;
    // 少し前まで使っていたなら続きから。久しぶりなら、引きすぎていた縮尺を街が見える程度に直す
    const fresh = !!v && Date.now() - (v.t ?? 0) < 30 * 60_000;
    return v && [v.c[0], v.c[1], v.z].every(Number.isFinite) && v.c[0] > 105 && v.c[0] < 165 && v.c[1] > 10 && v.c[1] < 56 ? { c: v.c, z: fresh ? v.z : Math.max(v.z, 10), fresh } : null;
  } catch { return null; }
}
/** 前回見ていた場所。開いた時点のもの */
export const START = lastView();
const label = (n: string[]) => (n.length > 2 ? `${n[0]}…${n.at(-1)}` : n.join('・'));
function gather(route: RouteStop[]): (RouteStop & { t: string })[] {
  const by = new Map<string, RouteStop[]>();
  for (const s of route) { const k = `${s.lat.toFixed(4)},${s.lon.toFixed(4)}`; by.set(k, [...(by.get(k) ?? []), s]); }
  return [...by.values()].map((g) => ({ ...g[0]!, t: label(g.map((s) => String(s.n)).filter(Boolean)) }));
}

export function MapView(props: Props) {
  const { base, dark, spots, marks, selected, circle, me, fly } = props;
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const cb = useRef(props); cb.current = props;
  const [ready, setReady] = useState(0); // スタイルを読み直すたびに増える
  const [full, setFull] = useState(false); // 名前つきのピンを出してよいか
  const [error, setError] = useState(false);

  useEffect(() => {
    let map: MlMap; const last = START;
    try {
      map = new maplibregl.Map({
        container: box.current!, style: buildStyle(cb.current.base, cb.current.dark), ...(last ? { center: last.c, zoom: last.z } : { center: [139.767, 35.681] as [number, number], zoom: 11.5 }), fitBoundsOptions: { padding: { left: cb.current.pad.left + 10, top: cb.current.pad.top, bottom: cb.current.pad.bottom, right: 10 } }, minZoom: 3.6, maxZoom: 19,
        maxBounds: [[105, 10], [165, 56]], attributionControl: false, localIdeographFontFamily: JP, pitchWithRotate: false, touchPitch: false,
      });
    } catch { markShown(); setError(true); return; }
    mapRef.current = map; keepGlyphs(map);
    // 2本指で拡大するときに地図が傾いて戻せなくなるのを防ぎ、いつも北を上にする
    map.touchZoomRotate.disableRotation(); map.dragRotate.disable(); map.keyboard.disableRotation();
    cb.current.zoomer.current = (d) => {
      const p = cb.current.pad; const el = map.getContainer(); const quick = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      map.easeTo({ zoom: Math.round((map.getZoom() + d) * 2) / 2, around: map.unproject([(p.left + el.clientWidth) / 2, (p.top + el.clientHeight - p.bottom) / 2]), duration: quick ? 0 : 260 });
    };
    // 縮尺は、拡大や縮小をしている間だけ出す
    let hide = 0; const el = map.getContainer();
    map.on('zoomstart', () => { clearTimeout(hide); el.classList.add('zooming'); }); map.on('zoomend', () => { clearTimeout(hide); hide = window.setTimeout(() => el.classList.remove('zooming'), 1600); });
    map.on('dragstart', (e) => { if (e.originalEvent) cb.current.onMove(); });
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 90 }), 'bottom-left');
    // 6万か所を超えるので、地図には見えている範囲とその周りだけを渡す。ピンを出さない縮尺では何も渡さない
    const cover = () => {
      if (cb.current.quiet && map.getZoom() < 14) { if (areaRef.current) { areaRef.current = null; setArea(null); } return; }
      const b = map.getBounds(); const w = b.getEast() - b.getWest(); const h = b.getNorth() - b.getSouth(); const a = areaRef.current;
      if (a && a.west <= b.getWest() && a.east >= b.getEast() && a.south <= b.getSouth() && a.north >= b.getNorth() && a.east - a.west < w * 9) return;
      areaRef.current = { west: b.getWest() - w, east: b.getEast() + w, south: b.getSouth() - h, north: b.getNorth() + h }; setArea(areaRef.current);
    };
    const view = () => { cover();
      const p = cb.current.pad; const el = map.getContainer();
      // パネルに隠れていない範囲だけを「見えている範囲」とする
      const a = map.unproject([p.left, p.top]); const z = map.unproject([el.clientWidth, Math.max(p.top + 40, el.clientHeight - p.bottom)]);
      const c = map.unproject([(p.left + el.clientWidth) / 2, (p.top + Math.max(p.top + 40, el.clientHeight - p.bottom)) / 2]);
      cb.current.onView({ bounds: { south: Math.min(a.lat, z.lat), north: Math.max(a.lat, z.lat), west: Math.min(a.lng, z.lng), east: Math.max(a.lng, z.lng) }, center: { lat: c.lat, lon: c.lng }, zoom: map.getZoom() });
    };
    report.current = view;
    // 地名は漢字を1文字ずつ用意するので時間がかかる。地図の絵を先に出し、地名はそのあとで重ねる
    const loaded = (then: () => void) => { const f = () => { if (map.getSource('omt') && map.isSourceLoaded('omt')) { map.off('sourcedata', f); then(); } }; map.on('sourcedata', f); f(); };
    // 名前つきのピンに替える前に、いま見えている印だけに絞り、重なりの判定から外して固定する。替わるあいだに印が消えたり増えたりするのを防ぐ
    let settling = false; const settle = () => {
      if (settling || !mapRef.current) return; settling = true; const l = QUICK.filter((x) => map.getLayer(x));
      for (const x of l) map.setFilter(x, ['in', ['get', 'i'], ['literal', [...new Set(map.queryRenderedFeatures({ layers: [x] }).map((f) => String(f.properties.i)))]]]);
      let n = 0; const fix = () => {
        if (!mapRef.current) return; if (n++ < 60 && !map.isSourceLoaded('quick')) { setTimeout(fix, 50); return; }
        for (const x of l) if (map.getLayer(x)) { map.setLayoutProperty(x, 'icon-overlap', 'always'); map.setLayoutProperty(x, 'icon-ignore-placement', true); } setFull(true);
      }; map.once('render', () => setTimeout(fix, 30)); map.triggerRepaint();
    };
    const stage = () => loaded(() => { map.once('render', () => requestAnimationFrame(() => { if (!mapRef.current || !map.getLayer('t-city')) return;
      markDrawn(); const since = performance.now();
      const names = () => {
        if (!mapRef.current || !map.getLayer('t-city')) return;
        // ピンの印が出るまで少し待つ。地名を作り始めると、そのあいだ印を出せなくなる
        if (performance.now() - since < 900 && !(pinned.current && map.isSourceLoaded('quick'))) { setTimeout(names, 40); return; }
        requestAnimationFrame(() => { if (!mapRef.current || !map.getLayer('t-city')) return;
          for (const l of map.getStyle().layers) if (l.id.startsWith('t-')) map.setLayoutProperty(l.id, 'visibility', 'visible');
          setNamed((n) => n + 1); map.once('render', () => requestAnimationFrame(() => { if (mapRef.current) loaded(() => { map.once('render', () => setTimeout(() => { markShown(); settle(); }, 30)); map.triggerRepaint(); }); }));
        });
      };
      names();
    })); map.triggerRepaint(); });
    let last2 = 0; map.on('move', () => { const n = performance.now(); if (n - last2 > 160) { last2 = n; cover(); } });
    let spare = 0; map.on('style.load', () => { decorate(map, cb.current.dark); setReady((n) => n + 1); setFull(false); settling = false; stage(); clearTimeout(spare); spare = window.setTimeout(() => settle(), 8000); /* 圏外で地図の絵が届かないときも、ピンの名前は出す */ });
    map.on('moveend', () => { view(); const c = map.getCenter(); try { localStorage.setItem(VIEW, JSON.stringify({ c: [c.lng, c.lat], z: map.getZoom(), t: Date.now() })); } catch { /* 次に開いたとき全国から始まるだけ */ } }); map.once('load', () => {
      view();
    });
    // 出典は(i)ボタンにたたんでおき、押したときだけ開く。写真が届くのを待つ間も広げない
    let asked = false; const credit = el.querySelector('.maplibregl-ctrl-attrib'); credit?.addEventListener('click', () => { asked = true; }, true);
    const tuck = () => { if (!asked && credit?.classList.contains('maplibregl-compact-show')) { credit.classList.remove('maplibregl-compact-show'); credit.removeAttribute('open'); } };
    const watch = credit && new MutationObserver(tuck); if (credit) watch!.observe(credit, { attributes: true, attributeFilter: ['class', 'open'] }); tuck();
    const LAYERS = ['marks', 'cur', 'open', 'open-local', 'open-dot', ...QUICK];
    const at = (pt: maplibregl.Point, r: number) => {
      const layers = LAYERS.filter((l) => map.getLayer(l));
      const f = map.queryRenderedFeatures([[pt.x - r, pt.y - r], [pt.x + r, pt.y + r]], { layers });
      const dist = (x: (typeof f)[number]) => { const g = x.geometry as GeoJSON.Point; const q = map.project(g.coordinates as [number, number]); return Math.hypot(q.x - pt.x, q.y - pt.y) + LAYERS.indexOf(x.layer.id) * 6; };
      return f.sort((a, b) => dist(a) - dist(b))[0];
    };
    const hit = (pt: maplibregl.Point, r: number, layer: string) => (map.getLayer(layer) ? map.queryRenderedFeatures([[pt.x - r, pt.y - r], [pt.x + r, pt.y + r]], { layers: [layer] })[0] : undefined);
    const k = window.matchMedia('(pointer: coarse)').matches ? 1.5 : 1; // 指では少し外れても拾う
    // 長く押した所にピンを立てる。指が動いたとき、2本目が触れたときは、地図の移動や拡大として扱う
    let timer = 0; let from: maplibregl.Point | null = null; let held = 0;
    const drop = (pt: maplibregl.Point) => { stopHold(); if (Date.now() - held < 900) return; held = Date.now(); const p = map.unproject(pt); navigator.vibrate?.(12); cb.current.onHold({ lat: p.lat, lon: p.lng }); };
    const stopHold = () => { clearTimeout(timer); from = null; };
    map.on('touchstart', (e) => { stopHold(); if (e.points.length !== 1 || (e.originalEvent.target as Element).closest?.('.drop')) return; const pt = e.point; from = pt; timer = window.setTimeout(() => drop(pt), 480); });
    map.on('touchmove', (e) => { if (from && (e.points.length !== 1 || e.point.dist(from) > 9)) stopHold(); });
    map.on('touchend', () => { stopHold(); if (Date.now() - held < 5000) held = Date.now(); }); map.on('touchcancel', stopHold); map.on('movestart', stopHold);
    map.on('contextmenu', (e) => { e.preventDefault(); drop(e.point); });
    map.on('click', (e) => {
      if (Date.now() - held < 450) return; // ピンを立てた指を離したときの「押した」は数えない
      if (cb.current.onDrag && cb.current.placing) return cb.current.onDrag({ lat: e.lngLat.lat, lon: e.lngLat.lng });
      const stop = hit(e.point, 6 * k, 'route-dot'); if (stop) return cb.current.onStop(String(stop.properties.i));
      const eat = hit(e.point, 11 * k, 'eat') ?? hit(e.point, 7 * k, 'eat-dot'); if (eat) return cb.current.onEat(String(eat.properties.i));
      const mine = hit(e.point, 13 * k, 'own'); if (mine) return cb.current.onOwn(String(mine.properties.i));
      // 駅。すぐ近くに見どころの印があれば、そちらを優先する
      const st = at(e.point, 5) ? undefined : hit(e.point, 6 * k, 'via-dot') ?? hit(e.point, 7 * k, 't-station');
      if (st) { const [lon, lat] = (st.geometry as GeoJSON.Point).coordinates as [number, number]; const n = [st.properties.n, st.properties['name:ja'], st.properties.name].find((x): x is string => typeof x === 'string' && !!x.trim()); if (n) return cb.current.onStation(n, { lat, lon }); }
      const spot = at(e.point, 13 * k); const f = at(e.point, 4) ? undefined : hit(e.point, 7 * k, 'shop');
      if (f) {
        const [lon, lat] = (f.geometry as GeoJSON.Point).coordinates as [number, number]; const s = toShop(f.properties, lat, lon);
        if (s) return cb.current.onShop(s);
      }
      cb.current.onPick((spot?.properties.i as string | undefined) ?? null);
    });
    map.on('mousemove', (e) => { map.getCanvas().style.cursor = at(e.point, 5) || hit(e.point, 4, 'shop') || hit(e.point, 4, 'eat-dot') || hit(e.point, 4, 'route-dot') || hit(e.point, 6, 'own') || hit(e.point, 5, 't-station') || hit(e.point, 5, 'via-dot') ? 'pointer' : ''; });
    return () => { watch?.disconnect(); mapRef.current = null; map.remove(); };
  }, []);

  const report = useRef<() => void>(() => undefined); const areaRef = useRef<Bounds | null>(null); const [named, setNamed] = useState(0); const [area, setArea] = useState<Bounds | null>(null);
  const styleKey = useRef(`${base}${dark}`);
  useEffect(() => {
    const k = `${base}${dark}`;
    if (styleKey.current === k) return;
    styleKey.current = k; mapRef.current?.setStyle(buildStyle(base, dark), { diff: false });
  }, [base, dark]);

  // 描いている途中で中身を替えると、遅れて届いた古い結果が上書きすることがある。落ち着いてからもう一度渡す
  const again = useRef(new Map<string, GeoJSON.GeoJSON>());
  const setData = (id: string, d: GeoJSON.GeoJSON) => {
    const map = mapRef.current; const src = map?.getSource(id) as GeoJSONSource | undefined; if (!map || !src) return;
    const late = again.current; const busy = !map.isSourceLoaded(id); src.setData(d); if (!busy) { late.delete(id); return; }
    if (!late.size) map.once('idle', () => { for (const [k, v] of late) (map.getSource(k) as GeoJSONSource | undefined)?.setData(v); late.clear(); });
    late.set(id, d);
  };
  // 中身が同じなら渡し直さない。渡すたびに全部のピンを並べ直すことになる
  const pinned = useRef(false); const sent = useRef<Record<string, string>>({});
  const setPins = (id: string, l: Spot[]) => { const k = `${ready}|${l.map((s) => s.id).sort().join()}`; if (sent.current[id] === k) return; sent.current[id] = k; setData(id, collection(l)); if (id === 'quick' && l.length) pinned.current = true; };
  const show = (l: string[], on: boolean) => { for (const x of l) if (mapRef.current?.getLayer(x)) mapRef.current.setLayoutProperty(x, 'visibility', on ? 'visible' : 'none'); };
  useEffect(() => { if (ready) show(NAMED, full && spots.length > 0); }, [ready, spots, full]);
  useEffect(() => {
    const map = mapRef.current; if (!ready || !map || !full) return; let t = 0; const since = performance.now();
    // 名前つきのピンが出そろってから、印だけの層を片づける
    const clear = () => { if (performance.now() - since < 6000 && !(map.isSourceLoaded('cur') && map.isSourceLoaded('open'))) { t = window.setTimeout(clear, 120); return; } t = window.setTimeout(() => setPins('quick', []), 700); }; t = window.setTimeout(clear, 200);
    return () => clearTimeout(t);
  }, [ready, full]);
  useEffect(() => {
    if (!ready) return;
    setPins('cur', spots.filter((s) => s.pop > 0 && !marks[s.id]?.want && !marks[s.id]?.been));
  }, [ready, spots, marks]);
  useEffect(() => {
    if (!ready) return; const a = area;
    const inside = a ? spots.filter((s) => s.lon > a.west && s.lon < a.east && s.lat > a.south && s.lat < a.north && !marks[s.id]?.want && !marks[s.id]?.been) : [];
    setPins('open', inside.filter((s) => s.pop === 0)); if (!full) setPins('quick', inside);
  }, [ready, spots, marks, area, full]);
  useEffect(() => {
    if (!ready) return;
    const m = Object.values(marks).filter((x) => x.want || x.been);
    setData('marks', { type: 'FeatureCollection', features: m.map((x) => { const f = feature(x.spot); return { ...f, properties: { ...f.properties, m: x.want ? 'want' : `b-${x.spot.group}` } }; }) });
  }, [ready, marks]);
  useEffect(() => {
    const map = mapRef.current; if (!ready || !map) return;
    setData('sel', selected ? { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [selected.lon, selected.lat] }, properties: { i: selected.id, g: selected.group, n: selected.name } }] } : EMPTY);
    // 選択中の場所は大きなピンだけにして、名前の二重表示を避ける
    const rest = { open: ['!', ['has', 'l']], 'open-local': ['has', 'l'] } as Record<string, unknown>;
    for (const l of ['cur', 'open', 'open-local', 'open-dot', 'marks', 'own', 'eat', 'eat-dot']) { const not = selected && ['!=', ['get', 'i'], selected.id]; map.setFilter(l, (not && rest[l] ? ['all', rest[l], not] : not || rest[l] || null) as FilterSpecification | null); }
    map.setFilter('shop', selected?.id.startsWith('m:') ? (['all', SHOP_FILTER, ['!=', ['coalesce', ['get', 'name:ja'], ['get', 'name'], ''], selected.name]] as unknown as FilterSpecification) : SHOP_FILTER);
  }, [ready, selected]);
  const { own } = props;
  useEffect(() => { if (ready) setData('own', { type: 'FeatureCollection', features: own.map((o) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [o.lon, o.lat] }, properties: { i: `o:${o.id}`, g: o.kind, n: o.name || OWN.find((x) => x.id === o.kind)!.label } })) }); }, [ready, own]);
  const pin = useRef<maplibregl.Marker | null>(null); const sid = selected?.id; const sg = selected?.group; const slat = selected?.lat; const slon = selected?.lon; const drag = !!props.onDrag;
  useEffect(() => {
    const map = mapRef.current; if (!map || !sid || slat === undefined || slon === undefined) return;
    const m = pin.current = new maplibregl.Marker({ element: pinElement(sg ?? ''), anchor: 'bottom', offset: [0, 3], draggable: drag }).setLngLat([slon, slat]).addTo(map);
    m.getElement().classList.toggle('movable', drag); m.on('dragend', () => { const p = m.getLngLat(); cb.current.onDrag?.({ lat: p.lat, lon: p.lng }); });
    return () => { pin.current?.remove(); pin.current = null; };
  }, [sid, sg, slat, slon, drag]);
  const { route, shops, parts, eats, quiet, vias } = props;
  useEffect(() => { if (ready) setData('via', { type: 'FeatureCollection', features: vias.map((v) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [v.lon, v.lat] }, properties: { n: v.name, ...(v.big ? { b: 1 } : {}) } })) }); }, [ready, vias]);
  useEffect(() => {
    if (!ready) return; const n = (s: Shop) => (s.rk?.price || s.rk?.min ? `${s.name}\n${(s.rk.price ?? s.rk.min)!.toLocaleString('ja-JP')}円〜` : s.name);
    setData('eat', eats ? { type: 'FeatureCollection', features: eats.slice(0, 4000).map((s) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [s.lon, s.lat] }, properties: { i: s.id, g: s.kind, n: n(s), k: (s.chain ? 4 : 0) - (s.hp || s.rk ? 3 : 0) - (s.web ? 1 : 0) } })) } : EMPTY);
    // 多いときは印だけにして、拡大すると残りも出す
    mapRef.current?.setLayerZoomRange('eat-dot', (eats?.length ?? 0) > 120 ? 16.5 : 0, 24);
  }, [ready, eats]);
  useEffect(() => {
    const map = mapRef.current; if (!ready || !map) return; map.setLayoutProperty('shop', 'visibility', shops && map.getLayoutProperty('t-city', 'visibility') === 'visible' ? 'visible' : 'none');
    // 何も絞り込んでいないときは、拡大するまでピンを出さない。有名な場所、ほかの場所と店の順に出る
    for (const l of ['cur', 'quick-cur']) map.setLayerZoomRange(l, quiet ? 14.3 : 0, 24); for (const l of ['open', 'quick']) map.setLayerZoomRange(l, quiet ? 14.9 : 11.5, 24); map.setLayerZoomRange('open-dot', quiet ? 16 : 8, 24);
    report.current();
  }, [ready, named, shops, quiet]);
  useEffect(() => {
    if (!ready) return;
    // 出発と帰りが同じ駅のときなど、重なる番号は1つの丸にまとめる
    setData('route', { type: 'FeatureCollection', features: gather(route).map((s) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [s.lon, s.lat] }, properties: { i: s.id, n: s.name, t: s.t } })) });
  }, [ready, route]);
  useEffect(() => { if (ready) setData('route-line', { type: 'FeatureCollection', features: parts.map((p) => ({ type: 'Feature', properties: { k: p.kind, c: p.color ?? '#2b7cf0' }, geometry: { type: 'LineString', coordinates: p.line } })) }); }, [ready, parts]);
  useEffect(() => { if (ready) setData('circle', circle ? circlePolygon(circle.center, circle.km) : EMPTY); }, [ready, circle]);

  const meMarker = useRef<maplibregl.Marker | null>(null);
  useEffect(() => {
    const map = mapRef.current; if (!map) return;
    if (!me) { meMarker.current?.remove(); meMarker.current = null; return; }
    if (!meMarker.current) {
      const el = document.createElement('div'); el.className = 'me'; el.setAttribute('aria-label', '現在地');
      meMarker.current = new maplibregl.Marker({ element: el }).setLngLat([me.lon, me.lat]).addTo(map);
    } else meMarker.current.setLngLat([me.lon, me.lat]);
    const c = props.course; meMarker.current.getElement().classList.toggle('go', c !== null); meMarker.current.setRotationAlignment(c === null ? 'viewport' : 'map'); meMarker.current.setRotation(c ?? 0);
  }, [me, props.course]);

  useEffect(() => {
    const map = mapRef.current; if (!map || !fly) return;
    const p = cb.current.pad; const padding = { top: p.top + 16, bottom: p.bottom + 16, left: p.left + 16, right: 16 };
    const animate = !fly.jump && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (fly.course !== undefined) { const h = map.getContainer().clientHeight - p.top - p.bottom; map.easeTo({ center: [fly.lon, fly.lat], zoom: fly.zoom ?? map.getZoom(), bearing: fly.course, offset: [p.left / 2, (p.top - p.bottom) / 2 + h * 0.22], animate, duration: 900, easing: (t) => t }); return; }
    if (fly.fit) {
      const xs = fly.fit.map((q) => q.lon); const ys = fly.fit.map((q) => q.lat);
      map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: { top: padding.top + 24, bottom: padding.bottom + 24, left: padding.left + (p.bottom ? 24 : 64), right: p.bottom ? 64 : 104 }, maxZoom: 15, bearing: 0, animate });
    } else if (fly.radiusKm) {
      const r = circlePolygon(fly, fly.radiusKm).geometry.coordinates[0]!;
      const xs = r.map((q) => q[0]!); const ys = r.map((q) => q[1]!);
      map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding, bearing: 0, animate});
    } else map.easeTo({ center: [fly.lon, fly.lat], zoom: fly.zoom ?? map.getZoom(), bearing: 0, offset: [(p.left) / 2, (p.top - p.bottom) / 2], animate, duration: 650});
  }, [fly]);
  // パネルの高さが変わったら、見えている範囲も数え直す(移動中は moveend に任せる)。必ず fly の後に置く
  useEffect(() => { const map = mapRef.current; if (map && !map.isMoving()) report.current(); }, [props.pad]);

  return <><div ref={box} className="map" />{error && <p className="map-error">この端末では地図を表示できません(WebGLが無効です)。一覧と検索は使えます。</p>}</>;
}
