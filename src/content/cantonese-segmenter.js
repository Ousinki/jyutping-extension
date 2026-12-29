/**
 * 全網通用的粵語對數機率分詞（Viterbi DAG）與讀音消歧模組
 *
 * 架構設計（借鑒 Jieba / Rime librime / Yomitan / Zhongwen）：
 * 1. 數據驅動對數機率（Viterbi）：以 word-costs.json（融合 rime-cantonese 與 jieba 語料詞頻的 -10*ln(P(w))）
 *    在詞圖（DAG）上求全句最小代價路徑（等價於最大聯合機率 max ∏ P(w_i)），徹底取代手拍權重常數。
 * 2. 詞表職責分層隔離：21,060 條「普通話→粵語對照」橋接詞條嚴格排除在分詞 DAG 之外，
 *    僅作為懸停游標起點（k = 0）的查詢覆蓋層，既避免全文注音標假音，也防止後綴橋接詞反客為主拆散前詞。
 * 3. 懸停劃詞非自拆不變量（Zhongwen / Yomitan 原則）：游標處已收錄／有語料佐證的多字詞 [0..L)，
 *    僅在更短前綴 [0..s) 的後續最優路徑真正跨越 L 與後文組成重疊詞（如「研究+生命」跨越「研究生」、「好+冇癮」跨越「好冇」）時才讓位，
 *    絕不退化為 [0..L) 自身的單字碎片。
 * 4. 完整支援 Unicode 碼位與 CJK 擴展 B 區粵語字（𠺘口、𠮶、𡃁、𠿪、𨋢）。
 */

import {
  isMandarinBridgeEntry,
  readingsOfEntry,
  getAgreedIcuSegmentation,
  isWrittenChineseContext,
  resolvePositionalCharReading,
  isExcludedSentenceCompound,
  hasCuratedDictEntry,
  calibrateSupplementSyllables,
} from './feitsui-enhancer.js';

export const CJK_CHAR_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u{20000}-\u{2FA1F}]/u;

const WORDSHK_MAX_ID = 200000;
const MAX_WORD_LEN = 8;

const DEFAULT_COST_CHAR = 184;
const DEFAULT_COST_WORDSHK = 135;
const DEFAULT_COST_SUPP = 203;
const BRIDGE_CURSOR_COST = 110;

const hasWordshkEntry = (entry) =>
  !!entry &&
  Array.isArray(entry.entries) &&
  entry.entries.some((e) => Number(e && e.id) > 0 && Number(e.id) < WORDSHK_MAX_ID);

/**
 * 由 word-costs.json 建立 O(1) 詞語對數代價查詢函式 (word, entry) => cost。
 * 簡體鍵自動透過 entry.traditional 共用繁體主詞頭的語料代價。
 */
export function createWordCostLookup(wordCostsData) {
  const map = new Map();
  const defaults =
    wordCostsData && Array.isArray(wordCostsData.defaults) && wordCostsData.defaults.length >= 3
      ? wordCostsData.defaults
      : [DEFAULT_COST_CHAR, DEFAULT_COST_WORDSHK, DEFAULT_COST_SUPP];
  const [defChar, defWordshk, defSupp] = defaults;

  const buckets = (wordCostsData && wordCostsData.buckets) || null;
  if (buckets && typeof buckets === 'object') {
    for (const [costStr, wordsBlob] of Object.entries(buckets)) {
      const cost = Number(costStr);
      if (!Number.isFinite(cost) || typeof wordsBlob !== 'string' || !wordsBlob) continue;
      for (const w of wordsBlob.split('\n')) {
        if (w) map.set(w, cost);
      }
    }
  }

  const lookup = (word, entry = null) => {
    const canon = (entry && entry.traditional) || word;
    const hitCanon = map.get(canon);
    if (hitCanon !== undefined) return hitCanon;
    const hitWord = canon !== word ? map.get(word) : undefined;
    if (hitWord !== undefined) return hitWord;
    const cpLen = Array.from(String(word || '')).length;
    if (cpLen <= 1) return defChar;
    return hasWordshkEntry(entry) ? defWordshk : defSupp;
  };

  lookup.hasCorpusData = map.size > 0;
  lookup.defaultSuppCost = defSupp;
  return lookup;
}

const fallbackCostLookup = createWordCostLookup(null);

/**
 * 在一段連續漢字碼位陣列 run 上執行 Viterbi 最小對數代價切分。
 * 當未載入語料詞頻表（!hasCorpusCosts）且提供了 toSimplified 時，以 ICU 撕裂詞界作無語料兜底。
 */
