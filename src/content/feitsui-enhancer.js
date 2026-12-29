/**
 * 翡翠粵語歌詞（feitsui.com）專屬排版與學習優化模組
 *
 * 功能：
 * 1. 自動去除歌詞行間穿插的「翡翠粵語歌詞 https://www.feitsui.com/...」宣傳水印（顯示 + 複製雙淨化）
 * 2. 結合 JHK 20 萬詞庫進行詞組級分詞與多音字消歧：
 *    - 以詞組為單位輸出 <ruby data-word="分開">分<rt>fan1</rt>開<rt>hoi1</rt></ruby>
 *    - 懸停查詞直接命中完整詞語（如「分開」「應該」「相擁」），不再被拆成單字
 *    - 自動根據詞語語境確定正確粵拼讀音（消除原站 fan1/fan6、sing1/seng1、jing13 等逐字未消歧問題）
 *    - 分詞取全句最優切法；落單的字以詞庫讀音為準（Words.hk 例句統計 char-readings.json），
 *      原站標音只作交叉驗證，每個字只顯示一個讀音
 *    - to-jyutping（CanCLID）的上下文讀音作第二個獨立意見（src/content/to-jyutping-lite.js）
 *    - 當用戶切換至廣州話拼音／教院拼音／耶魯拼音時，保留原站對應拼音並維持詞組級懸停查詞
 * 3. 提供輕量控制條：上標模式（常顯 / 懸停盲唱 / 還原原版）、專注閱讀模式、暖曜石深色主題、一鍵純淨複製
 * 4. 每句歌詞懸停浮現朗讀按鈕，調用插件現有粵語 TTS 逐句跟讀
 */

import { convertToSuperscriptTone } from './text-utils.js';
import { dictHtml, escapeHtml, isDefinitionless, noDefinitionText, normalizeDef } from '../shared/dict-text.js';
import { buildDetailSenses, shouldExpandExamplesByDefault } from '../shared/wordbook-senses.js';
import { trackContentEvent } from './analytics-client.js';

const PREFS_KEY = 'jhk_feitsui_prefs_v1';
const STYLE_ID = 'jhk-feitsui-enhancer-style';
const SWITCHING_STYLE_ID = 'jhk-feitsui-theme-switching';
const TOOLBAR_CLASS = 'jhk-feitsui-toolbar';
const SIDE_DICT_ID = 'jhk-feitsui-side-dict';
const ENHANCED_ATTR = 'data-jhk-feitsui-enhanced';

const CJK_CHAR_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u{20000}-\u{2FA1F}]/u;
const YUE_COLLOQUIAL_MARKERS_RE = /[唔冇嘅咗喺佢啲嘢畀俾嚟噉咁吖㗎喇喎咩邊度點解]/u;
const SWC_MARKERS_RE = /[的了在他她們它您別把被沒這那很說吧嗎勿於與並須]/u;
// 封閉類語法虛詞／代詞／助動詞：詞庫未收錄（!entry）時不允許由瀏覽器 ICU 強行黏合成假詞（如「的是」「都在」「就有」「還說」「誰能」「笑了」）
const ICU_UNRECORDED_GRAMMAR_CHAR_RE = /[的了得着著過是也在有都就又還更很太最不沒別把被給向從對跟和與或我你他她它咱誰能會可要敢肯想願應該]/u;

export function isWrittenChineseContext(text) {
  if (!text) return false;
  return !YUE_COLLOQUIAL_MARKERS_RE.test(text) && SWC_MARKERS_RE.test(text);
}

/**
 * 單字句法位置消歧（僅針對作為獨立單字切分出的語法虛詞／敬辭）：
 * - 書面語敬辭「請／请」：cing2（避免口語殘差字頻「請你食飯 ceng2」覆蓋公文／告示「請勿吸煙 cing2」）
 * - 句末／分句末語氣詞「吧」：baa6（避免被口語字頻表中的「酒吧 baa1」帶偏）
 * - 句末／分句末疑問詞「呢」：ne1（避免被指示代詞「呢本 ni1」帶偏）
 * - 書面語句末疑問詞「嗎」：maa1
 * - 書面語動詞後動態助詞「着／著」：zoek6（不影響粵語口語「唔着鞋 zoek3」）
 */
export function resolvePositionalCharReading(ch, cps, pos, isSwc, candidates = null) {
  if (isSwc && (ch === '請' || ch === '请')) {
    if (!Array.isArray(candidates) || candidates.length === 0 || candidates.includes('cing2')) {
      return 'cing2';
    }
  }
  if (pos <= 0 || !CJK_CHAR_RE.test(cps[pos - 1])) return '';
  const nextCh = cps[pos + 1] || '';
  const isClauseEnd = !nextCh || !CJK_CHAR_RE.test(nextCh);
  let target = '';
  if (isClauseEnd && ch === '吧') target = 'baa6';
  else if (isClauseEnd && ch === '呢') target = 'ne1';
  else if (isClauseEnd && isSwc && ch === '嗎') target = 'maa1';
  else if (isSwc && (ch === '着' || ch === '著')) target = 'zoek6';
  if (!target) return '';
  if (Array.isArray(candidates) && candidates.length > 0 && !candidates.includes(target)) {
    return '';
  }
  return target;
}

const METROPOLIS_PREFIX_RE = /^[大新際际]$/u;
const METROPOLIS_SUFFIX_RE = /^[區区]$/u;

/**
 * 整句分詞 DAG 中排除的「組合型偽複合詞」（懸停查詞 lookupWordAtCursor 不調用此函式，保留 100% 詞頭直查）：
 * - 「嘅嘢」：詞條標變調 ge2 je5，但真實句子中絕大多數為組合結構「嘅(ge3) + 嘢(je5)」；
 * - 「都會／都会」：詞條僅收名詞「大都市 dou1 wui6」，真實句子中絕大多數為副詞+助動詞「都(dou1) + 會(wui5)」，
 *   僅在前後鄰字構成都市義（如「大都會」「國際都會」「新都會」「都會區」）時保留複合詞。
 */
export function isExcludedSentenceCompound(word, run, k) {
  if (word === '嘅嘢') return true;
  if (word === '都會' || word === '都会') {
    const prev = k > 0 ? run[k - 1] : '';
    const next = k + 2 < run.length ? run[k + 2] : '';
    if (METROPOLIS_PREFIX_RE.test(prev) || METROPOLIS_SUFFIX_RE.test(next)) {
      return false;
    }
    return true;
  }
  return false;
}
const WATERMARK_RE = /(?:翡翠[粵粤][語语]歌[詞词]|https?:\/\/(?:www\.)?feitsui\.com\/)/i;
const MANDARIN_BRIDGE_RE = /普通[話话][詞词][彙汇]，[對对][應应]地道[粵粤][語语][說说]法/;

/**
 * 判斷詞條是否為「普通話→粵語對照」橋接詞條（如「怎麼會」→ 邊度/點解/冇理由/邊會）
 * 這類詞條的 jyutping 欄位實為對應首個粵語詞的讀音（如 bin1 dou6），並非普通話詞頭本身讀音。
 */
export function isMandarinBridgeEntry(entry) {
  if (!entry || typeof entry !== 'object') return false;
  if (Array.isArray(entry.english) && entry.english.some((s) => typeof s === 'string' && MANDARIN_BRIDGE_RE.test(s))) {
    return true;
  }
  if (Array.isArray(entry.entries)) {
    for (const sub of entry.entries) {
      if (sub && Array.isArray(sub.defs)) {
        for (const d of sub.defs) {
          if (d && typeof d.eng === 'string' && MANDARIN_BRIDGE_RE.test(d.eng)) {
            return true;
          }
        }
      }
    }
  }
  return false;
}

/**
 * 判斷當前頁面是否屬於翡翠粵語歌詞網
 */
export function isFeitsuiHost(hostname) {
  if (!hostname || typeof hostname !== 'string') return false;
  const h = hostname.toLowerCase();
  return h === 'feitsui.com' || h.endsWith('.feitsui.com');
}

/**
 * 判斷某一行是否為站內穿插的宣傳水印行
 */
export function isWatermarkLine(lineText) {
  if (!lineText || typeof lineText !== 'string') return false;
  const trimmed = lineText.trim();
  if (!trimmed) return false;
  return WATERMARK_RE.test(trimmed);
}

/**
 * 判斷某一行是否為粵拼 / 廣州話拼音 / 教院拼音 / 耶魯拼音行
 */
