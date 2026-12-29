/**
 * JHK 粵拼上標字體：OpenType GSUB Lookup Type 6（Chaining Contextual Substitution）
 * 規則編譯器、口語誤劫持剪枝器與 1:1 順序掃描模擬器。
 *
 * OpenType GSUB 執行不變量（與 HarfBuzz / CoreText / DirectWrite 完全一致）：
 * 1. 每條規則均為單目標替換（inputCount = 1）：目標位僅匹配尚未被替換的原字 glyph（uXXXX）；
 * 2. 一旦某字位在較高優先級 Lookup 命中，即替換為 uXXXX.<syl> 或 uXXXX.lock（鎖定原預設音），
 *    後續 Lookup 的目標位不再匹配它（防止短詞覆蓋長詞或句末標點覆蓋「酒吧！」）；
 * 3. 前後文（backtrack / lookahead）匹配該字的全變體 Glyph Class（@G_XXXX = [uXXXX, uXXXX.*, uXXXX.lock]），
 *    因此鄰字已被前序 Lookup 替換後，絕不影響當前字識別上下文！
 */

import { CJK_CHAR_RE } from '../../src/content/cantonese-segmenter.js';
import { decodeJyutping } from '../../src/content/to-jyutping-lite.js';
import { VARIANT_PAIRS, WORDSHK_MAX_ID } from '../../scripts/sync-app-dictionary.js';
import { countTrainCharReadings } from './corpus.mjs';

const SYLLABLE_RE = /^[a-z]+[1-6]$/;
export const CLAUSE_PUNCT_SET = new Set([
  '？', '?', '。', '！', '!', '，', ',', '、', '；', ';', '：', ':',
  '」', '』', '）', ')', '】', '》', '…', '~', '～',
]);

function isCjk(ch) {
  return !!ch && CJK_CHAR_RE.test(ch);
}

/**
 * 解析 vendor/to-jyutping/trie.txt 內所有多字短語（長度 2..5）的首選讀音。
 * @param {string} trieText
 * @returns {Array<{ word: string, cps: string[], syls: string[] }>}
 */
export function extractTriePhrases(trieText) {
  if (!trieText) return [];
  const out = [];
  const s = Array.from(String(trieText));
  const pathChars = [];
  const depths = [0];

  for (let i = 1; depths.length && i < s.length;) {
    let d = depths[depths.length - 1];
    while (i < s.length && s[i].codePointAt(0) >= 256) {
      pathChars[d] = s[i++];
      d++;
    }
    const values = [];
    while (i < s.length && s[i].codePointAt(0) < 123) {
      const w = [];
      for (let c = 0; c < d;) {
        w.push(decodeJyutping((s[i++].charCodeAt(0) - 33) * 90 + (s[i++].charCodeAt(0) - 33)));
        if (s[i] === '~') i++;
        else c++;
      }
      values.push(w);
    }
    if (values.length > 0 && d >= 2 && d <= 5) {
      const cps = pathChars.slice(0, d);
      if (cps.every(isCjk) && values[0].length === d && values[0].every((x) => SYLLABLE_RE.test(x))) {
        out.push({ word: cps.join(''), cps, syls: values[0] });
      }
    }
    if (s[i] === '{') {
      i++;
      depths.push(d);
    } else if (s[i] === '}') {
      i++;
      depths.pop();
    }
  }
  return out;
}

function getPrimaryDictSyllables(cps, entry) {
  if (!entry || entry.zh === true) return null;
  if (Array.isArray(entry.entries)) {
    const whk = entry.entries.find((sub) => sub && sub.id > 0 && sub.id < WORDSHK_MAX_ID && Array.isArray(sub.pronunciations) && sub.pronunciations[0]?.jyutping);
    if (whk) {
      const s = whk.pronunciations[0].jyutping.trim().toLowerCase().split(/\s+/);
      if (s.length === cps.length && s.every((x) => SYLLABLE_RE.test(x))) return s;
    }
  }
  if (typeof entry.jyutping === 'string' && entry.jyutping.trim()) {
    const s = entry.jyutping.trim().toLowerCase().split(/\s+/);
    if (s.length === cps.length && s.every((x) => SYLLABLE_RE.test(x))) return s;
  }
  return null;
}

