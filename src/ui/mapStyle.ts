import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl';

export type Base = 'map' | 'photo';
const LIGHT = { land: '#f4f5f3', wood: '#cbe2c3', grass: '#dcebd2', farm: '#eef0e6', sand: '#f3ead2', urban: '#ecedeb', water: '#a5d3e9', river: '#8dc4df', building: '#e0e1de', wall: '#cfd1cd', road: '#ffffff', casing: '#c9ccc8', major: '#ffe7a3', majorCase: '#e2bd62', rail: '#8d9598', border: '#948fa8', text: '#262d2b', sub: '#59625f', waterText: '#2b6f93', halo: '#ffffff', peak: '#5c5034', shade: '#6a7a6d', light: '#ffffff' };
const DARK: typeof LIGHT = { land: '#282b2e', wood: '#23372d', grass: '#28382f', farm: '#2b2e2d', sand: '#38352c', urban: '#2e3135', water: '#163b52', river: '#1f4a64', building: '#373b40', wall: '#43484e', road: '#4c5359', casing: '#1d2022', major: '#766b48', majorCase: '#1f1d17', rail: '#838c90', border: '#83819a', text: '#eceeed', sub: '#b0b8b5', waterText: '#8fc1d8', halo: '#1a1d1f', peak: '#d3c19d', shade: '#0d1010', light: '#7f8d85' };
/** 写真の下にも森と海の色を敷き、写真が届くまで黒い四角にしない */
const PHOTO = { ...DARK, land: '#5b6e50', wood: '#46603f', water: '#2b4468', river: '#2b4468', text: '#ffffff', sub: '#f3f5f4', waterText: '#dff1fa', halo: 'rgba(8,14,18,.78)', peak: '#fff1d6', road: 'rgba(255,255,255,.4)', major: 'rgba(255,255,255,.55)', rail: 'rgba(255,255,255,.55)', border: 'rgba(255,255,255,.6)' };

const ja: ExpressionSpecification = ['coalesce', ['get', 'name:ja'], ['get', 'name']];
const zoomW = (...stops: number[]): ExpressionSpecification => ['interpolate', ['exponential', 1.5], ['zoom'], ...stops] as unknown as ExpressionSpecification;
const REG = ['Noto Sans Regular'];
const BOLD = ['Noto Sans Bold'];
const cls = (...c: string[]): ExpressionSpecification => ['match', ['get', 'class'], c, true, false];

