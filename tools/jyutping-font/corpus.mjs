/**
 * JHK 粵拼上標字體：真實數據庫（app/assets/dict.db.gz）真值提取與防洩漏 80/20 評測基準。
 *
 * 設計不變量：
 * 1. 完整保留原句中的全形／半形標點與空格（tokens[i].jyutping = null），確保 GSUB 標點上下文規則在真實句子中受測；
 * 2. 全程以 Array.from 按 Unicode 碼點切分（完整支援 U+20000..U+2FA1F 粵語擴展 B 區字如 𠺘、𡃁、𨋢）；
 * 3. 以 SHA-256 雜湊固定切分 80% spokenTrain 與 20% spokenTest，countTrainCharReadings 僅統計 train 句子，杜絕盲測集洩漏。
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { CJK_CHAR_RE } from '../../src/content/cantonese-segmenter.js';
import { VARIANT_PAIRS, WORDSHK_MAX_ID, readingText } from '../../scripts/sync-app-dictionary.js';

const SYLLABLE_RE = /^[a-z]+[1-6]$/;
const stripTone = (syl) => String(syl || '').replace(/[1-6]$/, '');

/**
 * 基於句子文本 SHA-256 穩定切分 80% 'train' 與 20% 'test'。
 * @param {string} sentenceText
 * @returns {'train' | 'test'}
 */
export function assignSplit(sentenceText) {
  const digest = crypto.createHash('sha256').update(String(sentenceText), 'utf8').digest();
  return digest.readUInt32BE(0) % 5 === 0 ? 'test' : 'train';
}

function richWordToChars(rich) {
  if (typeof rich === 'string') return Array.from(rich);
  if (!Array.isArray(rich)) return [];
  const joined = rich.map((part) => (Array.isArray(part) ? part[1] || '' : '')).join('');
  return Array.from(joined);
}

/**
 * 從 Words.hk 例句行物件（{ R: [...] }）提取保留標點的逐碼點真值序列。
 * 少於 minAnnotated（預設 3）個有效標音漢字的殘片回傳 null。
 *
 * @param {{ R?: unknown[] } | null | undefined} lineObj
 * @param {number} [minAnnotated=3]
 * @returns {{ text: string, tokens: Array<{ index: number, char: string, jyutping: string | null }>, annotatedCount: number } | null}
 */
export function extractAnnotatedSentence(lineObj, minAnnotated = 3) {
  if (!lineObj || !Array.isArray(lineObj.R)) return null;
  const tokens = [];
  let annotatedCount = 0;

  const pushPlainChars = (str) => {
    for (const ch of Array.from(String(str || ''))) {
      tokens.push({ index: tokens.length, char: ch, jyutping: null });
    }
  };

  const pushWordTuple = (w) => {
    if (!Array.isArray(w) || w.length === 0) return;
    const chars = richWordToChars(w[0]);
    const readings = Array.isArray(w[1]) ? w[1] : [];
    const aligned = chars.length === readings.length;
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      const raw = aligned ? String(readings[i] || '').toLowerCase().trim() : '';
      const isValidCjkReading = aligned && CJK_CHAR_RE.test(ch) && SYLLABLE_RE.test(raw);
      if (isValidCjkReading) {
        tokens.push({ index: tokens.length, char: ch, jyutping: raw });
        annotatedCount++;
      } else {
        tokens.push({ index: tokens.length, char: ch, jyutping: null });
      }
    }
  };

  for (const seg of lineObj.R) {
    if (!seg) continue;
    if (typeof seg.P === 'string') {
      pushPlainChars(seg.P);
    } else if (Array.isArray(seg.W)) {
      pushWordTuple(seg.W);
    } else if (Array.isArray(seg.L)) {
      for (const w of seg.L) pushWordTuple(w);
    }
  }

  if (annotatedCount < minAnnotated) return null;
  return {
    text: tokens.map((t) => t.char).join(''),
    tokens,
    annotatedCount,
  };
}

/**
 * 僅從 train 句子統計每個漢字各讀音出現次數，並按 VARIANT_PAIRS 同步異體字（説 -> 說）。
 *
 * @param {Array<{ tokens: Array<{ char: string, jyutping: string | null }> }>} trainSentences
 * @param {number} [minCount=2]
 * @returns {Map<string, Map<string, number>>}
 */
export function countTrainCharReadings(trainSentences, minCount = 2) {
  const raw = new Map();
  const add = (ch, r, n = 1) => {
    let m = raw.get(ch);
    if (!m) raw.set(ch, (m = new Map()));
    m.set(r, (m.get(r) || 0) + n);
  };

  for (const s of trainSentences) {
    if (!s || !Array.isArray(s.tokens)) continue;
    for (const tok of s.tokens) {
      if (tok.jyutping) add(tok.char, tok.jyutping, 1);
    }
  }

  for (const [from, to] of VARIANT_PAIRS) {
    const m = raw.get(from);
    if (m) {
      for (const [r, n] of m) add(to, r, n);
    }
  }

  const out = new Map();
  for (const [ch, m] of raw) {
    const sorted = [...m.entries()]
      .filter(([, n]) => n >= minCount)
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    if (sorted.length > 0) {
      out.set(ch, new Map(sorted));
    }
  }
  return out;
}

/**
 * 從真實 app/assets/dict.db.gz 提取：
 * - spokenTrain / spokenTest（Words.hk eg.y 去重後 80/20 切分）
 * - writtenAll（Words.hk eg.z 去重）
 * - headwords（Words.hk 純漢字規範詞頭及其所有合法讀音陣列）
 *
 * @param {string} dbGzPath
 */