function isCuratedWordsHkEntry(entry) {
  return !!(entry && !entry.zh && Array.isArray(entry.entries) && entry.entries.some((sub) => sub && sub.id > 0 && sub.id < WORDSHK_MAX_ID));
}

function ruleSignature(backtrack, target, lookahead) {
  return `${backtrack.join('')}|${target}|${lookahead.join('')}`;
}

/**
 * 單次線性掃描 spokenTrain，預統計所有 2..4 字窗口內各目標字位置的真實讀音分佈。
 */
function indexTrainContextStats(spokenTrain) {
  const stats = new Map();
  const record = (sig, gold) => {
    let m = stats.get(sig);
    if (!m) stats.set(sig, (m = new Map()));
    m.set(gold, (m.get(gold) || 0) + 1);
  };

  for (const sent of spokenTrain || []) {
    if (!sent || !Array.isArray(sent.tokens)) continue;
    const toks = sent.tokens;
    const n = toks.length;

    for (let start = 0; start < n; start++) {
      if (!isCjk(toks[start].char)) continue;
      for (let len = 2; len <= 4 && start + len <= n; len++) {
        let allCjk = true;
        for (let k = 1; k < len; k++) {
          if (!isCjk(toks[start + k].char)) {
            allCjk = false;
            break;
          }
        }
        if (!allCjk) break;

        const windowChars = [];
        for (let k = 0; k < len; k++) windowChars.push(toks[start + k].char);

        for (let pos = 0; pos < len; pos++) {
          const gold = toks[start + pos].jyutping;
          if (!gold) continue;
          const bt = windowChars.slice(0, pos);
          const tg = windowChars[pos];
          const la = windowChars.slice(pos + 1);
          record(ruleSignature(bt, tg, la), gold);
        }
      }
    }
  }

  return stats;
}

/**
 * 編譯 OpenType GSUB 字體消歧模型。
 *
 * @param {{
 *   spokenTrain?: Array<{ text: string, tokens: Array<{ char: string, jyutping: string | null }> }>,
 *   dictionary?: Record<string, any>,
 *   wordCostFn?: ((word: string) => number) | null,
 *   trieText?: string,
 *   mode?: 'pruned' | 'unpruned' | 'unigram' | 'dict-first',
 * }} options
 */