export function buildStyle(base: Base, dark: boolean): StyleSpecification {
  const photo = base === 'photo';
  const c = photo ? PHOTO : dark ? DARK : LIGHT;
  const src = { source: 'omt' } as const;
  const fill = (id: string, layer: string, color: string, filter?: ExpressionSpecification, extra: object = {}): LayerSpecification =>
    ({ id, type: 'fill', ...src, 'source-layer': layer, ...(filter ? { filter } : {}), paint: { 'fill-color': color, 'fill-antialias': false, ...extra } }) as LayerSpecification;
  const road = (id: string, classes: string[], color: string, width: ExpressionSpecification, minzoom = 0): LayerSpecification => ({
    id, type: 'line', ...src, 'source-layer': 'transportation', minzoom, filter: cls(...classes),
    layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': width },
  });
  const label = (id: string, layer: string, filter: ExpressionSpecification | undefined, size: ExpressionSpecification | number, color: string, o: { minzoom?: number; maxzoom?: number; bold?: boolean; line?: boolean } = {}): LayerSpecification => ({
    id, type: 'symbol', ...src, 'source-layer': layer, minzoom: o.minzoom ?? 0, maxzoom: o.maxzoom ?? 24, ...(filter ? { filter } : {}),
    layout: { 'text-field': ja, 'text-font': o.bold ? BOLD : REG, 'text-size': size, 'text-max-width': 8, 'text-padding': 6, ...(o.line ? { 'symbol-placement': 'line', 'symbol-spacing': 320 } : {}) },
    paint: { 'text-color': color, 'text-halo-color': c.halo, 'text-halo-width': photo ? 1.7 : 1.4 },
  }) as LayerSpecification;

  const ground: LayerSpecification[] = photo
    ? [
        { id: 'bg', type: 'background', paint: { 'background-color': c.land } }, fill('wood', 'landcover', c.wood, cls('wood')), fill('water', 'water', c.water),
        // 国土地理院の写真は縮小すると青紫がかり、撮影日の継ぎ目も目立つ。引いた縮尺では自然な色の衛星写真を使い、寄るときに入れ替える
        { id: 'sat', type: 'raster', source: 'sat', maxzoom: 14.6, paint: { 'raster-fade-duration': 150, 'raster-contrast': 0.16, 'raster-saturation': 0.1, 'raster-brightness-min': dark ? 0.12 : 0.2, 'raster-brightness-max': dark ? 0.85 : 1 } },
        { id: 'photo', type: 'raster', source: 'photo', minzoom: 13.4, paint: { 'raster-fade-duration': 150, 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 13.4, 0, 13.8, 1], 'raster-contrast': 0.1, 'raster-saturation': 0.1, 'raster-brightness-min': 0.03, 'raster-brightness-max': dark ? 0.82 : 0.97 } },
      ]
    : [
        { id: 'bg', type: 'background', paint: { 'background-color': c.land } },
        fill('wood', 'landcover', c.wood, cls('wood')),
        fill('grass', 'landcover', c.grass, cls('grass', 'wetland')),
        fill('farm', 'landcover', c.farm, cls('farmland')),
        fill('sand', 'landcover', c.sand, cls('sand')),
        fill('urban', 'landuse', c.urban, cls('residential', 'commercial', 'industrial', 'retail'), { 'fill-opacity': 0.7 }),
        fill('park', 'park', c.wood, undefined, { 'fill-opacity': 0.55 }),
        // 山の起伏。海の底は水の面で隠れる
        { id: 'relief', type: 'hillshade', source: 'dem', maxzoom: 14, paint: { 'hillshade-exaggeration': ['interpolate', ['linear'], ['zoom'], 5, 0.42, 9, 0.3, 12.5, 0.2, 14, 0], 'hillshade-shadow-color': c.shade, 'hillshade-highlight-color': c.light, 'hillshade-accent-color': c.shade, 'hillshade-illumination-direction': 315 } },
        fill('water', 'water', c.water, undefined, { 'fill-antialias': true }),
        { id: 'river', type: 'line', ...src, 'source-layer': 'waterway', paint: { 'line-color': c.river, 'line-width': zoomW(8, 0.4, 14, 1.4, 18, 6) } },
        fill('building', 'building', c.building, undefined, { 'fill-antialias': true, 'fill-outline-color': c.wall, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13.5, 0, 15, 1] }),
      ];
  const minor = ['minor', 'service'];
  const roads: LayerSpecification[] = [
    road('path', ['path', 'track'], photo ? c.road : c.casing, zoomW(14, 0.6, 18, 2.5), 14),
    ...(photo ? [] : [
      road('minor-case', minor, c.casing, zoomW(12.5, 0.6, 15, 4.2, 18, 15), 12.5),
      road('mid-case', ['tertiary', 'secondary'], c.casing, zoomW(9, 0.8, 14, 5.2, 18, 21), 9),
      road('major-case', ['primary', 'trunk', 'motorway'], c.majorCase, zoomW(6, 0.9, 12, 3.4, 18, 25), 6),
    ]),
    road('minor', minor, c.road, photo ? zoomW(14, 0.6, 18, 6) : zoomW(12.5, 0.3, 15, 3, 18, 13), photo ? 14 : 12.5),
    road('mid', ['tertiary', 'secondary'], c.road, photo ? zoomW(11, 0.6, 18, 9) : zoomW(9, 0.4, 14, 4, 18, 19), 9),
    road('major', ['primary', 'trunk', 'motorway'], c.major, photo ? zoomW(8, 0.6, 18, 11) : zoomW(6, 0.4, 12, 2.4, 18, 22), 6),
    { id: 'rail', type: 'line', ...src, 'source-layer': 'transportation', minzoom: 8, filter: cls('rail', 'transit'), paint: { 'line-color': c.rail, 'line-width': zoomW(8, 0.6, 14, 1.8, 18, 4) } },
    { id: 'rail-tie', type: 'line', ...src, 'source-layer': 'transportation', minzoom: 12, filter: cls('rail'), paint: { 'line-color': photo ? 'rgba(20,30,34,.6)' : c.road, 'line-width': zoomW(12, 0.5, 14, 1, 18, 2.4), 'line-dasharray': [5, 5] } },
    { id: 'pref', type: 'line', ...src, 'source-layer': 'boundary', filter: ['all', ['==', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]], paint: { 'line-color': c.border, 'line-width': zoomW(4, 0.6, 12, 1.5), 'line-dasharray': [4, 2.5] } },
  ];
  const labels: LayerSpecification[] = [
    label('t-river', 'waterway', undefined, 12, c.waterText, { minzoom: 12, line: true }),
    label('t-road', 'transportation_name', cls('primary', 'trunk', 'motorway', 'secondary', 'tertiary', 'minor'), 11, c.sub, { minzoom: 14.5, line: true }),
    label('t-water', 'water_name', undefined, zoomW(5, 11, 12, 15), c.waterText, { minzoom: 5 }),
    label('t-peak', 'mountain_peak', undefined, 11, c.peak, { minzoom: 11 }),
    label('t-quarter', 'place', cls('suburb', 'quarter'), 12, c.sub, { minzoom: 12.5 }),
    // 町の名前は細かく並ぶので、歩く縮尺になってから出す
    label('t-block', 'place', cls('neighbourhood', 'hamlet'), 11, c.sub, { minzoom: 15 }),
    label('t-village', 'place', cls('village', 'town'), zoomW(8, 10.5, 14, 14), c.sub, { minzoom: 9, maxzoom: 16 }),
    { id: 't-station', type: 'symbol', ...src, 'source-layer': 'poi', minzoom: 12.5, filter: cls('railway'),
      layout: { 'icon-image': 'station', 'icon-size': zoomW(12, 0.8, 16, 1.1), 'icon-padding': 4, 'text-field': ja, 'text-font': BOLD, 'text-size': zoomW(12, 11, 16, 13.5), 'text-padding': 6, 'text-max-width': 9, 'text-variable-anchor': ['left', 'right', 'top', 'bottom'], 'text-radial-offset': 0.95, 'text-justify': 'auto' },
      paint: { 'text-color': photo ? '#cfe6ff' : dark ? '#a9c8ef' : '#1f4f8f', 'text-halo-color': c.halo, 'text-halo-width': 1.6 } } as LayerSpecification,
    label('t-city', 'place', cls('city'), zoomW(5, 12, 12, 19), c.text, { minzoom: 5, maxzoom: 14, bold: true }),
    label('t-pref', 'place', cls('state', 'province'), 12, c.sub, { minzoom: 5, maxzoom: 7.5 }),
  ];
  return {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      omt: { type: 'vector', url: 'https://tiles.openfreemap.org/planet', attribution: '<a href="https://openfreemap.org">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/">OpenMapTiles</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' },
      ...(photo ? {} : { dem: { type: 'raster-dem' as const, tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], encoding: 'terrarium' as const, tileSize: 512, minzoom: 3, maxzoom: 11, bounds: [122, 24, 149, 46] as [number, number, number, number], attribution: '<a href="https://registry.opendata.aws/terrain-tiles/">Terrain Tiles</a>' } }),
      ...(photo ? { sat: { type: 'raster' as const, tiles: ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg'], tileSize: 256, minzoom: 2, maxzoom: 14, attribution: '<a href="https://cloudless.eox.at">EOxCloudless</a> by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2020) <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/">CC BY-NC-SA 4.0</a>' }, photo: { type: 'raster' as const, tiles: ['https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg'], tileSize: 256, minzoom: 14, maxzoom: 18, attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html">国土地理院</a>' } } : {}),
    },
    // 地名は隠した状態で渡し、地図の絵が出てから MapView が表に出す
    layers: [...ground, ...roads, ...labels.map((l) => ({ ...l, layout: { ...l.layout, visibility: 'none' } }) as LayerSpecification)],
  };
}
