/** 表記ゆれを吸収した検索用の文字列(全半角、大小文字、カタカナ/ひらがな、記号) */
export function normalize(s: string): string {
  return s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[\s・･,、。「」『』()[\]【】〈〉《》\-‐~~'’]/g, '')
    .replace(/[ゖ]/g, 'け')
    .replace(/[ゕ]/g, 'か')
    .replace(/嚴/g, '厳')
    .replace(/瀧/g, '滝')
    .replace(/圓/g, '円')
    .replace(/國/g, '国')
    .replace(/彌/g, '弥')
    .replace(/[燈]/g, '灯');
}

export const searchTerms = (q: string): string[] =>
  q.split(/[\s ]+/).map(normalize).filter(Boolean);
