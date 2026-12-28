import type { ShopKind } from '../lib/shops';
import type { OwnKind } from '../lib/own';
import type { GroupId } from '../lib/types';
/** 白い記号を重ねても読める濃さにそろえている */
export const GROUP_COLOR: Record<GroupId, string> = {
  temple: '#8a4b2c', shrine: '#cb3d2a', castle: '#4a5560', historic: '#96640f',
  museum: '#5d4a9c', scenic: '#14748a', garden: '#3b7b3e', onsen: '#bd416b',
};
export const ANY_COLOR = (g: GroupId | ShopKind) => ({ ...SHOP_COLOR, ...GROUP_COLOR })[g];
/** アイコンの燕と同じ臙脂。自分で決めた場所(行きたい、旅程、目的地)に使う */
export const BRAND = '#86213f';
/** 普通の店は、見どころより控えめな色にする */
export const SHOP_COLOR: Record<ShopKind, string> = { food: '#b8601f', cafe: '#8a6a45', bar: '#8a4f7d', buy: '#4b7390', inn: '#5c67a3', wc: '#5f7f7c', med: '#b5475a', car: '#3f6d5a', bus: '#3a6ea5', etc: '#6b6f78' };
/** 自分で決めた場所。記号の違いが小さくても、色で見分けられるようにする */
export const OWN_COLOR: Record<OwnKind, string> = { home: '#1f6b58', work: '#4a5560', kin: '#a8452f', pin: BRAND, star: '#a06c0c', meet: '#2b6a96', park: '#3a5bab', photo: '#6a4a9a' };
