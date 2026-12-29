/**
 * 普通話釋義 / 例句（離線）—— 查找、回退與繁→簡逐字轉換。
 *
 * 數據來源：dictionary-zh.json（scripts/build-zh-translations.js 生成），
 *   { "<Words.hk id>": [ [ "<釋義>", [ "<例句>" | null, ... ] | null ], ... ] }
 * 與 dictionary.json 中同 id 條目的 defs / egs 逐項對齊；null 表示該項沒有普通話。
 *
 * 簡體字表：zh-hant-to-hans.json（同一腳本生成），{ "pairs": "繁簡繁簡…" }，
 * 按碼位兩兩成對。只做逐字轉換，保留原有大陸用詞，不做詞組級 OpenCC 轉換。
 *
 * 本模組不依賴 chrome.*：content script（esbuild 打包）、wordbook.js / spelling.js
 * （打包成全域 JyutZhTranslations 的 zh-translations.js）與 node 測試共用。
 */

// 詞典文字的轉義與清理：擴展頁面（wordbook.js / spelling.js）經全域 JyutZhTranslations 取用
export {
  YUE_MARKER, escapeHtml, dictHtml, plainDictText, splitYueMarker, cleanGloss, cleanGlossList,
  normalizeDef, hasDefText, isDefinitionless, csvCell, markdownCell, tsvCell, exportGloss, noDefinitionText,
} from '../shared/dict-text.js';

export {
  SUPPORTED_UI_LANGS, DEFAULT_UI_LANG, CONTRAST_TARGET_LANGS, AI_EXPLAIN_LANGS,
  matchSupportedUiLang, normalizeUiLang, resolveUiLang, localeMessagesPath, loadMergedLocaleMessages,
  normalizeContrastTargetLang, resolveContrastTargetLang, resolveYueDefTargetLang,
  normalizeAiExplainLang, resolveAiExplainLang,
} from '../../lang-preferences.js';

export const ZH_DATA_FILE = 'dictionary-zh.json';
export const ZH_CHARMAP_FILE = 'zh-hant-to-hans.json';

/** UI 語言是否為中文或粵文（zh-CN / zh-HK / zh-TW / yue …） */
export function isChineseUiLang(uiLang) {
  return typeof uiLang === 'string' && /^(zh|yue)/i.test(uiLang.trim());
}

/**
 * 釋義翻譯語言：用戶設定過就用設定值，否則跟隨 UI 語言（中文介面 → 普通話）。
 * @param {string|undefined} stored chrome.storage.sync 的 defTranslationLang
 * @param {string|undefined} uiLang 介面語言
 * @returns {'en'|'zh'}
 */
export function resolveDefTranslationLang(stored, uiLang) {
  if (stored === 'zh' || stored === 'en') return stored;
  return isChineseUiLang(uiLang) ? 'zh' : 'en';
}

/** 普通話文字是否需要轉成簡體（只有簡體中文介面需要） */
export function wantsSimplified(uiLang) {
  return uiLang === 'zh-CN' || uiLang === 'zh_CN' || uiLang === 'zh-Hans';
}

/** 普通話字形設定的合法值：'auto'（跟隨介面語言）、'hans'（簡體）、'hant'（繁體） */
export const ZH_SCRIPT_VALUES = Object.freeze(['auto', 'hans', 'hant']);

/** 規範化 chrome.storage.sync 的 zhScript 值（未設定 / 非法 → 'auto'） */
export function normalizeZhScript(stored) {
  return stored === 'hans' || stored === 'hant' ? stored : 'auto';
}

/**
 * 普通話釋義是否顯示為簡體：用戶明確選擇簡 / 繁時以設定為準，否則跟隨介面語言。
 * @param {string|undefined} zhScript chrome.storage.sync 的 zhScript
 * @param {string|undefined} uiLang 介面語言
 */
export function resolveZhSimplified(zhScript, uiLang) {
  const v = normalizeZhScript(zhScript);
  if (v === 'hans') return true;
  if (v === 'hant') return false;
  return wantsSimplified(uiLang);
}

/**
 * 由字表數據建立逐字轉換函數。
 * @param {{pairs: string}|null|undefined} charMapData
 * @returns {(text: string) => string}
 */
export function createCharConverter(charMapData) {
  const map = new Map();
  const cps = Array.from((charMapData && charMapData.pairs) || '');
  for (let i = 0; i + 1 < cps.length; i += 2) map.set(cps[i], cps[i + 1]);
  return function convert(text) {
    if (!text || map.size === 0) return text;
    let out = '';
    for (const ch of text) out += map.get(ch) || ch;
    return out;
  };
}

const identity = (s) => s;

/**
 * 取某條目的普通話行（已校驗 def 數量一致才回傳）。
 * @returns {Array|null}
 */
export function getZhRow(zhData, entryObj) {
  if (!zhData || !entryObj) return null;
  const id = Number(entryObj.id);
  if (!(id > 0)) return null;
  const row = zhData[id];
  if (!Array.isArray(row)) return null;
  const defs = entryObj.defs || [];
  // 防禦：與當前詞典快照的 def 數量不一致時，不套用（避免錯位）
  if (row.length !== defs.length) return null;
  return row;
}

