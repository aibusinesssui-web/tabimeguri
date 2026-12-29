import type { Level } from '../lib/address';
import { useMemo, useRef, useState } from 'react';
import type { Dataset } from '../lib/data';
import { learnTaste } from '../lib/suggest';
import { PACE_KMH } from '../lib/trip';
import { ServiceSetup } from './ServiceSetup';
import { GoogleSetup } from './GoogleSetup';
import { SyncSetup } from './SyncSetup';
import { useSync } from '../lib/sync';
import { actions, parseState, today, useStore, type Own, type Settings as S } from '../lib/store';
import type { OwnKind } from '../lib/own';
import type { LatLon } from '../lib/types';
import { OwnPlaces } from './Own';

async function exportFile(json: string) {
  const name = `tabimeguri-${today()}.json`;
  const file = new File([json], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: '旅めぐりの記録' }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** 時刻表を公開しているバスの会社や市町村。開いたときだけ読む */
const CC = { 'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/deed.ja', 'CC BY 2.1 JP': 'https://creativecommons.org/licenses/by/2.1/jp/', 'CC BY-SA 2.1 JP': 'https://creativecommons.org/licenses/by-sa/2.1/jp/', 'CC0 1.0': 'https://creativecommons.org/publicdomain/zero/1.0/deed.ja' };
function BusFeeds() {
  const [l, setL] = useState<{ at: string; feeds: { n: string; o: string; l: string; u: string; b?: string }[] } | null | undefined>(undefined);
  const load = () => { if (l === undefined) void fetch('/data/bus/feeds.json').then((r) => (r.ok ? r.json() : null)).then(setL, () => setL(null)); };
  return <details className="feeds" onToggle={(e) => { if (e.currentTarget.open) load(); }}><summary>会社や市町村の一覧</summary>
    {l === null ? <p>一覧を読み込めませんでした。</p> : l ? <><p>{l.at.replaceAll('-', '.')}に取得。使用条件は {Object.entries(CC).map(([k, u], i) => <span key={k}>{i ? '、' : ''}<a href={u} target="_blank" rel="noreferrer">{k}</a></span>)}</p><ul>{[...new Map(l.feeds.map((f) => [`${f.n}${f.o}`, f])).values()].map((f) => <li key={f.n + f.o}>{/^https?:/.test(f.u) ? <a href={f.u} target="_blank" rel="noreferrer">{f.n}</a> : f.n}({f.n === f.o ? '' : `${f.o}、`}{f.b ? `${f.b}、` : ''}{f.l})</li>)}</ul></> : <p>読み込み中</p>}
  </details>;
}

export function Settings({ ds, offered, onUsed, me, locating, onLocate, onOwn, onMap }: { ds: Dataset; offered: string; onUsed: () => void; me: LatLon | null; locating: boolean; onLocate: (then: (p: LatLon) => void) => void; onOwn: (o: Own, check?: boolean | Level) => void; onMap: (k: OwnKind) => void }) {
  const syncing = !!useSync().code;
  const st = useStore(); const input = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState(''); const [pending, setPending] = useState<ReturnType<typeof parseState>>(null);
  const [clearing, setClearing] = useState(false);
  const marks = Object.keys(st.marks).length;
  const likes = useMemo(() => (st.settings.learn ? Object.entries(learnTaste(st.signals, ds.genreOf).genre).filter((e) => e[1] >= 0.3).sort((a, b) => b[1] - a[1]).slice(0, 3).map((e) => ds.genreOf.get(e[0])!.label).join('、') : ''), [st.signals, st.settings.learn, ds]);
  const theme: [S['theme'], string][] = [['auto', '自動'], ['light', '明るい'], ['dark', '暗い']];
  const pick = async (f: File | undefined) => {
    if (!f) return;
    let s: ReturnType<typeof parseState> = null;
    try { s = parseState(JSON.parse(await f.text())); } catch { /* 下で知らせる */ }
    setPending(s); setMsg(s ? '' : 'このファイルは、旅めぐりのバックアップとして読めませんでした。');
  };
  return (
    <div className="settings">
      <section className="card-box"><h3>自宅などの登録</h3><OwnPlaces only me={me} locating={locating} onLocate={onLocate} onOpen={onOwn} onMap={onMap} /></section>
      <SyncSetup offered={offered} onUsed={onUsed} />
      <section className="card-box">
      <h3>画面の明るさ</h3>
      <div className="seg">{theme.map(([k, l]) => <button key={k} aria-pressed={st.settings.theme === k} onClick={() => actions.setting({ theme: k })}>{l}</button>)}</div>
      </section>
      <section className="card-box">
      <h3>歩く速さ</h3>
      <div className="seg">{([['slow', 'ゆっくり'], ['normal', 'ふつう'], ['fast', '速い']] as const).map(([k, l]) => <button key={k} aria-pressed={st.settings.pace === k} onClick={() => actions.setting({ pace: k })}>{l}</button>)}</div>
      <p className="hint">旅程の徒歩の時間に使います。いまは時速{PACE_KMH[st.settings.pace]}kmで計算しています。</p>
      </section>
      <section className="card-box"><h3>ほかのサービスとつなぐ</h3>
        <GoogleSetup />
        <ServiceSetup />
      </section>
      <section className="card-box">
      <h3>好みの学習</h3>
      <label className="switch"><input id="learn" type="checkbox" checked={st.settings.learn} onChange={(e) => actions.setting({ learn: e.target.checked })} /><span>見た場所や保存した場所から好みを学習する</span></label>
      <p className="hint">{syncing ? '記録は、暗号にしたうえで同期している端末にも入ります。' : '記録はこの端末の中だけに保存され、外部には送られません。'}いまの記録は{st.signals.length.toLocaleString('ja-JP')}件です。旅程の「おすすめの巡り方」に使います。{likes && `いまの好みは、${likes}です。`}</p>
      {st.signals.length > 0 && !clearing && <button className="ghost" onClick={() => setClearing(true)}>学習の記録を消す</button>}
      {clearing && <div className="confirm" role="alert"><p>学習の記録{st.signals.length.toLocaleString('ja-JP')}件を消します。元には戻せません。「行きたい」「行った」とメモは残ります。{syncing && '同期している端末の学習の記録も消えます。'}</p><div className="btns"><button className="solid" onClick={() => { actions.clearLearning(); setClearing(false); }}>記録を消す</button><button className="ghost" onClick={() => setClearing(false)}>やめる</button></div></div>}
      </section>
      <section className="card-box">
      <h3>バックアップ</h3>
      <p className="hint">保存した{marks.toLocaleString('ja-JP')}か所の記録と{st.trips.length}件の旅程、自宅やピン、号車のメモ、登録した路線は、{syncing ? 'つないだ端末のそれぞれにあります。念のための控えとして書き出せます。' : 'この端末のブラウザの中にあります。機種変更や、ブラウザのデータ削除に備えてときどき書き出してください。'}{!!(st.own?.length || st.lines?.length) && 'ファイルには自宅などの位置や、よく使う路線も入るので、人には渡さないでください。'}</p>
      <div className="btns"><button className="solid" onClick={() => void exportFile(JSON.stringify(st))}>書き出す</button><button className="ghost" onClick={() => input.current?.click()}>読み込む</button></div>
      <input ref={input} id="restore" type="file" accept="application/json,.json" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
      {pending && <div className="confirm" role="alert"><p>いまの記録{marks}か所と旅程{st.trips.length}件を、ファイルの記録{Object.keys(pending.marks).length}か所と旅程{pending.trips.length}件に置き換えます。{pending.own && `自宅やピンも、ファイルの${pending.own.length}件に置き換わります。`}{syncing && '同期している端末の記録も、同じ内容に置き換わります。この端末だけに読み込むときは、先に同期をやめてください。'}</p><div className="btns"><button className="solid" onClick={() => { const ok = actions.restore(pending); setPending(null); setMsg(ok ? '読み込みました。' : ''); }}>置き換える</button><button className="ghost" onClick={() => setPending(null)}>やめる</button></div></div>}
      {msg && <p className="hint" role="status">{msg}</p>}
      </section>
      <section className="card-box">
      <h3>データと出典</h3>
      <p className="hint">収録スポットは{ds.spots.length.toLocaleString('ja-JP')}か所(うち厳選{ds.curatedCount}か所)、データの版は{ds.version.replaceAll('-', '.')}です。地図、航空写真、説明、写真は、表示のたびに最新のものを読み込みます。</p>
      <ul className="credits">
        <li><a href="https://docs.overturemaps.org/attribution/" target="_blank" rel="noreferrer">Overture Maps Foundation</a> スポット、飲食店、宿、全国の場所の検索</li>
        <li><a href="https://qrank.toolforge.org/" target="_blank" rel="noreferrer">QRank</a>、<a href="https://ja.wikipedia.org/" target="_blank" rel="noreferrer">ウィキペディア</a> 検索の並び順(よく知られているか)と別の呼び名</li>
        <li><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a> 地図、駅、自然物、店、営業時間、支払い方法(ODbL)</li>
        <li><a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a> 地図の配信</li>
        <li><a href="https://transitous.org/sources/" target="_blank" rel="noreferrer">Transitous</a> 電車とバスの時刻表、経路。調べるときに、出発地と目的地の位置を送ります(自宅などは約100mの範囲にぼかします)</li>
        <li><a href="https://gtfs-data.jp/" target="_blank" rel="noreferrer">GTFSデータリポジトリ</a>と、バス会社や市町村、都道府県が公開しているデータ 上に入っていないバスの時刻表と運賃を加工。探すのに<a href="https://github.com/transitland/transitland-atlas" target="_blank" rel="noreferrer">Transitland</a>の一覧(CC BY 4.0)を使用。公開データのないケーブルカーなどは、各社の公式サイトで確かめて入力<BusFeeds /></li>
        <li><a href="https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2024.html" target="_blank" rel="noreferrer">国土数値情報(鉄道データ)</a>(国土交通省)を加工 鉄道の路線名、駅の間の距離(CC BY 4.0)</li>
        <li><a href="https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-P11-2022.html" target="_blank" rel="noreferrer">国土数値情報(バス停留所データ、2022年)</a>(国土交通省)を加工 まだ時刻表を載せていないバスの案内(CC BY 4.0)</li>
        <li><a href="https://github.com/Subara3/manabi-no-unchin" target="_blank" rel="noreferrer">まなびの運賃</a>(Subara3、CC BY 4.0)を加工 私鉄や地下鉄の運賃表。<a href="https://www.swa785.net/pub/mars/" target="_blank" rel="noreferrer">MARS for Windows</a>(SWA) JRの営業キロ。運賃はこれらをもとに計算した目安です</li>
        <li><a href="https://ja.wikipedia.org/" target="_blank" rel="noreferrer">ウィキペディア</a>の各駅の記事を加工 ふだん使われている番線の一覧(<a href="https://creativecommons.org/licenses/by-sa/4.0/deed.ja" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>)。加工した一覧も同じ条件で使えます</li>
        <li><a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noreferrer">国土地理院</a> 航空写真、住所の検索</li>
        <li><a href="https://github.com/geolonia/japanese-addresses-v2" target="_blank" rel="noreferrer">Geolonia 住所データ</a> 番号までの住所の位置(アドレス・ベース・レジストリ(デジタル庁)をもとに株式会社Geoloniaが作成、CC BY 4.0)</li>
        <li><a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noreferrer">Terrain Tiles</a> 山の起伏(<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noreferrer">もとの標高データ</a>)</li>
        <li><a href="https://www.naturalearthdata.com/" target="_blank" rel="noreferrer">Natural Earth</a> スタンプ帳の日本地図</li>
        <li><a href="https://cloudless.eox.at" target="_blank" rel="noreferrer">EOxCloudless</a> 縮小時の衛星写真。by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2020)、CC BY-NC-SA 4.0。明るさを調整しています</li>
        <li><a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Weather data by Open-Meteo.com</a> 天気予報(CC BY 4.0、言い回しを要約)</li>
        <li><a href="https://ja.wikipedia.org/" target="_blank" rel="noreferrer">Wikipedia</a> と <a href="https://commons.wikimedia.org/" target="_blank" rel="noreferrer">Wikimedia Commons</a> 説明と写真(CC BY-SA ほか、写真ごとに表示)</li>
      </ul>
      <p className="hint">このアプリの作り方(ソースコード)は<a href="https://github.com/aibusinesssui-web/tabimeguri" target="_blank" rel="noreferrer">GitHub</a>で公開しています。連絡も、そこの Issues へお願いします。</p>
      </section>
    </div>
  );
}
