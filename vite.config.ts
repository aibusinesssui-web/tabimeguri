import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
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
// 相対パスにしておくと、GitHub Pages のようなサブフォルダでもそのまま動く
export default defineConfig({ base: './', plugins: [react(), offline()], build: { target: 'es2022', chunkSizeWarningLimit: 1200 } });