export function isRomanizationLine(lineText) {
  if (!lineText || typeof lineText !== 'string') return false;
  const trimmed = lineText.trim();
  if (!trimmed) return false;
  if (CJK_CHAR_RE.test(trimmed)) return false;
  if (isWatermarkLine(trimmed)) return false;
  const cleaned = trimmed.replace(/[A-Za-zÀ-ÖØ-öø-ÿāáǎàēéěèīíǐìōóǒòūúǔù0-9/\-\s.,!?'"()（）:：;；~…—–·]+/g, '');
  if (cleaned.length > 0) return false;
  return tokenizeRomanization(trimmed).length > 0;
}

/**
 * 將一行羅馬音拆分為逐字對應的音節陣列
 */
export function tokenizeRomanization(lineText) {
  if (!lineText || typeof lineText !== 'string') return [];
  return lineText
    .trim()
    .split(/\s+/)
    .map((tok) => tok.replace(/^\/+|\/+$/g, ''))
    .filter(Boolean);
}

/**
 * 解析單個音節 token，處理多音斜杠（如 fan1/fan6、sing1/seng1、bei6/）
 */
export function parseSyllableToken(token) {
  const cleaned = String(token || '').trim().replace(/^\/+|\/+$/g, '');
  if (!cleaned) return { primary: '', variants: [], raw: '' };
  const parts = cleaned
    .split('/')
    .map((p) => p.trim())
    .filter(Boolean);
  const unique = [];
  for (const p of parts) {
    if (!unique.includes(p)) unique.push(p);
  }
  return {
    primary: unique[0] || cleaned,
    variants: unique,
    raw: unique.join('/'),
  };
}

/**
 * 從 JHK 詞典條目提取第一組標準粵拼音節陣列
 */
export function extractDictSyllables(entry) {
  if (!entry || !entry.jyutping) return [];
  const raw = Array.isArray(entry.jyutping) ? entry.jyutping[0] : entry.jyutping;
  if (!raw || typeof raw !== 'string') return [];
  return raw
    .trim()
    .split(/[\s\u200A]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * 將一句中文歌詞與對應的一行羅馬音逐字對齊（純字面回退對齊，供非粵拼方案或詞典未載入時使用）
 */
export function alignLyricWithRomanization(lyricLine, romanLine) {
  const chars = Array.from(String(lyricLine || ''));
  const tokens = tokenizeRomanization(romanLine);
  const cjkCount = chars.filter((ch) => CJK_CHAR_RE.test(ch)).length;

  if (cjkCount === 0 || tokens.length === 0) return null;
  if (Math.abs(cjkCount - tokens.length) > Math.max(2, Math.floor(cjkCount * 0.25))) {
    return null;
  }

  const segments = [];
  let tokIdx = 0;

  for (const ch of chars) {
    if (CJK_CHAR_RE.test(ch) && tokIdx < tokens.length) {
      const parsed = parseSyllableToken(tokens[tokIdx++]);
      segments.push({
        type: 'ruby',
        char: ch,
        primary: parsed.primary,
        variants: parsed.variants,
        raw: parsed.raw,
      });
    } else {
      const prev = segments[segments.length - 1];
      if (prev && prev.type === 'text') {
        prev.text += ch;
      } else {
        segments.push({ type: 'text', text: ch });
      }
    }
  }

  return segments;
}

const WORDSHK_MAX_ID = 200000;
const MAX_WORD_LEN = 8;

const syllableBase = (syl) => String(syl || '').replace(/\d+$/, '');

/**
 * 把原站的音節變體展開成逐個帶單一聲調的讀音：
 * jing13 → jing1、jing3（原站以兩個數字表示兩讀皆可）；wui（漏標聲調）保持 wui。
 */
export function expandReadingVariants(variants) {
  const out = [];
  for (const v of variants || []) {
    const m = String(v || '').toLowerCase().match(/^([a-z]+)(\d*)$/);
    if (!m) continue;
    const [, base, tones] = m;
    const list = tones.length > 1 ? Array.from(tones).map((t) => base + t) : [base + tones];
    for (const r of list) if (!out.includes(r)) out.push(r);
  }
  return out;
}

const hasWordshkEntry = (entry) =>
  !!entry && Array.isArray(entry.entries) && entry.entries.some((e) => Number(e && e.id) > 0 && Number(e.id) < WORDSHK_MAX_ID);

export const hasCuratedDictEntry = (entry) =>
  !!entry && Array.isArray(entry.entries) && entry.entries.some((e) => Number(e && e.id) > 0);

/**
 * 校準未經人工審校的 id = 0 補充多字詞讀音（保留 <ruby> 詞組分組不拆散，同時修正 CC-Canto 罕見異調如 㗎喇 gaa2 laa1、唔會 m4 wui2、嚟㗎 lai2 gaa2）：
 * 1. 若翡翠原站已明確標出與該音節吻合的讀音，優先保留原站吻合音；
 * 2. 若 to-jyutping 在該位置命中多字短語（isPhrase === true），採用短語讀音（如 成個 seng4 go3、朝朝 ziu1 ziu1、呢樣 ni1 joeng6）；
 * 3. 若字頻表中該字的首選讀音出現次數顯著壓倒補充詞條所標讀音（>= 5 倍且 >= 10 次），校準為首選讀音（絕不觸碰差距 < 5 倍的文白異讀如 生 sang1/saang1）。
 */
export function calibrateSupplementSyllables(
  wordChars,
  baseSyls,
  { getCharReadingCounts = null, contextDetails = null, feitsuiVariants = null } = {}
) {
  return wordChars.map((ch, idx) => {
    const curSyl = baseSyls[idx] || '';
    if (feitsuiVariants && feitsuiVariants[idx] && feitsuiVariants[idx].length > 0) {
      const fv = expandReadingVariants(feitsuiVariants[idx]);
      if (fv.includes(curSyl)) return curSyl;
    }
    const tj = contextDetails && contextDetails[idx];
    if (tj && tj.isPhrase && tj.reading) {
      return tj.reading;
    }
    const freqRaw = typeof getCharReadingCounts === 'function' ? getCharReadingCounts(ch) : null;
    if (freqRaw) {
      const entries = freqRaw instanceof Map ? [...freqRaw.entries()] : Object.entries(freqRaw);
      if (entries.length > 0) {
        let topSyl = entries[0][0];
        let topCnt = Number(entries[0][1]) || 0;
        let curCnt = 0;
        for (const [syl, rawCnt] of entries) {
          const cnt = Number(rawCnt) || 0;
          if (cnt > topCnt) {
            topCnt = cnt;
            topSyl = syl;
          }
          if (syl === curSyl) curCnt = cnt;
        }
        if (topSyl && topSyl !== curSyl && topCnt >= Math.max(10, curCnt * 8)) {
          return topSyl;
        }
      }
    }
    return curSyl;
  });
}

/**
 * 列出詞條所有讀音（各義項的 pronunciations 與頂層 jyutping，去重，保留次序），
 * 只留音節數等於 syllableCount 的。
 */
export function readingsOfEntry(entry, syllableCount) {
  if (!entry) return [];
  const raw = [];
  for (const sub of Array.isArray(entry.entries) ? entry.entries : []) {
    for (const pr of (sub && sub.pronunciations) || []) {
      if (pr && typeof pr.jyutping === 'string') raw.push(pr.jyutping);
    }
  }
  const top = Array.isArray(entry.jyutping) ? entry.jyutping : [entry.jyutping];
  for (const t of top) if (typeof t === 'string') raw.push(t);
  const out = [];
  const seen = new Set();
  for (const r of raw) {
    const syls = r.trim().toLowerCase().split(/[\s\u200A]+/).filter(Boolean);
    if (syls.length === 0 || (syllableCount && syls.length !== syllableCount)) continue;
    if (!syls.every((s) => /^[a-z]+[1-6]$/.test(s))) continue;
    const key = syls.join(' ');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(syls);
  }
  return out;
}

/**
 * 由詞庫統計每個字在多字詞裡的讀音次數：只看 Words.hk 義項（id 1–199999）、
 * 只看字頭就是鍵本身的條目（簡體別名鍵不重複計），音節數須與字數相同。
 * 回傳 Map<字, Map<讀音, 次數>>。
 */
export function buildCharReadingCounts(dictionary) {
  const counts = new Map();
  if (!dictionary) return counts;
  for (const [key, rec] of Object.entries(dictionary)) {
    if (!rec || rec.traditional !== key || !Array.isArray(rec.entries)) continue;
    const chars = Array.from(key);
    if (chars.length < 2 || !chars.every((c) => CJK_CHAR_RE.test(c))) continue;
    for (const sub of rec.entries) {
      const id = Number(sub && sub.id);
      if (!(id > 0 && id < WORDSHK_MAX_ID)) continue;
      for (const pr of sub.pronunciations || []) {
        const syls = String((pr && pr.jyutping) || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
        if (syls.length !== chars.length || !syls.every((s) => /^[a-z]+[1-6]$/.test(s))) continue;
        chars.forEach((c, i) => {
          let m = counts.get(c);
          if (!m) counts.set(c, (m = new Map()));
          m.set(syls[i], (m.get(syls[i]) || 0) + 1);
        });
      }
    }
  }
  return counts;
}

/**
 * 為落單的字選讀音（準確優先）：
 *   候選 = 單字條目的讀音 ∪ 統計出現過的讀音（counts：Words.hk 例句中這個字各讀音的次數）；
 *   1. 原站讀音在候選內 → 採用；同時有幾個時依原站次序：原站把合歌詞語境的讀音排前
 *      （聲 sing1/seng1 → sing1；口語的 seng1 在例句裡更多，但歌詞多讀文讀）。
 *   2. 原站讀音不在候選內，但聲韻相同（漏標或錯標聲調，如 wui）→ 取同聲韻候選中統計最多的。
 *   3. 其他（原站沒有讀音或讀音完全對不上）→ 取統計最多的；沒有統計時取單字條目第一個讀音。
 *   4. 詞庫完全沒有這個字 → 用原站讀音。
 * contextReading：to-jyutping 按上下文給這個字的讀音（第二個獨立意見）。只在它也是候選讀音時採用，
 *   用來在上面 1–3 步的幾個可選讀音之間取捨；不推翻原站與詞庫一致的單一讀音。
 * 回傳 { reading, source }。
 */
export function chooseCharReading(_char, feitsuiVariants, { entry = null, counts = null, contextReading = '', contextIsPhrase = undefined, positionalReading = '' } = {}) {
  const fv = expandReadingVariants(feitsuiVariants);
  const freq = counts instanceof Map ? counts : new Map(Object.entries(counts || {}));
  const candidates = [];
  for (const [syl] of readingsOfEntry(entry, 1)) if (!candidates.includes(syl)) candidates.push(syl);
  for (const syl of freq.keys()) if (!candidates.includes(syl)) candidates.push(syl);
  const count = (r) => freq.get(r) || 0;

  if (candidates.length === 0) {
    const first = fv[0] || (feitsuiVariants && feitsuiVariants[0]) || contextReading || '';
    return { reading: first, source: first ? 'feitsui' : 'none' };
  }

  const pickByCount = (list) => list.reduce((best, r) => (count(r) > count(best) ? r : best), list[0]);
  const ctx = contextReading && candidates.includes(contextReading) ? contextReading : '';
  const pick = (list) => (ctx && list.includes(ctx) ? ctx : null);

  const agreed = fv.filter((r) => candidates.includes(r));
  if (agreed.length > 0) return { reading: pick(agreed) || agreed[0], source: 'dict' };

  const bases = new Set(fv.map(syllableBase));
  const sameBase = candidates.filter((r) => bases.has(syllableBase(r)));
  if (sameBase.length > 0) return { reading: pick(sameBase) || pickByCount(sameBase), source: 'dict' };

  if (positionalReading && candidates.includes(positionalReading)) {
    return { reading: positionalReading, source: 'dict' };
  }
  if (ctx && contextIsPhrase !== false) {
    return { reading: ctx, source: 'dict' };
  }
  if (freq.size > 0) {
    return { reading: pickByCount(candidates), source: 'dict' };
  }
  return { reading: ctx || candidates[0], source: 'dict' };
}

/**
 * 多字詞：在詞條的各個讀音中，選與原站標音吻合最多的一個；to-jyutping 的上下文讀音作次要依據，
 * 同分取詞典次序在前的。
 */
function chooseWordReading(readings, feitsuiTokensPerChar, contextPerChar = []) {
  let best = readings[0];
  let bestScore = -1;
  for (const syls of readings) {
    let score = 0;
    syls.forEach((s, i) => {
      const fv = expandReadingVariants(feitsuiTokensPerChar[i] || []);
      if (fv.includes(s)) score += 1;
      else if (fv.some((r) => syllableBase(r) === syllableBase(s))) score += 0.5;
      if (contextPerChar[i] && contextPerChar[i] === s) score += 0.25;
    });
    if (score > bestScore) {
      best = syls;
      bestScore = score;
    }
  }
  return best;
}

let cachedIcuSegmenter = null;

function getIcuSegmenter() {
  if (cachedIcuSegmenter !== null) return cachedIcuSegmenter;
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    try {
      cachedIcuSegmenter = new Intl.Segmenter('zh', { granularity: 'word' });
      return cachedIcuSegmenter;
    } catch (_) {
      cachedIcuSegmenter = false;
      return false;
    }
  }
  cachedIcuSegmenter = false;
  return false;
}

function icuWordData(text, segmenter) {
  const boundaries = new Set();
  const spans = new Set();
  let pos = 0;
  for (const part of segmenter.segment(text)) {
    const len = Array.from(part.segment).length;
    if (pos > 0) boundaries.add(pos);
    if (len >= 2) spans.add(`${pos}:${pos + len}`);
    pos += len;
  }
  return { boundaries, spans };
}

/**
 * 計算瀏覽器內置 ICU 分詞器（Intl.Segmenter）在一段連續漢字中的詞界與多字詞區間。
 * 若提供 toSimplified（繁→簡逐字轉換），則對繁體與簡體各分一次，只取兩者都認同的詞界與多字詞，
 * 既避免 ICU 繁體詞表缺詞（如「分開」被拆成「分 / 開」）造成誤判，也能保留「口中」「聲聲」等詞庫未收錄的自然詞組。
 */
export function getAgreedIcuSegmentation(runText, toSimplified = null) {
  if (typeof toSimplified !== 'function' || !runText) {
    return { boundaries: new Set(), spans: new Set() };
  }
  const segmenter = getIcuSegmenter();
  if (!segmenter) return { boundaries: new Set(), spans: new Set() };
  const trad = icuWordData(runText, segmenter);
  const simpText = toSimplified(runText);
  if (!simpText || simpText === runText) return trad;
  if (Array.from(simpText).length !== Array.from(runText).length) {
    return { boundaries: new Set(), spans: new Set() };
  }
  const simp = icuWordData(simpText, segmenter);
  const boundaries = new Set();
  for (const pos of trad.boundaries) {
    if (simp.boundaries.has(pos)) boundaries.add(pos);
  }
  const spans = new Set();
  for (const sp of trad.spans) {
    if (simp.spans.has(sp)) spans.add(sp);
  }
  return { boundaries, spans };
}

export function getAgreedIcuBoundaries(runText, toSimplified = null) {
  return getAgreedIcuSegmentation(runText, toSimplified).boundaries;
}

/**
 * 使用 JHK 詞庫對一句歌詞進行詞組級分詞與粵拼消歧：
 * - 分詞：每段連續漢字以動態規劃取全句最優切法（落單的字越少越好，Words.hk 詞語優先），
 *   並以瀏覽器內置 ICU 繁簡雙重詞界作為參考，抑制 CC-CEDICT 生僻詞跨界搶詞（如「口中聲聲」誤切「中聲」）。
 * - 讀音（粵拼／純歌詞方案）：多字詞用詞庫讀音（多個讀音時取與原站吻合的一個）；
 *   落單的字見 chooseCharReading，以詞庫為準、原站標音只作交叉驗證。每個字只輸出一個讀音。
 * - 其他羅馬音方案（廣州話拼音、耶魯等）：保留原站音標，只按詞組分組。
 * 返回陣列，每項為：
 * - { type: 'word', word, hasEntry, chars: Array<{ char, primary, variants, source }> }
 * - { type: 'text', text }
 */
export function segmentLyricLineWithDictionary(lyricLine, romanLine, options = {}) {
  const {
    lookupWord = null,
    getEntry = null,
    getWordCost = null,
    getCharReadingCounts = null,
    getContextReadings = null,
    getContextDetails = null,
    toSimplified = null,
    preferDictJyutping = true,
  } = options;
  const entryOf = (w) => {
    try {
      if (typeof getEntry === 'function') return getEntry(w) || null;
      if (typeof lookupWord === 'function') {
        const m = lookupWord(w);
        return m && m.word === w ? m.entry || null : null;
      }
    } catch (_) {
      // 詞庫查詢失敗時當作沒有這個詞
    }
    return null;
  };
  const countsOf = (ch) => {
    try {
      return typeof getCharReadingCounts === 'function' ? getCharReadingCounts(ch) : null;
    } catch (_) {
      return null;
    }
  };

  const chars = Array.from(String(lyricLine || ''));
  const romanTokens = romanLine ? tokenizeRomanization(romanLine) : [];
  const cjkCount = chars.filter((ch) => CJK_CHAR_RE.test(ch)).length;
  const canUseRomanFallback =
    cjkCount > 0 &&
    romanTokens.length > 0 &&
    Math.abs(cjkCount - romanTokens.length) <= Math.max(2, Math.floor(cjkCount * 0.25));
  const dictEnabled = typeof getEntry === 'function' || typeof lookupWord === 'function';
  const fullLineStr = chars.join('');
  const isSwcLine = isWrittenChineseContext(fullLineStr);
  // to-jyutping 按上下文給整句逐字的讀音：優先採用帶 isPhrase 短語標記的 getContextDetails
  let contextReadings = [];
  let contextPhraseFlags = [];
  if (preferDictJyutping && typeof getContextDetails === 'function') {
    try {
      const details = getContextDetails(fullLineStr);
      if (Array.isArray(details) && details.length === chars.length) {
        contextReadings = details.map((x) => (x && x.reading) || '');
        contextPhraseFlags = details.map((x) => !!(x && x.isPhrase));
      }
    } catch (_) {
      contextReadings = [];
      contextPhraseFlags = [];
    }
  } else if (preferDictJyutping && typeof getContextReadings === 'function') {
    try {
      const list = getContextReadings(fullLineStr);
      if (Array.isArray(list) && list.length === chars.length) contextReadings = list.map((x) => (x && x[1]) || '');
    } catch (_) {
      contextReadings = [];
    }
  }

  const segments = [];
  let cjkCursor = 0;
  let i = 0;

  const pushText = (text) => {
    const prev = segments[segments.length - 1];
    if (prev && prev.type === 'text') prev.text += text;
    else segments.push({ type: 'text', text });
  };

  while (i < chars.length) {
    if (!CJK_CHAR_RE.test(chars[i])) {
      pushText(chars[i]);
      i += 1;
      continue;
    }
    let end = i;
    while (end < chars.length && CJK_CHAR_RE.test(chars[end])) end += 1;
    const run = chars.slice(i, end);
    const n = run.length;

    const { boundaries: agreedBoundaries, spans: agreedSpans } = dictEnabled
      ? getAgreedIcuSegmentation(run.join(''), toSimplified)
      : { boundaries: new Set(), spans: new Set() };
    const probeCost = typeof getWordCost === 'function' ? getWordCost('係', null) : null;
    const useCorpusViterbi = typeof probeCost === 'number' && probeCost > 0;
    const cost = new Array(n + 1).fill(Infinity);
    const next = new Array(n + 1).fill(n);
    const entryAt = new Array(n + 1);
    cost[n] = 0;
    for (let k = n - 1; k >= 0; k--) {
      for (let len = Math.min(MAX_WORD_LEN, n - k); len >= 1; len--) {
        const w = run.slice(k, k + len).join('');
        const rawEntry = dictEnabled ? entryOf(w) : null;
        const entry =
          len > 1 && rawEntry && isExcludedSentenceCompound(w, run, k) ? null : rawEntry;
        const isAgreedIcuWord =
          len >= 2 && agreedSpans.has(`${k}:${k + len}`) && !ICU_UNRECORDED_GRAMMAR_CHAR_RE.test(w);
        if (len > 1 && !entry && !isAgreedIcuWord) continue;
        let wordCost;
        if (useCorpusViterbi) {
          if (entry || len === 1) {
            wordCost = getWordCost(w, entry);
          } else {
            // 詞庫未收錄但繁簡 ICU 共識的自然詞組（如「口中」「聲聲」）：僅比拆成單字略優 8 單位（0.8 nats），絕不搶奪真實詞條
            let charSum = 0;
            for (let m = k; m < k + len; m++) {
              const ch = run[m];
              charSum += getWordCost(ch, dictEnabled ? entryOf(ch) : null);
            }
            wordCost = charSum - 8;
          }
        } else {
          wordCost = len === 1 ? 2 : entry ? 1 + (hasWordshkEntry(entry) ? 0 : 0.25) : 3;
          if (len > 1 && entry && agreedBoundaries.size > 0) {
            for (let m = k + 1; m < k + len; m++) {
              if (agreedBoundaries.has(m)) {
                wordCost += hasWordshkEntry(entry) ? 0.5 : 3;
                break;
              }
            }
          }
        }
        const c = wordCost + cost[k + len];
        if (c < cost[k]) {
          cost[k] = c;
          next[k] = k + len;
          entryAt[k] = entry;
        }
      }
    }

    for (let k = 0; k < n; k = next[k]) {
      const wordChars = run.slice(k, next[k]);
      const contextPerChar = wordChars.map((_, idx) => contextReadings[i + k + idx] || '');
      const word = wordChars.join('');
      const entry = entryAt[k] || null;
      const feitsuiTokens = wordChars.map(() => {
        const tok = canUseRomanFallback && cjkCursor < romanTokens.length ? parseSyllableToken(romanTokens[cjkCursor]) : null;
        cjkCursor += 1;
        return tok;
      });
      const feitsuiVariants = feitsuiTokens.map((t) => (t && t.variants.length > 0 ? t.variants : []));

      let rubyChars;
      if (!preferDictJyutping) {
        rubyChars = wordChars.map((ch, idx) => {
          const t = feitsuiTokens[idx];
          return t && t.primary
            ? { char: ch, primary: t.primary, variants: [t.primary], source: 'feitsui' }
            : { char: ch, primary: '', variants: [], source: 'none' };
        });
      } else {
        const wordReadings = wordChars.length > 1 ? readingsOfEntry(entry, wordChars.length) : [];
        if (wordReadings.length > 0) {
          let syls = chooseWordReading(wordReadings, feitsuiVariants, contextPerChar);
          if (!hasCuratedDictEntry(entry)) {
            const wordCtxDetails = wordChars.map((_, idx) => ({
              reading: contextPerChar[idx],
              isPhrase: contextPhraseFlags.length === chars.length ? contextPhraseFlags[i + k + idx] : false,
            }));
            syls = calibrateSupplementSyllables(wordChars, syls, {
              getCharReadingCounts: dictEnabled ? countsOf : null,
              contextDetails: wordCtxDetails,
              feitsuiVariants,
            });
          }
          rubyChars = wordChars.map((ch, idx) => ({ char: ch, primary: syls[idx], variants: [syls[idx]], source: 'dict' }));
        } else {
          rubyChars = wordChars.map((ch, idx) => {
            const charEntry = wordChars.length === 1 ? entry : entryOf(ch);
            const absIdx = i + k + idx;
            const posReading =
              wordChars.length === 1 ? resolvePositionalCharReading(ch, chars, absIdx, isSwcLine) : '';
            const { reading, source } = chooseCharReading(ch, feitsuiVariants[idx], {
              entry: charEntry,
              counts: dictEnabled ? countsOf(ch) : null,
              contextReading: contextPerChar[idx],
              contextIsPhrase: contextPhraseFlags.length === chars.length ? contextPhraseFlags[absIdx] : undefined,
              positionalReading: posReading,
            });
            return { char: ch, primary: reading, variants: reading ? [reading] : [], source };
          });
        }
      }

      segments.push({ type: 'word', word, hasEntry: !!entry, chars: rubyChars });
    }
    i = end;
  }

  return segments;
}

/**
 * 將一個 <p> 內由 <br> 分隔的原始行陣列，整理為結構化歌詞行：
 * 去除水印行，並把「歌詞行 + 緊隨的羅馬音行」配對。
 */
export function parseParagraphLines(rawLines, options = {}) {
  const cleaned = rawLines
    .map((line) => String(line || '').replace(/\u00A0/g, ' ').trim())
    .filter((line) => line.length > 0 && !isWatermarkLine(line));

  const pairs = [];
  for (let i = 0; i < cleaned.length; i++) {
    const cur = cleaned[i];
    const next = cleaned[i + 1];

    if (CJK_CHAR_RE.test(cur) && next && isRomanizationLine(next)) {
      pairs.push({
        lyric: cur,
        roman: next,
        segments: alignLyricWithRomanization(cur, next),
        wordSegments: segmentLyricLineWithDictionary(cur, next, options),
      });
      i += 1;
    } else if (CJK_CHAR_RE.test(cur)) {
      pairs.push({
        lyric: cur,
        roman: null,
        segments: null,
        wordSegments: segmentLyricLineWithDictionary(cur, null, options),
      });
    } else {
      pairs.push({
        lyric: cur,
        roman: null,
        segments: null,
        wordSegments: null,
      });
    }
  }
  return pairs;
}

/**
 * 偵測翡翠歌詞網當前選中的拼音方案（jyutping / plain / guangzhou / pinyin / yale）
 */
function detectActiveFeitsuiScheme() {
  const activeBtn = document.querySelector('.romanization-schemes .btn-success[data-scheme]');
  return activeBtn ? activeBtn.getAttribute('data-scheme') : 'jyutping';
}

/**
 * 從 <p> DOM 節點提取以 <br> 分隔的純文本行陣列
 */
function extractLinesFromParagraph(pEl) {
  const lines = [];
  let buf = '';
  for (const node of Array.from(pEl.childNodes)) {
    if (node.nodeType === Node.ELEMENT_NODE && node.tagName === 'BR') {
      lines.push(buf);
      buf = '';
    } else {
      buf += node.textContent || '';
    }
  }
  if (buf) lines.push(buf);
  return lines;
}

/**
 * 讀取 / 保存使用者偏好
 */
function loadPrefs() {
  const defaults = {
    rubyMode: 'always', // 'always' | 'hover' | 'original'
    hoverPopup: true,   // true = 懸停顯示懸浮窗；false = 純點讀模式
    sideDict: false,    // true = 左歌詞 + 右詞典欄（與 focusMode 互斥）
    focusMode: false,
    darkMode: false,
  };
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const sideDict = !!parsed.sideDict;
    return {
      rubyMode: ['always', 'hover', 'original'].includes(parsed.rubyMode) ? parsed.rubyMode : 'always',
      hoverPopup: parsed.hoverPopup !== false,
      sideDict,
      focusMode: sideDict ? false : !!parsed.focusMode,
      darkMode: !!parsed.darkMode,
    };
  } catch (_) {
    return defaults;
  }
}

function savePrefs(prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch (_) {
    // 忽略隱私模式存儲異常
  }
}

/**
 * 注入翡翠歌詞專屬樣式（僅注入一次）
 */
function injectStyles() {
  let style = document.getElementById(STYLE_ID);
  if (!style) {
    style = document.createElement('style');
    style.id = STYLE_ID;
    (document.head || document.documentElement).appendChild(style);
  }
  style.textContent = `
    .${TOOLBAR_CLASS} {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px 16px;
      margin: 12px 0 20px;
      padding: 7px 0;
      border-top: 1px solid rgba(24, 20, 21, 0.09);
      border-bottom: 1px solid rgba(24, 20, 21, 0.09);
      background: transparent;
      color: #4A4042;
      font-family: -apple-system, BlinkMacSystemFont, "PingFang HK", "Noto Sans TC", sans-serif;
      font-size: 12px;
      line-height: 1.4;
    }
    .${TOOLBAR_CLASS}-left,
    .${TOOLBAR_CLASS}-right {
      display: inline-flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px;
    }
    .${TOOLBAR_CLASS}-logo {
      width: 18px;
      height: 18px;
      display: block;
      flex-shrink: 0;
      user-select: none;
      object-fit: contain;
    }
    .${TOOLBAR_CLASS}-sep {
      width: 1px;
      height: 12px;
      background: rgba(24, 20, 21, 0.14);
      margin: 0 6px;
      flex-shrink: 0;
    }
    .${TOOLBAR_CLASS}-tabs {
      display: inline-flex;
      align-items: center;
      gap: 2px;
    }
    .${TOOLBAR_CLASS}-tab {
      position: relative;
      appearance: none;
      border: none;
      background: transparent;
      color: #6B6163;
      font-size: 12px;
      font-weight: 500;
      padding: 4px 8px;
      border-radius: 5px;
      cursor: pointer;
      transition: color 120ms ease, background 120ms ease;
      white-space: nowrap;
    }
    .${TOOLBAR_CLASS}-tab:hover {
      color: #2C2627;
      background: rgba(24, 20, 21, 0.04);
    }
    .${TOOLBAR_CLASS}-tab.is-active {
      color: #AD2427;
      font-weight: 600;
    }
    .${TOOLBAR_CLASS}-tab.is-active::after {
      content: "";
      position: absolute;
      left: 8px;
      right: 8px;
      bottom: -8px;
      height: 2px;
      background: #AD2427;
      border-radius: 1px;
    }
    .${TOOLBAR_CLASS}-copy-label {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      color: #8C8284;
      font-size: 11px;
      margin-right: 2px;
      user-select: none;
    }
    .${TOOLBAR_CLASS}-link {
      appearance: none;
      border: none;
      background: transparent;
      color: #5C5254;
      font-size: 12px;
      font-weight: 500;
      padding: 3px 6px;
      border-radius: 5px;
      cursor: pointer;
      transition: color 120ms ease, background 120ms ease;
      white-space: nowrap;
    }
    .${TOOLBAR_CLASS}-link:hover {
      color: #AD2427;
      background: rgba(173, 36, 39, 0.06);
    }
    .${TOOLBAR_CLASS}-link.is-copied {
      color: #AD2427;
    }
    .${TOOLBAR_CLASS}-icon-btn {
      appearance: none;
      border: none;
      background: transparent;
      color: #6B6163;
      width: 26px;
      height: 26px;
      padding: 0;
      border-radius: 6px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: color 120ms ease, background 120ms ease;
    }
    .${TOOLBAR_CLASS}-icon-btn:hover {
      color: #AD2427;
      background: rgba(173, 36, 39, 0.07);
    }
    .${TOOLBAR_CLASS}-icon-btn.is-active {
      color: #AD2427;
      background: rgba(173, 36, 39, 0.11);
    }

    /* 增強後歌詞容器 */
    .jhk-feitsui-lyrics {
      margin-top: 8px;
    }
    .jhk-feitsui-stanza {
      margin: 0 0 1.45em;
    }
    .jhk-feitsui-line {
      position: relative;
      display: flex;
      align-items: baseline;
      gap: 6px;
      padding: 4px 6px 4px 2px;
      margin-left: -26px;
      border-radius: 7px;
      transition: background 140ms ease;
    }
    .jhk-feitsui-line:hover,
    .jhk-feitsui-line:has(.jhk-feitsui-speak-btn.speaking) {
      background: rgba(173, 36, 39, 0.045);
    }
    .jhk-feitsui-speak-btn {
      flex-shrink: 0;
      width: 22px;
      height: 22px;
      border-radius: 6px;
      border: none;
      background: transparent;
      color: #9A8F91;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      opacity: 0;
      transition: opacity 140ms ease, color 120ms ease, background 120ms ease;
      padding: 0;
      transform: translateY(2px);
    }
    .jhk-feitsui-line:hover .jhk-feitsui-speak-btn,
    .jhk-feitsui-speak-btn:focus-visible,
    .jhk-feitsui-speak-btn.speaking,
    .jhk-feitsui-speak-btn.is-speaking {
      opacity: 1;
    }
    .jhk-feitsui-speak-btn:hover,
    .jhk-feitsui-speak-btn.speaking,
    .jhk-feitsui-speak-btn.is-speaking {
      color: #AD2427;
      background: rgba(173, 36, 39, 0.1);
    }
    .jhk-feitsui-speak-btn .tts-wave,
    .jhk-sd-pr-btn .tts-wave {
      opacity: 0.45;
      transition: opacity 0.2s ease;
    }
    .jhk-feitsui-speak-btn:hover .tts-wave,
    .jhk-sd-pr-btn:hover .tts-wave {
      opacity: 0.85;
    }
    .jhk-feitsui-speak-btn.speaking .tts-wave-1,
    .jhk-feitsui-speak-btn.is-speaking .tts-wave-1,
    .jhk-sd-pr-btn.speaking .tts-wave-1 {
      animation: jhk-feitsui-tts-wave 1.2s ease-in-out infinite;
    }
    .jhk-feitsui-speak-btn.speaking .tts-wave-2,
    .jhk-feitsui-speak-btn.is-speaking .tts-wave-2,
    .jhk-sd-pr-btn.speaking .tts-wave-2 {
      animation: jhk-feitsui-tts-wave 1.2s ease-in-out infinite 0.25s;
    }
    @keyframes jhk-feitsui-tts-wave {
      0%, 100% { opacity: 0.15; }
      50% { opacity: 1; }
    }
    .jhk-feitsui-line-content {
      font-size: 18px;
      line-height: 2.35;
      letter-spacing: 0.04em;
      color: inherit;
    }
    .jhk-feitsui-ruby {
      ruby-align: center;
      ruby-position: over;
      margin: 0 0.05em;
      border-radius: 4px;
      cursor: pointer;
      transition: background 120ms ease, color 120ms ease;
    }
    .jhk-feitsui-ruby.jhk-feitsui-ruby-active,
    .jhk-feitsui-ruby.jhk-feitsui-ruby-selected,
    .jhk-feitsui-ruby:hover {
      background: rgba(173, 36, 39, 0.1);
      color: #8A1C1C;
    }
    .jhk-feitsui-ruby.jhk-feitsui-ruby-selected {
      background: rgba(173, 36, 39, 0.16);
      box-shadow: inset 0 -1.5px 0 rgba(173, 36, 39, 0.55);
    }
    .jhk-feitsui-ruby rt {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 11px;
      font-weight: 500;
      color: #8A4A4C;
      letter-spacing: 0;
      user-select: none;
      -webkit-user-select: none;
      padding: 0 2px;
      transition: opacity 140ms ease, color 140ms ease;
    }
    .jhk-feitsui-ruby.jhk-feitsui-ruby-active rt,
    .jhk-feitsui-ruby:hover rt {
      color: #AD2427;
    }
    .jhk-feitsui-fallback-roman {
      display: block;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 12px;
      line-height: 1.5;
      color: #8A4A4C;
      margin-top: -4px;
      user-select: none;
    }

    /* 盲唱模式（僅懸停詞語或單行時顯示上標） */
    .jhk-feitsui-lyrics[data-ruby-mode="hover"] .jhk-feitsui-ruby rt {
      opacity: 0;
    }
    .jhk-feitsui-lyrics[data-ruby-mode="hover"] .jhk-feitsui-ruby:hover rt,
    .jhk-feitsui-lyrics[data-ruby-mode="hover"] .jhk-feitsui-ruby.jhk-feitsui-ruby-active rt {
      opacity: 1;
      color: #AD2427;
    }
    .jhk-feitsui-lyrics[data-ruby-mode="hover"] .jhk-feitsui-fallback-roman {
      opacity: 0;
    }
    .jhk-feitsui-lyrics[data-ruby-mode="hover"] .jhk-feitsui-line:hover .jhk-feitsui-fallback-roman {
      opacity: 1;
    }

    /* 詞典側欄模式（左歌詞 + 右固定詞典詳情） */
    #${SIDE_DICT_ID} {
      display: none;
      font-family: -apple-system, BlinkMacSystemFont, "PingFang HK", "Noto Sans TC", sans-serif;
    }
    body.jhk-feitsui-sidedict #${SIDE_DICT_ID} {
      display: block;
    }
    .jhk-sd-card {
      position: sticky;
      top: 20px;
      max-height: calc(100vh - 40px);
      overflow-y: auto;
      border-radius: 12px;
      border: 1px solid rgba(24, 20, 21, 0.1);
      background: #FBF8F5;
      color: #2C2627;
      box-shadow: 0 4px 18px rgba(24, 20, 21, 0.06);
      padding: 18px 20px;
    }
    .jhk-sd-empty {
      padding: 36px 12px;
      text-align: center;
      color: #7D7274;
    }
    .jhk-sd-empty-logo {
      width: 28px;
      height: 28px;
      margin: 0 auto 12px;
      display: block;
      opacity: 0.85;
    }
    .jhk-sd-empty-title {
      font-size: 14px;
      font-weight: 600;
      color: #3D3537;
      margin-bottom: 6px;
    }
    .jhk-sd-empty-sub {
      font-size: 12px;
      line-height: 1.6;
      color: #8A7F81;
    }
    .jhk-sd-header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 10px;
      padding-bottom: 12px;
      border-bottom: 1px solid rgba(24, 20, 21, 0.08);
    }
    .jhk-sd-head-left {
      display: flex;
      align-items: baseline;
      flex-wrap: wrap;
      gap: 6px 8px;
      min-width: 0;
    }
    .jhk-sd-back {
      appearance: none;
      border: none;
      background: rgba(24, 20, 21, 0.05);
      color: #5C5254;
      width: 24px;
      height: 24px;
      border-radius: 6px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      align-self: center;
      flex-shrink: 0;
    }
    .jhk-sd-back:hover {
      background: rgba(173, 36, 39, 0.1);
      color: #AD2427;
    }
    .jhk-sd-word {
      font-size: 24px;
      font-weight: 700;
      line-height: 1.25;
      color: #1F1A1B;
      cursor: pointer;
    }
    .jhk-sd-word:hover {
      color: #AD2427;
    }
    .jhk-sd-simp {
      font-size: 14px;
      color: #8A7F81;
    }
    .jhk-sd-head-actions {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
    }
    .jhk-sd-icon-btn {
      appearance: none;
      border: 1px solid rgba(24, 20, 21, 0.1);
      background: #FFFFFF;
      color: #6B6163;
      width: 28px;
      height: 28px;
      border-radius: 7px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: color 120ms ease, background 120ms ease, border-color 120ms ease;
    }
    .jhk-sd-icon-btn:hover {
      color: #AD2427;
      border-color: rgba(173, 36, 39, 0.3);
      background: #FFF7F7;
    }
    .jhk-sd-icon-btn.is-saved {
      color: #AD2427;
      border-color: rgba(173, 36, 39, 0.35);
      background: #FBF0F0;
    }
    .jhk-sd-pr-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      margin-top: 12px;
    }
    .jhk-sd-pr-label {
      font-size: 11px;
      font-weight: 600;
      color: #8A7F81;
    }
    .jhk-sd-pr-btn {
      appearance: none;
      border: 1px solid rgba(173, 36, 39, 0.2);
      background: #FFFFFF;
      color: #8A1C1C;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 13px;
      font-weight: 600;
      padding: 3px 9px;
      border-radius: 7px;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      cursor: pointer;
      transition: background 120ms ease, border-color 120ms ease;
    }
    .jhk-sd-pr-btn:hover {
      background: #FFF4F4;
      border-color: rgba(173, 36, 39, 0.4);
    }
    .jhk-sd-pos-tabs {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      margin-top: 12px;
    }
    .jhk-sd-pos-tab {
      appearance: none;
      border: 1px solid rgba(24, 20, 21, 0.12);
      background: transparent;
      color: #6B6163;
      font-size: 11px;
      font-weight: 500;
      padding: 2px 8px;
      border-radius: 999px;
      cursor: pointer;
    }
    .jhk-sd-pos-tab.is-active {
      background: #AD2427;
      color: #FFFFFF;
      border-color: #AD2427;
    }
    .jhk-sd-senses {
      margin-top: 14px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .jhk-sd-sense {
      display: flex;
      gap: 8px;
      font-size: 13px;
      line-height: 1.6;
    }
    .jhk-sd-sense-idx {
      flex-shrink: 0;
      font-size: 11px;
      font-weight: 700;
      color: #AD2427;
      margin-top: 2px;
      min-width: 14px;
    }
    .jhk-sd-sense-body {
      min-width: 0;
      flex: 1;
    }
    .jhk-sd-yue {
      color: #241E1F;
      font-weight: 500;
    }
    .jhk-sd-eng {
      color: #6B6163;
      font-size: 12.5px;
      margin-top: 2px;
    }
    .jhk-sd-egs-toggle {
      appearance: none;
      border: none;
      background: transparent;
      color: #8A4A4C;
      font-size: 11.5px;
      padding: 3px 0 0;
      cursor: pointer;
    }
    .jhk-sd-egs-toggle:hover {
      color: #AD2427;
      text-decoration: underline;
    }
    .jhk-sd-egs {
      margin-top: 6px;
      padding-left: 10px;
      border-left: 2px solid rgba(173, 36, 39, 0.22);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .jhk-sd-eg-yue {
      font-size: 12.5px;
      color: #352E30;
      cursor: pointer;
    }
    .jhk-sd-eg-yue:hover {
      color: #AD2427;
    }
    .jhk-sd-eg-eng {
      font-size: 11.5px;
      color: #7D7274;
    }
    .jhk-sd-refs {
      margin-top: 14px;
      padding-top: 12px;
      border-top: 1px solid rgba(24, 20, 21, 0.08);
      display: flex;
      flex-direction: column;
      gap: 5px;
      font-size: 12px;
    }
    .jhk-sd-ref-label {
      color: #8A7F81;
      margin-right: 4px;
    }
    .jhk-sd-ref-link {
      color: #AD2427;
      cursor: pointer;
      text-decoration: none;
    }
    .jhk-sd-ref-link:hover {
      text-decoration: underline;
    }
    .jhk-sd-mt-btn {
      appearance: none;
      border: none;
      background: transparent;
      padding: 0;
      font: inherit;
      text-decoration: underline;
      text-underline-offset: 2px;
    }
    .jhk-sd-mt-btn:disabled {
      cursor: default;
      opacity: 0.7;
      text-decoration: none;
    }
    .jhk-sd-context {
      margin-top: 12px;
      padding-top: 10px;
      border-top: 1px dashed rgba(24, 20, 21, 0.09);
      font-size: 11.5px;
      color: #8A7F81;
      line-height: 1.5;
    }
    .jhk-sd-card .see-also-link {
      color: #AD2427;
      cursor: pointer;
      text-decoration: underline;
      text-decoration-style: dotted;
      text-underline-offset: 2px;
    }

    /* 專注閱讀模式 */
    body.jhk-feitsui-focus aside,
    body.jhk-feitsui-focus .col-md-4,
    body.jhk-feitsui-focus ins.adsbygoogle {
      display: none !important;
    }
    body.jhk-feitsui-focus main.col-md-8 {
      flex: 0 0 100% !important;
      max-width: 780px !important;
      width: 100% !important;
      margin-left: auto !important;
      margin-right: auto !important;
    }
    body.jhk-feitsui-focus .jhk-feitsui-line-content {
      font-size: 20px;
      line-height: 2.55;
    }
    body.jhk-feitsui-focus .jhk-feitsui-ruby rt {
      font-size: 12px;
    }

    /* 暖曜石深色主題（適配 Bootstrap 5.3 與 JHK 書布暗面） */
    html.jhk-feitsui-dark,
    body.jhk-feitsui-dark {
      --bs-body-bg: #181415 !important;
      --bs-body-color: #EFE8E6 !important;
      --bs-tertiary-bg: #221D1E !important;
      --bs-secondary-bg: #221D1E !important;
      --bs-border-color: #352E30 !important;
      background-color: #181415 !important;
      color: #EFE8E6 !important;
    }
    html.jhk-feitsui-dark .navbar,
    html.jhk-feitsui-dark .bg-light,
    body.jhk-feitsui-dark .navbar,
    body.jhk-feitsui-dark .bg-light {
      --bs-bg-opacity: 1;
      background-color: #221D1E !important;
      border-bottom: 1px solid #352E30 !important;
    }
    body.jhk-feitsui-dark .navbar-brand,
    body.jhk-feitsui-dark h2,
    body.jhk-feitsui-dark h3,
    body.jhk-feitsui-dark h5,
    body.jhk-feitsui-dark p,
    body.jhk-feitsui-dark main {
      color: #EFE8E6 !important;
    }
    body.jhk-feitsui-dark .nav-link {
      color: #BFB6B4 !important;
    }
    body.jhk-feitsui-dark .nav-link:hover,
    body.jhk-feitsui-dark .nav-link.active {
      color: #F5F0EE !important;
    }
    body.jhk-feitsui-dark a:not(.btn):not(.badge) {
      color: #D4CCCA !important;
    }
    body.jhk-feitsui-dark a:not(.btn):not(.badge):hover {
      color: #FFFFFF !important;
    }
    body.jhk-feitsui-dark aside {
      color: #8E8486 !important;
    }
    body.jhk-feitsui-dark .nav-tabs {
      border-bottom-color: #352E30 !important;
    }
    body.jhk-feitsui-dark .nav-tabs .nav-link:hover {
      border-color: #352E30 #352E30 transparent !important;
    }
    body.jhk-feitsui-dark .nav-tabs .nav-link.active {
      background-color: #221D1E !important;
      border-color: #352E30 #352E30 #221D1E !important;
    }
    body.jhk-feitsui-dark footer.border-top,
    body.jhk-feitsui-dark .border-top {
      border-top-color: #352E30 !important;
    }
    body.jhk-feitsui-dark .text-secondary {
      color: #8E8486 !important;
    }
    body.jhk-feitsui-dark blockquote {
      border-left-color: #3D3537 !important;
      color: #C9C0BE !important;
    }
    body.jhk-feitsui-dark .form-control {
      background-color: #2A2426 !important;
      border-color: #3D3537 !important;
      color: #EFE8E6 !important;
    }
    body.jhk-feitsui-dark .form-control::placeholder {
      color: #8E8486 !important;
    }
    body.jhk-feitsui-dark .${TOOLBAR_CLASS} {
      border-top-color: rgba(239, 232, 230, 0.11);
      border-bottom-color: rgba(239, 232, 230, 0.11);
      color: #B8AFAF;
    }
    body.jhk-feitsui-dark .${TOOLBAR_CLASS}-sep {
      background: rgba(239, 232, 230, 0.14);
    }
    body.jhk-feitsui-dark .${TOOLBAR_CLASS}-tab {
      color: #9E9496;
    }
    body.jhk-feitsui-dark .${TOOLBAR_CLASS}-tab:hover {
      color: #EFE8E6;
      background: rgba(255, 255, 255, 0.06);
    }
    body.jhk-feitsui-dark .${TOOLBAR_CLASS}-tab.is-active {
      color: #F5F0EE;
    }
    body.jhk-feitsui-dark .${TOOLBAR_CLASS}-tab.is-active::after {
      background: #D95356;
    }
    body.jhk-feitsui-dark .${TOOLBAR_CLASS}-copy-label {
      color: #8A8082;
    }
    body.jhk-feitsui-dark .${TOOLBAR_CLASS}-link {
      color: #C9C0BE;
    }
    body.jhk-feitsui-dark .${TOOLBAR_CLASS}-link:hover,
    body.jhk-feitsui-dark .${TOOLBAR_CLASS}-link.is-copied {
      color: #FFFFFF;
      background: rgba(255, 255, 255, 0.08);
    }
    body.jhk-feitsui-dark .${TOOLBAR_CLASS}-icon-btn {
      color: #9E9496;
    }
    body.jhk-feitsui-dark .${TOOLBAR_CLASS}-icon-btn:hover {
      color: #F5F0EE;
      background: rgba(255, 255, 255, 0.08);
    }
    body.jhk-feitsui-dark .${TOOLBAR_CLASS}-icon-btn.is-active {
      color: #F5F0EE;
      background: rgba(255, 255, 255, 0.14);
    }
    body.jhk-feitsui-dark .jhk-feitsui-line:hover,
    body.jhk-feitsui-dark .jhk-feitsui-line:has(.jhk-feitsui-speak-btn.speaking) {
      background: rgba(255, 255, 255, 0.045);
    }
    body.jhk-feitsui-dark .jhk-feitsui-ruby.jhk-feitsui-ruby-active,
    body.jhk-feitsui-dark .jhk-feitsui-ruby.jhk-feitsui-ruby-selected,
    body.jhk-feitsui-dark .jhk-feitsui-ruby:hover {
      background: rgba(255, 255, 255, 0.11);
      color: #FFFFFF;
    }
    body.jhk-feitsui-dark .jhk-feitsui-ruby.jhk-feitsui-ruby-selected {
      background: rgba(255, 255, 255, 0.16);
      box-shadow: inset 0 -1.5px 0 #D95356;
    }
    body.jhk-feitsui-dark .jhk-sd-card {
      background: #221D1E;
      border-color: #352E30;
      color: #EFE8E6;
      box-shadow: 0 6px 24px rgba(0, 0, 0, 0.35);
    }
    body.jhk-feitsui-dark .jhk-sd-empty-title,
    body.jhk-feitsui-dark .jhk-sd-word,
    body.jhk-feitsui-dark .jhk-sd-yue {
      color: #F5F0EE;
    }
    body.jhk-feitsui-dark .jhk-sd-word:hover,
    body.jhk-feitsui-dark .jhk-sd-eg-yue:hover,
    body.jhk-feitsui-dark .jhk-sd-ref-link,
    body.jhk-feitsui-dark .jhk-sd-card .see-also-link {
      color: #F08A8C;
    }
    body.jhk-feitsui-dark .jhk-sd-header,
    body.jhk-feitsui-dark .jhk-sd-refs {
      border-color: #352E30;
    }
    body.jhk-feitsui-dark .jhk-sd-context {
      border-top-color: #352E30;
      color: #8E8486;
    }
    body.jhk-feitsui-dark .jhk-sd-back,
    body.jhk-feitsui-dark .jhk-sd-icon-btn {
      background: #2B2527;
      border-color: #3D3537;
      color: #C9C0BE;
    }
    body.jhk-feitsui-dark .jhk-sd-icon-btn:hover,
    body.jhk-feitsui-dark .jhk-sd-icon-btn.is-saved {
      color: #F08A8C;
      border-color: rgba(240, 138, 140, 0.4);
      background: #352426;
    }
    body.jhk-feitsui-dark .jhk-sd-pr-btn {
      background: #2B2527;
      border-color: #3D3537;
      color: #F5F0EE;
    }
    body.jhk-feitsui-dark .jhk-sd-pr-btn:hover {
      background: #352E30;
      border-color: #52474A;
    }
    body.jhk-feitsui-dark .jhk-sd-pos-tab {
      border-color: #3D3537;
      color: #B8AFAF;
    }
    body.jhk-feitsui-dark .jhk-sd-pos-tab.is-active {
      background: #AD2427;
      border-color: #AD2427;
      color: #FFFFFF;
    }
    body.jhk-feitsui-dark .jhk-sd-eng,
    body.jhk-feitsui-dark .jhk-sd-eg-eng,
    body.jhk-feitsui-dark .jhk-sd-empty-sub,
    body.jhk-feitsui-dark .jhk-sd-simp,
    body.jhk-feitsui-dark .jhk-sd-ref-label {
      color: #A69C9E;
    }
    body.jhk-feitsui-dark .jhk-sd-eg-yue {
      color: #DFD8D6;
    }
    body.jhk-feitsui-dark .jhk-sd-egs {
      border-left-color: rgba(217, 83, 86, 0.45);
    }
    body.jhk-feitsui-dark .jhk-sd-egs-toggle,
    body.jhk-feitsui-dark .jhk-sd-sense-idx {
      color: #E07073;
    }
    body.jhk-feitsui-dark .jhk-feitsui-ruby rt,
    body.jhk-feitsui-dark .jhk-feitsui-fallback-roman {
      color: #A69C9E;
    }
    body.jhk-feitsui-dark .jhk-feitsui-ruby.jhk-feitsui-ruby-active rt,
    body.jhk-feitsui-dark .jhk-feitsui-ruby:hover rt {
      color: #F2E8E6;
    }
    body.jhk-feitsui-dark .jhk-feitsui-speak-btn {
      color: #8E8285;
    }
    body.jhk-feitsui-dark .jhk-feitsui-speak-btn:hover,
    body.jhk-feitsui-dark .jhk-feitsui-speak-btn.speaking,
    body.jhk-feitsui-dark .jhk-feitsui-speak-btn.is-speaking {
      color: #F5F0EE;
      background: rgba(255, 255, 255, 0.1);
    }
  `;
}

/**
 * 構建單個小喇叭 SVG
 */
function createSpeakerSvg() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.innerHTML =
    '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>' +
    '<path class="tts-wave tts-wave-1" d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>' +
    '<path class="tts-wave tts-wave-2" d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>';
  return svg;
}

/**
 * 將歌詞文本複製到剪貼板
 */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (_) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (__) {
      return false;
    }
  }
}