export function compileGsubModel({
  spokenTrain = [],
  dictionary = {},
  wordCostFn = null,
  trieText = '',
  mode = 'pruned',
} = {}) {
  const defaultReadings = new Map();
  const trainCharCounts = mode === 'dict-first' ? new Map() : countTrainCharReadings(spokenTrain, 1);

  if (mode !== 'dict-first') {
    for (const [ch, rMap] of trainCharCounts) {
      const first = rMap.keys().next().value;
      if (first) defaultReadings.set(ch, first);
    }
  }

  // 詞典單字回退
  for (const [key, entry] of Object.entries(dictionary || {})) {
    const cps = Array.from(key);
    if (cps.length !== 1 || !isCjk(cps[0])) continue;
    if (defaultReadings.has(cps[0])) continue;
    const syls = getPrimaryDictSyllables(cps, entry);
    if (syls && syls[0]) defaultReadings.set(cps[0], syls[0]);
  }

  // 異體字預設音同步
  for (const [from, to] of VARIANT_PAIRS) {
    if (defaultReadings.has(from) && !defaultReadings.has(to)) {
      defaultReadings.set(to, defaultReadings.get(from));
    } else if (defaultReadings.has(to) && !defaultReadings.has(from)) {
      defaultReadings.set(from, defaultReadings.get(to));
    }
  }

  if (mode === 'dict-first' || mode === 'unigram') {
    return {
      mode,
      defaultReadings,
      polyphoneVariants: new Map(),
      lockedChars: new Set(),
      lookups: [],
    };
  }

  const ctxStats = indexTrainContextStats(spokenTrain);

  // 收集詞表候選短語（長度 2..5）
  const phraseMap = new Map(); // word -> { cps, syls, cost, isCurated, source }
  const triePhrases = extractTriePhrases(trieText);
  for (const tp of triePhrases) {
    const cost = typeof wordCostFn === 'function' ? wordCostFn(tp.word) : 145;
    phraseMap.set(tp.word, { cps: tp.cps, syls: tp.syls, cost, isCurated: true, source: 'trie' });
  }

  for (const [word, entry] of Object.entries(dictionary || {})) {
    if (!entry || entry.zh === true) continue;
    const cps = Array.from(word);
    if (cps.length < 2 || cps.length > 5 || !cps.every(isCjk)) continue;
    const syls = getPrimaryDictSyllables(cps, entry);
    if (!syls) continue;
    const curated = isCuratedWordsHkEntry(entry);
    const cost = typeof wordCostFn === 'function' ? wordCostFn(word) : (curated ? 140 : 195);
    const existing = phraseMap.get(word);
    // Words.hk 規範條目或已有 trie 條目優先；若未收錄則採用
    if (!existing || (curated && existing.source !== 'wordshk')) {
      phraseMap.set(word, {
        cps,
        syls,
        cost,
        isCurated: curated || !!existing?.isCurated,
        source: curated ? 'wordshk' : 'dict',
      });
    }
  }

  // 將候選短語展開為單字位規則（僅當 syl !== defaultReading，或末字為 呢(ni1)/吧(baa1) 需鎖定防句末標點覆寫）
  const CLAUSE_PROTECT_CHARS = new Set(['呢', '吧']);
  const candidateBySig = new Map();

  const considerRule = (bt, target, la, replacement, cost, isCurated, fromCorpus = false) => {
    const def = defaultReadings.get(target);
    if (!def) return;
    const isProtectLock = replacement === def && la.length === 0 && bt.length >= 1 && CLAUSE_PROTECT_CHARS.has(target);
    if (replacement === def && !isProtectLock) return;

    const sig = ruleSignature(bt, target, la);
    const dist = ctxStats.get(sig);
    let wins = 0;
    let defaultHits = 0;
    let total = 0;
    if (dist) {
      for (const [g, c] of dist) {
        total += c;
        if (g === replacement) wins += c;
        if (g === def) defaultHits += c;
      }
    }

    if (mode === 'pruned' && !isProtectLock) {
      if (total > 0) {
        // 在真實口語訓練集中出現過：替換後的命中次數必須嚴格高於原預設音命中次數
        if (wins <= defaultHits) return;
        // 雙字詞若僅 1 勝 0 負但非編纂高頻詞，容易過擬合，要求 curated 或 cost <= 175 或 wins >= 2
        if (bt.length + 1 + la.length === 2 && wins === 1 && !isCurated && cost > 175 && !fromCorpus) return;
      } else {
        // 訓練集中未出現的靜態詞條：僅保留《粵典》/trie 編纂詞或有語料詞頻佐證（cost <= 180）的詞，剔除生僻拼湊詞
        if (!isCurated && cost > 180) return;
      }
    }

    const score = (wins - defaultHits) * 100 - cost;
    const prev = candidateBySig.get(sig);
    if (!prev || score > prev.score) {
      candidateBySig.set(sig, {
        backtrack: bt,
        target,
        lookahead: la,
        replacement,
        isLock: replacement === def,
        spanLen: bt.length + 1 + la.length,
        cost,
        wins,
        defaultHits,
        score,
      });
    }
  };

  for (const ph of phraseMap.values()) {
    const len = ph.cps.length;
    for (let pos = 0; pos < len; pos++) {
      const bt = ph.cps.slice(0, pos);
      const tg = ph.cps[pos];
      const la = ph.cps.slice(pos + 1);
      considerRule(bt, tg, la, ph.syls[pos], ph.cost, ph.isCurated, false);
    }
  }

  // 從 spokenTrain 自動挖掘詞典未覆蓋的高頻口語變調／固定搭配（2-gram & 3-gram，僅限 pruned 模式）
  if (mode === 'pruned') {
    for (const [sig, dist] of ctxStats) {
      const [btStr, target, laStr] = sig.split('|');
      const def = defaultReadings.get(target);
      if (!def) continue;
      const bt = Array.from(btStr);
      const la = Array.from(laStr);
      const spanLen = bt.length + 1 + la.length;
      if (spanLen !== 2 && spanLen !== 3) continue;

      let bestSyl = null;
      let bestCount = 0;
      let defCount = 0;
      let total = 0;
      for (const [g, c] of dist) {
        total += c;
        if (g === def) defCount = c;
        if (c > bestCount) {
          bestCount = c;
          bestSyl = g;
        }
      }
      // 嚴格門檻防過擬合：至少出現 3 次、佔該上下文 >= 75%，且淨勝預設音 >= 2 次
      if (
        bestSyl &&
        bestSyl !== def &&
        bestCount >= 3 &&
        bestCount - defCount >= 2 &&
        bestCount / total >= 0.75
      ) {
        considerRule(bt, target, la, bestSyl, 120, true, true);
      }
    }
  }

  // Lookup L1：挖掘針對已入選 2-gram 規則的 3-gram 負向口語保護鎖（如「唔 + 會見 -> 會.lock(wui5)」）
  const guardLocks = [];
  if (mode === 'pruned') {
    const active2Grams = [...candidateBySig.values()].filter((r) => r.spanLen === 2 && !r.isLock);
    const active2ByTarget = new Map();
    for (const r of active2Grams) {
      let list = active2ByTarget.get(r.target);
      if (!list) active2ByTarget.set(r.target, (list = []));
      list.push(r);
    }

    for (const [sig, dist] of ctxStats) {
      const [btStr, target, laStr] = sig.split('|');
      const rules2 = active2ByTarget.get(target);
      if (!rules2) continue;
      const bt = Array.from(btStr);
      const la = Array.from(laStr);
      if (bt.length + 1 + la.length !== 3) continue;

      const def = defaultReadings.get(target);
      const defCount = dist.get(def) || 0;
      if (defCount < 2) continue;

      // 檢查此 3-gram 是否包含某條已啟用的 2-gram 破音規則，但在此 3-gram 中原預設音反而勝出
      const triggered = rules2.find((r2) => {
        const btMatch = r2.backtrack.length === 0 || (
          bt.length >= r2.backtrack.length &&
          r2.backtrack.every((ch, idx) => bt[bt.length - r2.backtrack.length + idx] === ch)
        );
        const laMatch = r2.lookahead.length === 0 || (
          la.length >= r2.lookahead.length &&
          r2.lookahead.every((ch, idx) => la[idx] === ch)
        );
        return btMatch && laMatch;
      });
      if (!triggered) continue;

      const altCount = dist.get(triggered.replacement) || 0;
      if (defCount > altCount) {
        guardLocks.push({
          backtrack: bt,
          target,
          lookahead: la,
          replacement: def,
          isLock: true,
          spanLen: 3,
          score: (defCount - altCount) * 100,
        });
      }
    }
    guardLocks.sort((a, b) => b.score - a.score);
  }

  const allRules = [...candidateBySig.values()];
  const sortRules = (arr) => arr.sort((a, b) => b.spanLen - a.spanLen || b.score - a.score || a.cost - b.cost);

  const l2Long = sortRules(allRules.filter((r) => r.spanLen >= 4));
  const l3Tri = sortRules(allRules.filter((r) => r.spanLen === 3));
  const l4Bi = sortRules(allRules.filter((r) => r.spanLen === 2));

  const l5Punct = [];
  if (mode === 'pruned') {
    if (defaultReadings.get('呢') && defaultReadings.get('呢') !== 'ne1') {
      l5Punct.push({
        backtrack: ['@ANY_CJK'],
        target: '呢',
        lookahead: ['@CLAUSE_PUNCT'],
        replacement: 'ne1',
        isLock: false,
        spanLen: 3,
      });
    }
    if (defaultReadings.get('吧') && defaultReadings.get('吧') !== 'baa6') {
      l5Punct.push({
        backtrack: ['@ANY_CJK'],
        target: '吧',
        lookahead: ['@CLAUSE_PUNCT'],
        replacement: 'baa6',
        isLock: false,
        spanLen: 3,
      });
    }
  }

  const lookups = [
    { id: 'L1_guard_locks', rules: guardLocks },
    { id: 'L2_4plus_compounds', rules: l2Long },
    { id: 'L3_3char_compounds', rules: l3Tri },
    { id: 'L4_2char_compounds', rules: l4Bi },
    { id: 'L5_clause_punct', rules: l5Punct },
  ].filter((lk) => lk.rules.length > 0);

  // 統計需生成的複合字形（uXXXX.<syl> 與 uXXXX.lock）
  const polyphoneVariants = new Map();
  const lockedChars = new Set();
  for (const lk of lookups) {
    for (const r of lk.rules) {
      if (r.isLock) {
        lockedChars.add(r.target);
      } else {
        let set = polyphoneVariants.get(r.target);
        if (!set) polyphoneVariants.set(r.target, (set = new Set()));
        set.add(r.replacement);
      }
      // 按目標字建立每層快速索引以加速模擬與 GSUB 分桶
    }
  }
  for (const lk of lookups) {
    const byTarget = new Map();
    for (const r of lk.rules) {
      let arr = byTarget.get(r.target);
      if (!arr) byTarget.set(r.target, (arr = []));
      arr.push(r);
    }
    lk.byTarget = byTarget;
  }

  const normalizedVariants = new Map();
  for (const [ch, set] of polyphoneVariants) {
    normalizedVariants.set(ch, [...set].sort());
  }

  return {
    mode,
    defaultReadings,
    polyphoneVariants: normalizedVariants,
    lockedChars,
    lookups,
  };
}

