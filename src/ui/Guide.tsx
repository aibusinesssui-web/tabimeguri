import { useEffect, useMemo, useRef, useState } from 'react';
import { formatDistance } from '../lib/geo';
import { callAt, nextTurns, placeOn, restOf, roughly, speech, strayed, track, turnName, type Place, type Track } from '../lib/guide';
import type { Move, Path } from '../lib/road';
import { clock, duration } from '../lib/trip';
import type { LatLon } from '../lib/types';
import { IconMute, IconSound, IconStraight, IconTurn } from './icons';
import type { Me } from './MapView';

const VOICE = 'tabimeguri:voice';
const wantsVoice = () => { try { return localStorage.getItem(VOICE) !== 'off'; } catch { return true; } };
export function say(text: string) {
  if (!wantsVoice() || !('speechSynthesis' in window)) return;
  try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = 'ja-JP'; speechSynthesis.speak(u); } catch { /* 声が出せなくても、画面の案内は続ける */ }
}
/** 案内の間は、画面が自動で消えないようにする */
function useAwake(on: boolean) {
  useEffect(() => {
    if (!on || !navigator.wakeLock) return; let lock: WakeLockSentinel | null = null; let live = true;
    const get = () => { if (document.visibilityState === 'visible') navigator.wakeLock.request('screen').then((l) => { if (live) lock = l; else void l.release(); }).catch(() => undefined); };
    get(); document.addEventListener('visibilitychange', get); return () => { live = false; document.removeEventListener('visibilitychange', get); void lock?.release().catch(() => undefined); };
  }, [on]);
}

export interface Guide { t: Track; s: Place; left: number; min: number; off: boolean; arrived: boolean; rest: [number, number][] }
/** 現在地が届くたびに、残りと次の曲がり角を求める。道を外れたら引き直しを頼む */
export function useGuide(on: boolean, path: Path | null, from: LatLon | null, me: Me | null, mode: Move, minutes: (p: Path) => number, reroute: (p: LatLon) => void): Guide | null {
  useAwake(on); const [g, setG] = useState<Guide | null>(null);
  const kept = useRef<{ path: Path; t: Track; lead: number } | null>(null); const last = useRef<number | null>(null); const stray = useRef({ n: 0, since: 0, asked: 0 }); const told = useRef(''); const done = useRef(false);
  useEffect(() => { if (!on) { kept.current = null; last.current = null; stray.current = { n: 0, since: 0, asked: 0 }; told.current = ''; done.current = false; setG(null); } }, [on]);
  useEffect(() => {
    if (!on || !me) return;
    // 引き直している間は、前の道順のまま続ける
    if (path && kept.current?.path !== path) { const t = track(path); kept.current = { path, t, lead: from ? placeOn(t, from, 0).off : 0 }; last.current = null; told.current = ''; stray.current.n = 0; }
    const k = kept.current; if (!k) return; const s = placeOn(k.t, me, last.current); const now = Date.now(); const st = stray.current;
    const off = strayed(s.off, s.along, me.accuracy, mode, k.lead); const left = Math.max(0, k.t.total - s.along);
    if (off && !done.current) {
      if (!st.n++) st.since = now;
      if (st.n >= 3 && now - st.since > 3500 && now - st.asked > 12_000) { st.asked = now; st.n = 0; say('道を外れたので、引き直します'); reroute({ lat: me.lat, lon: me.lon }); }
    } else { st.n = 0; last.current = s.along; }
    if (!off && !done.current) {
      if (left < (mode === 'car' ? 45 : 22)) { done.current = true; say('目的地の近くです。案内を終わります'); }
      else { const n = nextTurns(k.t, s.along)[0]; const d = n ? n.at - s.along : 0; const c = n && callAt(mode, d); const key = n && c ? `${Math.round(n.at)}:${c.step}` : ''; if (n && c && key !== told.current) { told.current = key; say(speech(n.angle, d, c.last)); } }
    }
    setG({ t: k.t, s, left, min: Math.max(1, Math.ceil((minutes(k.path) * left) / Math.max(1, k.t.total))), off, arrived: done.current, rest: restOf(k.t, s) });
  }, [on, path, me]);
  return on ? g : null;
}

/** 次に曲がる所。経路の欄と入れ替わりで、地図の上に大きく出す */
export function TurnBar({ g, name, trouble }: { g: Guide | null; name: string; trouble: string }) {
  const [voice, setVoice] = useState(wantsVoice);
  const [a, b] = useMemo(() => (g ? nextTurns(g.t, g.s.along) : []), [g]); const d = g && a ? Math.max(0, a.at - g.s.along) : 0;
  const text = !g ? { big: '現在地を確かめています', small: '' } : g.arrived ? { big: '目的地の近くです', small: name } : g.off ? { big: '道から外れています', small: '線のある所へ戻るか、そのまま進むと引き直します' }
    : a ? { big: roughly(d), small: turnName(a.angle) } : { big: roughly(g.left), small: `道なりに進むと${name}` };
  return <div className="turn-bar">
    <span className="turn">{g && !g.off && !g.arrived && a ? <IconTurn angle={a.angle} /> : <IconStraight size={38} />}</span>
    <div className="turn-main" role="status"><b>{text.big}</b>{text.small && <span>{text.small}</span>}{trouble ? <small>{trouble}</small> : g && !g.off && !g.arrived && a && b && b.at - a.at < 120 && <small>すぐあとに{turnName(b.angle)}</small>}</div>
    <button className="icon" aria-label={voice ? '声の案内を止める' : '声の案内を出す'} aria-pressed={voice} onClick={() => { const v = !voice; setVoice(v); try { localStorage.setItem(VOICE, v ? 'on' : 'off'); } catch { /* 今回だけ切り替わる */ } if (v) say('声で案内します'); else window.speechSynthesis?.cancel(); }}>{voice ? <IconSound /> : <IconMute />}</button>
  </div>;
}
export function GuideHead({ g, onEnd }: { g: Guide | null; onEnd: () => void }) {
  const [now, setNow] = useState(() => new Date()); useEffect(() => { const t = setInterval(() => setNow(new Date()), 20_000); return () => clearInterval(t); }, []);
  return <div className="count route-head"><h1>{!g ? '案内の準備中' : g.arrived ? '到着' : `残り${duration(g.min)}`}</h1>{g && !g.arrived && <p><b>{formatDistance(g.left / 1000)}</b>、{clock(now.getHours() * 60 + now.getMinutes() + g.min)}ごろ着</p>}<button className="end-guide" onClick={onEnd}>終える</button></div>;
}
