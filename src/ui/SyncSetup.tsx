import { useEffect, useRef, useState } from 'react';
import { connect, disconnect, erase, readCode, showCode, syncLink, syncNow, useSync, type Trouble } from '../lib/sync';
import { PLAIN } from './plain';

const WHY: Record<Trouble, string> = {
  setup: 'サーバー側の保存場所がまだ用意できていないため、同期は始められません。記録はこれまでどおり、この端末に残っています。', net: '通信できませんでした。つながったら自動でやり直します。', none: 'このコードの記録が見つかりませんでした。写し間違いがないか確かめてください。',
  gone: '預けた記録が別の端末から消されたため、同期を止めました。この端末の記録は残っています。', key: '預けた記録を読めませんでした。上書きを避けるため、同期を止めています。アプリを開き直しても直らなければ、同期をやめて始め直してください。', full: '預かれる件数の上限に達しています。', size: '記録が大きすぎて預けられませんでした。', space: 'この端末の保存容量が足りないため、同期できませんでした。空き容量を増やしてから、もう一度お試しください。',
};
const hm = (t: number) => { const d = new Date(t); const s = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; return new Date().toDateString() === d.toDateString() ? s : `${d.getMonth() + 1}/${d.getDate()} ${s}`; };

export function SyncSetup({ offered, onUsed }: { offered: string; onUsed: () => void }) {
  const v = useSync(); const [join, setJoin] = useState(!!offered); const [text, setText] = useState(offered ? showCode(offered) : ''); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(''); const [open, setOpen] = useState(false); const [ask, setAsk] = useState<'stop' | 'erase' | null>(null);
  const box = useRef<HTMLElement>(null); useEffect(() => { if (offered) { setJoin(true); setText(showCode(offered)); box.current?.scrollIntoView(); } }, [offered]);
  useEffect(() => { if (v.trouble === 'gone') setMsg(''); }, [v.trouble]); // 止まった後に、前の「つながりました」を残さない
  const begin = async (code: string | null) => { setBusy(true); setMsg(''); const bad = await connect(code); setBusy(false); setMsg(bad ? WHY[bad] : code ? 'つながりました。2つの端末の記録を合わせました。' : ''); if (!bad) { setJoin(false); setText(''); setOpen(!code); onUsed(); } };
  const send = async () => { const url = syncLink(v.code!); if (navigator.share) { try { await navigator.share({ url }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; } } try { await navigator.clipboard.writeText(url); setMsg('リンクをコピーしました。'); } catch { setMsg('コピーできませんでした。上のコードを写してください。'); } };
  return <section className="card-box sync" ref={box}>
    <h3>パソコンとスマホで記録をそろえる</h3>
    {v.code ? <>
      <p className="hint" role="status">{v.trouble ? WHY[v.trouble] : v.busy ? 'そろえています。' : `同期しています。最後は${hm(v.at)}にそろえました。`}</p>
      {open ? <div className="codebox"><p>別の端末で、設定のこの欄にコードを入れてください。</p><code>{showCode(v.code)}</code><button className="solid" onClick={() => void send()}>リンクで送る</button><p className="hint">このコードを知っている人は記録を見られます。自分の端末と、見せてよい相手にだけ渡してください。</p></div>
        : <button className="solid" onClick={() => setOpen(true)}>別の端末をつなぐ</button>}
      <div className="btns small"><button className="ghost" disabled={v.busy} onClick={() => { setMsg(''); void syncNow(); }}>いまそろえる</button><button className="ghost" onClick={() => { setMsg(''); setAsk('stop'); }}>やめる</button></div>
      {ask && <div className="confirm" role="alert"><p>この端末の同期をやめます。この端末の記録は残ります。</p><div className="btns"><button className="solid" onClick={() => { disconnect(); setAsk(null); setOpen(false); }}>この端末だけやめる</button><button className="ghost warn" onClick={async () => { setMsg((await erase()) ? '預けた記録を消しました。' : '預けた記録はまだ消えていません。通信できる場所で、もう一度「やめる」から消してください。'); setAsk(null); setOpen(false); }}>預けた記録も消す</button><button className="ghost" onClick={() => setAsk(null)}>続ける</button></div></div>}
    </> : <>
      <p className="hint">行きたい場所、行った記録、メモ、旅程が、つないだ端末で自動でそろいます。会員登録はいりません。記録は端末の中で暗号にしてから預けるため、サーバー側では読めません。</p>
      {v.trouble === 'gone' && <p className="hint" role="status">{WHY.gone}</p>}
      {join ? <form className="form" onSubmit={(e) => { e.preventDefault(); const c = readCode(text); if (c) void begin(c); else setMsg('コードは24文字です。別の端末に出ているコードか、送ったリンクをそのまま入れてください。'); }}>
        <label><span>別の端末のコードかリンク</span><input {...PLAIN} id="sync-code" value={text} autoCapitalize="characters" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" onChange={(e) => { setText(e.target.value); setMsg(''); }} /></label>
        <p className="hint">この端末にある記録は消えず、別の端末の記録と合わさります。</p>
        <p className="hint"><b>つなぐと、この端末の行った場所、メモ、旅程が、コードを出した相手にも見えるようになります。</b>自分の端末か、記録をすべて見せてよい相手のコードだけを使ってください。旅程を1つだけ受け取るときは、つなぐ必要はありません。</p>
        <div className="btns"><button className="solid" disabled={busy || !text.trim()}>{busy ? 'つないでいます' : 'つなぐ'}</button><button type="button" className="ghost" onClick={() => { setJoin(false); setText(''); onUsed(); }}>やめる</button></div></form>
        : <div className="btns"><button className="solid" disabled={busy} onClick={() => void begin(null)}>{busy ? '準備しています' : 'この端末から始める'}</button><button className="ghost" onClick={() => { setJoin(true); setMsg(''); }}>コードを入れる</button></div>}
    </>}
    {msg && <p className="hint" role="status">{msg}</p>}
  </section>;
}
