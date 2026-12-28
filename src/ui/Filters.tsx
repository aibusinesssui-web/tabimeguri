import type { Genre } from '../lib/types';
import { GROUPS } from '../lib/types';
import { EMPTY_FILTER, RADII, type Filter, type Renown } from '../lib/filter';
import type { What } from '../lib/places';
import { SHOP_COLOR } from './colors';
import { GroupIcon, ShopIcon } from './icons';

const RENOWN: [Renown, string][] = [['all', 'すべて'], ['known', '有名どころ'], ['hidden', '穴場だけ']];

export function Filters({ f, set, genres, count, locating, geoError, onDone, onFind }: {
  f: Filter; set: (p: Partial<Filter>) => void; genres: Genre[]; count: number; locating: boolean; geoError: string | null; onDone: () => void; onFind: (w: What) => void;
}) {
  const shown = GROUPS.filter((g) => !f.groups.length || f.groups.includes(g.id));
  const toggle = (id: string) => set({ genres: f.genres.includes(id) ? f.genres.filter((x) => x !== id) : [...f.genres, id] });
  return (
    <div className="filters">
      <fieldset><legend>さがすもの</legend>
        <div className="groups flat">
          {([['food', '食事'], ['inn', '宿']] as const).map(([w, l]) => <button key={w} style={{ '--c': SHOP_COLOR[w] } as React.CSSProperties} onClick={() => onFind(w)}><ShopIcon k={w} size={17} />{l}</button>)}
          {GROUPS.map((g) => { const on = f.groups.includes(g.id); return <button key={g.id} aria-pressed={on} style={{ '--c': `var(--g-${g.id})` } as React.CSSProperties} onClick={() => set({ groups: on ? f.groups.filter((x) => x !== g.id) : [...f.groups, g.id] })}><GroupIcon g={g.id} size={17} />{g.label}</button>; })}
        </div>
      </fieldset>
      <fieldset><legend>距離</legend>
        <div className="seg wrap">
          <button aria-pressed={f.radiusKm === null} onClick={() => set({ radiusKm: null })}>指定なし</button>
          {RADII.map((r) => <button key={r} aria-pressed={f.radiusKm === r} onClick={() => set({ radiusKm: r })}>{r}km</button>)}
        </div>
        {f.radiusKm !== null && <>
          <div className="seg two">
            <button aria-pressed={f.origin === 'me'} onClick={() => set({ origin: 'me' })}>現在地から</button>
            <button aria-pressed={f.origin === 'center'} onClick={() => set({ origin: 'center' })}>地図の中心から</button>
          </div>
          {f.origin === 'me' && locating && <p className="hint" role="status">現在地を調べています</p>}
          {f.origin === 'me' && geoError && <p className="hint warn" role="alert">{geoError}</p>}
        </>}
      </fieldset>
      <fieldset><legend>知名度</legend>
        <div className="seg">{RENOWN.map(([k, l]) => <button key={k} aria-pressed={f.renown === k} onClick={() => set({ renown: k })}>{l}</button>)}</div>
      </fieldset>
      <fieldset><legend>細かいジャンル</legend>
        {shown.map((g) => (
          <div className="gset" key={g.id}>
            <h4 style={{ color: `var(--g-${g.id})` }}><GroupIcon g={g.id} size={17} />{g.label}</h4>
            <div className="chips">{genres.filter((x) => x.group === g.id).map((x) => <button key={x.id} className="chip" aria-pressed={f.genres.includes(x.id)} onClick={() => toggle(x.id)}>{x.label}</button>)}</div>
          </div>
        ))}
      </fieldset>
      <label className="switch"><input id="hide-been" type="checkbox" checked={f.hideBeen} onChange={(e) => set({ hideBeen: e.target.checked })} /><span>行ったことがある場所を隠す</span></label>
      <div className="foot">
        <button className="ghost" onClick={() => set({ ...EMPTY_FILTER, text: f.text })}>条件をすべて外す</button>
        <button className="solid" onClick={onDone}>{count.toLocaleString('ja-JP')}件を見る</button>
      </div>
    </div>
  );
}
