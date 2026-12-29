#!/usr/bin/env node
/**
 * 由 app 詞庫（Words.hk 例句的逐字讀音）統計每個字在真實句子中各讀音出現的次數，
 * 供翡翠歌詞頁為「落單的字」選讀音（src/content/feitsui-enhancer.js 的 chooseCharReading）。
 *
 *   node scripts/build-char-readings.js [--db ../app/assets/dict.db.gz] [--out char-readings.json]
 *
 * 為甚麼用例句而不用詞條：單字條目的讀音次序不按常用度（「說」的單字條目 seoi3 排第一），
 * 多字詞的統計又偏向黏着語素（「會」在多字詞裡多讀 wui2：開會、會計），
 * 例句才反映這個字單獨用時最常見的讀音（「會」在句子裡絕大多數讀 wui5）。
 *
 * 輸出：{ "source": …, "chars": { "會": { "wui5": 1971, "wui2": 671, … }, … } }
 *   * 只計 Words.hk 詞條（id < 200000）的粵語例句（y）與書面語例句（z）；
 *   * 只收出現 2 次或以上的讀音（去掉個別標錯的讀音）；
 *   * Words.hk 字形的次數同時計入網頁字形（説 → 說，見 sync-app-dictionary.js 的 VARIANT_PAIRS）。
 * 授權：衍生自 Words.hk 數據，見 DATA_LICENSE.md。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { VARIANT_PAIRS, WORDSHK_MAX_ID } from './sync-app-dictionary.js';
import { CJK_CHAR_RE, createWordCostLookup } from '../src/content/cantonese-segmenter.js';
import { isMandarinBridgeEntry, isExcludedSentenceCompound } from '../src/content/feitsui-enhancer.js';
import { createToJyutpingLexicon } from '../src/content/to-jyutping-lite.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const SYLLABLE = /^[a-z]+[1-6]$/;
const MAX_WORD_LEN = 8;
const MARGINAL_SMOOTHING_WEIGHT = 0.05;
export const MIN_COUNT = 2;

/** 一個例句（{ R: [...] } 帶讀音的寫法）中逐字的 [字, 讀音] */
export function rubyLinePairs(line) {
  const out = [];
  if (!line || !Array.isArray(line.R)) return out;
  for (const seg of line.R) {
    const words = seg && seg.W ? [seg.W] : seg && Array.isArray(seg.L) ? seg.L : [];
    for (const w of words) {
      if (!Array.isArray(w) || w.length < 2) continue;
      const chars = Array.from((w[0] || []).map((t) => (Array.isArray(t) ? t[1] : '')).join(''));
      const readings = w[1] || [];
      if (chars.length !== readings.length) continue;
      chars.forEach((c, i) => {
        const r = String(readings[i] || '').toLowerCase();
        if (SYLLABLE.test(r)) out.push([c, r]);
      });
    }
  }
  return out;
}

/**
 * 提取例句完整字符序列（含標點分隔符，供殘差 Viterbi 分詞對齊）與對應讀音。
 */
function rubyLineTokens(line) {
  const out = [];
  if (!line || !Array.isArray(line.R)) return out;
  for (const seg of line.R) {
    if (!seg) continue;
    if (typeof seg.P === 'string') {
      for (const ch of Array.from(seg.P)) out.push({ c: ch, r: '' });
      continue;
    }
    const words = seg.W ? [seg.W] : Array.isArray(seg.L) ? seg.L : [];
    for (const w of words) {
      if (!Array.isArray(w) || w.length < 2) continue;
      const chars = Array.from((w[0] || []).map((t) => (Array.isArray(t) ? t[1] : '')).join(''));
      const readings = w[1] || [];
      if (chars.length !== readings.length) continue;
      chars.forEach((c, i) => {
        const r = String(readings[i] || '').toLowerCase();
        out.push({ c, r: SYLLABLE.test(r) ? r : '' });
      });
    }
  }
  return out;
}

/**
 * 計算句子中真正落入 Stage 5 單字字頻兜底的「殘差位置遮罩」：
 * 即 Viterbi 詞圖切分後長度為 1、且未被 to-jyutping 多字短語（isPhrase === true）覆蓋的位置。
 */
