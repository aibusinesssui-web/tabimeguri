// 収録スポットの公式サイトのドメイン一覧を作る。functions/api/site.js は、ここにある場所だけを読む。ビルドのたびに作り直す
import { readFileSync, writeFileSync } from 'node:fs';
const read = (f) => JSON.parse(readFileSync(new URL(`../public/data/${f}`, import.meta.url), 'utf8'));
const SKIP = /(?:^|\.)(?:facebook|instagram|twitter|x|youtube|google|goo|line|wikipedia|tripadvisor|jalan|rakuten|ameblo|tiktok|linktr|yahoo|amazon|note|lit)\.(?:com|co\.jp|jp|org|ne\.jp|gl|me|net|ee|link)$/;
const hosts = new Set();
for (const u of [...Object.values(read('spots.json').w), ...read('curated.json').spots.map((s) => s.web)]) { try { const h = new URL(u).hostname.toLowerCase(); if (!SKIP.test(h)) hosts.add(h); } catch { /* サイトのない場所 */ } }
writeFileSync(new URL('../public/data/sites.txt', import.meta.url), `\n${[...hosts].sort().join('\n')}\n`);
console.log(`公式サイト ${hosts.size} 件`);
