import { useState } from 'react';
import { parseKey, setGoogleKey, showGoogle, useGoogleKey } from '../lib/google';
import { PLAIN } from './plain';

const TRY = { view: 'route', name: '清水寺', to: { lat: 34.9949, lon: 135.785 }, from: { lat: 34.9858, lon: 135.7588 }, fromName: '京都駅', mode: 'transit' } as const;
export function GoogleSetup() {
  const key = useGoogleKey(); const [text, setText] = useState(''); const [msg, setMsg] = useState(''); const site = `${location.origin}/*`;
  const save = () => {
    const k = parseKey(text); if (!k) { setMsg('キーの形ではないようです。英数字の並びをそのまま貼り付けてください。'); return; }
    setMsg(setGoogleKey(k) ? 'キーを保存しました。' : 'この端末に保存できませんでした。画面を閉じるまでは使えます。'); setText('');
  };
  return <details className="service"><summary><span>電車・バスとストリートビュー</span><em>{key ? '設定済み' : '未設定'}</em></summary>
    {key ? <>
      <p className="hint">Googleのキー(末尾 {key.slice(-4)})を使っています。経路を開くと、出発地と行き先の位置がGoogleに送られます。</p>
      <div className="btns"><button className="solid" onClick={() => showGoogle({ ...TRY })}>京都駅から清水寺で試す</button><button className="ghost" onClick={() => { setGoogleKey(null); setMsg('キーを外しました。経路はGoogleマップで開きます。'); }}>キーを外す</button></div>
    </> : <>
      <p className="hint">Googleの埋め込み地図のキーを入れると、経路とストリートビューがアプリの中で開きます。入れるまでは、Googleマップが別に開きます。</p>
      <details className="steps"><summary>キーの作り方</summary><ol>
        <li><a href="https://console.cloud.google.com/apis/library/maps-embed-backend.googleapis.com" target="_blank" rel="noreferrer">Google Cloud の Maps Embed API</a> を開き、プロジェクトを作って「有効にする」を押します。支払い情報の登録を求められます。</li>
        <li><a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noreferrer">認証情報</a> で「認証情報を作成」から「APIキー」を選びます。</li>
        <li>「APIの制限」で <b>Maps Embed API だけ</b> を選びます。有料のサービスに使われるのを防ぐためです。</li>
        <li>「アプリケーションの制限」で「ウェブサイト」を選び、<code>{site}</code> を加えます。</li>
        <li>できたキーを下に貼り付けます。</li>
      </ol></details>
      <form className="form" onSubmit={(e) => { e.preventDefault(); save(); }}><label><span>Googleのキー</span><input {...PLAIN} id="google-key" value={text} placeholder="AIza…" onChange={(e) => { setText(e.target.value); setMsg(''); }} /></label>
        <div className="btns"><button className="solid" type="submit" disabled={!text.trim()}>保存</button></div></form>
    </>}
    {msg && <p className="hint" role="status">{msg}</p>}
    <p className="hint">キーはこの端末だけに保存し、バックアップのファイルには含めません。</p>
  </details>;
}
