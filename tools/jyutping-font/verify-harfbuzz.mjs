#!/usr/bin/env node
/**
 * Task 4 原生 HarfBuzz (hb-shape) 二進制字體 100% 一致性校驗器。
 *
 * 直接調用 /opt/homebrew/bin/hb-shape 對編譯出的 JHKJyutpingSans.ttf 進行真實 OpenType GSUB 排版，
 * 解析輸出的 glyph 名稱（c<HEX> / c<HEX>.<syl> / c<HEX>.lock），反推每個字元的實際渲染粵拼，
 * 並在 2,000 句真實 20% 盲測口語句 + 邊界測試句上與 JS 模擬器（simulateGsubShaping）逐字比對，
 * 要求 0 處差異（100.00% 完全一致）。
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRealCorpusFromDb } from './corpus.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const extRoot = path.resolve(__dirname, '../..');

function argVal(flag, fallback = null) {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

function deserializeModel(jsonObj) {
  const lookups = jsonObj.lookups.map((lk) => {
    const byTarget = new Map();
    for (const r of lk.rules) {
      let arr = byTarget.get(r.target);
      if (!arr) byTarget.set(r.target, (arr = []));
      arr.push(r);
    }
    return { ...lk, byTarget };
  });
  return {
    mode: jsonObj.mode,
    defaultReadings: new Map(Object.entries(jsonObj.defaultReadings)),
    polyphoneVariants: new Map(Object.entries(jsonObj.polyphoneVariants)),
    lockedChars: new Set(jsonObj.lockedChars),
    lookups,
  };
}

/**
 * 批次呼叫 hb-shape（一行一句），回傳每行 glyph 名稱陣列。
 */
