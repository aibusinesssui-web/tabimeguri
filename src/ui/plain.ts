/** 名前や連絡先、住所の自動入力の候補を出さないための指定。文字を打つ欄にはすべて付ける。
 *  端末は欄の名前や説明の言葉(「名前」「住所」など)からも見当をつけるので、それらの言葉も欄のまわりに使わない */
export const PLAIN = { autoComplete: 'off', autoCorrect: 'off', autoCapitalize: 'none', spellCheck: false, 'data-form-type': 'other', 'data-lpignore': 'true', 'data-1p-ignore': 'true', 'data-bwignore': 'true' } as const;
