#!/usr/bin/env node
/**
 * 由開源粵語詞頻表（rime/rime-cantonese 的 essay-cantonese.txt，CC BY 4.0）
 * 與繁簡通用中文詞頻表（fxsjy/jieba 的 extra_dict/dict.txt.big，MIT License）
 * 合成插件詞庫（dictionary.json）的量化對數機率代價表 word-costs.json。
 *
 *   node --max-old-space-size=8192 scripts/build-word-costs.js \
 *     [--essay <essay-cantonese.txt>] [--jieba <dict.txt.big>] \
 *     [--dict dictionary.json] [--out word-costs.json]
 *
 * 數學定義：
 *   每個詞 w 的出現率 P(w) = max(count_yue(w) / N_yue, 0.75 * count_zh(w) / N_zh)
 *   量化代價 cost(w) = round(-10 * ln(P(w)))（單位：0.1 nats，數值越小代表越常用）。
 *   只按繁體主詞頭（record.traditional || key）去重儲存，簡體鍵在運行時經 record.traditional 共用同一代價。
 *   未出現在語料中的詞使用平滑預設值 defaults = [單字 184, Words.hk 多字詞 135, 補充詞庫多字詞 203]。
 *
 * 授權：見 DATA_LICENSE.md 與 vendor/jieba/LICENSE。
 */

import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WORDSHK_MAX_ID } from './sync-app-dictionary.js';
import { isMandarinBridgeEntry } from '../src/content/feitsui-enhancer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');

const CJK_CHAR_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u{20000}-\u{2FA1F}]/u;

export const COST_SCALE = 10;
export const DEFAULT_COST_CHAR = 184;
export const DEFAULT_COST_WORDSHK = 135;
export const DEFAULT_COST_SUPP = 203;
export const ZH_CORPUS_WEIGHT = 0.75;

const ESSAY_URL = 'https://raw.githubusercontent.com/rime/rime-cantonese/main/essay-cantonese.txt';
const JIEBA_URL = 'https://cdn.jsdelivr.net/gh/fxsjy/jieba@master/extra_dict/dict.txt.big';

const hasWordshkEntry = (entry) =>
  !!entry &&
  Array.isArray(entry.entries) &&
  entry.entries.some((e) => Number(e && e.id) > 0 && Number(e.id) < WORDSHK_MAX_ID);

/** 解析 TSV / 空白分隔的詞頻文本（支援 essay-cantonese.txt 與 jieba dict.txt.big） */
export function parseFrequencyText(text) {
  const counts = new Map();
  let total = 0;
  for (const rawLine of String(text || '').split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 2) continue;
    const word = parts[0];
    const count = Number(parts[1]);
    if (word && Number.isFinite(count) && count > 0) {
      counts.set(word, (counts.get(word) || 0) + count);
      total += count;
    }
  }
  return { counts, total };
}

/**
 * 計算 dictionary 的去重量化對數代價表：
 * 回傳 { scale, defaults: [char, wordshk, supp], buckets: { "<cost>": "詞1\n詞2…" }, wordCount }
 */
export function computeCanonicalWordCosts(dictionary, yueFreq, zhFreq) {
  const SCALE = 1e8;
  const yueTotal = Math.max(1, yueFreq.total || 0);
  const zhTotal = Math.max(1, zhFreq.total || 0);

  const rawRate = (w) => {
    if (!w) return 0;
    const rYue = yueFreq.counts.has(w) ? (yueFreq.counts.get(w) / yueTotal) * SCALE : 0;
    const rZh = zhFreq.counts.has(w) ? (zhFreq.counts.get(w) / zhTotal) * SCALE * ZH_CORPUS_WEIGHT : 0;
    return Math.max(rYue, rZh);
  };

  const canonRate = new Map();
  for (const [key, rec] of Object.entries(dictionary || {})) {
    if (!rec || isMandarinBridgeEntry(rec)) continue;
    const cps = Array.from(key);
    if (cps.length === 0 || !cps.every((c) => CJK_CHAR_RE.test(c))) continue;
    const canon = rec.traditional || key;
    const rate = Math.max(rawRate(key), rawRate(canon), rec.simplified ? rawRate(rec.simplified) : 0);
    if (rate > (canonRate.get(canon) || 0)) {
      canonRate.set(canon, rate);
    }
  }

  const bucketsMap = new Map();
  let wordCount = 0;

  for (const [canon, rate] of canonRate) {
    if (rate <= 0) continue;
    const rec = dictionary[canon];
    const len = Array.from(canon).length;
    const defCost = len === 1 ? DEFAULT_COST_CHAR : hasWordshkEntry(rec) ? DEFAULT_COST_WORDSHK : DEFAULT_COST_SUPP;
    let cost = Math.max(20, Math.min(220, Math.round(-COST_SCALE * Math.log(rate / SCALE))));
    if (len > 1 && hasWordshkEntry(rec)) {
      cost = Math.min(cost, DEFAULT_COST_WORDSHK);
    }
    if (Math.abs(cost - defCost) >= 2) {
      let list = bucketsMap.get(cost);
      if (!list) bucketsMap.set(cost, (list = []));
      list.push(canon);
      wordCount += 1;
    }
  }

  const buckets = {};
  for (const cost of [...bucketsMap.keys()].sort((a, b) => a - b)) {
    buckets[String(cost)] = bucketsMap.get(cost).sort().join('\n');
  }

  return {
    scale: COST_SCALE,
    defaults: [DEFAULT_COST_CHAR, DEFAULT_COST_WORDSHK, DEFAULT_COST_SUPP],
    buckets,
    wordCount,
  };
}

function downloadText(url) {
  return new Promise((resolve, reject) => {
    const get = (targetUrl, redirects = 0) => {
      if (redirects > 5) {
        reject(new Error(`Too many redirects for ${url}`));
        return;
      }
      https
        .get(targetUrl, (res) => {
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            get(res.headers.location, redirects + 1);
            return;
          }
          if (res.statusCode !== 200) {
            reject(new Error(`HTTP ${res.statusCode} fetching ${targetUrl}`));
            return;
          }
          const chunks = [];
          res.on('data', (chunk) => chunks.push(chunk));
          res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        })
        .on('error', reject);
    };
    get(url);
  });
}

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

async function main() {
  const dictPath = path.resolve(root, arg('--dict', 'dictionary.json'));
  const outPath = path.resolve(root, arg('--out', 'word-costs.json'));
  const essayPath = arg('--essay', null);
  const jiebaPath = arg('--jieba', null);

  const essayText = essayPath ? fs.readFileSync(path.resolve(essayPath), 'utf8') : await downloadText(ESSAY_URL);
  const jiebaText = jiebaPath ? fs.readFileSync(path.resolve(jiebaPath), 'utf8') : await downloadText(JIEBA_URL);
  const dictionary = JSON.parse(fs.readFileSync(dictPath, 'utf8'));

  const yueFreq = parseFrequencyText(essayText);
  const zhFreq = parseFrequencyText(jiebaText);
  const computed = computeCanonicalWordCosts(dictionary, yueFreq, zhFreq);

  const payload = {
    source: 'rime/rime-cantonese essay-cantonese.txt (CC BY 4.0) + fxsjy/jieba dict.txt.big (MIT); licence: DATA_LICENSE.md',
    scale: computed.scale,
    defaults: computed.defaults,
    buckets: computed.buckets,
  };
  fs.writeFileSync(outPath, JSON.stringify(payload), 'utf8');
  console.log(
    `💾 ${path.relative(root, outPath)}：${computed.wordCount.toLocaleString()} 個詞（${(fs.statSync(outPath).size / 1024).toFixed(1)} KB）`
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
