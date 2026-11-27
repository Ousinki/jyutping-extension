#!/usr/bin/env node
/**
 * 生成離線普通話釋義 / 例句與繁→簡逐字字表。
 *
 *   node scripts/build-zh-translations.js [--source data/zho_trans.jsonl.gz] [--dict dictionary.json]
 *
 * 輸入：
 *   data/zho_trans.jsonl.gz  每行 {"id":<Words.hk id>,"d":[["<釋義>",["<例句>"|null,...]],...]}
 *                            d 與該 id 的 Words.hk defs 逐項對齊，內層與 egs 逐項對齊。
 *                            文字為大陸普通話用詞、繁體字書寫。
 *   dictionary.json          用來校驗對齊（只讀）。
 *
 * 輸出（擴展根目錄）：
 *   dictionary-zh.json       {"<id>":[["<釋義>",[...]|null],...]}，無空白。
 *   zh-hant-to-hans.json     {"pairs":"繁簡繁簡…"}，由 opencc-js 的 TSCharacters
 *                            （繁→簡單字表，取第一個候選）生成；運行時逐字轉換。
 *
 * 對齊規則：某 id 的 def 數量須與 dictionary.json 中至少一個同 id 條目相同，否則整個 id 丟棄；
 * def 數量一致但某個 def 的例句數量不一致時，保留釋義、該 def 的例句記為 null（不翻譯例句）。
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');

// opencc-js 未在 exports 暴露 dict/，直接以檔案路徑載入（package.json 依賴 opencc-js@^1.3.1）
const loadOpenccDict = async (name) => (await import(
  pathToFileURL(path.join(root, `node_modules/opencc-js/dist/esm-lib/dict/${name}.js`)).href
)).default;
const TSCharacters = await loadOpenccDict('TSCharacters');
// 香港 / 台灣異體字（如 衞、敍、糭、枱）先還原為 OpenCC 標準繁體再查 TSCharacters
const variantRevDicts = [await loadOpenccDict('HKVariantsRev'), await loadOpenccDict('TWVariantsRev')];

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const sourcePath = path.resolve(root, arg('--source', 'data/zho_trans.jsonl.gz'));
const dictPath = path.resolve(root, arg('--dict', 'dictionary.json'));
const outDataPath = path.join(root, 'dictionary-zh.json');
const outMapPath = path.join(root, 'zh-hant-to-hans.json');

for (const p of [sourcePath, dictPath]) {
  if (!fs.existsSync(p)) {
    console.error(`❌ 找不到 ${p}`);
    process.exit(1);
  }
}

// ── 1. 繁→簡逐字字表 ───────────────────────────────────────
// 本身已是規範簡體字、逐字轉換會出錯的字（OpenCC 靠詞組表處理，逐字時保留原字）
const KEEP_AS_IS = new Set(['么']);

/** 解析 OpenCC 字典文字 "甲 乙 丙|丁 戊"，只收單字 → 單字（取第一個候選） */
function parseCharDict(text) {
  const map = new Map();
  for (const item of text.split('|')) {
    const [from, ...cands] = item.split(' ');
    const to = cands[0];
    if (!from || !to || Array.from(from).length !== 1 || Array.from(to).length !== 1) continue;
    if (!map.has(from)) map.set(from, to);
  }
  return map;
}

function buildCharMap() {
  const ts = parseCharDict(TSCharacters);
  const map = new Map([...ts].filter(([from, to]) => from !== to && !KEEP_AS_IS.has(from)));
  for (const dictText of variantRevDicts) {
    for (const [variant, std] of parseCharDict(dictText)) {
      // 只在標準繁體確實有簡化字時補入（例如 抬→擡 在簡體仍作 抬，不收）
      if (ts.has(variant) || map.has(variant) || !ts.has(std)) continue;
      const simp = ts.get(std);
      if (simp !== variant) map.set(variant, simp);
    }
  }
  return { pairs: [...map].map(([from, to]) => from + to).join('') };
}

const charMap = buildCharMap();
fs.writeFileSync(outMapPath, JSON.stringify(charMap));
const charPairCount = Array.from(charMap.pairs).length / 2;

