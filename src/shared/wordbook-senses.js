// 生詞本詳情欄：把詞條整理成「義項」，每個義項 = 粵語釋義 + 配對的普通話 / 英文對譯 + 例句，
// 與 app 詞典的層級一致（粵 → 對譯 → 例句），而不是把舊式平鋪的 english[] / examples[] 逐行渲染
// （平鋪列表裡對譯是緊接在粵語釋義後的獨立一行，例句又掛在粵語那行，結果對譯跑到例句下面）。
// 由 build.mjs 打包成全域 JyutWordbookSenses，供非模組腳本 wordbook.js 使用。

import { normalizeDef } from './dict-text.js';

/** 詳情欄最多顯示的義項數（舊版平鋪列表取前 10 行 ≈ 5 個雙語義項，這裡按義項計） */
export const MAX_SENSES = 10;

/** 「簡短詞條」門檻：義項與例句都少時預設展開例句 */
export const CONCISE_MAX_SENSES = 2;
export const CONCISE_MAX_EXAMPLES = 3;

const YUE_PREFIX = '[粵]';

function cleanExamples(egs) {
  return Array.isArray(egs) ? egs.filter((eg) => eg && typeof eg.yue === 'string' && eg.yue) : [];
}

function str(v) {
  return typeof v === 'string' ? v.trim() : '';
}

/**
 * 從舊式平鋪列表還原義項：`[粵] …` 開啟新義項，緊隨其後的非粵語行是它的對譯；
 * 其餘非粵語行（純英文釋義）各自成為獨立義項。
 */
export function sensesFromLegacy(english, examples) {
  const senses = [];
  const list = Array.isArray(english) ? english : [];
  const exs = Array.isArray(examples) ? examples : [];
  let open = null; // 仍在等待對譯的粵語義項
  list.forEach((raw, i) => {
    const line = str(raw);
    if (!line) return;
    if (line.startsWith(YUE_PREFIX)) {
      open = { yue: line.slice(YUE_PREFIX.length).trim(), eng: '', egs: cleanExamples(exs[i]) };
      senses.push(open);
      return;
    }
    if (open) {
      open.eng = line;
      // 舊資料偶爾把例句掛在對譯行
      if (open.egs.length === 0) open.egs = cleanExamples(exs[i]);
      open = null;
      return;
    }
    senses.push({ yue: '', eng: line, egs: cleanExamples(exs[i]) });
  });
  return senses;
}

/**
 * 詳情欄的義項列表。優先用結構化的 entries[0].defs（english[] 本身就是由它攤平而來，
 * 普通話模式下 zh-translations 亦已把 eng / 例句譯文本地化在這裡）；沒有時退回平鋪列表。
 */
export function buildDetailSenses(entry, { limit = MAX_SENSES } = {}) {
  if (!entry) return [];
  const first = Array.isArray(entry.entries) ? entry.entries[0] : null;
  let senses;
  if (first && Array.isArray(first.defs) && first.defs.length > 0) {
    // normalizeDef：資料若把粵語釋義放在 eng（"[粵] …"）就歸位；只有普通話釋義的義項帶 zh
    senses = first.defs
      .map((d) => normalizeDef(d))
      .map((d) => ({ yue: d.yue, eng: d.eng, ...(d.zh ? { zh: true } : {}), egs: cleanExamples(d.egs) }))
      .filter((s) => s.yue || s.eng);
  } else {
    senses = sensesFromLegacy(entry.english, entry.examples);
  }
  return senses.slice(0, Math.max(0, limit));
}

export function countExamples(senses) {
  return (senses || []).reduce((n, s) => n + (s && Array.isArray(s.egs) ? s.egs.length : 0), 0);
}

/**
 * 預設是否展開例句：簡短詞條（≤ 2 個義項且例句總數 ≤ 3）直接展開，像 app 一樣一眼看完；
 * 較長的詞條收起，只顯示例句數目 + ∨，避免詳情欄被例句淹沒。
 */
export function shouldExpandExamplesByDefault(senses) {
  const list = senses || [];
  const total = countExamples(list);
  if (total === 0) return false;
  return list.length <= CONCISE_MAX_SENSES && total <= CONCISE_MAX_EXAMPLES;
}