export async function loadRealCorpusFromDb(dbGzPath) {
  const { DatabaseSync } = await import('node:sqlite');
  let dbFile = dbGzPath;
  let tmpFile = null;
  if (dbGzPath.endsWith('.gz')) {
    tmpFile = path.join(os.tmpdir(), `jhk-font-corpus-${process.pid}.db`);
    fs.writeFileSync(tmpFile, zlib.gunzipSync(fs.readFileSync(dbGzPath)));
    dbFile = tmpFile;
  }

  const spokenMap = new Map();
  const writtenMap = new Map();
  const headwordMap = new Map();

  try {
    const db = new DatabaseSync(dbFile, { readOnly: true });
    const rows = db.prepare('SELECT entry FROM rich_dict WHERE id < ?').all(WORDSHK_MAX_ID);
    for (const row of rows) {
      const e = JSON.parse(row.entry);
      if (!e || !(e.i < WORDSHK_MAX_ID)) continue;

      for (const v of e.v || []) {
        if (!v || !v.w) continue;
        const cps = Array.from(String(v.w));
        if (cps.length === 0 || !cps.every((ch) => CJK_CHAR_RE.test(ch))) continue;
        for (const pr of v.p || []) {
          const jp = readingText(pr);
          const syls = jp.split(/\s+/).filter(Boolean);
          if (syls.length === cps.length && syls.every((s) => SYLLABLE_RE.test(s))) {
            let set = headwordMap.get(v.w);
            if (!set) headwordMap.set(v.w, (set = new Set()));
            set.add(syls.join(' '));
          }
        }
      }

      for (const d of e.d || []) {
        for (const eg of d.eg || []) {
          if (eg && eg.y) {
            const sy = extractAnnotatedSentence(eg.y, 3);
            if (sy && !spokenMap.has(sy.text)) spokenMap.set(sy.text, sy);
          }
          if (eg && eg.z) {
            const sz = extractAnnotatedSentence(eg.z, 3);
            if (sz && !writtenMap.has(sz.text)) writtenMap.set(sz.text, sz);
          }
        }
      }
    }
    db.close();
  } finally {
    if (tmpFile) fs.rmSync(tmpFile, { force: true });
  }

  const spokenTrain = [];
  const spokenTest = [];
  for (const s of spokenMap.values()) {
    if (assignSplit(s.text) === 'test') spokenTest.push(s);
    else spokenTrain.push(s);
  }

  const headwords = [...headwordMap.entries()].map(([word, set]) => ({
    word,
    readings: [...set].map((r) => r.split(' ')),
  }));

  return {
    spokenTrain,
    spokenTest,
    spokenAll: [...spokenMap.values()],
    writtenAll: [...writtenMap.values()],
    headwords,
  };
}

/**
 * 評測任意預測函數 predictFn(text) -> Array<string | null>（按 Array.from(text) 碼點對齊）。
 *
 * @param {Array<{ text: string, tokens: Array<{ char: string, jyutping: string | null }> }>} sentences
 * @param {(text: string) => Array<string | null>} predictFn
 * @param {number} [maxTopErrors=30]
 */
export function evaluatePredictor(sentences, predictFn, maxTopErrors = 30) {
  let totalAnnotated = 0;
  let exactToneCorrect = 0;
  let onsetRimeCorrect = 0;
  const errBuckets = new Map();

  for (const s of sentences) {
    const preds = predictFn(s.text) || [];
    for (let i = 0; i < s.tokens.length; i++) {
      const gold = s.tokens[i].jyutping;
      if (!gold) continue;
      totalAnnotated++;
      const actual = String(preds[i] || '').toLowerCase();
      if (actual === gold) {
        exactToneCorrect++;
        onsetRimeCorrect++;
      } else {
        if (actual && stripTone(actual) === stripTone(gold)) {
          onsetRimeCorrect++;
        }
        const key = `${s.tokens[i].char}\t${gold}\t${actual || '(none)'}`;
        let b = errBuckets.get(key);
        if (!b) {
          b = {
            char: s.tokens[i].char,
            expected: gold,
            actual: actual || '(none)',
            count: 0,
            sample: s.text,
          };
          errBuckets.set(key, b);
        }
        b.count++;
      }
    }
  }

  const topErrors = [...errBuckets.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, maxTopErrors);

  return {
    totalAnnotated,
    exactToneCorrect,
    onsetRimeCorrect,
    exactAcc: totalAnnotated > 0 ? exactToneCorrect / totalAnnotated : 0,
    onsetRimeAcc: totalAnnotated > 0 ? onsetRimeCorrect / totalAnnotated : 0,
    topErrors,
  };
}

/**
 * 評測規範詞頭獨立出現時的整詞完全正確率（Whole-Word Exact Match）。
 *
 * @param {Array<{ word: string, readings: string[][] }>} headwords
 * @param {(text: string) => Array<string | null>} predictFn
 */
export function evaluateHeadwords(headwords, predictFn) {
  let total = 0;
  let exactMatch = 0;
  let unambiguousTotal = 0;
  let unambiguousExact = 0;

  for (const hw of headwords) {
    const pred = (predictFn(hw.word) || []).map((x) => String(x || '').toLowerCase());
    const matched = hw.readings.some(
      (goldArr) => goldArr.length === pred.length && goldArr.every((g, idx) => g === pred[idx])
    );
    total++;
    if (matched) exactMatch++;
    if (hw.readings.length === 1) {
      unambiguousTotal++;
      if (matched) unambiguousExact++;
    }
  }

  return {
    total,
    exactMatch,
    exactAcc: total > 0 ? exactMatch / total : 0,
    unambiguousTotal,
    unambiguousExact,
    unambiguousAcc: unambiguousTotal > 0 ? unambiguousExact / unambiguousTotal : 0,
  };
}
