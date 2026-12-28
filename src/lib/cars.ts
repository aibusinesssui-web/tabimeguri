import { distanceKm } from './geo';
import { plainName } from './fare';
import type { RailLeg } from './rail';
import type { Car } from './store';
import { uid } from './trip';

/** 乗り換えや出口に近かった号車の、自分の覚え書き。どの便に書いたかではなく「どの路線で、どちらから来て、どの駅で降り、次に何に乗るか」で引き当てる */
export type CarKey = Omit<Car, 'id' | 'text' | 't'>;
/** 列車の番号を外した、路線か列車の名前。新幹線はまとめて1つにする */
const lineOf = (l: RailLeg) => (l.icon === 'bus' ? 'バス' : l.icon === 'ferry' ? '船' : l.fast ? '新幹線' : l.line.normalize('NFKC').replace(/[\s\d]+号$/, '').trim());
/** a から b への向き(度) */
function bearing(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number { return Math.round((Math.atan2((b.lon - a.lon) * Math.cos((a.lat * Math.PI) / 180), b.lat - a.lat) * 180) / Math.PI + 360) % 360; }
export function carKey(legs: readonly RailLeg[], i: number): CarKey | null {
  const l = legs[i]; if (!l || l.walk || l.icon !== 'train') return null; const next = legs.slice(i + 1).find((x) => !x.walk); const near = next && distanceKm(l.to, next.from) < 1.2;
  return { line: lineOf(l), at: l.to.name, lat: l.to.lat, lon: l.to.lon, dir: bearing(l.mid.at(-1) ?? l.from, l.to), next: near ? lineOf(next) : '', via: [l.from, ...l.mid].slice(-8).map((s) => plainName(s.name)) };
}
/** 同じ向きか。通ってきた駅が1つでも同じならそうで、止まる駅が違って重ならないときだけ、1つ前の駅からの方角で決める。
 *  大阪駅のように、どちら向きの線路も同じ側から入る駅があるので、方角だけでは決められない */
const sameWay = (a: CarKey, b: CarKey) => a.via.some((n) => b.via.includes(n)) || Math.abs(((a.dir - b.dir + 540) % 360) - 180) < 45;
const hit = (c: CarKey, k: CarKey) => c.line === k.line && c.next === k.next && plainName(c.at) === plainName(k.at) && distanceKm(c, k) < 1.5 && sameWay(c, k);
export const findCar = (l: readonly Car[] | undefined, k: CarKey): Car | undefined => (l ?? []).filter((c) => hit(c, k)).sort((a, b) => b.t - a.t)[0];
/** 書き直すと前のものと入れ替わり、空にすると消える */
export function writeCar(l: readonly Car[] | undefined, k: CarKey, text: string): Car[] {
  const old = findCar(l, k); const rest = (l ?? []).filter((c) => !hit(c, k)); const s = text.trim().slice(0, 60); return s ? [...rest, { ...k, id: old?.id ?? uid(), text: s, t: Date.now() }] : rest;
}
export const carWhen = (k: CarKey) => (k.next ? `${k.at}で${k.next}に乗り換えるとき` : `${k.at}で降りるとき`);
