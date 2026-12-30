// Build script for the Jyutping extension.
// Bundles ES modules under src/ into the flat files the extension loads
// (content.js at the repo root, referenced by manifest.json).
//
// Usage:
//   node build.mjs           one-off build
//   node build.mjs --watch   rebuild on change

import * as esbuild from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
import { EDITIONS, renderClothSvg, renderPaperSvg, clothAssetPath, paperAssetPath } from './bookcloth-editions.js';

// 書布主題材質：由 bookcloth-editions.js（與 app 的 bookcloth.dart 同源）生成 6 款 × 淺 / 深布面與兩種紙紋。
// 以擴展內的檔案（web_accessible_resources）提供，網頁的 CSP 不會攔截。
function generateBookclothAssets() {
  mkdirSync('assets/bookcloth', { recursive: true });
  for (const e of EDITIONS) {
    for (const surface of ['light', 'dark']) writeFileSync(clothAssetPath(e.id, surface), renderClothSvg(e, surface));
  }
  for (const surface of ['light', 'dark']) writeFileSync(paperAssetPath(surface), renderPaperSvg(surface));
  console.log(`[build] bookcloth assets -> assets/bookcloth/（${EDITIONS.length * 2 + 2} 個）`);
}
generateBookclothAssets();

const watch = process.argv.includes('--watch');

/** @type {esbuild.BuildOptions} */
const common = {
  bundle: true,
  format: 'iife',
  target: 'chrome110',
  charset: 'utf8',
  // Keep output readable: the extension ships unbundled-looking source and
  // it is reviewed by the Chrome Web Store. No minification.
  minify: false,
  legalComments: 'inline',
  logLevel: 'info',
};

const targets = [
  { in: 'src/content/index.js', out: 'content.js' },
  // 普通話離線釋義助手：供 wordbook.js / spelling.js（非模組腳本）以全域 JyutZhTranslations 使用
  { in: 'src/content/zh-translations.js', out: 'zh-translations.js', globalName: 'JyutZhTranslations' },
  // 擴展頁面下拉 / 浮出選單統一關閉（點擊外部、Escape、開另一個、失焦）：全域 JyutPopoverDismiss
  { in: 'src/shared/popover-dismiss.js', out: 'popover-dismiss.js', globalName: 'JyutPopoverDismiss' },
  // 生詞本詳情欄義項整理（粵 → 對譯 → 例句）與例句預設展開規則：全域 JyutWordbookSenses
  { in: 'src/shared/wordbook-senses.js', out: 'wordbook-senses.js', globalName: 'JyutWordbookSenses' },
  // 一個詞可以在幾個詞單裡（folderIds）：wordbook.js / spelling.js 以全域 JyutWordbookMembership 使用。
  // 來源是根目錄的 ES 模組 wordbook-membership.js（background 直接 import 它）
  { in: 'wordbook-membership.js', out: 'wordbook-membership.page.js', globalName: 'JyutWordbookMembership' },
  // AI 回覆（marked 輸出）放進頁面前的白名單 HTML 淨化器：全域 JyutHtmlSanitizer
  { in: 'src/shared/html-sanitizer.js', out: 'html-sanitizer.js', globalName: 'JyutHtmlSanitizer' },
];

if (watch) {
  for (const t of targets) {
    const ctx = await esbuild.context({ ...common, entryPoints: [t.in], outfile: t.out, globalName: t.globalName });
    await ctx.watch();
  }
  console.log('[build] watching for changes...');
} else {
  for (const t of targets) {
    await esbuild.build({ ...common, entryPoints: [t.in], outfile: t.out, globalName: t.globalName });
    console.log(`[build] ${t.in} -> ${t.out}`);
  }
}