function viterbiSegmentRun(run, entryOf, costFn, hasCorpusCosts, toSimplified) {
  const n = run.length;
  let tearsAgreedWord = null;
  if (!hasCorpusCosts && typeof toSimplified === 'function') {
    const { spans } = getAgreedIcuSegmentation(run.join(''), toSimplified);
    if (spans.size > 0) {
      const parsed = [...spans].map((sp) => sp.split(':').map(Number));
      tearsAgreedWord = (start, finish) =>
        parsed.some(([a, b]) => (a < start && start < b) || (a < finish && finish < b));
    }
  }

  const cost = new Float64Array(n + 1);
  const next = new Int32Array(n + 1);
  const entryAt = new Array(n + 1);
  cost.fill(Infinity);
  cost[n] = 0;
  next[n] = n;

  for (let k = n - 1; k >= 0; k--) {
    for (let len = Math.min(MAX_WORD_LEN, n - k); len >= 1; len--) {
      const w = run.slice(k, k + len).join('');
      const entry = entryOf(w, run, k);
      if (len > 1 && !entry) continue;
      let wordCost = costFn(w, entry);
      if (len > 1 && tearsAgreedWord && tearsAgreedWord(k, k + len)) {
        wordCost += hasWordshkEntry(entry) ? 25 : 180;
      }
      const total = wordCost + cost[k + len];
      if (total < cost[k]) {
        cost[k] = total;
        next[k] = k + len;
        entryAt[k] = entry;
      }
    }
  }

  return { cost, next, entryAt, tearsAgreedWord };
}

/**
 * 將一段純文本切分為全文注音片段陣列：
 * - { type: 'ruby', word: string, chars: Array<{ char: string, jyutping: string }> }
 * - { type: 'text', text: string }
 */