function computeResidualMask(cps, { entryOf, costFn, getContextDetails }) {
  const mask = new Uint8Array(cps.length);
  const tjDetails = typeof getContextDetails === 'function' ? getContextDetails(cps.join('')) || [] : [];
  let i = 0;
  while (i < cps.length) {
    if (!CJK_CHAR_RE.test(cps[i])) {
      i += 1;
      continue;
    }
    let end = i;
    while (end < cps.length && CJK_CHAR_RE.test(cps[end])) end += 1;
    const run = cps.slice(i, end);
    const n = run.length;
    const cost = new Float64Array(n + 1);
    const next = new Int32Array(n + 1);
    cost.fill(Infinity);
    cost[n] = 0;
    next[n] = n;
    for (let k = n - 1; k >= 0; k--) {
      for (let len = Math.min(MAX_WORD_LEN, n - k); len >= 1; len--) {
        const w = run.slice(k, k + len).join('');
        const entry = len > 1 && isExcludedSentenceCompound(w, run, k) ? null : entryOf(w);
        if (len > 1 && !entry) continue;
        const total = costFn(w, entry) + cost[k + len];
        if (total < cost[k]) {
          cost[k] = total;
          next[k] = k + len;
        }
      }
    }
    for (let k = 0; k < n; k = next[k]) {
      if (next[k] - k === 1) {
        const absIdx = i + k;
        if (!(tjDetails[absIdx] && tjDetails[absIdx].isPhrase)) {
          mask[absIdx] = 1;
        }
      }
    }
    i = end;
  }
  return mask;
}

/**
 * entries：可迭代的 app 詞條（rich_dict 的 JSON）。回傳 { 字: { 讀音: 次數 } }。
 * 若提供 options.dictionary（以及可選的 getWordCost / getContextDetails），
 * 則統計「殘差條件字頻」（僅計落單且未被短語覆蓋的單字位置，並以 0.02× 全量邊際字頻做平滑與純複合詞字回退），
 * 避免黏着複合詞語素（如「行為 hang4 wai4」「生活 sang1」）掩蓋獨立單字口語讀音（haang4、wai6、saang1）。
 */
export function countCharReadings(entries, options = null) {
  const dictionary = options && options.dictionary ? options.dictionary : null;
  if (!dictionary) {
    const counts = new Map();
    const add = (c, r, n = 1) => {
      let m = counts.get(c);
      if (!m) counts.set(c, (m = new Map()));
      m.set(r, (m.get(r) || 0) + n);
    };
    for (const e of entries) {
      if (!e || !(e.i < WORDSHK_MAX_ID)) continue;
      for (const d of e.d || []) {
        for (const eg of d.eg || []) {
          for (const line of [eg && eg.y, eg && eg.z]) {
            for (const [c, r] of rubyLinePairs(line)) add(c, r);
          }
        }
      }
    }
    for (const [from, to] of VARIANT_PAIRS) {
      const m = counts.get(from);
      if (m) for (const [r, n] of m) add(to, r, n);
    }
    const out = {};
    for (const c of [...counts.keys()].sort()) {
      const kept = [...counts.get(c)].filter(([, n]) => n >= MIN_COUNT).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
      if (kept.length > 0) out[c] = Object.fromEntries(kept);
    }
    return out;
  }

  const costFn = (options && options.getWordCost) || createWordCostLookup(null);
  const getContextDetails = (options && options.getContextDetails) || null;
  const entryOf = (w) => {
    const raw = dictionary[w];
    return raw && !isMandarinBridgeEntry(raw) ? raw : null;
  };
  const maskCache = new Map();
  const marginal = new Map();
  const residual = new Map();
  const addTo = (store, c, r, n = 1) => {
    let m = store.get(c);
    if (!m) store.set(c, (m = new Map()));
    m.set(r, (m.get(r) || 0) + n);
  };

  for (const e of entries) {
    if (!e || !(e.i < WORDSHK_MAX_ID)) continue;
    for (const d of e.d || []) {
      for (const eg of d.eg || []) {
        for (const line of [eg && eg.y, eg && eg.z]) {
          const toks = rubyLineTokens(line);
          if (toks.length === 0) continue;
          const cps = toks.map((t) => t.c);
          const key = cps.join('');
          let mask = maskCache.get(key);
          if (!mask) {
            mask = computeResidualMask(cps, { entryOf, costFn, getContextDetails });
            maskCache.set(key, mask);
          }
          for (let idx = 0; idx < toks.length; idx++) {
            const { c, r } = toks[idx];
            if (!r) continue;
            addTo(marginal, c, r, 1);
            if (mask[idx]) addTo(residual, c, r, 1);
          }
        }
      }
    }
  }

  for (const [from, to] of VARIANT_PAIRS) {
    const mMarg = marginal.get(from);
    if (mMarg) for (const [r, n] of mMarg) addTo(marginal, to, r, n);
    const mRes = residual.get(from);
    if (mRes) for (const [r, n] of mRes) addTo(residual, to, r, n);
  }

  const out = {};
  for (const c of [...marginal.keys()].sort()) {
    const margMap = marginal.get(c);
    const resMap = residual.get(c);
    const hasResidual = resMap && [...resMap.values()].some((n) => n >= MIN_COUNT);
    let pairs;
    if (hasResidual) {
      const allReadings = new Set([...resMap.keys(), ...margMap.keys()]);
      pairs = [...allReadings].map((r) => {
        const resCnt = resMap.get(r) || 0;
        const margCnt = margMap.get(r) || 0;
        const exact = resCnt + MARGINAL_SMOOTHING_WEIGHT * margCnt;
        return [r, Math.round(exact), exact, margCnt];
      });
    } else {
      pairs = [...margMap.entries()].map(([r, n]) => [r, n, n, n]);
    }
    const kept = pairs
      .filter(([, n]) => n >= MIN_COUNT)
      .sort((a, b) => b[1] - a[1] || b[2] - a[2] || b[3] - a[3] || (a[0] < b[0] ? -1 : 1))
      .map(([r, n]) => [r, n]);
    if (kept.length > 0) out[c] = Object.fromEntries(kept);
  }
  return out;
}

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

