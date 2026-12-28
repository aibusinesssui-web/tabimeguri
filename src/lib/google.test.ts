import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { embedRoute, embedStreet, parseKey } from './google';
import { googleRoute } from './links';

const KEY = `AIza${'x'.repeat(35)}`; const A = { lat: 34.98, lon: 135.75 }; const B = { lat: 34.99, lon: 135.78 };
describe('Google の埋め込み', () => {
  it('キーの前後の空白やURLごとの貼り付けを受け付け、違うものは断る', () => {
    expect(parseKey(` ${KEY}\n`)).toBe(KEY); expect(parseKey(`https://www.google.com/maps/embed/v1/place?key=${KEY}&q=a`)).toBe(KEY);
    for (const x of ['', 'てすと', 'short', `${KEY} ${KEY}`, `${KEY}&mode=x`]) expect(parseKey(x)).toBeNull();
  });
  it('経路は座標でも駅名でも出発できる', () => {
    const u = new URL(embedRoute(KEY, A, B, 'transit')); expect(u.pathname).toBe('/maps/embed/v1/directions');
    expect(Object.fromEntries(u.searchParams)).toMatchObject({ key: KEY, origin: '34.98,135.75', destination: '34.99,135.78', mode: 'transit', language: 'ja' });
    expect(u.searchParams.get('maptype')).toBeNull(); expect(new URL(embedRoute(KEY, A, B, 'transit', true)).searchParams.get('maptype')).toBe('satellite');
    expect(new URL(embedRoute(KEY, '京都駅&mode=driving', B, 'walking')).searchParams.get('mode')).toBe('walking');
    expect(new URL(embedStreet(KEY, B)).searchParams.get('location')).toBe('34.99,135.78');
    expect(new URL(googleRoute(B, 'transit', undefined, '京都駅')).searchParams.get('origin')).toBe('京都駅');
  });
  it('公開時の通信制限が埋め込みを許している', () => { expect(readFileSync('public/_headers', 'utf8')).toContain('frame-src https://www.google.com;'); });
});
