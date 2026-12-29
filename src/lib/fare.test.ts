import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FareBook, plainName, type FareData, type FareRide } from './fare';

const d = JSON.parse(readFileSync('public/data/fares.json', 'utf8')) as FareData; const book = new FareBook(d);
const at = (n: string, o: string) => { for (let i = 0; i < d.s.length; i += 4) if (d.n[d.s[i]!] === plainName(n) && d.o[d.s[i + 3]!] === o) return { name: n, lon: d.s[i + 1]! / 1e3, lat: d.s[i + 2]! / 1e3 }; throw new Error(`${o} ${n}`); };
const ride = (o: string, s: string): FareRide => ({ stops: s.split('-').map((n) => at(n, o === '新幹線' ? 'JR' : o)), agency: o === '新幹線' ? 'JR' : o, shinkansen: o === '新幹線', train: true });
const yen = (o: string, s: string) => book.fare([ride(o, s)]).yen;

describe('運賃', () => {
  it.each([['京都-奈良', 720], ['京都-大阪', 580], ['大阪-三ノ宮', 420], ['大阪-神戸', 460], ['大阪-宝塚', 340], ['大阪-高槻', 290], ['天王寺-奈良', 510], ['JR難波-奈良', 580], ['京都-神戸', 1110], ['名古屋-刈谷', 430]])('私鉄と競う区間の割安な額 %s', (s, y) => { expect(yen('JR', s)).toBe(y); });
  it.each([['札幌-小樽', 800], ['札幌-新千歳空港', 1230], ['札幌-旭川', 3080], ['岐阜-高山', 2640], ['松山-観音寺', 2750], ['東京-新宿', 260], ['新宿-八王子', 620]])('JRの在来線 %s', (s, y) => { expect(yen('JR', s)).toBe(y); });
  it.each([['京都-東京', 8360], ['新大阪-東京', 8910], ['新大阪-博多', 9790], ['博多-熊本', 2420]])('新幹線の乗車券 %s', (s, y) => { expect(yen('新幹線', s)).toBe(y); });
  it.each([['近畿日本鉄道', '大阪難波-近鉄奈良', 680], ['近畿日本鉄道', '京都-近鉄奈良', 760], ['南海電気鉄道', '難波-関西空港', 970], ['南海電気鉄道', '難波-中百舌鳥', 350], ['名古屋鉄道', '名鉄名古屋-犬山', 630], ['名古屋鉄道', '名鉄名古屋-中部国際空港', 980], ['阪急電鉄', '大阪梅田-京都河原町', 410], ['京都市', '烏丸御池-東山', 220], ['京福電気鉄道', '四条大宮-嵐山', 250], ['東武鉄道', '浅草-東武日光', 1400]])('私鉄と地下鉄 %s %s', (o, s, y) => { expect(yen(o, s)).toBe(y); });
  it.each(['函館-五稜郭', '加古川-日岡', '北上-柳原', '鶴見-国道', '八戸-長苗代'])('路線と同じ名前の始発駅からも、線路がつながっている %s', (s) => { const f = book.fare([ride('JR', s)]); expect(f.miss).toBe(false); expect(f.yen).toBeGreaterThan(100); });
  it.each([['小田原-強羅', 770], ['強羅-早雲山', 430], ['箱根湯本-強羅-早雲山', 890], ['彫刻の森-強羅-公園下', 250]])('箱根のケーブルカーは、電車とは別の額を足す %s', (s, y) => { expect(book.fare([ride('小田急箱根', s)])).toEqual({ yen: y, miss: false }); });
  it('額の分からないケーブルカーは、電車の表で代用せず、分からないと知らせる', () => { expect(book.fare([ride('近畿日本鉄道', '鳥居前-宝山寺')])).toEqual({ yen: 0, miss: true }); });
  it('乗り継ぐと会社ごとに足し、同じ会社なら通しで数える', () => {
    expect(book.fare([ride('JR', '大阪-京都'), ride('京都市', '京都-今出川')])).toEqual({ yen: 580 + 260, miss: false });
    expect(book.fare([ride('JR', '大阪-高槻'), ride('JR', '高槻-京都')]).yen).toBe(580);
  });
  it('バスのように運賃の分からない乗り物が混ざると、そのことが分かる', () => {
    const bus: FareRide = { stops: [{ name: '京都駅前', lat: 34.986, lon: 135.759 }, { name: '清水道', lat: 34.997, lon: 135.777 }], agency: '京都市バス', shinkansen: false, train: false };
    expect(book.fare([ride('JR', '大阪-京都'), bus])).toEqual({ yen: 580, miss: true }); expect(book.fare([bus])).toEqual({ yen: 0, miss: true });
  });
  it('特定都区市内では、どの駅から乗っても中心の駅からの額になる', () => { expect(book.fare([ride('JR', '新宿-東京'), ride('新幹線', '東京-京都')]).yen).toBe(8360); });
  it('遠回りして乗っても、近郊ではいちばん短い道の額になる', () => { expect(yen('JR', '東京-上野-池袋-新宿')).toBe(260); });
});