async function main() {
  const dbPath = path.resolve(root, arg('--db', '../app/assets/dict.db.gz'));
  const outPath = path.resolve(root, arg('--out', 'char-readings.json'));
  const { DatabaseSync } = await import('node:sqlite');
  let file = dbPath;
  let tmp = null;
  if (dbPath.endsWith('.gz')) {
    tmp = path.join(os.tmpdir(), `jhk-char-readings-${process.pid}.db`);
    fs.writeFileSync(tmp, zlib.gunzipSync(fs.readFileSync(dbPath)));
    file = tmp;
  }
  try {
    const db = new DatabaseSync(file, { readOnly: true });
    const rows = db.prepare('SELECT entry FROM rich_dict WHERE id < ?').all(WORDSHK_MAX_ID);
    const dictPath = path.resolve(root, 'dictionary.json');
    const costsPath = path.resolve(root, 'word-costs.json');
    const triePath = path.resolve(root, 'vendor/to-jyutping/trie.txt');
    let residualOpts = null;
    if (fs.existsSync(dictPath)) {
      const dictionary = JSON.parse(fs.readFileSync(dictPath, 'utf8'));
      const getWordCost = fs.existsSync(costsPath)
        ? createWordCostLookup(JSON.parse(fs.readFileSync(costsPath, 'utf8')))
        : createWordCostLookup(null);
      const lexicon = fs.existsSync(triePath)
        ? createToJyutpingLexicon(fs.readFileSync(triePath, 'utf8'))
        : null;
      residualOpts = {
        dictionary,
        getWordCost,
        getContextDetails: lexicon ? (s) => lexicon.getWithPhraseFlags(s) : null,
      };
    }
    const chars = countCharReadings(
      rows.map((r) => JSON.parse(r.entry)),
      residualOpts
    );
    db.close();
    const payload = {
      source: 'Words.hk example sentences (residual-conditioned standalone frequencies via app/assets/dict.db.gz); licence: DATA_LICENSE.md',
      chars,
    };
    fs.writeFileSync(outPath, JSON.stringify(payload), 'utf8');
    console.log(`💾 ${path.relative(root, outPath)}：${Object.keys(chars).length} 個字（${fs.statSync(outPath).size} bytes）`);
  } finally {
    if (tmp) fs.rmSync(tmp, { force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