export function segmentTextForFullPageRuby(text, options = {}) {
  const {
    dictionary = null,
    getEntry = null,
    getWordCost = null,
    charReadings = null,
    getCharReadingCounts = null,
    getContextDetails = null,
    toSimplified = null,
  } = options;

  const str = String(text || '');
  if (!str) return [];

  const cps = Array.from(str);
  if (!cps.some((ch) => CJK_CHAR_RE.test(ch))) {
    return [{ type: 'text', text: str }];
  }
  const isSwc = isWrittenChineseContext(str);

  const costFn = typeof getWordCost === 'function' ? getWordCost : fallbackCostLookup;
  const hasCorpusCosts = !!costFn.hasCorpusData;

  const rawEntryOf = (w) => {
    const raw = typeof getEntry === 'function' ? getEntry(w) : (dictionary && dictionary[w]);
    return raw && !isMandarinBridgeEntry(raw) ? raw : null;
  };

  const sentenceEntryOf = (w, run, k) => {
    if (run && w.length > 1 && isExcludedSentenceCompound(w, run, k)) return null;
    return rawEntryOf(w);
  };

  const countsOf = (ch) => {
    if (typeof getCharReadingCounts === 'function') return getCharReadingCounts(ch);
    return (charReadings && charReadings[ch]) || null;
  };

  let tjDetails = [];
  if (typeof getContextDetails === 'function') {
    try {
      const res = getContextDetails(str);
      if (Array.isArray(res) && res.length === cps.length) tjDetails = res;
    } catch (_) {
      tjDetails = [];
    }
  }

  const segments = [];
  const pushText = (t) => {
    if (!t) return;
    const prev = segments[segments.length - 1];
    if (prev && prev.type === 'text') prev.text += t;
    else segments.push({ type: 'text', text: t });
  };

  let i = 0;
  while (i < cps.length) {
    if (!CJK_CHAR_RE.test(cps[i])) {
      pushText(cps[i]);
      i += 1;
      continue;
    }

    let end = i;
    while (end < cps.length && CJK_CHAR_RE.test(cps[end])) end += 1;
    const run = cps.slice(i, end);
    const n = run.length;

    const { next, entryAt } = viterbiSegmentRun(run, sentenceEntryOf, costFn, hasCorpusCosts, toSimplified);

    for (let k = 0; k < n; k = next[k]) {
      const len = next[k] - k;
      const wordChars = run.slice(k, next[k]);
      const word = wordChars.join('');
      const entry = entryAt[k] || null;
      const wordReadings = len > 1 ? readingsOfEntry(entry, len) : [];

      if (wordReadings.length > 0) {
        let best = wordReadings[0];
        if (wordReadings.length > 1 && tjDetails.length === cps.length) {
          let bestScore = -1;
          for (const syls of wordReadings) {
            let sc = 0;
            syls.forEach((s, idx) => {
              if (tjDetails[i + k + idx]?.reading === s) sc += 1;
            });
            if (sc > bestScore) {
              bestScore = sc;
              best = syls;
            }
          }
        }
        if (!hasCuratedDictEntry(entry)) {
          const wordCtxDetails =
            tjDetails.length === cps.length ? wordChars.map((_, idx) => tjDetails[i + k + idx]) : null;
          best = calibrateSupplementSyllables(wordChars, best, {
            getCharReadingCounts: countsOf,
            contextDetails: wordCtxDetails,
          });
        }
        segments.push({
          type: 'ruby',
          word,
          chars: wordChars.map((ch, idx) => ({ char: ch, jyutping: best[idx] || '' })),
        });
      } else {
        const rubyChars = wordChars.map((ch, idx) => {
          const charEntry = len === 1 ? entry : rawEntryOf(ch);
          const tj = tjDetails[i + k + idx] || { reading: '', isPhrase: false };
          const freqRaw = countsOf(ch);
          const freqMap = freqRaw instanceof Map ? freqRaw : freqRaw ? new Map(Object.entries(freqRaw)) : null;

          const candidates = [];
          for (const [syl] of readingsOfEntry(charEntry, 1)) {
            if (!candidates.includes(syl)) candidates.push(syl);
          }
          if (freqMap) {
            for (const syl of freqMap.keys()) {
              if (!candidates.includes(syl)) candidates.push(syl);
            }
          }

          const absPos = i + k + idx;
          const posReading =
            len === 1 ? resolvePositionalCharReading(ch, cps, absPos, isSwc, candidates) : '';

          let chosen = '';
          if (candidates.length === 0) {
            chosen = tj.reading || '';
          } else if (posReading) {
            chosen = posReading;
          } else if (tj.isPhrase && tj.reading && candidates.includes(tj.reading)) {
            chosen = tj.reading;
          } else if (freqMap && freqMap.size > 0) {
            const keys = [...freqMap.keys()];
            chosen = keys.reduce((best, r) => ((freqMap.get(r) || 0) > (freqMap.get(best) || 0) ? r : best), keys[0]);
          } else if (tj.reading && candidates.includes(tj.reading)) {
            chosen = tj.reading;
          } else {
            chosen = candidates[0];
          }
          return { char: ch, jyutping: chosen };
        });

        if (rubyChars.some((c) => c.jyutping)) {
          segments.push({ type: 'ruby', word, chars: rubyChars });
        } else {
          pushText(word);
        }
      }
    }

    i = end;
  }

  return segments;
}

/**
 * 全網懸停劃詞匹配（Viterbi 對數機率前瞻 + Zhongwen/Yomitan 非自拆不變量）：
 * - 始終以游標所在字為起點；返回的 length 為 UTF-16 code units 長度（供 DOM Range 直接使用）。
 * - 普粵對照橋接詞條僅作為 k = 0 處的查詢覆蓋層，絕不進入後續分詞 DAG。
 * - 已收錄／有語料詞頻的多字詞 [0..L) 僅在更短前綴 [0..s) 的最優餘項路徑真正跨越 L 與後文成詞時才讓位。
 */
