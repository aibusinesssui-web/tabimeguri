import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'maplibre-gl/dist/maplibre-gl.css';
import './ui/app.css';
import { mapShown } from './lib/shown';
import { App } from './ui/App';

document.addEventListener('touchstart', () => undefined, { passive: true }); // iPhoneのSafariで、押した瞬間の見た目(:active)を働かせる
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
void import('./ui/fonts').catch(() => undefined);

// 圏外でも開けるようにする。開発中は、直した内容が古いままにならないよう使わない
if (import.meta.env.PROD && 'serviceWorker' in navigator) void mapShown.then(() => setTimeout(() => { navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => undefined); }, 2500)); // 地図と見どころを読み終えてから。先に始めると、控えを取る通信が地図の邪魔をする