// ── 2. 讀 dictionary.json，收集每個 id 的 def / egs 形狀 ─────
console.log(`📖 讀取 ${path.relative(root, dictPath)} …`);
const dictionary = JSON.parse(fs.readFileSync(dictPath, 'utf8'));
/** id -> Set<shape string>，shape = 每個 def 的例句數，例如 "2,0,1" */
const shapes = new Map();
for (const key of Object.keys(dictionary)) {
  const entries = dictionary[key] && dictionary[key].entries;
  if (!Array.isArray(entries)) continue;
  for (const e of entries) {
    const id = Number(e && e.id);
    if (!(id > 0)) continue;
    const shape = (e.defs || []).map((d) => (Array.isArray(d.egs) ? d.egs.length : 0));
    if (!shapes.has(id)) shapes.set(id, new Map());
    shapes.get(id).set(shape.join(','), shape);
  }
}
const dictIdCount = shapes.size;

// ── 3. 讀來源並校驗對齊 ─────────────────────────────────────
const raw = zlib.gunzipSync(fs.readFileSync(sourcePath)).toString('utf8');
const lines = raw.split('\n').filter((l) => l.trim());

const stats = {
  sourceIds: 0,
  notInDictionary: 0,
  defCountMismatch: 0,
  fullyAligned: 0,
  partial: 0,           // def 對齊但部分 def 的例句數不一致
  egsDroppedDefs: 0,    // 因例句數不一致而丟棄例句翻譯的 def 數
  emptyAfterClean: 0,
  keptDefs: 0,
  keptDefTexts: 0,
  keptEgTexts: 0,
};
const out = {};

const clean = (s) => (typeof s === 'string' && s.trim() ? s.trim() : null);

for (const line of lines) {
  const rec = JSON.parse(line);
  stats.sourceIds++;
  const id = Number(rec.id);
  const d = Array.isArray(rec.d) ? rec.d : [];
  const known = shapes.get(id);
  if (!known) { stats.notInDictionary++; continue; }

  const candidates = [...known.values()].filter((s) => s.length === d.length);
  if (candidates.length === 0) { stats.defCountMismatch++; continue; }

  // 優先選例句數完全一致的形狀
  const srcShape = d.map((cell) => (Array.isArray(cell && cell[1]) ? cell[1].length : 0));
  const exact = candidates.find((s) => s.every((n, i) => n === srcShape[i]));
  const target = exact || candidates[0];

  let partial = false;
  const row = d.map((cell, i) => {
    const def = clean(Array.isArray(cell) ? cell[0] : null);
    let egs = Array.isArray(cell) && Array.isArray(cell[1]) ? cell[1].map(clean) : [];
    if (egs.length !== target[i]) {
      if (target[i] > 0 || egs.length > 0) { partial = true; stats.egsDroppedDefs++; }
      egs = null;
    } else if (egs.length === 0 || egs.every((x) => x === null)) {
      egs = null;
    }
    if (def) stats.keptDefTexts++;
    if (egs) stats.keptEgTexts += egs.filter(Boolean).length;
    return [def, egs];
  });

  if (row.every(([def, egs]) => !def && !egs)) { stats.emptyAfterClean++; continue; }
  if (partial) stats.partial++; else stats.fullyAligned++;
  stats.keptDefs += row.length;
  out[id] = row;
}

const json = JSON.stringify(out);
fs.writeFileSync(outDataPath, json);

const keptIds = Object.keys(out).length;
console.log('');
console.log('✅ 普通話離線釋義已生成');
console.log(`  來源 id：${stats.sourceIds}`);
console.log(`  dictionary.json 中的 Words.hk id：${dictIdCount}`);
console.log(`  保留 id：${keptIds}（完全對齊 ${stats.fullyAligned}，部分保留 ${stats.partial}）`);
console.log(`  丟棄：不在 dictionary.json ${stats.notInDictionary}，def 數量不一致 ${stats.defCountMismatch}，清理後為空 ${stats.emptyAfterClean}`);
console.log(`  因例句數不一致而丟棄例句翻譯的 def：${stats.egsDroppedDefs}`);
console.log(`  保留釋義文字 ${stats.keptDefTexts} 條，例句文字 ${stats.keptEgTexts} 條`);
console.log(`  覆蓋率：${(keptIds / dictIdCount * 100).toFixed(2)}% 的 dictionary.json Words.hk id`);
console.log(`  ${path.basename(outDataPath)}：${Buffer.byteLength(json)} bytes`);
console.log(`  ${path.basename(outMapPath)}：${fs.statSync(outMapPath).size} bytes（${charPairCount} 個字對）`);
