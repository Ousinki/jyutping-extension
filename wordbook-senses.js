var JyutWordbookSenses = (() => {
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

  // src/shared/wordbook-senses.js
  var wordbook_senses_exports = {};
  __export(wordbook_senses_exports, {
    CONCISE_MAX_EXAMPLES: () => CONCISE_MAX_EXAMPLES,
    CONCISE_MAX_SENSES: () => CONCISE_MAX_SENSES,
    MAX_SENSES: () => MAX_SENSES,
    buildDetailSenses: () => buildDetailSenses,
    countExamples: () => countExamples,
    sensesFromLegacy: () => sensesFromLegacy,
    shouldExpandExamplesByDefault: () => shouldExpandExamplesByDefault
  });

  // src/shared/dict-text.js
  var YUE_MARKER = "[粵]";
  function splitYueMarker(line) {
    const text = String(line == null ? "" : line);
    const trimmed = text.trimStart();
    return trimmed.startsWith(YUE_MARKER) ? { yue: true, text: trimmed.slice(YUE_MARKER.length).trim() } : { yue: false, text };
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

  // src/shared/wordbook-senses.js
  var MAX_SENSES = 10;
  var CONCISE_MAX_SENSES = 2;
  var CONCISE_MAX_EXAMPLES = 3;
  var YUE_PREFIX = "[粵]";
  function cleanExamples(egs) {
    return Array.isArray(egs) ? egs.filter((eg) => eg && typeof eg.yue === "string" && eg.yue) : [];
  }
  function str(v) {
    return typeof v === "string" ? v.trim() : "";
  }
  function sensesFromLegacy(english, examples) {
    const senses = [];
    const list = Array.isArray(english) ? english : [];
    const exs = Array.isArray(examples) ? examples : [];
    let open = null;
    list.forEach((raw, i) => {
      const line = str(raw);
      if (!line) return;
      if (line.startsWith(YUE_PREFIX)) {
        open = { yue: line.slice(YUE_PREFIX.length).trim(), eng: "", egs: cleanExamples(exs[i]) };
        senses.push(open);
        return;
      }
      if (open) {
        open.eng = line;
        if (open.egs.length === 0) open.egs = cleanExamples(exs[i]);
        open = null;
        return;
      }
      senses.push({ yue: "", eng: line, egs: cleanExamples(exs[i]) });
    });
    return senses;
  }
  function buildDetailSenses(entry, { limit = MAX_SENSES } = {}) {
    if (!entry) return [];
    const first = Array.isArray(entry.entries) ? entry.entries[0] : null;
    let senses;
    if (first && Array.isArray(first.defs) && first.defs.length > 0) {
      senses = first.defs.map((d) => normalizeDef(d)).map((d) => ({ yue: d.yue, eng: d.eng, ...d.zh ? { zh: true } : {}, egs: cleanExamples(d.egs) })).filter((s) => s.yue || s.eng);
    } else {
      senses = sensesFromLegacy(entry.english, entry.examples);
    }
    return senses.slice(0, Math.max(0, limit));
  }
  function countExamples(senses) {
    return (senses || []).reduce((n, s) => n + (s && Array.isArray(s.egs) ? s.egs.length : 0), 0);
  }
  function shouldExpandExamplesByDefault(senses) {
    const list = senses || [];
    const total = countExamples(list);
    if (total === 0) return false;
    return list.length <= CONCISE_MAX_SENSES && total <= CONCISE_MAX_EXAMPLES;
  }
  return __toCommonJS(wordbook_senses_exports);
})();