/**
 * 初始化翡翠歌詞網增強器
 */
export function initFeitsuiEnhancer({
  speakCantonese,
  isExtensionEnabled,
  lookupWord,
  getEntry,
  getWordCost,
  getCharReadingCounts,
  getContextReadings,
  toSimplified,
  getWordEntry,
  translateWord,
  getMachineTranslateText,
  localizeEntry,
  getCurrentLang,
  isWordSavedFn,
  toggleSaveWordFn,
  hidePopupFn,
  isDictionaryReady,
  ensureDictionaryReady,
}) {
  if (!isFeitsuiHost(window.location.hostname)) return null;

  let prefs = loadPrefs();
  let observer = null;
  let hasTrackedActivate = false;
  let isApplying = false;
  let enabled = false;
  let dictReady = typeof isDictionaryReady === 'function' ? !!isDictionaryReady() : false;
  let sideDictHistory = [];
  let currentSideWord = null;
  let currentSideContext = '';
  let selectedRubyEl = null;

  function ensureSideDictPanel() {
    let panel = document.getElementById(SIDE_DICT_ID);
    const mainEl = document.querySelector('main.col-md-8') || document.querySelector('main');
    if (!panel && mainEl && mainEl.parentElement) {
      panel = document.createElement('div');
      panel.id = SIDE_DICT_ID;
      panel.className = 'col-md-4 col-sm-12 mb-3';
      // 放在 main 之後；配合 flex-row-reverse 關閉後自然排在右側
      mainEl.parentElement.appendChild(panel);
    }
    return panel;
  }

  function renderSideDictEmpty() {
    const panel = ensureSideDictPanel();
    if (!panel) return;
    const logoUrl =
      typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.getURL === 'function'
        ? chrome.runtime.getURL('icon_favicon.svg')
        : '';
    panel.innerHTML = `
      <div class="jhk-sd-card">
        <div class="jhk-sd-empty">
          ${logoUrl ? `<img class="jhk-sd-empty-logo" src="${logoUrl}" alt="" aria-hidden="true">` : ''}
          <div class="jhk-sd-empty-title">歌詞詞典側欄</div>
          <div class="jhk-sd-empty-sub">點擊左側歌詞中的任意詞組，即可在此查看完整粵語釋義、例句與收藏，不遮擋歌詞。</div>
        </div>
      </div>
    `;
  }

  function openWordInSideDict(word, { contextLine = '', jyutping = '', pushHistory = false, speak = false } = {}) {
    if (!word || typeof getWordEntry !== 'function') return;
    const rawEntry = getWordEntry(word, jyutping);
    if (!rawEntry) return;

    if (pushHistory && currentSideWord && currentSideWord !== word) {
      sideDictHistory.push({ word: currentSideWord, contextLine: currentSideContext });
    } else if (!pushHistory) {
      sideDictHistory = [];
    }
    currentSideWord = word;
    if (contextLine) currentSideContext = contextLine;

    const panel = ensureSideDictPanel();
    if (!panel) return;

    const lang = typeof getCurrentLang === 'function' ? getCurrentLang() : 'zh-HK';
    const rawPosEntries =
      Array.isArray(rawEntry.entries) && rawEntry.entries.length > 0
        ? rawEntry.entries
        : [
            {
              id: 0,
              pos: '',
              pronunciations: [{ jyutping: rawEntry.jyutping || '', yale: rawEntry.yale || '' }],
              defs: (rawEntry.english || []).map((e, idx) => ({
                yue: '',
                eng: e,
                egs: rawEntry.examples?.[idx] || [],
              })),
            },
          ];
    const posEntries = rawPosEntries.map((pe) =>
      typeof localizeEntry === 'function' ? localizeEntry(pe) : pe
    );
    const isBridge = isMandarinBridgeEntry(rawEntry);
    let activePosIdx = 0;

    function renderCard() {
      const curPos = posEntries[activePosIdx] || posEntries[0];
      const prs = isBridge
        ? []
        : curPos.pronunciations && curPos.pronunciations.length > 0
        ? curPos.pronunciations
        : rawEntry.jyutping
        ? [{ jyutping: rawEntry.jyutping, yale: rawEntry.yale || '' }]
        : [];

      const prHtml =
        prs.length > 0
          ? `<div class="jhk-sd-pr-row">
              <span class="jhk-sd-pr-label">粵拼</span>
              ${prs
                .map((pr) => {
                  const sup = convertToSuperscriptTone(pr.jyutping || '');
                  return `<button type="button" class="jhk-sd-pr-btn" data-jp="${escapeHtml(pr.jyutping || '')}" title="點擊朗讀">
                    <span>${escapeHtml(sup)}</span>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path class="tts-wave tts-wave-1" d="M15.54 8.46a5 5 0 0 1 0 7.07"></path><path class="tts-wave tts-wave-2" d="M19.07 4.93a10 10 0 0 1 0 14.14"></path></svg>
                  </button>`;
                })
                .join('')}
            </div>`
          : '';

      const posTabsHtml =
        posEntries.length > 1
          ? `<div class="jhk-sd-pos-tabs">
              ${posEntries
                .map(
                  (pe, i) =>
                    `<button type="button" class="jhk-sd-pos-tab ${i === activePosIdx ? 'is-active' : ''}" data-pos-idx="${i}">${escapeHtml(pe.pos || `義項 ${i + 1}`)}</button>`
                )
                .join('')}
            </div>`
          : '';

      const pseudoEntry = { entries: [curPos], english: rawEntry.english, examples: rawEntry.examples };
      const senses = buildDetailSenses(pseudoEntry, { limit: 10 });
      const autoExpand = shouldExpandExamplesByDefault(senses);

      let sensesHtml = '';
      if (isDefinitionless(curPos) && senses.length === 0) {
        sensesHtml = `<div class="jhk-sd-senses"><div class="jhk-sd-eng">${escapeHtml(noDefinitionText(lang))}</div></div>`;
      } else {
        sensesHtml = `<div class="jhk-sd-senses">${senses
          .map((rawSense, idx) => {
            const s = normalizeDef(rawSense);
            const egs = Array.isArray(rawSense.egs) ? rawSense.egs : [];
            const egsHtml =
              egs.length > 0
                ? `<div class="jhk-sd-egs" style="${autoExpand ? '' : 'display:none'}">
                    ${egs
                      .slice(0, 4)
                      .map(
                        (eg) => `<div class="jhk-sd-eg">
                          <div class="jhk-sd-eg-yue" data-speak="${escapeHtml(eg.yue || '')}" title="點擊朗讀例句">${escapeHtml(eg.yue || '')}</div>
                          ${eg.eng ? `<div class="jhk-sd-eg-eng">${escapeHtml(eg.eng)}</div>` : ''}
                        </div>`
                      )
                      .join('')}
                  </div>`
                : '';
            const toggleHtml =
              egs.length > 0 && !autoExpand
                ? `<button type="button" class="jhk-sd-egs-toggle">展開 ${egs.length} 條例句 ▾</button>`
                : '';
            return `<div class="jhk-sd-sense">
              <span class="jhk-sd-sense-idx">${idx + 1}</span>
              <div class="jhk-sd-sense-body">
                ${s.yue ? `<div class="jhk-sd-yue">${dictHtml(s.yue)}</div>` : ''}
                ${s.eng ? `<div class="jhk-sd-eng">${dictHtml(s.eng)}</div>` : ''}
                ${toggleHtml}
                ${egsHtml}
              </div>
            </div>`;
          })
          .join('')}</div>`;
      }

      const refRows = [];
      const addRef = (label, list) => {
        if (!Array.isArray(list) || list.length === 0) return;
        const links = list
          .slice(0, 8)
          .map((w) => `<span class="jhk-sd-ref-link" data-word="${escapeHtml(w)}">${escapeHtml(w)}</span>`)
          .join('、');
        refRows.push(`<div><span class="jhk-sd-ref-label">${label}：</span>${links}</div>`);
      };
      addRef('粵語說法', rawEntry.cantonese);
      addRef('近義', rawEntry.synonyms);
      addRef('反義', rawEntry.antonyms);
      addRef('異體', rawEntry.see_also);
      const refsHtml = refRows.length > 0 ? `<div class="jhk-sd-refs">${refRows.join('')}</div>` : '';

      const simpHtml =
        rawEntry.simplified && rawEntry.simplified !== word
          ? `<span class="jhk-sd-simp">${escapeHtml(rawEntry.simplified)}</span>`
          : '';
      const backHtml =
        sideDictHistory.length > 0
          ? `<button type="button" class="jhk-sd-back" title="返回上一個詞" aria-label="返回">←</button>`
          : '';
      const contextHtml = currentSideContext
        ? `<div class="jhk-sd-context">歌詞出處：${escapeHtml(currentSideContext)}</div>`
        : '';

      panel.innerHTML = `
        <div class="jhk-sd-card">
          <div class="jhk-sd-header">
            <div class="jhk-sd-head-left">
              ${backHtml}
              <span class="jhk-sd-word" title="點擊朗讀">${escapeHtml(word)}</span>
              ${simpHtml}
            </div>
            <div class="jhk-sd-head-actions">
              <button type="button" class="jhk-sd-icon-btn jhk-sd-save-btn" title="收藏至生詞本" aria-label="收藏至生詞本">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"></path></svg>
              </button>
              <button type="button" class="jhk-sd-icon-btn jhk-sd-close-btn" title="關閉詞典側欄" aria-label="關閉詞典側欄">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
              </button>
            </div>
          </div>
          ${prHtml}
          ${posTabsHtml}
          ${sensesHtml}
          ${refsHtml}
          ${contextHtml}
        </div>
      `;

      // 異步檢查收藏狀態
      const saveBtn = panel.querySelector('.jhk-sd-save-btn');
      if (saveBtn && typeof isWordSavedFn === 'function') {
        Promise.resolve(isWordSavedFn(word))
          .then((saved) => {
            saveBtn.classList.toggle('is-saved', !!saved);
            saveBtn.title = saved ? '已收藏（點擊移除）' : '收藏至生詞本';
            const svg = saveBtn.querySelector('svg');
            if (svg) svg.setAttribute('fill', saved ? 'currentColor' : 'none');
          })
          .catch(() => {});
      }

      // 詞典未收錄的詞：機器翻譯要把詞語送到外部服務，只在使用者點擊這個按鈕時才請求
      const mtHost = rawEntry._feitsuiNeedsTranslation ? panel.querySelector('.jhk-sd-eng') : null;
      if (mtHost && typeof translateWord === 'function') {
        const mtText = (typeof getMachineTranslateText === 'function' && getMachineTranslateText())
          || { action: '機器翻譯', busy: '翻譯中…', failed: '翻譯失敗，請再試' };
        const mtBtn = document.createElement('button');
        mtBtn.type = 'button';
        mtBtn.className = 'jhk-sd-ref-link jhk-sd-mt-btn';
        mtBtn.textContent = mtText.action;
        mtBtn.addEventListener('click', () => {
          if (mtBtn.disabled) return;
          mtBtn.disabled = true;
          mtBtn.textContent = mtText.busy;
          Promise.resolve(translateWord(word)).then((translated) => {
            if (!translated) {
              mtBtn.disabled = false;
              mtBtn.textContent = mtText.failed;
              return;
            }
            if (currentSideWord !== word) return;
            // 重繪同一個詞（此時 getWordEntry 會帶上譯文），保留返回記錄
            const history = sideDictHistory;
            openWordInSideDict(word, { contextLine: currentSideContext, jyutping, pushHistory: false, speak: false });
            sideDictHistory = history;
          });
        });
        mtHost.appendChild(document.createTextNode(' '));
        mtHost.appendChild(mtBtn);
      }

      // 綁定交互事件
      const backBtn = panel.querySelector('.jhk-sd-back');
      if (backBtn) {
        backBtn.addEventListener('click', () => {
          const prev = sideDictHistory.pop();
          if (prev) openWordInSideDict(prev.word, { contextLine: prev.contextLine, pushHistory: false, speak: false });
        });
      }

      const wordEl = panel.querySelector('.jhk-sd-word');
      if (wordEl && typeof speakCantonese === 'function' && !isBridge) {
        wordEl.addEventListener('click', () => {
          speakCantonese(word, { preferWordshk: false });
        });
      }

      panel.querySelectorAll('.jhk-sd-pr-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (typeof speakCantonese === 'function') {
            speakCantonese(word, { targetBtn: btn, preferWordshk: false });
          }
        });
      });

      panel.querySelectorAll('.jhk-sd-pos-tab').forEach((tab) => {
        tab.addEventListener('click', () => {
          activePosIdx = Number(tab.getAttribute('data-pos-idx')) || 0;
          renderCard();
        });
      });

      panel.querySelectorAll('.jhk-sd-egs-toggle').forEach((tBtn) => {
        tBtn.addEventListener('click', () => {
          const egsBox = tBtn.nextElementSibling;
          if (!egsBox) return;
          const hidden = egsBox.style.display === 'none';
          egsBox.style.display = hidden ? '' : 'none';
          tBtn.textContent = hidden ? '收起例句 ▴' : tBtn.textContent.replace('收起例句 ▴', '展開例句 ▾');
        });
      });

      panel.querySelectorAll('.jhk-sd-eg-yue').forEach((egEl) => {
        egEl.addEventListener('click', () => {
          const txt = egEl.getAttribute('data-speak');
          if (txt && typeof speakCantonese === 'function') {
            speakCantonese(txt, { preferWordshk: false });
          }
        });
      });

      panel.querySelectorAll('.jhk-sd-ref-link, .see-also-link').forEach((lnk) => {
        lnk.addEventListener('click', () => {
          const targetWord = lnk.getAttribute('data-word');
          if (targetWord && typeof getWordEntry === 'function' && getWordEntry(targetWord)) {
            openWordInSideDict(targetWord, { contextLine: currentSideContext, pushHistory: true, speak: false });
          }
        });
      });

      if (saveBtn && typeof toggleSaveWordFn === 'function') {
        saveBtn.addEventListener('click', async () => {
          const saved = await toggleSaveWordFn(word, rawEntry, currentSideContext);
          saveBtn.classList.toggle('is-saved', !!saved);
          saveBtn.title = saved ? '已收藏（點擊移除）' : '收藏至生詞本';
          const svg = saveBtn.querySelector('svg');
          if (svg) svg.setAttribute('fill', saved ? 'currentColor' : 'none');
        });
      }

      const closeBtn = panel.querySelector('.jhk-sd-close-btn');
      if (closeBtn) {
        closeBtn.addEventListener('click', () => {
          prefs.sideDict = false;
          savePrefs(prefs);
          if (selectedRubyEl) {
            selectedRubyEl.classList.remove('jhk-feitsui-ruby-selected');
            selectedRubyEl = null;
          }
          syncToolbarButtons();
          applyBodyModes();
        });
      }
    }

    renderCard();
    if (speak && typeof speakCantonese === 'function' && !isBridge) {
      speakCantonese(word, { preferWordshk: false });
    }
  }

  let syncToolbarButtons = () => {};

  /**
   * 原子化套用明暗、專注與詞典側欄模式：遵循跨端主題規範（同 extension/theme-init.js 與 web/src/lib/theme-init.ts），
   * 切換瞬間暫停全頁 CSS transition、強制重排、兩格後恢復過渡，避免 Bootstrap .nav-link / .form-control / .btn 延遲掉隊。
   */
  function applyBodyModes(atomic = false) {
    const isSideDict = enabled && !!prefs.sideDict;
    const isFocus = enabled && !isSideDict && !!prefs.focusMode;
    const isDark = enabled && !!prefs.darkMode;
    const wasDark = document.documentElement.classList.contains('jhk-feitsui-dark');
    const shouldSuspendTransitions = atomic && isDark !== wasDark;

    let switchStyle = null;
    if (shouldSuspendTransitions) {
      const prev = document.getElementById(SWITCHING_STYLE_ID);
      if (prev) prev.remove();
      switchStyle = document.createElement('style');
      switchStyle.id = SWITCHING_STYLE_ID;
      switchStyle.textContent = '*,*::before,*::after{transition:none!important}';
      (document.head || document.documentElement).appendChild(switchStyle);
    }

    document.body.classList.toggle('jhk-feitsui-focus', isFocus);
    document.body.classList.toggle('jhk-feitsui-sidedict', isSideDict);
    document.documentElement.classList.toggle('jhk-feitsui-dark', isDark);
    document.body.classList.toggle('jhk-feitsui-dark', isDark);

    // 直接寫入高優先級行內樣式，避免被原站 Bootstrap 5.3 樣式覆蓋
    if (isDark) {
      document.documentElement.setAttribute('data-bs-theme', 'dark');
      document.documentElement.style.setProperty('background-color', '#181415', 'important');
      document.documentElement.style.setProperty('--bs-body-bg', '#181415', 'important');
      document.documentElement.style.setProperty('--bs-body-color', '#EFE8E6', 'important');
      document.body.style.setProperty('background-color', '#181415', 'important');
      document.body.style.setProperty('color', '#EFE8E6', 'important');
    } else {
      document.documentElement.removeAttribute('data-bs-theme');
      document.documentElement.style.removeProperty('background-color');
      document.documentElement.style.removeProperty('--bs-body-bg');
      document.documentElement.style.removeProperty('--bs-body-color');
      document.body.style.removeProperty('background-color');
      document.body.style.removeProperty('color');
    }

    // 隱藏原站側欄（專注模式或詞典側欄模式均隱藏）
    const hideOriginalAside = isFocus || isSideDict;
    const asideEls = document.querySelectorAll('aside, ins.adsbygoogle');
    asideEls.forEach((el) => {
      if (hideOriginalAside) {
        el.style.setProperty('display', 'none', 'important');
      } else {
        el.style.removeProperty('display');
      }
    });

    const mainEl = document.querySelector('main.col-md-8') || document.querySelector('main');
    const rowEl = mainEl ? mainEl.parentElement : null;
    if (rowEl && rowEl.classList.contains('flex-row-reverse')) {
      if (isSideDict) {
        rowEl.style.setProperty('flex-direction', 'row', 'important');
      } else {
        rowEl.style.removeProperty('flex-direction');
      }
    }

    if (mainEl) {
      if (isFocus) {
        mainEl.style.setProperty('flex', '0 0 100%', 'important');
        mainEl.style.setProperty('max-width', '780px', 'important');
        mainEl.style.setProperty('width', '100%', 'important');
        mainEl.style.setProperty('margin-left', 'auto', 'important');
        mainEl.style.setProperty('margin-right', 'auto', 'important');
      } else {
        mainEl.style.removeProperty('flex');
        mainEl.style.removeProperty('max-width');
        mainEl.style.removeProperty('width');
        mainEl.style.removeProperty('margin-left');
        mainEl.style.removeProperty('margin-right');
      }
    }

    if (isSideDict) {
      const panel = ensureSideDictPanel();
      if (panel && !currentSideWord) {
        renderSideDictEmpty();
      }
      if (typeof hidePopupFn === 'function') hidePopupFn();
    }

    if (switchStyle) {
      if (document.body) void document.body.offsetHeight;
      const nextFrame = window.requestAnimationFrame || ((cb) => setTimeout(cb, 16));
      nextFrame(() => {
        nextFrame(() => {
          if (switchStyle.parentNode) switchStyle.remove();
        });
      });
    }
  }

  function enhanceArticle(article) {
    if (!enabled || !article || isApplying) return;

    const rawParagraphs = Array.from(article.querySelectorAll(':scope > p'));
    if (rawParagraphs.length === 0) return;

    const readyNow = typeof isDictionaryReady === 'function' ? !!isDictionaryReady() : dictReady;
    if (readyNow) dictReady = true;

    isApplying = true;
    try {
      injectStyles();

      const oldToolbar = article.querySelector(`:scope > .${TOOLBAR_CLASS}`);
      if (oldToolbar) oldToolbar.remove();
      const oldEnhanced = article.querySelector(':scope > .jhk-feitsui-lyrics');
      if (oldEnhanced) oldEnhanced.remove();

      const activeScheme = detectActiveFeitsuiScheme();
      // 粵拼 / 純歌詞方案優先使用 JHK 詞庫進行詞組級消歧；其他羅馬音方案保留原站音標但仍以詞組分組
      const preferDictJyutping = activeScheme === 'jyutping' || activeScheme === 'plain';

      const parsedStanzas = rawParagraphs.map((p) => {
        p.setAttribute('data-jhk-feitsui-original', '1');
        return parseParagraphLines(extractLinesFromParagraph(p), {
          lookupWord: dictReady ? lookupWord : null,
          getEntry: dictReady ? getEntry : null,
          getWordCost: dictReady ? getWordCost : null,
          getCharReadingCounts: dictReady ? getCharReadingCounts : null,
          getContextReadings: dictReady ? getContextReadings : null,
          toSimplified: dictReady ? toSimplified : null,
          preferDictJyutping,
        });
      });

      const songTitle = (document.querySelector('main h2')?.textContent || '').trim();
      const plainLyricsText = parsedStanzas
        .map((stanza) => stanza.map((row) => row.lyric).join('\n'))
        .filter(Boolean)
        .join('\n\n');

      // 複製粵拼時也使用已消歧的詞組粵拼（若無則回退原站羅馬音）
      const rubyLyricsText = parsedStanzas
        .map((stanza) =>
          stanza
            .map((row) => {
              if (row.wordSegments) {
                const disambiguated = row.wordSegments
                  .filter((seg) => seg.type === 'word')
                  .flatMap((seg) => seg.chars.map((c) => c.primary).filter(Boolean))
                  .join(' ');
                if (disambiguated) return `${row.lyric}\n${disambiguated}`;
              }
              return row.roman ? `${row.lyric}\n${row.roman}` : row.lyric;
            })
            .join('\n')
        )
        .filter(Boolean)
        .join('\n\n');

      const lyricsRoot = document.createElement('div');
      lyricsRoot.className = 'jhk-feitsui-lyrics';
      lyricsRoot.setAttribute('data-ruby-mode', prefs.rubyMode);

      for (const stanza of parsedStanzas) {
        if (stanza.length === 0) continue;
        const stanzaEl = document.createElement('div');
        stanzaEl.className = 'jhk-feitsui-stanza';

        for (const row of stanza) {
          const lineEl = document.createElement('div');
          lineEl.className = 'jhk-feitsui-line';

          if (CJK_CHAR_RE.test(row.lyric) && typeof speakCantonese === 'function') {
            const speakBtn = document.createElement('button');
            speakBtn.type = 'button';
            speakBtn.className = 'jhk-feitsui-speak-btn';
            speakBtn.title = '朗讀此句粵語';
            speakBtn.setAttribute('aria-label', `朗讀：${row.lyric}`);
            speakBtn.appendChild(createSpeakerSvg());
            speakBtn.addEventListener('click', (ev) => {
              ev.stopPropagation();
              speakCantonese(row.lyric, { targetBtn: speakBtn, preferWordshk: false });
            });
            lineEl.appendChild(speakBtn);
          }

          const contentEl = document.createElement('div');
          contentEl.className = 'jhk-feitsui-line-content';

          if (row.wordSegments && row.wordSegments.some((seg) => seg.type === 'word' && seg.chars.some((c) => c.primary))) {
            for (const seg of row.wordSegments) {
              if (seg.type === 'word') {
                const ruby = document.createElement('ruby');
                ruby.className = 'jhk-feitsui-ruby';
                ruby.dataset.word = seg.word;
                ruby.dataset.line = row.lyric;
                const combinedJp = seg.chars.map((c) => c.primary).filter(Boolean).join(' ');
                if (combinedJp) ruby.dataset.jp = combinedJp;

                // 每個字只有一個已消歧的讀音（見 segmentLyricLineWithDictionary），不再標示異讀
                for (const c of seg.chars) {
                  ruby.appendChild(document.createTextNode(c.char));
                  if (c.primary) {
                    const rt = document.createElement('rt');
                    rt.textContent = c.primary;
                    ruby.appendChild(rt);
                  }
                }
                contentEl.appendChild(ruby);
              } else {
                contentEl.appendChild(document.createTextNode(seg.text));
              }
            }
          } else {
            contentEl.appendChild(document.createTextNode(row.lyric));
            if (row.roman) {
              const romanSpan = document.createElement('span');
              romanSpan.className = 'jhk-feitsui-fallback-roman';
              romanSpan.textContent = row.roman;
              contentEl.appendChild(romanSpan);
            }
          }

          lineEl.appendChild(contentEl);
          stanzaEl.appendChild(lineEl);
        }

        lyricsRoot.appendChild(stanzaEl);
      }

      // 點擊詞組：詞典側欄模式在右側展開詳情並朗讀；純點讀模式（關閉懸浮窗）直接朗讀該詞
      lyricsRoot.addEventListener('click', (ev) => {
        const ruby = ev.target && ev.target.closest ? ev.target.closest('.jhk-feitsui-ruby') : null;
        if (!ruby) return;
        const word = ruby.dataset.word;
        if (!word) return;
        const line = ruby.dataset.line || '';

        if (prefs.sideDict) {
          if (selectedRubyEl && selectedRubyEl !== ruby) {
            selectedRubyEl.classList.remove('jhk-feitsui-ruby-selected');
          }
          selectedRubyEl = ruby;
          ruby.classList.add('jhk-feitsui-ruby-selected');
          openWordInSideDict(word, { contextLine: line, jyutping: ruby.dataset.jp || '', pushHistory: false, speak: true });
        } else if (!prefs.hoverPopup) {
          if (typeof speakCantonese === 'function') {
            speakCantonese(word, { preferWordshk: false });
          }
        }
      });

      lyricsRoot.addEventListener('copy', (ev) => {
        const sel = window.getSelection();
        if (!sel || sel.isCollapsed) return;
        const text = sel
          .toString()
          .split('\n')
          .filter((l) => !isWatermarkLine(l))
          .join('\n')
          .trim();
        if (text && ev.clipboardData) {
          ev.preventDefault();
          ev.clipboardData.setData('text/plain', text);
        }
      });

      const toolbar = document.createElement('div');
      toolbar.className = TOOLBAR_CLASS;

      // 左側：官方透明洋紫荊標誌 + 細線底標模式切換（無嵌套外框）
      const leftGroup = document.createElement('div');
      leftGroup.className = `${TOOLBAR_CLASS}-left`;

      if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.getURL === 'function') {
        const logo = document.createElement('img');
        logo.className = `${TOOLBAR_CLASS}-logo`;
        logo.src = chrome.runtime.getURL('icon_favicon.svg');
        logo.alt = 'JHK';
        logo.title = '已由 JHK 插件提供詞組消歧與排版增強';
        leftGroup.appendChild(logo);

        const leftSep = document.createElement('span');
        leftSep.className = `${TOOLBAR_CLASS}-sep`;
        leftGroup.appendChild(leftSep);
      }

      const modeGroup = document.createElement('div');
      modeGroup.className = `${TOOLBAR_CLASS}-tabs`;
      const modeDefs = [
        { id: 'always', label: '粵拼上標' },
        { id: 'hover', label: '懸停盲唱' },
        { id: 'original', label: '原版' },
      ];
      const modeButtons = new Map();

      function syncVisibility() {
        const isOriginal = prefs.rubyMode === 'original';
        rawParagraphs.forEach((p) => {
          p.style.display = isOriginal ? '' : 'none';
        });
        lyricsRoot.style.display = isOriginal ? 'none' : '';
        lyricsRoot.setAttribute('data-ruby-mode', prefs.rubyMode);
        for (const [id, btn] of modeButtons.entries()) {
          btn.classList.toggle('is-active', prefs.rubyMode === id);
        }
        applyBodyModes();
      }

      for (const m of modeDefs) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `${TOOLBAR_CLASS}-tab`;
        btn.textContent = m.label;
        btn.addEventListener('click', () => {
          prefs.rubyMode = m.id;
          savePrefs(prefs);
          syncVisibility();
          trackContentEvent('site_enhancer', { site: 'feitsui', action: 'toggle_ruby' });
        });
        modeButtons.set(m.id, btn);
        modeGroup.appendChild(btn);
      }
      leftGroup.appendChild(modeGroup);
      toolbar.appendChild(leftGroup);

      // 右側：輕量複製文字操作 + 專注/深色圖標開關
      const rightGroup = document.createElement('div');
      rightGroup.className = `${TOOLBAR_CLASS}-right`;

      const copyLabel = document.createElement('span');
      copyLabel.className = `${TOOLBAR_CLASS}-copy-label`;
      copyLabel.innerHTML =
        '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg><span>複製</span>';
      rightGroup.appendChild(copyLabel);

      const copyPlainBtn = document.createElement('button');
      copyPlainBtn.type = 'button';
      copyPlainBtn.className = `${TOOLBAR_CLASS}-link`;
      copyPlainBtn.textContent = '純歌詞';
      copyPlainBtn.title = '複製無水印純歌詞';
      copyPlainBtn.addEventListener('click', async () => {
        const payload = songTitle ? `${songTitle}\n\n${plainLyricsText}` : plainLyricsText;
        const ok = await copyText(payload);
        if (ok) {
          copyPlainBtn.textContent = '已複製';
          copyPlainBtn.classList.add('is-copied');
          setTimeout(() => {
            copyPlainBtn.textContent = '純歌詞';
            copyPlainBtn.classList.remove('is-copied');
          }, 1500);
        }
      });
      rightGroup.appendChild(copyPlainBtn);

      const hasAnyPronunciation = parsedStanzas.some((st) =>
        st.some((r) => !!r.roman || (r.wordSegments && r.wordSegments.some((s) => s.type === 'word' && s.chars.some((c) => c.primary))))
      );
      if (hasAnyPronunciation) {
        const copyRubyBtn = document.createElement('button');
        copyRubyBtn.type = 'button';
        copyRubyBtn.className = `${TOOLBAR_CLASS}-link`;
        copyRubyBtn.textContent = '帶粵拼';
        copyRubyBtn.title = '複製無水印歌詞與詞組消歧粵拼';
        copyRubyBtn.addEventListener('click', async () => {
          const payload = songTitle ? `${songTitle}\n\n${rubyLyricsText}` : rubyLyricsText;
          const ok = await copyText(payload);
          if (ok) {
            copyRubyBtn.textContent = '已複製';
            copyRubyBtn.classList.add('is-copied');
            setTimeout(() => {
              copyRubyBtn.textContent = '帶粵拼';
              copyRubyBtn.classList.remove('is-copied');
            }, 1500);
          }
        });
        rightGroup.appendChild(copyRubyBtn);
      }

      const rightSep = document.createElement('span');
      rightSep.className = `${TOOLBAR_CLASS}-sep`;
      rightGroup.appendChild(rightSep);

      // 1. 懸浮窗開關（關閉即進入純點讀模式：懸停不彈窗，點擊詞組直接朗讀）
      const hoverPopupBtn = document.createElement('button');
      hoverPopupBtn.type = 'button';
      hoverPopupBtn.className = `${TOOLBAR_CLASS}-icon-btn`;
      hoverPopupBtn.setAttribute('aria-label', '切換懸停懸浮窗');
      hoverPopupBtn.addEventListener('click', () => {
        prefs.hoverPopup = !prefs.hoverPopup;
        if (prefs.hoverPopup && prefs.sideDict) {
          prefs.sideDict = false;
        }
        savePrefs(prefs);
        if (!prefs.hoverPopup && typeof hidePopupFn === 'function') {
          hidePopupFn();
        }
        syncToolbarButtons();
        applyBodyModes();
      });
      rightGroup.appendChild(hoverPopupBtn);

      // 2. 詞典側欄模式（左歌詞 + 右固定詞典欄，與專注模式互斥）
      const sideDictBtn = document.createElement('button');
      sideDictBtn.type = 'button';
      sideDictBtn.className = `${TOOLBAR_CLASS}-icon-btn`;
      sideDictBtn.title = '詞典側欄模式（點擊詞組在右側查看完整釋義）';
      sideDictBtn.setAttribute('aria-label', '切換詞典側欄模式');
      sideDictBtn.innerHTML =
        '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"></rect><line x1="15" y1="3" x2="15" y2="21"></line></svg>';
      sideDictBtn.addEventListener('click', () => {
        prefs.sideDict = !prefs.sideDict;
        if (prefs.sideDict) {
          prefs.focusMode = false;
        } else if (selectedRubyEl) {
          selectedRubyEl.classList.remove('jhk-feitsui-ruby-selected');
          selectedRubyEl = null;
        }
        savePrefs(prefs);
        syncToolbarButtons();
        applyBodyModes();
      });
      rightGroup.appendChild(sideDictBtn);

      // 3. 專注閱讀模式
      const focusBtn = document.createElement('button');
      focusBtn.type = 'button';
      focusBtn.className = `${TOOLBAR_CLASS}-icon-btn`;
      focusBtn.title = '專注閱讀模式（隱藏側欄與廣告）';
      focusBtn.setAttribute('aria-label', '切換專注閱讀模式');
      focusBtn.innerHTML =
        '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7V4h3"></path><path d="M20 7V4h-3"></path><path d="M4 17v3h3"></path><path d="M20 17v3h-3"></path><line x1="8" y1="10" x2="16" y2="10"></line><line x1="8" y1="14" x2="14" y2="14"></line></svg>';
      focusBtn.addEventListener('click', () => {
        prefs.focusMode = !prefs.focusMode;
        if (prefs.focusMode) {
          prefs.sideDict = false;
          if (selectedRubyEl) {
            selectedRubyEl.classList.remove('jhk-feitsui-ruby-selected');
            selectedRubyEl = null;
          }
        }
        savePrefs(prefs);
        syncToolbarButtons();
        applyBodyModes();
      });
      rightGroup.appendChild(focusBtn);

      // 4. 深色紙面
      const darkBtn = document.createElement('button');
      darkBtn.type = 'button';
      darkBtn.className = `${TOOLBAR_CLASS}-icon-btn`;
      darkBtn.title = '深色紙面';
      darkBtn.setAttribute('aria-label', '切換深色紙面');
      const renderDarkIcon = () => {
        darkBtn.innerHTML = prefs.darkMode
          ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2"></path><path d="M12 20v2"></path><path d="m4.93 4.93 1.41 1.41"></path><path d="m17.66 17.66 1.41 1.41"></path><path d="M2 12h2"></path><path d="M20 12h2"></path><path d="m6.34 17.66-1.41 1.41"></path><path d="m19.07 4.93-1.41 1.41"></path></svg>'
          : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"></path></svg>';
      };
      darkBtn.addEventListener('click', () => {
        prefs.darkMode = !prefs.darkMode;
        savePrefs(prefs);
        syncToolbarButtons();
        applyBodyModes(true);
      });
      rightGroup.appendChild(darkBtn);

      syncToolbarButtons = () => {
        const hoverEffective = prefs.hoverPopup && !prefs.sideDict;
        hoverPopupBtn.classList.toggle('is-active', hoverEffective);
        hoverPopupBtn.title = hoverEffective
          ? '懸停彈窗：開啟（點擊切換為純點讀模式）'
          : prefs.sideDict
          ? '詞典側欄模式中已關閉懸停彈窗（點擊切回懸停彈窗）'
          : '純點讀模式：已關閉懸停彈窗，點擊詞組朗讀（點擊恢復懸停彈窗）';
        hoverPopupBtn.innerHTML = hoverEffective
          ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>'
          : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path><line x1="2" y1="2" x2="22" y2="22"></line></svg>';
        sideDictBtn.classList.toggle('is-active', prefs.sideDict);
        focusBtn.classList.toggle('is-active', prefs.focusMode && !prefs.sideDict);
        darkBtn.classList.toggle('is-active', prefs.darkMode);
        renderDarkIcon();
      };
      syncToolbarButtons();

      toolbar.appendChild(rightGroup);

      const firstP = rawParagraphs[0];
      article.insertBefore(toolbar, firstP);
      article.insertBefore(lyricsRoot, firstP);
      article.setAttribute(ENHANCED_ATTR, '1');
      article.setAttribute('data-jhk-dict-applied', dictReady ? '1' : '0');
      if (!hasTrackedActivate) {
        hasTrackedActivate = true;
        trackContentEvent('site_enhancer', { site: 'feitsui', action: 'activate' });
      }

      syncVisibility();
    } finally {
      isApplying = false;
    }
  }

  function run() {
    const article = document.querySelector('article.romanization');
    if (article) {
      enhanceArticle(article);
      if (!observer) {
        observer = new MutationObserver(() => {
          if (isApplying) return;
          const hasEnhanced = article.querySelector(':scope > .jhk-feitsui-lyrics');
          const hasRawP = article.querySelector(':scope > p:not([data-jhk-feitsui-original])');
          if (!hasEnhanced || hasRawP) {
            enhanceArticle(article);
          }
        });
        observer.observe(article, { childList: true });
      }
    }
  }

  function teardown() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    const article = document.querySelector('article.romanization');
    if (article) {
      const oldToolbar = article.querySelector(`:scope > .${TOOLBAR_CLASS}`);
      if (oldToolbar) oldToolbar.remove();
      const oldEnhanced = article.querySelector(':scope > .jhk-feitsui-lyrics');
      if (oldEnhanced) oldEnhanced.remove();
      article.querySelectorAll(':scope > p[data-jhk-feitsui-original]').forEach((p) => {
        p.style.display = '';
      });
      article.removeAttribute(ENHANCED_ATTR);
      article.removeAttribute('data-jhk-dict-applied');
    }
    const panel = document.getElementById(SIDE_DICT_ID);
    if (panel) panel.remove();
    selectedRubyEl = null;
    currentSideWord = null;
    sideDictHistory = [];
    applyBodyModes(true);
  }

  function setEnabled(nextEnabled) {
    const next = !!nextEnabled;
    if (next === enabled) return;
    enabled = next;
    if (!enabled) {
      teardown();
      return;
    }
    run();
    if (typeof ensureDictionaryReady === 'function') {
      Promise.resolve(ensureDictionaryReady())
        .then(() => {
          onDictionaryLoaded();
        })
        .catch((err) => {
          console.warn('[JHK Feitsui] dictionary load failed:', err);
        });
    }
  }

  function onDictionaryLoaded() {
    if (!enabled) return;
    const ready = typeof isDictionaryReady === 'function' ? !!isDictionaryReady() : true;
    if (!ready) return;
    const article = document.querySelector('article.romanization');
    const alreadyApplied = article && article.getAttribute('data-jhk-dict-applied') === '1';
    if (!dictReady || !alreadyApplied) {
      dictReady = true;
      run();
    }
  }

  // 若呼叫端未指定延遲啟用（例如單元測試），依 isExtensionEnabled 初始狀態決定是否立即啟用
  if (!isExtensionEnabled || isExtensionEnabled()) {
    setEnabled(true);
  }

  return {
    refresh: run,
    setEnabled,
    syncEnabled: () => setEnabled(!isExtensionEnabled || isExtensionEnabled()),
    onDictionaryLoaded,
    shouldShowHoverPopup: () => !enabled || (prefs.hoverPopup && !prefs.sideDict),
    isWordSegmented: () => {
      const article = document.querySelector('article.romanization');
      return !!(article && article.getAttribute('data-jhk-dict-applied') === '1');
    },
  };
}
