// 由 _locales/*/messages.json 生成 scripts/i18nDict_output.js（設定頁與「最新功能」頁文案的對照表，供翻譯檢查）。
//   node scripts/gen_i18n_dict.js
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const localesDir = path.join(__dirname, '../_locales');
const langs = {
  'zh-HK': 'zh_TW',
  'en': 'en',
  'zh-CN': 'zh_CN',
  'ja': 'ja',
  'ko': 'ko'
};
const PREFIXES = ['opt', 'clTitle', 'clDesc', 'clItem', 'wn'];

const i18nDict = {};

for (const [key, dir] of Object.entries(langs)) {
  const filePath = path.join(localesDir, dir, 'messages.json');
  if (fs.existsSync(filePath)) {
    const messages = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    i18nDict[key] = {};
    for (const [msgKey, msgObj] of Object.entries(messages)) {
      if (PREFIXES.some((p) => msgKey.startsWith(p))) {
        i18nDict[key][msgKey] = msgObj.message;
      }
    }
  }
}

fs.writeFileSync(path.join(__dirname, 'i18nDict_output.js'), 'const i18nDict = ' + JSON.stringify(i18nDict, null, 2) + ';\n');
console.log('Done!');
