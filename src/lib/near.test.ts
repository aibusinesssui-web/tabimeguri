import { describe, expect, it } from 'vitest';
import { cellsOf } from './data';

describe('開いてすぐ読む範囲', () => {
  it('見えている範囲にかかる区画だけを選ぶ', () => {
    expect(cellsOf({ south: 34.99, north: 35.01, west: 135.76, east: 135.79 })).toEqual(['174_678', '175_678']);
  });
  it('広すぎるときは読まない', () => { expect(cellsOf({ south: 33, north: 36, west: 134, east: 137 })).toEqual([]); });
});
