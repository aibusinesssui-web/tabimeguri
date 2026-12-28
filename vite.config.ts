import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/** 圏外で開くための sw.js に、このビルドのファイル一覧を入れる。文字のファイルは数が多いので、旅程を保存するときに読む */
const offline = (): Plugin => ({
  name: 'offline', apply: 'build',
  generateBundle(_, bundle) {
    const all = Object.keys(bundle); const fonts = all.filter((f) => f.endsWith('.woff2')); const code = all.filter((f) => /\.(?:js|css)$/.test(f));
    const core = ['./', ...code.map((f) => `./${f}`), './manifest.webmanifest', './favicon-48.png', './icon-180.png', './icon-192.png'];
    const src = readFileSync(new URL('./src/sw.js', import.meta.url), 'utf8'); const build = createHash('sha256').update(src + readFileSync(new URL('./index.html', import.meta.url), 'utf8') + all.sort().join()).digest('hex').slice(0, 12);
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: src.replace('__BUILD__', build).replace('__CORE__', JSON.stringify(core)).replace('__ASSETS__', JSON.stringify(all.map((f) => f.split('/').pop()))) });
    this.emitFile({ type: 'asset', fileName: 'fonts.json', source: JSON.stringify(fonts) });
  },
});
/** 開いてすぐピンを出せるように、場所のデータを0.2度四方の小さなファイルにも分けておく(src/lib/data.ts の loadNear が読む) */
const near = (): Plugin => ({
  name: 'near', apply: 'build',
  writeBundle(o) {
    const dir = `${o.dir}/data/near`; mkdirSync(dir, { recursive: true });
    const d = JSON.parse(readFileSync(new URL('./public/data/spots.json', import.meta.url), 'utf8')); const by = new Map<string, number[]>();
    for (let i = 0; i < d.n.length; i++) { const k = `${Math.floor(d.y[i] / 2e4)}_${Math.floor(d.x[i] / 2e4)}`; const l = by.get(k); if (l) l.push(i); else by.set(k, [i]); }
    for (const [k, l] of by) {
      const muni = [...new Set(l.map((i) => d.m[i]))]; const pick = (o?: Record<string, string>) => Object.fromEntries(l.flatMap((i, j) => (o?.[i] ? [[j, o[i]]] : []))); const col = (f: string) => l.map((i) => d[f][i]);
      writeFileSync(`${dir}/${k}.json`, JSON.stringify({ version: '', muni: muni.map((m) => d.muni[m]), n: col('n'), y: col('y'), x: col('x'), g: col('g'), m: l.map((i) => muni.indexOf(d.m[i])), f: col('f'), c: col('c'), w: pick(d.w), l: l.map((i) => d.l?.[i] ?? '0').join(''), p: pick(d.p) }));
    }
  },
});
// 相対パスにしておくと、GitHub Pages のようなサブフォルダでもそのまま動く
export default defineConfig({ base: './', plugins: [react(), offline(), near()], build: { target: 'es2022', chunkSizeWarningLimit: 1200 } });
