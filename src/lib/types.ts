export const GROUPS = [
  { id: 'temple', label: '寺院' },
  { id: 'shrine', label: '神社' },
  { id: 'castle', label: '城' },
  { id: 'historic', label: '史跡・建築' },
  { id: 'museum', label: '博物館・美術館' },
  { id: 'scenic', label: '景勝地' },
  { id: 'garden', label: '庭園・花' },
  { id: 'onsen', label: '温泉' },
] as const;
export type GroupId = (typeof GROUPS)[number]['id'];

export interface Genre { id: string; label: string; group: GroupId; stay: number }

export interface Spot {
  id: string;
  name: string;
  lat: number;
  lon: number;
  genre: string;
  group: GroupId;
  /** 都道府県と市区町村 */
  area: string;
  /** 厳選スポットは 1〜3、それ以外は 0 */
  pop: number;
  /** 周辺の施設名に登場する回数などから見た知名度の手がかり 0〜9 */
  fame: number;
  /** 位置と分類の確かさ 0=低 1=中 2=高 */
  conf: 0 | 1 | 2;
  stay: number;
  /** 地元の人や檀家が訪れる寺社。観光で訪ねる人が少ないので、控えめに出す */
  /** 直す前の名前 */ was?: string; local?: boolean;
  web?: string;
  desc?: string;
  alias?: string[];
}

export interface Station { name: string; lat: number; lon: number; pref: string; ferry: boolean }
export interface LatLon { lat: number; lon: number }
