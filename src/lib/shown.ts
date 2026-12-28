/** 最初の表示の順番。地図の絵(drawn)、地名(shown)、見どころの順に出す */
let a: () => void = () => undefined; let b: () => void = () => undefined; let cap = 0;
/** 地図の絵が見えた。ここから見どころのデータを取りに行く */
export const mapDrawn = new Promise<void>((ok) => { a = ok; });
/** 地名まで出た。ここから重いデータの組み立てを始める */
export const mapShown = new Promise<void>((ok) => { b = ok; });
export const markShown = () => { a(); b(); };
export const markDrawn = () => { a(); clearTimeout(cap); cap = window.setTimeout(b, 2500); };
if (typeof window !== 'undefined') {
  cap = window.setTimeout(markShown, 3500); // 圏外や遅い回線で地図が出ないときも、一覧と検索は使えるようにする
  for (const e of ['focusin', 'pointerdown', 'keydown']) addEventListener(e, markShown, { once: true, capture: true }); // 触り始めたら待たない
}
