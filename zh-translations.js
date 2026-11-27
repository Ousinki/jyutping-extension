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
    ZH_CHARMAP_FILE: () => ZH_CHARMAP_FILE,
    ZH_DATA_FILE: () => ZH_DATA_FILE,
    ZH_SCRIPT_VALUES: () => ZH_SCRIPT_VALUES,
    buildLegacyLists: () => buildLegacyLists,
    createCharConverter: () => createCharConverter,
    createZhTranslationLoader: () => createZhTranslationLoader,
    getZhRow: () => getZhRow,
    isChineseUiLang: () => isChineseUiLang,
    localizeEntryDefs: () => localizeEntryDefs,
    localizeLegacyEntry: () => localizeLegacyEntry,
    normalizeZhScript: () => normalizeZhScript,
    resolveDefTranslationLang: () => resolveDefTranslationLang,
    resolveZhSimplified: () => resolveZhSimplified,
    wantsSimplified: () => wantsSimplified
  });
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
    if (!row) return entryObj;
    const conv = typeof convert === "function" ? convert : identity;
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
