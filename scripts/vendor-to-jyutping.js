#!/usr/bin/env node
/**
 * 從 npm 套件 to-jyutping（CanCLID，BSD-2-Clause）取出它內置的粵語詞表，
 * 寫到 vendor/to-jyutping/trie.txt，連同授權文件一起放進擴展。
 *
 *   npm run vendor:to-jyutping
 *
 * 為甚麼不直接打包整個套件：它在 import 時就建立整棵詞表樹，content.js 會被注入每一個網頁；
 * 我們只在翡翠歌詞頁按需載入詞表（src/content/to-jyutping-lite.js 讀取這個檔案）。
 * 詞表在套件 dist 裡是一個字串常量（源碼的 trie.txt），這裡用 acorn 解析出最長的字串常量。
 * 詞表數據來自 rime-cantonese（CC BY 4.0），見 DATA_LICENSE.md。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as acorn from 'acorn';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const pkgDir = path.join(root, 'node_modules', 'to-jyutping');
const outDir = path.join(root, 'vendor', 'to-jyutping');

/** 解析 JS 源碼，回傳最長的字串常量（包括沒有插值的模板字串） */
export function longestStringLiteral(source) {
  const ast = acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'module' });
  let best = '';
  (function walk(node) {
    if (!node || typeof node.type !== 'string') return;
    if (node.type === 'Literal' && typeof node.value === 'string' && node.value.length > best.length) best = node.value;
    if (node.type === 'TemplateLiteral' && node.expressions.length === 0) {
      const v = node.quasis.map((q) => q.value.cooked).join('');
      if (v.length > best.length) best = v;
    }
    for (const key of Object.keys(node)) {
      const child = node[key];
      if (Array.isArray(child)) child.forEach(walk);
      else if (child && typeof child.type === 'string') walk(child);
    }
  })(ast);
  return best;
}

function main() {
  const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
  const source = fs.readFileSync(path.join(pkgDir, 'dist', 'index.mjs'), 'utf8');
  const data = longestStringLiteral(source);
  // 詞表以 "{" 開頭、含大量 CJK 字；長度不足即代表套件格式變了
  if (data.length < 100000 || !/[\u4e00-\u9fff]/.test(data)) {
    console.error(`❌ 找不到 to-jyutping ${pkg.version} 的詞表（最長字串只有 ${data.length} 字元）`);
    process.exit(1);
  }
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'trie.txt'), data, 'utf8');
  fs.copyFileSync(path.join(pkgDir, 'LICENSE'), path.join(outDir, 'LICENSE'));
  fs.writeFileSync(path.join(outDir, 'VERSION'), `to-jyutping ${pkg.version}\n`, 'utf8');
  console.log(`💾 vendor/to-jyutping/trie.txt：to-jyutping ${pkg.version}，${data.length} 字元（${fs.statSync(path.join(outDir, 'trie.txt')).size} bytes）`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