export function lookupWordAtCursor(searchText, options = {}) {
  const { dictionary = null, getWordCost = null, toSimplified = null } = options;
  if (!searchText || !dictionary) return null;

  const cps = Array.from(String(searchText)).slice(0, 16);
  if (cps.length === 0 || !CJK_CHAR_RE.test(cps[0])) return null;

  const prefixes = [];
  for (let len = Math.min(MAX_WORD_LEN, cps.length); len >= 1; len--) {
    const word = cps.slice(0, len).join('');
    const entry = dictionary[word];
    if (entry) prefixes.push({ cpLen: len, word, entry });
  }
  if (prefixes.length === 0) return null;
  if (prefixes.length === 1) {
    const only = prefixes[0];
    return { word: only.word, entry: only.entry, length: only.word.length };
  }

  const costFn = typeof getWordCost === 'function' ? getWordCost : fallbackCostLookup;
  const hasCorpusCosts = !!costFn.hasCorpusData;
  const defSuppCost = costFn.defaultSuppCost || DEFAULT_COST_SUPP;

  let runEnd = 0;
  while (runEnd < cps.length && CJK_CHAR_RE.test(cps[runEnd])) runEnd += 1;
  const run = cps.slice(0, runEnd);
  const n = run.length;

  const lexicalEntryOf = (w) => {
    const raw = dictionary[w];
    return raw && !isMandarinBridgeEntry(raw) ? raw : null;
  };

  const { cost: remCost, next: remNext, tearsAgreedWord } = viterbiSegmentRun(
    run,
    lexicalEntryOf,
    costFn,
    hasCorpusCosts,
    toSimplified
  );

  const crossesBoundary = (start, boundary) => {
    for (let cur = start; cur < boundary && cur < n; cur = remNext[cur]) {
      if (remNext[cur] > boundary) return true;
    }
    return false;
  };

  const scored = prefixes.map((p) => {
    const isBridge = isMandarinBridgeEntry(p.entry);
    let wordCost = isBridge ? Math.min(costFn(p.word, p.entry), BRIDGE_CURSOR_COST) : costFn(p.word, p.entry);
    if (p.cpLen > 1 && !isBridge && tearsAgreedWord && tearsAgreedWord(0, p.cpLen)) {
      wordCost += hasWordshkEntry(p.entry) ? 25 : 180;
    }
    // 無語料兜底時以微幅長度獎勵保持同代價下較長詞優先
    if (!hasCorpusCosts) wordCost -= 0.5 * p.cpLen;
    const isAttestedOrCurated =
      p.cpLen === 1 ||
      isBridge ||
      hasWordshkEntry(p.entry) ||
      (hasCorpusCosts ? wordCost < defSuppCost : !(tearsAgreedWord && tearsAgreedWord(0, p.cpLen)));
    return {
      ...p,
      total: wordCost + (p.cpLen <= n ? remCost[p.cpLen] : 0),
      isAttestedOrCurated,
    };
  });

  // 從最長候選開始，僅當更短候選總對數代價更低、且其餘項真正跨越當前詞尾成詞（或當前詞為零語料生僻詞）時才切換
  let best = scored[0];
  for (let idx = 1; idx < scored.length; idx++) {
    const cand = scored[idx];
    if (cand.total < best.total) {
      if (!best.isAttestedOrCurated || crossesBoundary(cand.cpLen, best.cpLen)) {
        best = cand;
      }
    }
  }

  return { word: best.word, entry: best.entry, length: best.word.length };
}

/**
 * 按 Unicode 碼位提取子詞與單字候選列表（避免擴展 B 區代理對被 UTF-16 下標切碎）
 */
export function extractSubwordCandidates(word, dictionary) {
  if (!word || typeof word !== 'string' || !dictionary) return [];
  const cps = Array.from(word);
  if (cps.length <= 1) return [];

  const candidates = [word];
  const seen = new Set([word]);

  for (let len = cps.length - 1; len >= 2; len--) {
    for (let i = 0; i <= cps.length - len; i++) {
      const sub = cps.slice(i, i + len).join('');
      if (!seen.has(sub) && dictionary[sub]) {
        seen.add(sub);
        candidates.push(sub);
      }
    }
  }

  for (const ch of cps) {
    if (!seen.has(ch) && dictionary[ch]) {
      seen.add(ch);
      candidates.push(ch);
    }
  }

  return candidates;
}

const BRIDGE_PUNCT_ONLY_RE = /^[\s，、。；：！？,.;:!?「」『』（）()《》〈〉—\-·]+$/u;

/**
 * 推導詞組／成語本身的粵語字面讀音（自動跳過普通話橋接詞條，以非橋接詞庫 + Viterbi + 上下文讀音詞表消歧）。
 * 若包含無法標音的西文、數字或省略號模板（如「Wi-Fi」「⋯得要死」），返回空字串以免輸出殘缺讀音。
 */
export function resolveLiteralJyutping(text, options = {}) {
  if (!text || typeof text !== 'string') return '';
  const segments = segmentTextForFullPageRuby(text, options);
  const syllables = [];
  for (const seg of segments) {
    if (seg.type === 'ruby') {
      for (const c of seg.chars) {
        if (!c.jyutping) return '';
        syllables.push(c.jyutping);
      }
    } else if (seg.text && !BRIDGE_PUNCT_ONLY_RE.test(seg.text)) {
      return '';
    }
  }
  return syllables.length > 0 ? syllables.join(' ') : '';
}