/**
 * 回傳顯示用的條目副本：每個 def 的 eng / 每個例句的 eng 換成普通話（若有）。
 * 沒有普通話的項目保留原 eng（再沒有則照舊顯示粵語）。不修改傳入的對象。
 * 有普通話的 def 會帶 `zh: true`，例句帶 `zh: true`。
 *
 * @param {object} entryObj { id, defs: [{ yue, eng, egs: [{ yue, eng }] }] }
 * @param {object|null} zhData dictionary-zh.json 解析結果
 * @param {(s: string) => string} [convert] 繁→簡轉換（繁體介面傳 identity / 不傳）
 */
export function localizeEntryDefs(entryObj, zhData, convert = identity) {
  const row = getZhRow(zhData, entryObj);
  const conv = typeof convert === 'function' ? convert : identity;
  if (!row) return convertInlineZh(entryObj, conv);
  const defs = entryObj.defs.map((d, i) => {
    const cell = row[i];
    if (!Array.isArray(cell)) return d;
    const [zhDef, zhEgs] = cell;
    const next = { ...d };
    if (typeof zhDef === 'string' && zhDef) {
      next.eng = conv(zhDef);
      next.zh = true;
    }
    const egs = Array.isArray(d.egs) ? d.egs : [];
    if (Array.isArray(zhEgs) && zhEgs.length === egs.length && egs.length > 0) {
      next.egs = egs.map((eg, j) => {
        const zhEg = zhEgs[j];
        if (typeof zhEg !== 'string' || !zhEg || !eg) return eg;
        return { ...eg, eng: conv(zhEg), zh: true };
      });
    }
    return next;
  });
  return { ...entryObj, defs };
}

/**
 * 詞典本身帶普通話釋義的義項（《開放粵語詞典》的補充詞條：eng 是國語解釋、zh: true）：
 * 以繁體字儲存，簡體介面逐字轉成簡體。沒有這種義項或不需要轉換時原樣回傳。
 */
export function convertInlineZh(entryObj, convert = identity) {
  const defs = entryObj && Array.isArray(entryObj.defs) ? entryObj.defs : null;
  if (!defs || convert === identity || !defs.some((d) => d && d.zh && d.eng)) return entryObj;
  return { ...entryObj, defs: defs.map((d) => (d && d.zh && d.eng ? { ...d, eng: convert(d.eng) } : d)) };
}

/**
 * 依 entries[] 建立舊版平鋪 english / examples（與 build-native-wordshk-dictionary.js
 * 由第一個 entry 生成的格式一致），供生詞本等仍讀平鋪欄位的地方使用。
 */
export function buildLegacyLists(entryObj) {
  const english = [];
  const examples = [];
  (entryObj && entryObj.defs ? entryObj.defs : []).forEach((d) => {
    if (d.yue) {
      english.push(`[粵] ${d.yue}`);
      examples.push(d.egs && d.egs.length > 0 ? d.egs : null);
    }
    if (d.eng) {
      english.push(d.eng);
      examples.push(null);
    }
  });
  return { english, examples };
}

/**
 * 平鋪格式的詞典條目（dictionary[word]）換成普通話版本的副本：
 * english / examples 由第一個 Words.hk entry 的普通話 defs 重建。沒有可用普通話時原樣回傳。
 */
export function localizeLegacyEntry(dictEntry, zhData, convert = identity) {
  if (!dictEntry || !zhData || !Array.isArray(dictEntry.entries) || dictEntry.entries.length === 0) return dictEntry;
  const first = dictEntry.entries[0];
  const localized = localizeEntryDefs(first, zhData, convert);
  if (localized === first) return dictEntry;
  const { english, examples } = buildLegacyLists(localized);
  const entries = dictEntry.entries.map((e, i) => (i === 0 ? localized : localizeEntryDefs(e, zhData, convert)));
  return { ...dictEntry, english, examples, entries };
}

/**
 * 懶加載器：只有需要時才 fetch + 解析，每個執行環境只載入一次。
 * @param {{ getUrl: (file: string) => string, fetchImpl?: typeof fetch }} opts
 */
export function createZhTranslationLoader({ getUrl, fetchImpl } = {}) {
  const doFetch = fetchImpl || ((...args) => fetch(...args));
  let data = null;
  let dataPromise = null;
  let convertFn = null;
  let convertPromise = null;

  async function fetchJson(file) {
    const res = await doFetch(getUrl(file));
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${file}`);
    return res.json();
  }

  function loadData() {
    if (!dataPromise) {
      dataPromise = fetchJson(ZH_DATA_FILE).then((json) => { data = json; return data; }).catch((err) => {
        dataPromise = null; // 允許下次重試
        throw err;
      });
    }
    return dataPromise;
  }

  function loadConverter() {
    if (!convertPromise) {
      convertPromise = fetchJson(ZH_CHARMAP_FILE).then((json) => { convertFn = createCharConverter(json); return convertFn; }).catch((err) => {
        convertPromise = null;
        throw err;
      });
    }
    return convertPromise;
  }

  return {
    /** 確保數據（以及需要時的簡體字表）已載入 */
    async ensure(needSimplified = false) {
      await Promise.all([loadData(), needSimplified ? loadConverter() : null]);
      return true;
    },
    /** 數據是否可用（簡體介面需要字表也到位） */
    isReady(needSimplified = false) {
      return !!data && (!needSimplified || !!convertFn);
    },
    getData() { return data; },
    getConverter(needSimplified = false) { return needSimplified ? (convertFn || identity) : identity; },
  };
}
