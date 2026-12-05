var JyutZhTranslations = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/content/zh-translations.js
  var zh_translations_exports = {};
  __export(zh_translations_exports, {
    YUE_MARKER: () => YUE_MARKER,
    ZH_CHARMAP_FILE: () => ZH_CHARMAP_FILE,
    ZH_DATA_FILE: () => ZH_DATA_FILE,
    ZH_SCRIPT_VALUES: () => ZH_SCRIPT_VALUES,
    buildLegacyLists: () => buildLegacyLists,
    cleanGloss: () => cleanGloss,
    cleanGlossList: () => cleanGlossList,
    convertInlineZh: () => convertInlineZh,
    createCharConverter: () => createCharConverter,
    createZhTranslationLoader: () => createZhTranslationLoader,
    csvCell: () => csvCell,
    dictHtml: () => dictHtml,
    escapeHtml: () => escapeHtml,
    exportGloss: () => exportGloss,
    getZhRow: () => getZhRow,
    hasDefText: () => hasDefText,
    isChineseUiLang: () => isChineseUiLang,
    isDefinitionless: () => isDefinitionless,
    localizeEntryDefs: () => localizeEntryDefs,
    localizeLegacyEntry: () => localizeLegacyEntry,
    markdownCell: () => markdownCell,
    noDefinitionText: () => noDefinitionText,
    normalizeDef: () => normalizeDef,
    normalizeZhScript: () => normalizeZhScript,
    plainDictText: () => plainDictText,
    resolveDefTranslationLang: () => resolveDefTranslationLang,
    resolveZhSimplified: () => resolveZhSimplified,
    splitYueMarker: () => splitYueMarker,
    tsvCell: () => tsvCell,
    wantsSimplified: () => wantsSimplified
  });

  // src/shared/dict-text.js
  var YUE_MARKER = "[粵]";
  var SEE_ALSO = /<span class="see-also-link" data-word="([^"<>]*)">([^<]*)<\/span>/g;
  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function dictHtml(text) {
    const source = String(text == null ? "" : text);
    let out = "";
    let last = 0;
    for (const m of source.matchAll(SEE_ALSO)) {
      out += escapeHtml(source.slice(last, m.index));
      out += `<span class="see-also-link" data-word="${escapeHtml(m[1])}">${escapeHtml(m[2])}</span>`;
      last = m.index + m[0].length;
    }
    return out + escapeHtml(source.slice(last));
  }
  function plainDictText(text) {
    return String(text == null ? "" : text).replace(SEE_ALSO, "$2");
  }
  function splitYueMarker(line) {
    const text = String(line == null ? "" : line);
    const trimmed = text.trimStart();
    return trimmed.startsWith(YUE_MARKER) ? { yue: true, text: trimmed.slice(YUE_MARKER.length).trim() } : { yue: false, text };
  }
  function cleanGloss(line) {
    return splitYueMarker(plainDictText(line)).text.trim();
  }
  function cleanGlossList(list) {
    const out = [];
    for (const raw of Array.isArray(list) ? list : list == null || list === "" ? [] : [list]) {
      const line = cleanGloss(typeof raw === "string" ? raw : "");
      if (line && out[out.length - 1] !== line) out.push(line);
    }
    return out;
  }
  function normalizeDef(def) {
    const d = def || {};
    let yue = typeof d.yue === "string" ? d.yue.trim() : "";
    let eng = typeof d.eng === "string" ? d.eng.trim() : "";
    if (!yue && eng) {
      const split = splitYueMarker(eng);
      if (split.yue) {
        yue = split.text;
        eng = "";
      }
    }
    return { ...d, yue, eng, zh: !!d.zh && !!eng, egs: Array.isArray(d.egs) ? d.egs : [] };
  }
  var hasDefText = (def) => {
    const d = normalizeDef(def);
    return !!(d.yue || d.eng);
  };
  function isDefinitionless(entryObj) {
    const defs = entryObj && Array.isArray(entryObj.defs) ? entryObj.defs : [];
    return !defs.some(hasDefText);
  }
  function csvCell(value) {
    return `"${String(value == null ? "" : value).replace(/\r?\n/g, " ").replace(/"/g, '""')}"`;
  }
  function markdownCell(value) {
    return String(value == null ? "" : value).replace(/\r?\n/g, " ").replace(/\|/g, "\\|");
  }
  function tsvCell(value) {
    return String(value == null ? "" : value).replace(/[\t\r\n]+/g, " ");
  }
  function exportGloss(english) {
    return cleanGlossList(english).join("; ");
  }
  var NO_DEFINITION = {
    "zh-HK": "暫無釋義，可查讀音",
    "zh-TW": "暫無釋義，可查讀音",
    "zh-CN": "暂无释义，可查读音",
    en: "No definition yet. Pronunciation only.",
    ja: "語釈はまだありません。発音のみ。",
    ko: "아직 뜻풀이가 없습니다. 발음만 제공됩니다."
  };
  function noDefinitionText(uiLang) {
    return NO_DEFINITION[uiLang] || NO_DEFINITION["zh-HK"];
  }

  // src/content/zh-translations.js
  var ZH_DATA_FILE = "dictionary-zh.json";
  var ZH_CHARMAP_FILE = "zh-hant-to-hans.json";
  function isChineseUiLang(uiLang) {
    return typeof uiLang === "string" && /^zh/i.test(uiLang);
  }
  function resolveDefTranslationLang(stored, uiLang) {
    if (stored === "zh" || stored === "en") return stored;
    return isChineseUiLang(uiLang) ? "zh" : "en";
  }
  function wantsSimplified(uiLang) {
    return uiLang === "zh-CN" || uiLang === "zh_CN" || uiLang === "zh-Hans";
  }
  var ZH_SCRIPT_VALUES = Object.freeze(["auto", "hans", "hant"]);
  function normalizeZhScript(stored) {
    return stored === "hans" || stored === "hant" ? stored : "auto";
  }
  function resolveZhSimplified(zhScript, uiLang) {
    const v = normalizeZhScript(zhScript);
    if (v === "hans") return true;
    if (v === "hant") return false;
    return wantsSimplified(uiLang);
  }
  function createCharConverter(charMapData) {
    const map = /* @__PURE__ */ new Map();
    const cps = Array.from(charMapData && charMapData.pairs || "");
    for (let i = 0; i + 1 < cps.length; i += 2) map.set(cps[i], cps[i + 1]);
    return function convert(text) {
      if (!text || map.size === 0) return text;
      let out = "";
      for (const ch of text) out += map.get(ch) || ch;
      return out;
    };
  }
  var identity = (s) => s;
  function getZhRow(zhData, entryObj) {
    if (!zhData || !entryObj) return null;
    const id = Number(entryObj.id);
    if (!(id > 0)) return null;
    const row = zhData[id];
    if (!Array.isArray(row)) return null;
    const defs = entryObj.defs || [];
    if (row.length !== defs.length) return null;
    return row;
  }
  function localizeEntryDefs(entryObj, zhData, convert = identity) {
    const row = getZhRow(zhData, entryObj);
    const conv = typeof convert === "function" ? convert : identity;
    if (!row) return convertInlineZh(entryObj, conv);
    const defs = entryObj.defs.map((d, i) => {
      const cell = row[i];
      if (!Array.isArray(cell)) return d;
      const [zhDef, zhEgs] = cell;
      const next = { ...d };
      if (typeof zhDef === "string" && zhDef) {
        next.eng = conv(zhDef);
        next.zh = true;
      }
      const egs = Array.isArray(d.egs) ? d.egs : [];
      if (Array.isArray(zhEgs) && zhEgs.length === egs.length && egs.length > 0) {
        next.egs = egs.map((eg, j) => {
          const zhEg = zhEgs[j];
          if (typeof zhEg !== "string" || !zhEg || !eg) return eg;
          return { ...eg, eng: conv(zhEg), zh: true };
        });
      }
      return next;
    });
    return { ...entryObj, defs };
  }
  function convertInlineZh(entryObj, convert = identity) {
    const defs = entryObj && Array.isArray(entryObj.defs) ? entryObj.defs : null;
    if (!defs || convert === identity || !defs.some((d) => d && d.zh && d.eng)) return entryObj;
    return { ...entryObj, defs: defs.map((d) => d && d.zh && d.eng ? { ...d, eng: convert(d.eng) } : d) };
  }
  function buildLegacyLists(entryObj) {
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
  function localizeLegacyEntry(dictEntry, zhData, convert = identity) {
    if (!dictEntry || !zhData || !Array.isArray(dictEntry.entries) || dictEntry.entries.length === 0) return dictEntry;
    const first = dictEntry.entries[0];
    const localized = localizeEntryDefs(first, zhData, convert);
    if (localized === first) return dictEntry;
    const { english, examples } = buildLegacyLists(localized);
    const entries = dictEntry.entries.map((e, i) => i === 0 ? localized : localizeEntryDefs(e, zhData, convert));
    return { ...dictEntry, english, examples, entries };
  }
  function createZhTranslationLoader({ getUrl, fetchImpl } = {}) {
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
        dataPromise = fetchJson(ZH_DATA_FILE).then((json) => {
          data = json;
          return data;
        }).catch((err) => {
          dataPromise = null;
          throw err;
        });
      }
      return dataPromise;
    }
    function loadConverter() {
      if (!convertPromise) {
        convertPromise = fetchJson(ZH_CHARMAP_FILE).then((json) => {
          convertFn = createCharConverter(json);
          return convertFn;
        }).catch((err) => {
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
      getData() {
        return data;
      },
      getConverter(needSimplified = false) {
        return needSimplified ? convertFn || identity : identity;
      }
    };
  }
  return __toCommonJS(zh_translations_exports);
})();
