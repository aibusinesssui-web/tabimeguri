import { useState } from 'react';
import { BadKey, searchHp, searchRakuten } from '../lib/booking';
import { openLines } from '../lib/bus';
import { hpKey, pass, rakutenKey, readHpKey, readPass, readRakutenKey } from '../lib/keys';
import { PLAIN } from './plain';

const KYOTO = { lat: 34.9858, lon: 135.7588 };
const NG = 'キーが受け付けられませんでした。登録直後は使えるまで少しかかることがあります。'; const NET = '確認できませんでした。通信状況を見て、もう一度試してください。'; const SHAPE = 'キーの形ではないようです。英数字の並びをそのまま貼り付けてください。';
/** 保存する前に実際に呼び出し、使えるキーだけを残す */
export function ServiceSetup() {
  const word = pass.use(); const [w, setW] = useState(''); const [lines, setLines] = useState<string[]>([]);
  const hp = hpKey.use(); const rk = rakutenKey.use(); const [a, setA] = useState(''); const [app, setApp] = useState(''); const [access, setAccess] = useState('');
  const [msg, setMsg] = useState<['hp' | 'rk' | 'pass', string] | null>(null); const [busy, setBusy] = useState(false); const site = location.host;
  const check = async (at: 'hp' | 'rk', test: () => Promise<unknown>, keep: () => boolean) => {
    setBusy(true); setMsg([at, '確かめています。']);
    try { await test(); setMsg([at, keep() ? '使えることを確かめて保存しました。' : '使えますが、この端末に保存できませんでした。画面を閉じるまでは使えます。']); setA(''); setApp(''); setAccess(''); } catch (e) { setMsg([at, e instanceof BadKey ? NG : NET]); } finally { setBusy(false); }
  };
  const open = async (p: string) => {
    setBusy(true); setMsg(['pass', '確かめています。']);
    try { const l = await openLines(p); if (!l) setMsg(['pass', '合言葉が違うようです。もう一度確かめてください。']); else { const kept = pass.set(p); setLines(l); setW(''); setMsg(['pass', kept ? '合言葉を確かめて保存しました。' : '合言葉は合っていますが、この端末に保存できませんでした。画面を閉じるまでは使えます。']); } } catch { setMsg(['pass', NET]); } finally { setBusy(false); }
  };
  const said = (at: 'hp' | 'rk' | 'pass') => msg?.[0] === at && <p className="hint" role="status">{msg[1]}</p>;
  return <>
    <details className="service" id="services"><summary><span>飲食店の営業時間・予算・写真</span><em>{hp ? '設定済み' : '未設定'}</em></summary>
    {hp ? <><p className="hint">ホットペッパーのキー(末尾 {hp.slice(-4)})を使っています。食事を探すとき、見ている場所の位置がホットペッパーに送られます。</p><div className="btns"><button className="ghost" onClick={() => { hpKey.set(null); setMsg(['hp', 'キーを外しました。']); }}>キーを外す</button></div></>
      : <><p className="hint">ホットペッパーグルメの無料のキーを入れると、掲載店の営業時間、予算、写真が出て、「いま営業中」でも絞り込めます。</p>
        <details className="steps"><summary>キーの作り方</summary><ol><li><a href="https://webservice.recruit.co.jp/register/" target="_blank" rel="noreferrer">リクルートWEBサービスの登録ページ</a> で、メールアドレスを送ります。</li><li>届いたメールのリンクを開くと、キーがメールで届きます。</li><li>そのキーを下に貼り付けます。</li></ol></details>
        <form className="form" onSubmit={(e) => { e.preventDefault(); const k = readHpKey(a); if (!k) setMsg(['hp', SHAPE]); else void check('hp', () => searchHp(k, KYOTO, 0.3), () => hpKey.set(k)); }}><label><span>ホットペッパーのキー</span><input {...PLAIN} id="hp-key" value={a} onChange={(e) => setA(e.target.value)} /></label><div className="btns"><button className="solid" disabled={busy || !a.trim()}>確かめて保存</button></div></form></>}
    {said('hp')}</details>
    <details className="service"><summary><span>宿の料金・評価・空室</span><em>{rk ? '設定済み' : '未設定'}</em></summary>
    {rk ? <><p className="hint">楽天トラベルのキー(末尾 {rk.access.slice(-4)})を使っています。宿を探すとき、見ている場所の位置と泊まる日が楽天に送られます。</p><div className="btns"><button className="ghost" onClick={() => { rakutenKey.set(null); setMsg(['rk', 'キーを外しました。']); }}>キーを外す</button></div></>
      : <><p className="hint">楽天の無料のキーを入れると、楽天トラベルに載っている宿の料金、評価、写真が出て、日付と人数で空室を探せます。</p>
        <details className="steps"><summary>キーの作り方</summary><ol><li><a href="https://webservice.rakuten.co.jp/" target="_blank" rel="noreferrer">楽天ウェブサービス</a> に、楽天の会員IDでログインします。</li><li>「アプリID発行」で、アプリ名に「旅めぐり」、URLに <code>https://{site}</code> を入れます。許可するサイトを聞かれたら <code>{site}</code> を入れます。</li><li>できた「アプリケーションID」と「アクセスキー」を下に貼り付けます。</li></ol></details>
        <form className="form" onSubmit={(e) => { e.preventDefault(); const k = readRakutenKey({ app, access }); if (!k) setMsg(['rk', SHAPE]); else void check('rk', () => searchRakuten(k, KYOTO, 1), () => rakutenKey.set(k)); }}><label><span>アプリケーションID</span><input {...PLAIN} id="rk-app" value={app} onChange={(e) => setApp(e.target.value)} /></label><label><span>アクセスキー</span><input {...PLAIN} id="rk-access" value={access} onChange={(e) => setAccess(e.target.value)} /></label><div className="btns"><button className="solid" disabled={busy || !app.trim() || !access.trim()}>確かめて保存</button></div></form></>}
    {said('rk')}</details>
    <details className="service" id="closed-lines"><summary><span>公開していない路線の時刻</span><em>{word ? '設定済み' : '未設定'}</em></summary>
    {word ? <><p className="hint">{lines.length ? `${lines.join('、')}が、経路検索に出ます。` : '公式サイトが転載を断っている路線も、経路検索に出ます。'}自分と家族で使う範囲にとどめてください。</p><div className="btns"><button className="ghost" onClick={() => { pass.set(null); setLines([]); setMsg(['pass', '合言葉を外しました。']); }}>合言葉を外す</button></div></>
      : <><p className="hint">公式サイトが時刻表の転載を断っている路線は、ふだんは出しません。このアプリの持ち主の合言葉を入れた端末でだけ、経路検索に出ます。</p>
        <form className="form" onSubmit={(e) => { e.preventDefault(); const p = readPass(w); if (!p) setMsg(['pass', '合言葉の形ではないようです。英数字の並びをそのまま入れてください。']); else void open(p); }}><label><span>合言葉</span><input {...PLAIN} id="pass-word" value={w} onChange={(e) => setW(e.target.value)} /></label><div className="btns"><button className="solid" disabled={busy || !w.trim()}>確かめて保存</button></div></form></>}
    {said('pass')}</details>
    <p className="hint">キーと合言葉はこの端末だけに保存し、バックアップのファイルには含めません。</p>
  </>;
}
