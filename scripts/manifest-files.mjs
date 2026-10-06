#!/usr/bin/env node
// 列出 manifest.json 引用的所有本地檔案（每行一個，可能含 * 萬用字元）。
// scripts/package.sh 用它自動把這些檔案放進 zip，並在打包後逐一校驗，避免漏打包
// （例如新增的 content script 或 web_accessible_resources 沒有加入 zip 清單）。
//
//   node scripts/manifest-files.mjs [manifest.json]
import { readFileSync } from 'node:fs';

const manifest = JSON.parse(readFileSync(process.argv[2] || 'manifest.json', 'utf8'));
const files = new Set();
const add = (v) => {
  if (typeof v === 'string' && v && !/^(https?:|data:|chrome|__MSG_)/.test(v)) files.add(v.replace(/^\.?\//, ''));
};
const addIcons = (icons) => {
  if (typeof icons === 'string') add(icons);
  else if (icons) Object.values(icons).forEach(add);
};

add(manifest.background?.service_worker);
(manifest.background?.scripts || []).forEach(add);
for (const cs of manifest.content_scripts || []) {
  (cs.js || []).forEach(add);
  (cs.css || []).forEach(add);
}
for (const war of manifest.web_accessible_resources || []) (war.resources || []).forEach(add);
add(manifest.options_page);
add(manifest.options_ui?.page);
add(manifest.action?.default_popup);
addIcons(manifest.action?.default_icon);
addIcons(manifest.icons);
add(manifest.side_panel?.default_path);
add(manifest.devtools_page);
Object.values(manifest.chrome_url_overrides || {}).forEach(add);
if (manifest.default_locale) add(`_locales/${manifest.default_locale}/messages.json`);

console.log([...files].sort().join('\n'));
