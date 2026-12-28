/** 背景地図(OpenStreetMap)に含まれる普通の店。種類は OpenMapTiles の class / subclass */
export const SHOPS = [
  { id: 'food', label: '食事', classes: ['restaurant', 'fast_food'] },
  { id: 'cafe', label: 'カフェ・甘味', classes: ['cafe', 'ice_cream', 'bakery'] },
  { id: 'bar', label: '酒場', classes: ['bar', 'beer', 'alcohol_shop'] },
  { id: 'buy', label: '買い物', classes: ['shop', 'grocery', 'clothing_store', 'butcher', 'pharmacy', 'music'] },
  { id: 'inn', label: '宿', classes: ['lodging'] },
  { id: 'wc', label: 'トイレ', classes: ['toilets'] },
  // ここから下は、検索したときだけ出す
  { id: 'med', label: '医療', classes: [] },
  { id: 'car', label: '車', classes: [] },
  { id: 'bus', label: '交通', classes: [] },
  { id: 'etc', label: '施設', classes: [] },
] as const;
export type ShopKind = (typeof SHOPS)[number]['id'];
/** ホットペッパーグルメの掲載内容 */
export interface Hp { id: string; genre: string; catch: string; budget: string; /** 夜の予算の上限(円) */ upto?: number; open: string; close: string; access: string; photo?: string; url: string; facts: string[] }
/** 楽天トラベルの掲載内容。price は、日付を決めたときだけその条件の合計 */
export interface Rk { id: number; min?: number; price?: number; star?: number; reviews?: number; photo?: string; url: string; access: string; about: string }
export interface Shop {
  id: string; name: string; kind: ShopKind; label: string; lat: number; lon: number;
  group?: string; /** 市区町村 */ area?: string; chain?: boolean; web?: string; tel?: string; hp?: Hp; rk?: Rk;
  /** OpenStreetMap に登録された営業時間と決済方法、その登録の年月 */ hours?: string; pay?: string; asOf?: string;
}
export const isShopKind = (g: string): g is ShopKind => SHOPS.some((s) => s.id === g);
export const SHOP_STAY: Record<ShopKind, number> = { food: 60, cafe: 45, bar: 90, buy: 20, inn: 0, wc: 5, med: 30, car: 10, bus: 10, etc: 30 };

const SUB: Record<string, string> = {
  restaurant: '飲食店', fast_food: '軽食・ファストフード', food_court: 'フードコート', cafe: 'カフェ', ice_cream: 'アイスクリーム', bakery: 'パン', confectionery: '菓子', pastry: '洋菓子', tea: 'お茶', coffee: 'コーヒー豆',
  bar: 'バー', pub: '居酒屋・パブ', biergarten: 'ビアガーデン', alcohol: '酒店', wine: 'ワイン店', beverages: '飲料',
  convenience: 'コンビニ', supermarket: 'スーパー', department_store: '百貨店', mall: '商業施設', gift: 'みやげ・贈り物', books: '書店', pottery: '陶器', antiques: '骨董', art: '美術品', craft: '工芸', clothes: '衣料品', shoes: '靴', jewelry: '宝飾', chemist: 'ドラッグストア', pharmacy: '薬局', greengrocer: '青果', seafood: '鮮魚', butcher: '精肉', deli: '惣菜', marketplace: '市場', stationery: '文具', florist: '花',
  hotel: 'ホテル', hostel: 'ホステル', guest_house: 'ゲストハウス・民宿', motel: 'モーテル', camp_site: 'キャンプ場', alpine_hut: '山小屋', chalet: '貸別荘', apartment: 'アパートメント', toilets: 'トイレ',
};
export function toShop(p: { class?: unknown; subclass?: unknown; name?: unknown; 'name:ja'?: unknown }, lat: number, lon: number): Shop | null {
  const k = SHOPS.find((s) => (s.classes as readonly string[]).includes(String(p.class))); if (!k) return null;
  const name = [p['name:ja'], p.name].find((n): n is string => typeof n === 'string' && !!n.trim()) ?? (k.id === 'wc' ? 'トイレ' : '');
  if (!name) return null;
  return { id: `m:${name}@${lat.toFixed(4)},${lon.toFixed(4)}`, name, kind: k.id, label: SUB[String(p.subclass)] ?? k.label, lat, lon };
}
