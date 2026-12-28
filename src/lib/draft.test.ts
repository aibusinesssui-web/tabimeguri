import { describe, expect, it } from 'vitest';
import { arrive } from './draft';

describe('開いたままの欄に、別の端末の文が届いたとき', () => {
  it('書きかけでなければ、届いた文になる', () => { expect(arrive({ now: '朝', kept: '朝' }, '9時開門', '\n')).toEqual({ now: '9時開門', kept: '9時開門' }); expect(arrive({ now: '朝', kept: '朝' }, '', '\n')).toEqual({ now: '', kept: '' }); });
  it('書きかけなら、どちらの文も残る', () => { expect(arrive({ now: '朝がよい', kept: '朝' }, '9時開門', '\n')).toEqual({ now: '9時開門\n朝がよい', kept: '9時開門' }); expect(arrive({ now: '朝がよい', kept: '朝' }, '', '\n')!.now).toBe('朝がよい'); });
  it('自分が保存した文では、欄を動かさない', () => { expect(arrive({ now: '朝が', kept: '朝' }, '朝', '\n')).toBeNull(); expect(arrive({ now: ' ', kept: ' ' }, '', '\n')).toBeNull(); });
});
