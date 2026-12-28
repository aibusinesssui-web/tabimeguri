import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { canPay, hoursText, isHoliday, nowText, openAt, parseHours, payText } from './hours';
import type { RawTile } from './places';

const at = (d: string, t = '12:00') => new Date(`${d}T${t}:00`); const h = (s: string) => parseHours(s)!; const now = (s: string, d: string, t: string) => nowText(openAt(h(s), at(d, t)));
describe('営業時間', () => {
  it('昼と夜に分かれた店、定休日、祝日', () => {
    const s = 'Mo,We-Fr 11:30-14:00,17:00-22:00; Sa,Su,PH 11:00-22:00; Tu off';
    expect(hoursText(h(s))).toEqual([['月・水〜金', '11:30〜14:00、17:00〜22:00'], ['土・日・祝', '11:00〜22:00'], ['火', '休み']]);
    expect(now(s, '2027-01-06', '12:00')).toBe('営業中、14:00まで'); expect(now(s, '2027-01-06', '15:00')).toBe('時間外、17:00から'); expect(now(s, '2027-01-06', '22:00')).toBe('営業時間外'); expect(now(s, '2027-01-05', '12:00')).toBe('営業時間外'); expect(now(s, '2027-01-11', '15:00')).toBe('営業中、22:00まで');
  });
  it('日をまたぐ店は、夜中も前の日の続きとして開いている', () => { const s = 'Mo-Sa 18:00-02:00'; expect(now(s, '2027-01-10', '01:30')).toBe('営業中、2:00まで'); expect(now(s, '2027-01-11', '01:30')).toBe('時間外、18:00から'); expect(hoursText(h(s))[0]).toEqual(['月〜土', '18:00〜翌2:00']); expect(now(s, '2027-01-08', '20:00')).toBe('営業中、翌2:00まで'); });
  it('季節で変わる時間と、年末年始の休み', () => {
    const s = 'Apr-Oct 09:00-17:00; Nov-Mar 09:00-16:00; Dec 29-Jan 3 off'; expect(now(s, '2027-06-01', '16:30')).toBe('営業中、17:00まで'); expect(now(s, '2027-02-01', '16:30')).toBe('営業時間外'); expect(now(s, '2027-01-02', '10:00')).toBe('営業時間外'); expect(now(s, '2027-01-04', '10:00')).toBe('営業中、16:00まで');
    expect(hoursText(h(s))).toEqual([['4〜10月', '9:00〜17:00'], ['11〜3月', '9:00〜16:00'], ['12月29日〜1月3日', '休み']]);
  });
  it('第何曜日の休み、24時間、終わりのない時間', () => { const s = '10:00-18:00; We[2,4] off'; expect(now(s, '2027-01-13', '11:00')).toBe('営業時間外'); expect(now(s, '2027-01-20', '11:00')).toBe('営業中、18:00まで'); expect(hoursText(h(s))[1]).toEqual(['第2・4水曜', '休み']); expect(now('24/7', '2027-01-01', '03:00')).toBe('営業中'); expect(now('17:00+', '2027-01-05', '23:00')).toBe('営業中'); });
  it('確かに読めないものは使わない', () => { for (const s of ['11:00-', '"不定休"', 'Mo-Fr', 'sunrise-sunset', 'Mo off', '店による', '10:00-19:00 "売り切れまで"']) expect(parseHours(s)).toBeNull(); });
  it('祝日。振り替えと、はさまれた日も', () => { for (const d of ['2027-01-01', '2027-01-11', '2027-03-21', '2027-03-22', '2026-09-22', '2027-09-23', '2026-05-06']) expect(isHoliday(at(d))).toBe(true); for (const d of ['2027-01-04', '2027-03-23', '2026-12-28', '2027-06-01']) expect(isHoliday(at(d))).toBe(false); });
});
describe('決済方法', () => {
  it('使えるものだけを並べ、現金だけの店はそう書く', () => { expect(payText('CIPQM')).toBe('クレジットカード、交通系IC、PayPay、ほかのコード決済、現金'); expect(payText('cM')).toBe('現金のみ'); expect(payText('M')).toBe('現金'); expect(payText('c')).toBe('クレジットカードは使えません'); });
  it('条件に合うか', () => { expect(canPay('Cq', 'card')).toBe(true); expect(canPay('Cq', 'code')).toBe(false); expect(canPay('E', 'ic')).toBe(true); expect(canPay(undefined, 'card')).toBe(false); });
});
it('配信しているデータの営業時間と決済方法は、すべて画面側でも読める', () => {
  const D = 'public/data/shops/'; const bad: string[] = []; let n = 0; const see = (s: string) => { n++; const x = parseHours(s); if (!x || hoursText(x).some((r) => /undefined|NaN/.test(r.join()))) bad.push(s); };
  for (const f of readdirSync(D)) if (f !== 'index.json') { const t = JSON.parse(readFileSync(D + f, 'utf8')) as RawTile; for (const x of Object.values(t.h ?? {})) see(x[0]); for (const p of Object.values(t.p ?? {})) if (/undefined/.test(payText(typeof p === 'string' ? p : p[0]))) bad.push(String(p)); }
  for (const x of Object.values(JSON.parse(readFileSync('public/data/hours.json', 'utf8')) as Record<string, string[]>)) if (x[0]) see(x[0]);
  expect(bad).toEqual([]); expect(n).toBeGreaterThan(20000);
}, 60_000);