function runHbShapeBatch(ttfPath, lines, features = '') {
  const args = ['--no-positions', '--no-clusters'];
  if (features) args.push(`--features=${features}`);
  args.push(ttfPath);
  const stdout = execFileSync('/opt/homebrew/bin/hb-shape', args, {
    input: lines.join('\n') + '\n',
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return stdout
    .trimEnd()
    .split('\n')
    .map((line) => {
      const clean = line.trim().replace(/^\[|\]$/g, '');
      return clean ? clean.split('|') : [];
    });
}

function glyphNameToReading(glyphName, defaultReadings) {
  // 命名規範：c<HEX>（預設音）、c<HEX>_<syl>（破音替換）、c<HEX>_lock（鎖定預設音）、c<HEX>_plain（ss01 純漢字）
  const m = /^c([0-9A-F]+)(?:_([a-z0-9]+))?$/.exec(glyphName);
  if (!m) return null;
  const ch = String.fromCodePoint(parseInt(m[1], 16));
  const suffix = m[2] || '';
  if (suffix === 'plain') return '(plain)';
  if (!suffix || suffix === 'lock') return defaultReadings.get(ch) || null;
  return suffix;
}

async function main() {
  const ttfPath = path.resolve(
    argVal('--ttf', path.join(__dirname, 'out/JHKJyutpingSans.ttf'))
  );
  const woff2Path = path.resolve(
    argVal('--woff2', path.join(__dirname, 'out/JHKJyutpingSans.woff2'))
  );
  const modelPath = path.resolve(
    argVal('--model', '/Users/ousin/.gemini/antigravity/brain/910f8113-bc87-4b47-b6fc-53d617aecdd0/scratch/gsub-model.json')
  );

  if (!fs.existsSync(ttfPath)) {
    throw new Error(`JHKJyutpingSans.ttf not found at ${ttfPath}`);
  }
  if (!fs.existsSync(woff2Path)) {
    throw new Error(`JHKJyutpingSans.woff2 not found at ${woff2Path}`);
  }

  const { simulateGsubShaping } = await import('./gsub-compiler.mjs');
  const model = deserializeModel(JSON.parse(fs.readFileSync(modelPath, 'utf8')));

  const edgeSentences = [
    '銀行業同埋會計師開會。',
    '我聽日唔會見佢，點解呢？',
    '去酒吧飲嘢，算吧！',
    '𠺘完口，搭𨋢去邊度呢？',
    '目前對於生命的定義在學術界還無共識。',
  ];

  const dbPath = path.resolve(extRoot, '../app/assets/dict.db.gz');
  const corpus = await loadRealCorpusFromDb(dbPath);
  const sampleTest = corpus.spokenTest
    .slice(0, 2000)
    .map((s) => s.text.replace(/[\r\n]/g, ' '));

  const allLines = [...edgeSentences, ...sampleTest];
  console.log(`🔬 正在透過本機 C++ HarfBuzz (hb-shape) 校驗 ${allLines.length} 句真實文本...`);

  const hbGlyphRows = runHbShapeBatch(ttfPath, allLines);
  assert.equal(hbGlyphRows.length, allLines.length, 'hb-shape 輸出行數與輸入句數一致');

  let checkedTokens = 0;
  let mismatches = 0;
  const mismatchSamples = [];

  for (let idx = 0; idx < allLines.length; idx++) {
    const text = allLines[idx];
    const chars = Array.from(text);
    const simPreds = simulateGsubShaping(model, text);
    const glyphs = hbGlyphRows[idx];

    if (glyphs.length !== chars.length) {
      mismatches++;
      if (mismatchSamples.length < 10) {
        mismatchSamples.push(`Length mismatch on "${text}": chars=${chars.length} vs glyphs=${glyphs.length} (${glyphs.join(',')})`);
      }
      continue;
    }

    for (let k = 0; k < chars.length; k++) {
      const expected = simPreds[k];
      if (!expected) continue; // 非字表漢字或標點
      checkedTokens++;
      const actual = glyphNameToReading(glyphs[k], model.defaultReadings);
      if (actual !== expected) {
        mismatches++;
        if (mismatchSamples.length < 10) {
          mismatchSamples.push(
            `Sentence #${idx} "${text}" pos ${k} [${chars[k]}]: simulator=${expected} vs HarfBuzz=${actual} (glyph=${glyphs[k]})`
          );
        }
      }
    }
  }

  // 額外校驗 ss01（原生 <ruby> 避讓無上標純漢字）、ss02（無聲調放大版）與 ss03（後方平排數字版）
  const ss01Glyphs = runHbShapeBatch(ttfPath, ['銀行'], 'ss01')[0];
  assert.deepEqual(
    ss01Glyphs.map((g) => glyphNameToReading(g, model.defaultReadings)),
    ['(plain)', '(plain)'],
    '啟用 ss01 時應輸出無上標純漢字 glyph 以防原生 <ruby> 雙重注音'
  );
  const ss02Glyphs = runHbShapeBatch(ttfPath, ['銀行行街'], 'ss02')[0];
  assert.deepEqual(
    ss02Glyphs,
    ['c9280_pad', 'syl0_ngan', 'c884C_pad', 'syl0_hong', 'c884C_pad', 'syl0_haang', 'c8857_pad', 'syl0_gaai'],
    '啟用 ss02 時應保留多音字消歧並輸出無聲調放大版音標母件'
  );
  const ss03Glyphs = runHbShapeBatch(ttfPath, ['銀行行街'], 'ss03')[0];
  assert.deepEqual(
    ss03Glyphs,
    ['c9280_pad', 'syli_ngan4', 'c884C_pad', 'syli_hong4', 'c884C_pad', 'syli_haang4', 'c8857_pad', 'syli_gaai1'],
    '啟用 ss03 時應保留多音字消歧並輸出後方平排數字音標母件'
  );

  if (mismatches > 0) {
    console.error('❌ HarfBuzz 不一致明細：\n' + mismatchSamples.join('\n'));
    process.exit(1);
  }

  const ttfMb = (fs.statSync(ttfPath).size / (1024 * 1024)).toFixed(2);
  const woff2Mb = (fs.statSync(woff2Path).size / (1024 * 1024)).toFixed(2);
  console.log(
    `✅ HarfBuzz 原生排版 100.00% 一致！（共核對 ${allLines.length} 句 / ${checkedTokens} 個漢字字形，0 處誤差，ss01 驗證通過）`
  );
  console.log(`📦 產物體積：TTF = ${ttfMb} MB，WOFF2 = ${woff2Mb} MB`);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