function matchContextToken(patternToken, actualChar) {
  if (patternToken === '@ANY_CJK') return isCjk(actualChar);
  if (patternToken === '@CLAUSE_PUNCT') return CLAUSE_PUNCT_SET.has(actualChar);
  return patternToken === actualChar;
}

/**
 * 1:1 模擬 OpenType GSUB 順序 Lookup 掃描：
 * - 每一層 Lookup 從左至右掃描；
 * - 僅當位置 i 仍為未替換原字（locked[i] === false）時嘗試匹配該層規則；
 * - 前後文（backtrack / lookahead）匹配底層字元（對應全變體類 @G_XXXX），不受鄰字是否已替換影響。
 *
 * @param {ReturnType<typeof compileGsubModel>} model
 * @param {string} text
 * @returns {Array<string | null>}
 */
export function simulateGsubShaping(model, text) {
  const chars = Array.from(String(text || ''));
  const n = chars.length;
  const readings = new Array(n);
  const locked = new Uint8Array(n);

  for (let i = 0; i < n; i++) {
    readings[i] = model.defaultReadings.get(chars[i]) || null;
  }

  for (const lk of model.lookups) {
    const byTarget = lk.byTarget;
    for (let i = 0; i < n; i++) {
      if (locked[i]) continue;
      const rules = byTarget ? byTarget.get(chars[i]) : null;
      if (!rules) continue;

      for (let rIdx = 0; rIdx < rules.length; rIdx++) {
        const rule = rules[rIdx];
        const btLen = rule.backtrack.length;
        const laLen = rule.lookahead.length;
        if (i < btLen || i + 1 + laLen > n) continue;

        let ok = true;
        for (let b = 0; b < btLen; b++) {
          if (!matchContextToken(rule.backtrack[b], chars[i - btLen + b])) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;

        for (let f = 0; f < laLen; f++) {
          if (!matchContextToken(rule.lookahead[f], chars[i + 1 + f])) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;

        readings[i] = rule.replacement;
        locked[i] = 1;
        break;
      }
    }
  }

  return readings;
}
