(() => {
  // src/shared/html-sanitizer.js
  var ALLOWED_TAGS = Object.freeze([
    "p",
    "br",
    "strong",
    "b",
    "em",
    "i",
    "del",
    "s",
    "code",
    "pre",
    "ul",
    "ol",
    "li",
    "blockquote",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "hr",
    "span",
    "a",
    "table",
    "thead",
    "tbody",
    "tr",
    "th",
    "td"
  ]);
  var DROPPED_TAGS = Object.freeze([
    "script",
    "style",
    "iframe",
    "frame",
    "frameset",
    "object",
    "embed",
    "applet",
    "template",
    "noscript",
    "noembed",
    "noframes",
    "xmp",
    "plaintext",
    "svg",
    "math",
    "link",
    "meta",
    "base",
    "title",
    "head",
    "form",
    "input",
    "button",
    "select",
    "option",
    "textarea",
    "audio",
    "video",
    "source",
    "track",
    "picture",
    "img",
    "canvas",
    "map",
    "area",
    "dialog",
    "slot",
    "portal"
  ]);
  var ALLOWED = new Set(ALLOWED_TAGS);
  var DROPPED = new Set(DROPPED_TAGS);
  function safeHttpsUrl(href) {
    if (typeof href !== "string") return null;
    const raw = href.trim();
    if (!/^https:\/\//i.test(raw)) return null;
    try {
      const url = new URL(raw);
      if (url.protocol !== "https:" || !url.hostname) return null;
      if (url.username || url.password) return null;
      return url.href;
    } catch {
      return null;
    }
  }

  // src/content/markdown.js
  function renderMarkdown(md) {
    if (!md) return "";
    let escaped = md.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    const lines = escaped.split(/\r?\n/);
    let htmlResult = "";
    const listStack = [];
    let inTable = false;
    let isTableHeader = false;
    function parseInlineMarkdown(text) {
      if (!text) return "";
      let html = text;
      html = html.replace(/(\*\*|__)(.*?)\1/g, "<strong>$2</strong>");
      html = html.replace(/(\*|_)(.*?)\1/g, "<em>$2</em>");
      html = html.replace(/`(.*?)`/g, '<code style="font-family: monospace; background: var(--popup-divider, rgba(0,0,0,0.06)); padding: 2px 4px; border-radius: 4px; font-size: 0.9em; word-break: break-all;">$1</code>');
      html = html.replace(/\[(.*?)\]\((.*?)\)/g, (match, label, target) => {
        const decoded = target.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
        const url = safeHttpsUrl(decoded);
        if (!url) return label;
        const href = url.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
        return `<a href="${href}" target="_blank" rel="noopener noreferrer nofollow" style="color: var(--popup-accent, var(--popup-text-label)); text-decoration: underline; cursor: pointer;">${label}</a>`;
      });
      return html;
    }
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();
      const isTableLine = trimmed.startsWith("|") && trimmed.endsWith("|") && trimmed.length > 1;
      if (!isTableLine && inTable) {
        inTable = false;
        htmlResult += "</tbody></table></div>";
      }
      if (isTableLine) {
        if (!inTable) {
          while (listStack.length > 0) {
            const top = listStack.pop();
            htmlResult += top.type === "ul" ? "</ul>" : "</ol>";
          }
          inTable = true;
          isTableHeader = true;
          htmlResult += '<div style="overflow-x: auto; margin: 8px 0;"><table style="width: 100%; border-collapse: collapse; font-size: 0.95em; color: var(--popup-text);"><tbody>';
        }
        if (trimmed.replace(/\|/g, "").replace(/-/g, "").replace(/:/g, "").trim() === "") {
          isTableHeader = false;
          continue;
        }
        const cells = trimmed.split("|").slice(1, -1).map((cell) => parseInlineMarkdown(cell.trim()));
        htmlResult += "<tr>";
        cells.forEach((cell) => {
          if (isTableHeader) {
            htmlResult += `<th style="border: 1px solid var(--popup-divider, rgba(0,0,0,0.15)); padding: 6px 10px; background: var(--popup-active-bg, rgba(0,0,0,0.03)); font-weight: bold; text-align: left; line-height: 1.4;">${cell}</th>`;
          } else {
            htmlResult += `<td style="border: 1px solid var(--popup-divider, rgba(0,0,0,0.15)); padding: 6px 10px; line-height: 1.4;">${cell}</td>`;
          }
        });
        htmlResult += "</tr>";
        isTableHeader = false;
        continue;
      }
      if (trimmed === "---" || trimmed === "***" || trimmed === "___") {
        while (listStack.length > 0) {
          const top = listStack.pop();
          htmlResult += top.type === "ul" ? "</ul>" : "</ol>";
        }
        htmlResult += '<hr style="border: none; border-top: 1px solid var(--popup-divider, rgba(0,0,0,0.1)); margin: 8px 0;" />';
        continue;
      }
      const headerMatch = line.match(/^(#{1,6})\s+(.*)$/);
      if (headerMatch) {
        while (listStack.length > 0) {
          const top = listStack.pop();
          htmlResult += top.type === "ul" ? "</ul>" : "</ol>";
        }
        const level = headerMatch[1].length;
        const content = parseInlineMarkdown(headerMatch[2]);
        const fontSize = 1.3 - (level - 1) * 0.08;
        htmlResult += `<h${level} style="margin: 8px 0 4px 0; font-weight: bold; color: var(--popup-text); line-height: 1.3; font-size: ${fontSize}em;">${content}</h${level}>`;
        continue;
      }
      const quoteMatch = line.match(/^>\s*(.*)$/);
      if (quoteMatch) {
        while (listStack.length > 0) {
          const top = listStack.pop();
          htmlResult += top.type === "ul" ? "</ul>" : "</ol>";
        }
        const content = parseInlineMarkdown(quoteMatch[1]);
        htmlResult += `<blockquote style="border-left: 3px solid var(--popup-divider, rgba(0,0,0,0.1)); padding-left: 8px; margin: 6px 0; color: var(--popup-text-muted, #666); font-style: italic;">${content}</blockquote>`;
        continue;
      }
      const ulMatch = line.match(/^(\s*)[-*+]\s+(.*)$/);
      const olMatch = line.match(/^(\s*)\d+\.\s+(.*)$/);
      if (ulMatch || olMatch) {
        const isUl = !!ulMatch;
        const match = isUl ? ulMatch : olMatch;
        const indent = match[1].length;
        const content = parseInlineMarkdown(match[2]);
        const listType = isUl ? "ul" : "ol";
        while (listStack.length > 0 && listStack[listStack.length - 1].indent > indent) {
          const top = listStack.pop();
          htmlResult += top.type === "ul" ? "</ul>" : "</ol>";
        }
        if (listStack.length === 0 || listStack[listStack.length - 1].indent < indent) {
          listStack.push({ type: listType, indent });
          const level = listStack.length;
          let listStyle = "";
          if (listType === "ul") {
            const bulletType = level === 1 ? "disc" : level === 2 ? "circle" : "square";
            listStyle = `list-style-type: ${bulletType};`;
          } else {
            const numType = level === 1 ? "decimal" : level === 2 ? "lower-alpha" : "lower-roman";
            listStyle = `list-style-type: ${numType};`;
          }
          htmlResult += `<${listType} style="margin: 4px 0; padding-left: 20px; ${listStyle}">`;
        } else if (listStack[listStack.length - 1].type !== listType) {
          const top = listStack.pop();
          htmlResult += top.type === "ul" ? "</ul>" : "</ol>";
          listStack.push({ type: listType, indent });
          const level = listStack.length;
          let listStyle = "";
          if (listType === "ul") {
            const bulletType = level === 1 ? "disc" : level === 2 ? "circle" : "square";
            listStyle = `list-style-type: ${bulletType};`;
          } else {
            const numType = level === 1 ? "decimal" : level === 2 ? "lower-alpha" : "lower-roman";
            listStyle = `list-style-type: ${numType};`;
          }
          htmlResult += `<${listType} style="margin: 4px 0; padding-left: 20px; ${listStyle}">`;
        }
        htmlResult += `<li style="margin-bottom: 3px; line-height: 1.5;">${content}</li>`;
        continue;
      }
      if (trimmed === "") {
        while (listStack.length > 0) {
          const top = listStack.pop();
          htmlResult += top.type === "ul" ? "</ul>" : "</ol>";
        }
        htmlResult += '<div style="height: 6px;"></div>';
        continue;
      }
      while (listStack.length > 0) {
        const top = listStack.pop();
        htmlResult += top.type === "ul" ? "</ul>" : "</ol>";
      }
      const parsedContent = parseInlineMarkdown(line);
      htmlResult += `<div style="margin-bottom: 4px; line-height: 1.5;">${parsedContent}</div>`;
    }
    while (listStack.length > 0) {
      const top = listStack.pop();
      htmlResult += top.type === "ul" ? "</ul>" : "</ol>";
    }
    if (inTable) {
      htmlResult += "</tbody></table></div>";
    }
    return htmlResult;
  }

  // src/content/colors.js
  function parseRgba(str2) {
    if (!str2) return null;
    const match = str2.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
    if (!match) return null;
    return {
      r: parseInt(match[1], 10),
      g: parseInt(match[2], 10),
      b: parseInt(match[3], 10),
      a: match[4] !== void 0 ? parseFloat(match[4]) : 1
    };
  }
  function calculateLuminance(r, g, b) {
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  }
  function isElementOnDarkBackground(element) {
    if (!element) return false;
    try {
      const style = window.getComputedStyle(element);
      const textColor = parseRgba(style.color);
      if (textColor && textColor.a > 0.3) {
        const textLum = calculateLuminance(textColor.r, textColor.g, textColor.b);
        if (textLum < 0.45) {
          return false;
        }
        if (textLum > 0.55) {
          return true;
        }
      }
    } catch (e) {
    }
    return checkIsDarkColor(getElementBackgroundColor(element));
  }
  function getElementBackgroundColor(element) {
    try {
      let el = element;
      const isDark = function() {
        try {
          const style = window.getComputedStyle(element);
          const textColor = parseRgba(style.color);
          if (textColor && textColor.a > 0.3) {
            return calculateLuminance(textColor.r, textColor.g, textColor.b) > 0.55;
          }
        } catch (e) {
        }
        return false;
      }();
      const baseRgb = isDark ? { r: 18, g: 18, b: 20 } : { r: 255, g: 255, b: 255 };
      while (el && el !== document.documentElement) {
        const style = window.getComputedStyle(el);
        const bg = parseRgba(style.backgroundColor);
        if (bg && bg.a > 0.05) {
          if (bg.a >= 0.85) {
            return `rgb(${bg.r}, ${bg.g}, ${bg.b})`;
          }
          const r = Math.round(bg.r * bg.a + baseRgb.r * (1 - bg.a));
          const g = Math.round(bg.g * bg.a + baseRgb.g * (1 - bg.a));
          const b = Math.round(bg.b * bg.a + baseRgb.b * (1 - bg.a));
          return `rgb(${r}, ${g}, ${b})`;
        }
        el = el.parentElement;
      }
      if (document.body) {
        const bodyBg = parseRgba(window.getComputedStyle(document.body).backgroundColor);
        if (bodyBg && bodyBg.a > 0.05) {
          if (bodyBg.a >= 0.85) {
            return `rgb(${bodyBg.r}, ${bodyBg.g}, ${bodyBg.b})`;
          }
          const r = Math.round(bodyBg.r * bodyBg.a + baseRgb.r * (1 - bodyBg.a));
          const g = Math.round(bodyBg.g * bodyBg.a + baseRgb.g * (1 - bodyBg.a));
          const b = Math.round(bodyBg.b * bodyBg.a + baseRgb.b * (1 - bodyBg.a));
          return `rgb(${r}, ${g}, ${b})`;
        }
      }
      if (document.documentElement) {
        const htmlBg = parseRgba(window.getComputedStyle(document.documentElement).backgroundColor);
        if (htmlBg && htmlBg.a > 0.05) {
          return `rgb(${htmlBg.r}, ${htmlBg.g}, ${htmlBg.b})`;
        }
      }
      return isDark ? "rgb(18, 18, 20)" : "rgb(255, 255, 255)";
    } catch (e) {
    }
    return "rgb(255, 255, 255)";
  }
  function checkIsDarkColor(bgColorStr) {
    if (!bgColorStr) return false;
    const parsed = parseRgba(bgColorStr);
    if (parsed) {
      const luminance = calculateLuminance(parsed.r, parsed.g, parsed.b);
      return luminance < 0.5;
    }
    return false;
  }

  // src/content/text-utils.js
  var SUPERSCRIPT_MAP = {
    "1": "¹",
    "2": "²",
    "3": "³",
    "4": "⁴",
    "5": "⁵",
    "6": "⁶",
    "7": "⁷",
    "8": "⁸",
    "9": "⁹"
  };
  function convertToSuperscriptTone(str2) {
    if (!str2) return str2;
    return str2.replace(/\d/g, (match) => SUPERSCRIPT_MAP[match] || match);
  }
  function jyutpingToYale(jp) {
    if (!jp || typeof jp !== "string") return "";
    const VOWEL_ACCENTS = {
      "a": { 1: "ā", 2: "á", 3: "a", 4: "à", 5: "á", 6: "a" },
      "e": { 1: "ē", 2: "é", 3: "e", 4: "è", 5: "é", 6: "e" },
      "i": { 1: "ī", 2: "í", 3: "i", 4: "ì", 5: "í", 6: "i" },
      "o": { 1: "ō", 2: "ó", 3: "o", 4: "ò", 5: "ó", 6: "o" },
      "u": { 1: "ū", 2: "ú", 3: "u", 4: "ù", 5: "ú", 6: "u" },
      "m": { 1: "m̄", 2: "ḿ", 3: "m", 4: "m̀", 5: "ḿ", 6: "m" },
      "n": { 1: "n̄", 2: "ń", 3: "n", 4: "ǹ", 5: "ń", 6: "n" }
    };
    const syllables = jp.trim().toLowerCase().split(/\s+/);
    const yaleSyllables = syllables.map((syl) => {
      const match = syl.match(/^([a-z]+)([1-6])?$/);
      if (!match) return syl;
      let letters = match[1];
      const tone2 = parseInt(match[2] || "3", 10);
      const isLowTone = tone2 === 4 || tone2 === 5 || tone2 === 6;
      if (letters === "m") {
        const v = VOWEL_ACCENTS["m"][tone2];
        return isLowTone ? v + "h" : v;
      }
      if (letters === "ng") {
        const v = VOWEL_ACCENTS["n"][tone2] + "g";
        return isLowTone ? v + "h" : v;
      }
      if (letters.startsWith("gw")) {
        letters = "gw" + letters.slice(2);
      } else if (letters.startsWith("kw")) {
        letters = "kw" + letters.slice(2);
      } else if (letters.startsWith("ng")) {
        letters = "ng" + letters.slice(2);
      } else if (letters.startsWith("c")) {
        letters = "ch" + letters.slice(1);
      } else if (letters.startsWith("z")) {
        letters = "j" + letters.slice(1);
      } else if (letters.startsWith("j")) {
        letters = "y" + letters.slice(1);
      }
      letters = letters.replace(/oe([ngk])/, "eu$1").replace(/oe$/, "eu").replace(/eoi/, "eui").replace(/eon/, "eun").replace(/eot/, "eut");
      letters = letters.replace(/aa$/, "a");
      let targetVowelIdx = -1;
      if (letters.includes("yu")) {
        targetVowelIdx = letters.indexOf("u");
      } else {
        targetVowelIdx = letters.search(/[aeiou]/);
      }
      if (targetVowelIdx === -1) {
        return isLowTone ? letters + "h" : letters;
      }
      const origVowel = letters[targetVowelIdx];
      const accentedVowel = VOWEL_ACCENTS[origVowel] ? VOWEL_ACCENTS[origVowel][tone2] : origVowel;
      letters = letters.slice(0, targetVowelIdx) + accentedVowel + letters.slice(targetVowelIdx + 1);
      if (isLowTone) {
        const vowelMatch = letters.match(/[aeiouāēīōūáéíóúàèìòù]+/);
        if (vowelMatch) {
          const insertPos = vowelMatch.index + vowelMatch[0].length;
          letters = letters.slice(0, insertPos) + "h" + letters.slice(insertPos);
        } else {
          letters += "h";
        }
      }
      return letters;
    });
    return yaleSyllables.join(" ");
  }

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
  function exportGloss(english) {
    return cleanGlossList(english).join("; ");
  }
  var NO_DEFINITION = {
    "zh-HK": "暫無釋義，可查讀音",
    "zh-TW": "暫無釋義，可查讀音",
    yue: "暫時未有解釋，可以查讀音",
    "zh-CN": "暂无释义，可查读音",
    en: "No definition yet. Pronunciation only.",
    ja: "語釈はまだありません。発音のみ。",
    ko: "아직 뜻풀이가 없습니다. 발음만 제공됩니다."
  };
  var MACHINE_TRANSLATE = {
    "zh-HK": { prompt: "詞典未收錄此詞。", action: "機器翻譯", busy: "翻譯中…", failed: "翻譯失敗，請再試" },
    "zh-TW": { prompt: "詞典未收錄此詞。", action: "機器翻譯", busy: "翻譯中…", failed: "翻譯失敗，請再試" },
    yue: { prompt: "詞典未收呢個詞。", action: "機器翻譯", busy: "翻譯緊…", failed: "翻譯唔到，再試下" },
    "zh-CN": { prompt: "词典未收录此词。", action: "机器翻译", busy: "翻译中…", failed: "翻译失败，请再试" },
    en: { prompt: "Not in the dictionary.", action: "Translate", busy: "Translating…", failed: "Translation failed. Try again." },
    ja: { prompt: "辞書に未収録の語です。", action: "機械翻訳", busy: "翻訳中…", failed: "翻訳に失敗しました。もう一度お試しください" },
    ko: { prompt: "사전에 없는 단어입니다.", action: "기계 번역", busy: "번역 중…", failed: "번역에 실패했습니다. 다시 시도하세요" }
  };
  function machineTranslateText(uiLang) {
    return MACHINE_TRANSLATE[uiLang] || MACHINE_TRANSLATE["zh-HK"];
  }
  function noDefinitionText(uiLang) {
    return NO_DEFINITION[uiLang] || NO_DEFINITION["zh-HK"];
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

  // src/content/analytics-client.js
  function trackContentEvent(name, params = {}) {
    try {
      if (typeof chrome !== "undefined" && chrome.runtime && typeof chrome.runtime.sendMessage === "function") {
        const res = chrome.runtime.sendMessage({ action: "trackEvent", name, params });
        if (res && typeof res.catch === "function") {
          res.catch(() => {
          });
        }
      }
    } catch (e) {
    }
  }

  // src/content/feitsui-enhancer.js
  var PREFS_KEY = "jhk_feitsui_prefs_v1";
  var STYLE_ID = "jhk-feitsui-enhancer-style";
  var SWITCHING_STYLE_ID = "jhk-feitsui-theme-switching";
  var TOOLBAR_CLASS = "jhk-feitsui-toolbar";
  var SIDE_DICT_ID = "jhk-feitsui-side-dict";
  var ENHANCED_ATTR = "data-jhk-feitsui-enhanced";
  var CJK_CHAR_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u{20000}-\u{2FA1F}]/u;
  var YUE_COLLOQUIAL_MARKERS_RE = /[唔冇嘅咗喺佢啲嘢畀俾嚟噉咁吖㗎喇喎咩邊度點解]/u;
  var SWC_MARKERS_RE = /[的了在他她們它您別把被沒這那很說吧嗎勿於與並須]/u;
  var ICU_UNRECORDED_GRAMMAR_CHAR_RE = /[的了得着著過是也在有都就又還更很太最不沒別把被給向從對跟和與或我你他她它咱誰能會可要敢肯想願應該]/u;
  function isWrittenChineseContext(text) {
    if (!text) return false;
    return !YUE_COLLOQUIAL_MARKERS_RE.test(text) && SWC_MARKERS_RE.test(text);
  }
  function resolvePositionalCharReading(ch, cps, pos, isSwc, candidates = null) {
    if (isSwc && (ch === "請" || ch === "请")) {
      if (!Array.isArray(candidates) || candidates.length === 0 || candidates.includes("cing2")) {
        return "cing2";
      }
    }
    if (pos <= 0 || !CJK_CHAR_RE.test(cps[pos - 1])) return "";
    const nextCh = cps[pos + 1] || "";
    const isClauseEnd = !nextCh || !CJK_CHAR_RE.test(nextCh);
    let target = "";
    if (isClauseEnd && ch === "吧") target = "baa6";
    else if (isClauseEnd && ch === "呢") target = "ne1";
    else if (isClauseEnd && isSwc && ch === "嗎") target = "maa1";
    else if (isSwc && (ch === "着" || ch === "著")) target = "zoek6";
    if (!target) return "";
    if (Array.isArray(candidates) && candidates.length > 0 && !candidates.includes(target)) {
      return "";
    }
    return target;
  }
  var METROPOLIS_PREFIX_RE = /^[大新際际]$/u;
  var METROPOLIS_SUFFIX_RE = /^[區区]$/u;
  function isExcludedSentenceCompound(word, run, k) {
    if (word === "嘅嘢") return true;
    if (word === "都會" || word === "都会") {
      const prev = k > 0 ? run[k - 1] : "";
      const next = k + 2 < run.length ? run[k + 2] : "";
      if (METROPOLIS_PREFIX_RE.test(prev) || METROPOLIS_SUFFIX_RE.test(next)) {
        return false;
      }
      return true;
    }
    return false;
  }
  var WATERMARK_RE = /(?:翡翠[粵粤][語语]歌[詞词]|https?:\/\/(?:www\.)?feitsui\.com\/)/i;
  var MANDARIN_BRIDGE_RE = /普通[話话][詞词][彙汇]，[對对][應应]地道[粵粤][語语][說说]法/;
  function isMandarinBridgeEntry(entry) {
    if (!entry || typeof entry !== "object") return false;
    if (Array.isArray(entry.english) && entry.english.some((s) => typeof s === "string" && MANDARIN_BRIDGE_RE.test(s))) {
      return true;
    }
    if (Array.isArray(entry.entries)) {
      for (const sub of entry.entries) {
        if (sub && Array.isArray(sub.defs)) {
          for (const d of sub.defs) {
            if (d && typeof d.eng === "string" && MANDARIN_BRIDGE_RE.test(d.eng)) {
              return true;
            }
          }
        }
      }
    }
    return false;
  }
  function isFeitsuiHost(hostname) {
    if (!hostname || typeof hostname !== "string") return false;
    const h = hostname.toLowerCase();
    return h === "feitsui.com" || h.endsWith(".feitsui.com");
  }
  function isWatermarkLine(lineText) {
    if (!lineText || typeof lineText !== "string") return false;
    const trimmed = lineText.trim();
    if (!trimmed) return false;
    return WATERMARK_RE.test(trimmed);
  }
  function isRomanizationLine(lineText) {
    if (!lineText || typeof lineText !== "string") return false;
    const trimmed = lineText.trim();
    if (!trimmed) return false;
    if (CJK_CHAR_RE.test(trimmed)) return false;
    if (isWatermarkLine(trimmed)) return false;
    const cleaned = trimmed.replace(/[A-Za-zÀ-ÖØ-öø-ÿāáǎàēéěèīíǐìōóǒòūúǔù0-9/\-\s.,!?'"()（）:：;；~…—–·]+/g, "");
    if (cleaned.length > 0) return false;
    return tokenizeRomanization(trimmed).length > 0;
  }
  function tokenizeRomanization(lineText) {
    if (!lineText || typeof lineText !== "string") return [];
    return lineText.trim().split(/\s+/).map((tok) => tok.replace(/^\/+|\/+$/g, "")).filter(Boolean);
  }
  function parseSyllableToken(token) {
    const cleaned = String(token || "").trim().replace(/^\/+|\/+$/g, "");
    if (!cleaned) return { primary: "", variants: [], raw: "" };
    const parts = cleaned.split("/").map((p) => p.trim()).filter(Boolean);
    const unique = [];
    for (const p of parts) {
      if (!unique.includes(p)) unique.push(p);
    }
    return {
      primary: unique[0] || cleaned,
      variants: unique,
      raw: unique.join("/")
    };
  }
  function alignLyricWithRomanization(lyricLine, romanLine) {
    const chars = Array.from(String(lyricLine || ""));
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
          type: "ruby",
          char: ch,
          primary: parsed.primary,
          variants: parsed.variants,
          raw: parsed.raw
        });
      } else {
        const prev = segments[segments.length - 1];
        if (prev && prev.type === "text") {
          prev.text += ch;
        } else {
          segments.push({ type: "text", text: ch });
        }
      }
    }
    return segments;
  }
  var WORDSHK_MAX_ID = 2e5;
  var MAX_WORD_LEN = 8;
  var syllableBase = (syl) => String(syl || "").replace(/\d+$/, "");
  function expandReadingVariants(variants) {
    const out = [];
    for (const v of variants || []) {
      const m = String(v || "").toLowerCase().match(/^([a-z]+)(\d*)$/);
      if (!m) continue;
      const [, base, tones] = m;
      const list = tones.length > 1 ? Array.from(tones).map((t) => base + t) : [base + tones];
      for (const r of list) if (!out.includes(r)) out.push(r);
    }
    return out;
  }
  var hasWordshkEntry = (entry) => !!entry && Array.isArray(entry.entries) && entry.entries.some((e) => Number(e && e.id) > 0 && Number(e.id) < WORDSHK_MAX_ID);
  var hasCuratedDictEntry = (entry) => !!entry && Array.isArray(entry.entries) && entry.entries.some((e) => Number(e && e.id) > 0);
  function calibrateSupplementSyllables(wordChars, baseSyls, { getCharReadingCounts = null, contextDetails = null, feitsuiVariants = null } = {}) {
    return wordChars.map((ch, idx) => {
      const curSyl = baseSyls[idx] || "";
      if (feitsuiVariants && feitsuiVariants[idx] && feitsuiVariants[idx].length > 0) {
        const fv = expandReadingVariants(feitsuiVariants[idx]);
        if (fv.includes(curSyl)) return curSyl;
      }
      const tj = contextDetails && contextDetails[idx];
      if (tj && tj.isPhrase && tj.reading) {
        return tj.reading;
      }
      const freqRaw = typeof getCharReadingCounts === "function" ? getCharReadingCounts(ch) : null;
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
  function readingsOfEntry(entry, syllableCount) {
    if (!entry) return [];
    const raw = [];
    for (const sub of Array.isArray(entry.entries) ? entry.entries : []) {
      for (const pr of sub && sub.pronunciations || []) {
        if (pr && typeof pr.jyutping === "string") raw.push(pr.jyutping);
      }
    }
    const top = Array.isArray(entry.jyutping) ? entry.jyutping : [entry.jyutping];
    for (const t of top) if (typeof t === "string") raw.push(t);
    const out = [];
    const seen2 = /* @__PURE__ */ new Set();
    for (const r of raw) {
      const syls = r.trim().toLowerCase().split(/[\s\u200A]+/).filter(Boolean);
      if (syls.length === 0 || syllableCount && syls.length !== syllableCount) continue;
      if (!syls.every((s) => /^[a-z]+[1-6]$/.test(s))) continue;
      const key = syls.join(" ");
      if (seen2.has(key)) continue;
      seen2.add(key);
      out.push(syls);
    }
    return out;
  }
  function buildCharReadingCounts(dictionary) {
    const counts = /* @__PURE__ */ new Map();
    if (!dictionary) return counts;
    for (const [key, rec] of Object.entries(dictionary)) {
      if (!rec || rec.traditional !== key || !Array.isArray(rec.entries)) continue;
      const chars = Array.from(key);
      if (chars.length < 2 || !chars.every((c) => CJK_CHAR_RE.test(c))) continue;
      for (const sub of rec.entries) {
        const id = Number(sub && sub.id);
        if (!(id > 0 && id < WORDSHK_MAX_ID)) continue;
        for (const pr of sub.pronunciations || []) {
          const syls = String(pr && pr.jyutping || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
          if (syls.length !== chars.length || !syls.every((s) => /^[a-z]+[1-6]$/.test(s))) continue;
          chars.forEach((c, i) => {
            let m = counts.get(c);
            if (!m) counts.set(c, m = /* @__PURE__ */ new Map());
            m.set(syls[i], (m.get(syls[i]) || 0) + 1);
          });
        }
      }
    }
    return counts;
  }
  function chooseCharReading(_char, feitsuiVariants, { entry = null, counts = null, contextReading = "", contextIsPhrase = void 0, positionalReading = "" } = {}) {
    const fv = expandReadingVariants(feitsuiVariants);
    const freq = counts instanceof Map ? counts : new Map(Object.entries(counts || {}));
    const candidates = [];
    for (const [syl] of readingsOfEntry(entry, 1)) if (!candidates.includes(syl)) candidates.push(syl);
    for (const syl of freq.keys()) if (!candidates.includes(syl)) candidates.push(syl);
    const count = (r) => freq.get(r) || 0;
    if (candidates.length === 0) {
      const first = fv[0] || feitsuiVariants && feitsuiVariants[0] || contextReading || "";
      return { reading: first, source: first ? "feitsui" : "none" };
    }
    const pickByCount = (list) => list.reduce((best, r) => count(r) > count(best) ? r : best, list[0]);
    const ctx = contextReading && candidates.includes(contextReading) ? contextReading : "";
    const pick = (list) => ctx && list.includes(ctx) ? ctx : null;
    const agreed = fv.filter((r) => candidates.includes(r));
    if (agreed.length > 0) return { reading: pick(agreed) || agreed[0], source: "dict" };
    const bases = new Set(fv.map(syllableBase));
    const sameBase = candidates.filter((r) => bases.has(syllableBase(r)));
    if (sameBase.length > 0) return { reading: pick(sameBase) || pickByCount(sameBase), source: "dict" };
    if (positionalReading && candidates.includes(positionalReading)) {
      return { reading: positionalReading, source: "dict" };
    }
    if (ctx && contextIsPhrase !== false) {
      return { reading: ctx, source: "dict" };
    }
    if (freq.size > 0) {
      return { reading: pickByCount(candidates), source: "dict" };
    }
    return { reading: ctx || candidates[0], source: "dict" };
  }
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
  var cachedIcuSegmenter = null;
  function getIcuSegmenter() {
    if (cachedIcuSegmenter !== null) return cachedIcuSegmenter;
    if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
      try {
        cachedIcuSegmenter = new Intl.Segmenter("zh", { granularity: "word" });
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
    const boundaries = /* @__PURE__ */ new Set();
    const spans = /* @__PURE__ */ new Set();
    let pos = 0;
    for (const part of segmenter.segment(text)) {
      const len = Array.from(part.segment).length;
      if (pos > 0) boundaries.add(pos);
      if (len >= 2) spans.add(`${pos}:${pos + len}`);
      pos += len;
    }
    return { boundaries, spans };
  }
  function getAgreedIcuSegmentation(runText, toSimplified = null) {
    if (typeof toSimplified !== "function" || !runText) {
      return { boundaries: /* @__PURE__ */ new Set(), spans: /* @__PURE__ */ new Set() };
    }
    const segmenter = getIcuSegmenter();
    if (!segmenter) return { boundaries: /* @__PURE__ */ new Set(), spans: /* @__PURE__ */ new Set() };
    const trad = icuWordData(runText, segmenter);
    const simpText = toSimplified(runText);
    if (!simpText || simpText === runText) return trad;
    if (Array.from(simpText).length !== Array.from(runText).length) {
      return { boundaries: /* @__PURE__ */ new Set(), spans: /* @__PURE__ */ new Set() };
    }
    const simp = icuWordData(simpText, segmenter);
    const boundaries = /* @__PURE__ */ new Set();
    for (const pos of trad.boundaries) {
      if (simp.boundaries.has(pos)) boundaries.add(pos);
    }
    const spans = /* @__PURE__ */ new Set();
    for (const sp of trad.spans) {
      if (simp.spans.has(sp)) spans.add(sp);
    }
    return { boundaries, spans };
  }
  function segmentLyricLineWithDictionary(lyricLine, romanLine, options = {}) {
    const {
      lookupWord = null,
      getEntry = null,
      getWordCost = null,
      getCharReadingCounts = null,
      getContextReadings = null,
      getContextDetails = null,
      toSimplified = null,
      preferDictJyutping = true
    } = options;
    const entryOf = (w) => {
      try {
        if (typeof getEntry === "function") return getEntry(w) || null;
        if (typeof lookupWord === "function") {
          const m = lookupWord(w);
          return m && m.word === w ? m.entry || null : null;
        }
      } catch (_) {
      }
      return null;
    };
    const countsOf = (ch) => {
      try {
        return typeof getCharReadingCounts === "function" ? getCharReadingCounts(ch) : null;
      } catch (_) {
        return null;
      }
    };
    const chars = Array.from(String(lyricLine || ""));
    const romanTokens = romanLine ? tokenizeRomanization(romanLine) : [];
    const cjkCount = chars.filter((ch) => CJK_CHAR_RE.test(ch)).length;
    const canUseRomanFallback = cjkCount > 0 && romanTokens.length > 0 && Math.abs(cjkCount - romanTokens.length) <= Math.max(2, Math.floor(cjkCount * 0.25));
    const dictEnabled = typeof getEntry === "function" || typeof lookupWord === "function";
    const fullLineStr = chars.join("");
    const isSwcLine = isWrittenChineseContext(fullLineStr);
    let contextReadings = [];
    let contextPhraseFlags = [];
    if (preferDictJyutping && typeof getContextDetails === "function") {
      try {
        const details = getContextDetails(fullLineStr);
        if (Array.isArray(details) && details.length === chars.length) {
          contextReadings = details.map((x) => x && x.reading || "");
          contextPhraseFlags = details.map((x) => !!(x && x.isPhrase));
        }
      } catch (_) {
        contextReadings = [];
        contextPhraseFlags = [];
      }
    } else if (preferDictJyutping && typeof getContextReadings === "function") {
      try {
        const list = getContextReadings(fullLineStr);
        if (Array.isArray(list) && list.length === chars.length) contextReadings = list.map((x) => x && x[1] || "");
      } catch (_) {
        contextReadings = [];
      }
    }
    const segments = [];
    let cjkCursor = 0;
    let i = 0;
    const pushText = (text) => {
      const prev = segments[segments.length - 1];
      if (prev && prev.type === "text") prev.text += text;
      else segments.push({ type: "text", text });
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
      const { boundaries: agreedBoundaries, spans: agreedSpans } = dictEnabled ? getAgreedIcuSegmentation(run.join(""), toSimplified) : { boundaries: /* @__PURE__ */ new Set(), spans: /* @__PURE__ */ new Set() };
      const probeCost = typeof getWordCost === "function" ? getWordCost("係", null) : null;
      const useCorpusViterbi = typeof probeCost === "number" && probeCost > 0;
      const cost = new Array(n + 1).fill(Infinity);
      const next = new Array(n + 1).fill(n);
      const entryAt = new Array(n + 1);
      cost[n] = 0;
      for (let k = n - 1; k >= 0; k--) {
        for (let len = Math.min(MAX_WORD_LEN, n - k); len >= 1; len--) {
          const w = run.slice(k, k + len).join("");
          const rawEntry = dictEnabled ? entryOf(w) : null;
          const entry = len > 1 && rawEntry && isExcludedSentenceCompound(w, run, k) ? null : rawEntry;
          const isAgreedIcuWord = len >= 2 && agreedSpans.has(`${k}:${k + len}`) && !ICU_UNRECORDED_GRAMMAR_CHAR_RE.test(w);
          if (len > 1 && !entry && !isAgreedIcuWord) continue;
          let wordCost;
          if (useCorpusViterbi) {
            if (entry || len === 1) {
              wordCost = getWordCost(w, entry);
            } else {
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
        const contextPerChar = wordChars.map((_, idx) => contextReadings[i + k + idx] || "");
        const word = wordChars.join("");
        const entry = entryAt[k] || null;
        const feitsuiTokens = wordChars.map(() => {
          const tok = canUseRomanFallback && cjkCursor < romanTokens.length ? parseSyllableToken(romanTokens[cjkCursor]) : null;
          cjkCursor += 1;
          return tok;
        });
        const feitsuiVariants = feitsuiTokens.map((t) => t && t.variants.length > 0 ? t.variants : []);
        let rubyChars;
        if (!preferDictJyutping) {
          rubyChars = wordChars.map((ch, idx) => {
            const t = feitsuiTokens[idx];
            return t && t.primary ? { char: ch, primary: t.primary, variants: [t.primary], source: "feitsui" } : { char: ch, primary: "", variants: [], source: "none" };
          });
        } else {
          const wordReadings = wordChars.length > 1 ? readingsOfEntry(entry, wordChars.length) : [];
          if (wordReadings.length > 0) {
            let syls = chooseWordReading(wordReadings, feitsuiVariants, contextPerChar);
            if (!hasCuratedDictEntry(entry)) {
              const wordCtxDetails = wordChars.map((_, idx) => ({
                reading: contextPerChar[idx],
                isPhrase: contextPhraseFlags.length === chars.length ? contextPhraseFlags[i + k + idx] : false
              }));
              syls = calibrateSupplementSyllables(wordChars, syls, {
                getCharReadingCounts: dictEnabled ? countsOf : null,
                contextDetails: wordCtxDetails,
                feitsuiVariants
              });
            }
            rubyChars = wordChars.map((ch, idx) => ({ char: ch, primary: syls[idx], variants: [syls[idx]], source: "dict" }));
          } else {
            rubyChars = wordChars.map((ch, idx) => {
              const charEntry = wordChars.length === 1 ? entry : entryOf(ch);
              const absIdx = i + k + idx;
              const posReading = wordChars.length === 1 ? resolvePositionalCharReading(ch, chars, absIdx, isSwcLine) : "";
              const { reading, source } = chooseCharReading(ch, feitsuiVariants[idx], {
                entry: charEntry,
                counts: dictEnabled ? countsOf(ch) : null,
                contextReading: contextPerChar[idx],
                contextIsPhrase: contextPhraseFlags.length === chars.length ? contextPhraseFlags[absIdx] : void 0,
                positionalReading: posReading
              });
              return { char: ch, primary: reading, variants: reading ? [reading] : [], source };
            });
          }
        }
        segments.push({ type: "word", word, hasEntry: !!entry, chars: rubyChars });
      }
      i = end;
    }
    return segments;
  }
  function parseParagraphLines(rawLines, options = {}) {
    const cleaned = rawLines.map((line) => String(line || "").replace(/\u00A0/g, " ").trim()).filter((line) => line.length > 0 && !isWatermarkLine(line));
    const pairs = [];
    for (let i = 0; i < cleaned.length; i++) {
      const cur = cleaned[i];
      const next = cleaned[i + 1];
      if (CJK_CHAR_RE.test(cur) && next && isRomanizationLine(next)) {
        pairs.push({
          lyric: cur,
          roman: next,
          segments: alignLyricWithRomanization(cur, next),
          wordSegments: segmentLyricLineWithDictionary(cur, next, options)
        });
        i += 1;
      } else if (CJK_CHAR_RE.test(cur)) {
        pairs.push({
          lyric: cur,
          roman: null,
          segments: null,
          wordSegments: segmentLyricLineWithDictionary(cur, null, options)
        });
      } else {
        pairs.push({
          lyric: cur,
          roman: null,
          segments: null,
          wordSegments: null
        });
      }
    }
    return pairs;
  }
  function detectActiveFeitsuiScheme() {
    const activeBtn = document.querySelector(".romanization-schemes .btn-success[data-scheme]");
    return activeBtn ? activeBtn.getAttribute("data-scheme") : "jyutping";
  }
  function extractLinesFromParagraph(pEl) {
    const lines = [];
    let buf = "";
    for (const node of Array.from(pEl.childNodes)) {
      if (node.nodeType === Node.ELEMENT_NODE && node.tagName === "BR") {
        lines.push(buf);
        buf = "";
      } else {
        buf += node.textContent || "";
      }
    }
    if (buf) lines.push(buf);
    return lines;
  }
  function loadPrefs() {
    const defaults = {
      rubyMode: "always",
      // 'always' | 'hover' | 'original'
      hoverPopup: true,
      // true = 懸停顯示懸浮窗；false = 純點讀模式
      sideDict: false,
      // true = 左歌詞 + 右詞典欄（與 focusMode 互斥）
      focusMode: false,
      darkMode: false
    };
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw);
      const sideDict = !!parsed.sideDict;
      return {
        rubyMode: ["always", "hover", "original"].includes(parsed.rubyMode) ? parsed.rubyMode : "always",
        hoverPopup: parsed.hoverPopup !== false,
        sideDict,
        focusMode: sideDict ? false : !!parsed.focusMode,
        darkMode: !!parsed.darkMode
      };
    } catch (_) {
      return defaults;
    }
  }
  function savePrefs(prefs) {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch (_) {
    }
  }
  function injectStyles() {
    let style = document.getElementById(STYLE_ID);
    if (!style) {
      style = document.createElement("style");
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
  function createSpeakerSvg() {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("width", "14");
    svg.setAttribute("height", "14");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.innerHTML = '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path class="tts-wave tts-wave-1" d="M15.54 8.46a5 5 0 0 1 0 7.07"></path><path class="tts-wave tts-wave-2" d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>';
    return svg;
  }
  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        return ok;
      } catch (__) {
        return false;
      }
    }
  }
  function initFeitsuiEnhancer({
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
    ensureDictionaryReady
  }) {
    if (!isFeitsuiHost(window.location.hostname)) return null;
    let prefs = loadPrefs();
    let observer2 = null;
    let hasTrackedActivate = false;
    let isApplying = false;
    let enabled = false;
    let dictReady = typeof isDictionaryReady === "function" ? !!isDictionaryReady() : false;
    let sideDictHistory = [];
    let currentSideWord = null;
    let currentSideContext = "";
    let selectedRubyEl = null;
    function ensureSideDictPanel() {
      let panel = document.getElementById(SIDE_DICT_ID);
      const mainEl = document.querySelector("main.col-md-8") || document.querySelector("main");
      if (!panel && mainEl && mainEl.parentElement) {
        panel = document.createElement("div");
        panel.id = SIDE_DICT_ID;
        panel.className = "col-md-4 col-sm-12 mb-3";
        mainEl.parentElement.appendChild(panel);
      }
      return panel;
    }
    function renderSideDictEmpty() {
      const panel = ensureSideDictPanel();
      if (!panel) return;
      const logoUrl = typeof chrome !== "undefined" && chrome.runtime && typeof chrome.runtime.getURL === "function" ? chrome.runtime.getURL("icon_favicon.svg") : "";
      panel.innerHTML = `
      <div class="jhk-sd-card">
        <div class="jhk-sd-empty">
          ${logoUrl ? `<img class="jhk-sd-empty-logo" src="${logoUrl}" alt="" aria-hidden="true">` : ""}
          <div class="jhk-sd-empty-title">歌詞詞典側欄</div>
          <div class="jhk-sd-empty-sub">點擊左側歌詞中的任意詞組，即可在此查看完整粵語釋義、例句與收藏，不遮擋歌詞。</div>
        </div>
      </div>
    `;
    }
    function openWordInSideDict(word, { contextLine = "", jyutping = "", pushHistory = false, speak = false } = {}) {
      if (!word || typeof getWordEntry !== "function") return;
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
      const lang = typeof getCurrentLang === "function" ? getCurrentLang() : "zh-HK";
      const rawPosEntries = Array.isArray(rawEntry.entries) && rawEntry.entries.length > 0 ? rawEntry.entries : [
        {
          id: 0,
          pos: "",
          pronunciations: [{ jyutping: rawEntry.jyutping || "", yale: rawEntry.yale || "" }],
          defs: (rawEntry.english || []).map((e, idx) => ({
            yue: "",
            eng: e,
            egs: rawEntry.examples?.[idx] || []
          }))
        }
      ];
      const posEntries = rawPosEntries.map(
        (pe) => typeof localizeEntry === "function" ? localizeEntry(pe) : pe
      );
      const isBridge = isMandarinBridgeEntry(rawEntry);
      let activePosIdx = 0;
      function renderCard() {
        const curPos = posEntries[activePosIdx] || posEntries[0];
        const prs = isBridge ? [] : curPos.pronunciations && curPos.pronunciations.length > 0 ? curPos.pronunciations : rawEntry.jyutping ? [{ jyutping: rawEntry.jyutping, yale: rawEntry.yale || "" }] : [];
        const prHtml = prs.length > 0 ? `<div class="jhk-sd-pr-row">
              <span class="jhk-sd-pr-label">粵拼</span>
              ${prs.map((pr) => {
          const sup = convertToSuperscriptTone(pr.jyutping || "");
          return `<button type="button" class="jhk-sd-pr-btn" data-jp="${escapeHtml(pr.jyutping || "")}" title="點擊朗讀">
                    <span>${escapeHtml(sup)}</span>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path class="tts-wave tts-wave-1" d="M15.54 8.46a5 5 0 0 1 0 7.07"></path><path class="tts-wave tts-wave-2" d="M19.07 4.93a10 10 0 0 1 0 14.14"></path></svg>
                  </button>`;
        }).join("")}
            </div>` : "";
        const posTabsHtml = posEntries.length > 1 ? `<div class="jhk-sd-pos-tabs">
              ${posEntries.map(
          (pe, i) => `<button type="button" class="jhk-sd-pos-tab ${i === activePosIdx ? "is-active" : ""}" data-pos-idx="${i}">${escapeHtml(pe.pos || `義項 ${i + 1}`)}</button>`
        ).join("")}
            </div>` : "";
        const pseudoEntry = { entries: [curPos], english: rawEntry.english, examples: rawEntry.examples };
        const senses = buildDetailSenses(pseudoEntry, { limit: 10 });
        const autoExpand = shouldExpandExamplesByDefault(senses);
        let sensesHtml = "";
        if (isDefinitionless(curPos) && senses.length === 0) {
          sensesHtml = `<div class="jhk-sd-senses"><div class="jhk-sd-eng">${escapeHtml(noDefinitionText(lang))}</div></div>`;
        } else {
          sensesHtml = `<div class="jhk-sd-senses">${senses.map((rawSense, idx) => {
            const s = normalizeDef(rawSense);
            const egs = Array.isArray(rawSense.egs) ? rawSense.egs : [];
            const egsHtml = egs.length > 0 ? `<div class="jhk-sd-egs" style="${autoExpand ? "" : "display:none"}">
                    ${egs.slice(0, 4).map(
              (eg) => `<div class="jhk-sd-eg">
                          <div class="jhk-sd-eg-yue" data-speak="${escapeHtml(eg.yue || "")}" title="點擊朗讀例句">${escapeHtml(eg.yue || "")}</div>
                          ${eg.eng ? `<div class="jhk-sd-eg-eng">${escapeHtml(eg.eng)}</div>` : ""}
                        </div>`
            ).join("")}
                  </div>` : "";
            const toggleHtml = egs.length > 0 && !autoExpand ? `<button type="button" class="jhk-sd-egs-toggle">展開 ${egs.length} 條例句 ▾</button>` : "";
            return `<div class="jhk-sd-sense">
              <span class="jhk-sd-sense-idx">${idx + 1}</span>
              <div class="jhk-sd-sense-body">
                ${s.yue ? `<div class="jhk-sd-yue">${dictHtml(s.yue)}</div>` : ""}
                ${s.eng ? `<div class="jhk-sd-eng">${dictHtml(s.eng)}</div>` : ""}
                ${toggleHtml}
                ${egsHtml}
              </div>
            </div>`;
          }).join("")}</div>`;
        }
        const refRows = [];
        const addRef = (label, list) => {
          if (!Array.isArray(list) || list.length === 0) return;
          const links = list.slice(0, 8).map((w) => `<span class="jhk-sd-ref-link" data-word="${escapeHtml(w)}">${escapeHtml(w)}</span>`).join("、");
          refRows.push(`<div><span class="jhk-sd-ref-label">${label}：</span>${links}</div>`);
        };
        addRef("粵語說法", rawEntry.cantonese);
        addRef("近義", rawEntry.synonyms);
        addRef("反義", rawEntry.antonyms);
        addRef("異體", rawEntry.see_also);
        const refsHtml = refRows.length > 0 ? `<div class="jhk-sd-refs">${refRows.join("")}</div>` : "";
        const simpHtml = rawEntry.simplified && rawEntry.simplified !== word ? `<span class="jhk-sd-simp">${escapeHtml(rawEntry.simplified)}</span>` : "";
        const backHtml = sideDictHistory.length > 0 ? `<button type="button" class="jhk-sd-back" title="返回上一個詞" aria-label="返回">←</button>` : "";
        const contextHtml = currentSideContext ? `<div class="jhk-sd-context">歌詞出處：${escapeHtml(currentSideContext)}</div>` : "";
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
        const saveBtn = panel.querySelector(".jhk-sd-save-btn");
        if (saveBtn && typeof isWordSavedFn === "function") {
          Promise.resolve(isWordSavedFn(word)).then((saved) => {
            saveBtn.classList.toggle("is-saved", !!saved);
            saveBtn.title = saved ? "已收藏（點擊移除）" : "收藏至生詞本";
            const svg = saveBtn.querySelector("svg");
            if (svg) svg.setAttribute("fill", saved ? "currentColor" : "none");
          }).catch(() => {
          });
        }
        const mtHost = rawEntry._feitsuiNeedsTranslation ? panel.querySelector(".jhk-sd-eng") : null;
        if (mtHost && typeof translateWord === "function") {
          const mtText = typeof getMachineTranslateText === "function" && getMachineTranslateText() || { action: "機器翻譯", busy: "翻譯中…", failed: "翻譯失敗，請再試" };
          const mtBtn = document.createElement("button");
          mtBtn.type = "button";
          mtBtn.className = "jhk-sd-ref-link jhk-sd-mt-btn";
          mtBtn.textContent = mtText.action;
          mtBtn.addEventListener("click", () => {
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
              const history = sideDictHistory;
              openWordInSideDict(word, { contextLine: currentSideContext, jyutping, pushHistory: false, speak: false });
              sideDictHistory = history;
            });
          });
          mtHost.appendChild(document.createTextNode(" "));
          mtHost.appendChild(mtBtn);
        }
        const backBtn = panel.querySelector(".jhk-sd-back");
        if (backBtn) {
          backBtn.addEventListener("click", () => {
            const prev = sideDictHistory.pop();
            if (prev) openWordInSideDict(prev.word, { contextLine: prev.contextLine, pushHistory: false, speak: false });
          });
        }
        const wordEl = panel.querySelector(".jhk-sd-word");
        if (wordEl && typeof speakCantonese === "function" && !isBridge) {
          wordEl.addEventListener("click", () => {
            speakCantonese(word, { preferWordshk: false });
          });
        }
        panel.querySelectorAll(".jhk-sd-pr-btn").forEach((btn) => {
          btn.addEventListener("click", () => {
            if (typeof speakCantonese === "function") {
              speakCantonese(word, { targetBtn: btn, preferWordshk: false });
            }
          });
        });
        panel.querySelectorAll(".jhk-sd-pos-tab").forEach((tab) => {
          tab.addEventListener("click", () => {
            activePosIdx = Number(tab.getAttribute("data-pos-idx")) || 0;
            renderCard();
          });
        });
        panel.querySelectorAll(".jhk-sd-egs-toggle").forEach((tBtn) => {
          tBtn.addEventListener("click", () => {
            const egsBox = tBtn.nextElementSibling;
            if (!egsBox) return;
            const hidden = egsBox.style.display === "none";
            egsBox.style.display = hidden ? "" : "none";
            tBtn.textContent = hidden ? "收起例句 ▴" : tBtn.textContent.replace("收起例句 ▴", "展開例句 ▾");
          });
        });
        panel.querySelectorAll(".jhk-sd-eg-yue").forEach((egEl) => {
          egEl.addEventListener("click", () => {
            const txt = egEl.getAttribute("data-speak");
            if (txt && typeof speakCantonese === "function") {
              speakCantonese(txt, { preferWordshk: false });
            }
          });
        });
        panel.querySelectorAll(".jhk-sd-ref-link, .see-also-link").forEach((lnk) => {
          lnk.addEventListener("click", () => {
            const targetWord = lnk.getAttribute("data-word");
            if (targetWord && typeof getWordEntry === "function" && getWordEntry(targetWord)) {
              openWordInSideDict(targetWord, { contextLine: currentSideContext, pushHistory: true, speak: false });
            }
          });
        });
        if (saveBtn && typeof toggleSaveWordFn === "function") {
          saveBtn.addEventListener("click", async () => {
            const saved = await toggleSaveWordFn(word, rawEntry, currentSideContext);
            saveBtn.classList.toggle("is-saved", !!saved);
            saveBtn.title = saved ? "已收藏（點擊移除）" : "收藏至生詞本";
            const svg = saveBtn.querySelector("svg");
            if (svg) svg.setAttribute("fill", saved ? "currentColor" : "none");
          });
        }
        const closeBtn = panel.querySelector(".jhk-sd-close-btn");
        if (closeBtn) {
          closeBtn.addEventListener("click", () => {
            prefs.sideDict = false;
            savePrefs(prefs);
            if (selectedRubyEl) {
              selectedRubyEl.classList.remove("jhk-feitsui-ruby-selected");
              selectedRubyEl = null;
            }
            syncToolbarButtons();
            applyBodyModes();
          });
        }
      }
      renderCard();
      if (speak && typeof speakCantonese === "function" && !isBridge) {
        speakCantonese(word, { preferWordshk: false });
      }
    }
    let syncToolbarButtons = () => {
    };
    function applyBodyModes(atomic = false) {
      const isSideDict = enabled && !!prefs.sideDict;
      const isFocus = enabled && !isSideDict && !!prefs.focusMode;
      const isDark = enabled && !!prefs.darkMode;
      const wasDark = document.documentElement.classList.contains("jhk-feitsui-dark");
      const shouldSuspendTransitions = atomic && isDark !== wasDark;
      let switchStyle = null;
      if (shouldSuspendTransitions) {
        const prev = document.getElementById(SWITCHING_STYLE_ID);
        if (prev) prev.remove();
        switchStyle = document.createElement("style");
        switchStyle.id = SWITCHING_STYLE_ID;
        switchStyle.textContent = "*,*::before,*::after{transition:none!important}";
        (document.head || document.documentElement).appendChild(switchStyle);
      }
      document.body.classList.toggle("jhk-feitsui-focus", isFocus);
      document.body.classList.toggle("jhk-feitsui-sidedict", isSideDict);
      document.documentElement.classList.toggle("jhk-feitsui-dark", isDark);
      document.body.classList.toggle("jhk-feitsui-dark", isDark);
      if (isDark) {
        document.documentElement.setAttribute("data-bs-theme", "dark");
        document.documentElement.style.setProperty("background-color", "#181415", "important");
        document.documentElement.style.setProperty("--bs-body-bg", "#181415", "important");
        document.documentElement.style.setProperty("--bs-body-color", "#EFE8E6", "important");
        document.body.style.setProperty("background-color", "#181415", "important");
        document.body.style.setProperty("color", "#EFE8E6", "important");
      } else {
        document.documentElement.removeAttribute("data-bs-theme");
        document.documentElement.style.removeProperty("background-color");
        document.documentElement.style.removeProperty("--bs-body-bg");
        document.documentElement.style.removeProperty("--bs-body-color");
        document.body.style.removeProperty("background-color");
        document.body.style.removeProperty("color");
      }
      const hideOriginalAside = isFocus || isSideDict;
      const asideEls = document.querySelectorAll("aside, ins.adsbygoogle");
      asideEls.forEach((el) => {
        if (hideOriginalAside) {
          el.style.setProperty("display", "none", "important");
        } else {
          el.style.removeProperty("display");
        }
      });
      const mainEl = document.querySelector("main.col-md-8") || document.querySelector("main");
      const rowEl = mainEl ? mainEl.parentElement : null;
      if (rowEl && rowEl.classList.contains("flex-row-reverse")) {
        if (isSideDict) {
          rowEl.style.setProperty("flex-direction", "row", "important");
        } else {
          rowEl.style.removeProperty("flex-direction");
        }
      }
      if (mainEl) {
        if (isFocus) {
          mainEl.style.setProperty("flex", "0 0 100%", "important");
          mainEl.style.setProperty("max-width", "780px", "important");
          mainEl.style.setProperty("width", "100%", "important");
          mainEl.style.setProperty("margin-left", "auto", "important");
          mainEl.style.setProperty("margin-right", "auto", "important");
        } else {
          mainEl.style.removeProperty("flex");
          mainEl.style.removeProperty("max-width");
          mainEl.style.removeProperty("width");
          mainEl.style.removeProperty("margin-left");
          mainEl.style.removeProperty("margin-right");
        }
      }
      if (isSideDict) {
        const panel = ensureSideDictPanel();
        if (panel && !currentSideWord) {
          renderSideDictEmpty();
        }
        if (typeof hidePopupFn === "function") hidePopupFn();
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
      const rawParagraphs = Array.from(article.querySelectorAll(":scope > p"));
      if (rawParagraphs.length === 0) return;
      const readyNow = typeof isDictionaryReady === "function" ? !!isDictionaryReady() : dictReady;
      if (readyNow) dictReady = true;
      isApplying = true;
      try {
        let syncVisibility = function() {
          const isOriginal = prefs.rubyMode === "original";
          rawParagraphs.forEach((p) => {
            p.style.display = isOriginal ? "" : "none";
          });
          lyricsRoot.style.display = isOriginal ? "none" : "";
          lyricsRoot.setAttribute("data-ruby-mode", prefs.rubyMode);
          for (const [id, btn] of modeButtons.entries()) {
            btn.classList.toggle("is-active", prefs.rubyMode === id);
          }
          applyBodyModes();
        };
        injectStyles();
        const oldToolbar = article.querySelector(`:scope > .${TOOLBAR_CLASS}`);
        if (oldToolbar) oldToolbar.remove();
        const oldEnhanced = article.querySelector(":scope > .jhk-feitsui-lyrics");
        if (oldEnhanced) oldEnhanced.remove();
        const activeScheme = detectActiveFeitsuiScheme();
        const preferDictJyutping = activeScheme === "jyutping" || activeScheme === "plain";
        const parsedStanzas = rawParagraphs.map((p) => {
          p.setAttribute("data-jhk-feitsui-original", "1");
          return parseParagraphLines(extractLinesFromParagraph(p), {
            lookupWord: dictReady ? lookupWord : null,
            getEntry: dictReady ? getEntry : null,
            getWordCost: dictReady ? getWordCost : null,
            getCharReadingCounts: dictReady ? getCharReadingCounts : null,
            getContextReadings: dictReady ? getContextReadings : null,
            toSimplified: dictReady ? toSimplified : null,
            preferDictJyutping
          });
        });
        const songTitle = (document.querySelector("main h2")?.textContent || "").trim();
        const plainLyricsText = parsedStanzas.map((stanza) => stanza.map((row) => row.lyric).join("\n")).filter(Boolean).join("\n\n");
        const rubyLyricsText = parsedStanzas.map(
          (stanza) => stanza.map((row) => {
            if (row.wordSegments) {
              const disambiguated = row.wordSegments.filter((seg) => seg.type === "word").flatMap((seg) => seg.chars.map((c) => c.primary).filter(Boolean)).join(" ");
              if (disambiguated) return `${row.lyric}
${disambiguated}`;
            }
            return row.roman ? `${row.lyric}
${row.roman}` : row.lyric;
          }).join("\n")
        ).filter(Boolean).join("\n\n");
        const lyricsRoot = document.createElement("div");
        lyricsRoot.className = "jhk-feitsui-lyrics";
        lyricsRoot.setAttribute("data-ruby-mode", prefs.rubyMode);
        for (const stanza of parsedStanzas) {
          if (stanza.length === 0) continue;
          const stanzaEl = document.createElement("div");
          stanzaEl.className = "jhk-feitsui-stanza";
          for (const row of stanza) {
            const lineEl = document.createElement("div");
            lineEl.className = "jhk-feitsui-line";
            if (CJK_CHAR_RE.test(row.lyric) && typeof speakCantonese === "function") {
              const speakBtn = document.createElement("button");
              speakBtn.type = "button";
              speakBtn.className = "jhk-feitsui-speak-btn";
              speakBtn.title = "朗讀此句粵語";
              speakBtn.setAttribute("aria-label", `朗讀：${row.lyric}`);
              speakBtn.appendChild(createSpeakerSvg());
              speakBtn.addEventListener("click", (ev) => {
                ev.stopPropagation();
                speakCantonese(row.lyric, { targetBtn: speakBtn, preferWordshk: false });
              });
              lineEl.appendChild(speakBtn);
            }
            const contentEl = document.createElement("div");
            contentEl.className = "jhk-feitsui-line-content";
            if (row.wordSegments && row.wordSegments.some((seg) => seg.type === "word" && seg.chars.some((c) => c.primary))) {
              for (const seg of row.wordSegments) {
                if (seg.type === "word") {
                  const ruby = document.createElement("ruby");
                  ruby.className = "jhk-feitsui-ruby";
                  ruby.dataset.word = seg.word;
                  ruby.dataset.line = row.lyric;
                  const combinedJp = seg.chars.map((c) => c.primary).filter(Boolean).join(" ");
                  if (combinedJp) ruby.dataset.jp = combinedJp;
                  for (const c of seg.chars) {
                    ruby.appendChild(document.createTextNode(c.char));
                    if (c.primary) {
                      const rt = document.createElement("rt");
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
                const romanSpan = document.createElement("span");
                romanSpan.className = "jhk-feitsui-fallback-roman";
                romanSpan.textContent = row.roman;
                contentEl.appendChild(romanSpan);
              }
            }
            lineEl.appendChild(contentEl);
            stanzaEl.appendChild(lineEl);
          }
          lyricsRoot.appendChild(stanzaEl);
        }
        lyricsRoot.addEventListener("click", (ev) => {
          const ruby = ev.target && ev.target.closest ? ev.target.closest(".jhk-feitsui-ruby") : null;
          if (!ruby) return;
          const word = ruby.dataset.word;
          if (!word) return;
          const line = ruby.dataset.line || "";
          if (prefs.sideDict) {
            if (selectedRubyEl && selectedRubyEl !== ruby) {
              selectedRubyEl.classList.remove("jhk-feitsui-ruby-selected");
            }
            selectedRubyEl = ruby;
            ruby.classList.add("jhk-feitsui-ruby-selected");
            openWordInSideDict(word, { contextLine: line, jyutping: ruby.dataset.jp || "", pushHistory: false, speak: true });
          } else if (!prefs.hoverPopup) {
            if (typeof speakCantonese === "function") {
              speakCantonese(word, { preferWordshk: false });
            }
          }
        });
        lyricsRoot.addEventListener("copy", (ev) => {
          const sel = window.getSelection();
          if (!sel || sel.isCollapsed) return;
          const text = sel.toString().split("\n").filter((l) => !isWatermarkLine(l)).join("\n").trim();
          if (text && ev.clipboardData) {
            ev.preventDefault();
            ev.clipboardData.setData("text/plain", text);
          }
        });
        const toolbar = document.createElement("div");
        toolbar.className = TOOLBAR_CLASS;
        const leftGroup = document.createElement("div");
        leftGroup.className = `${TOOLBAR_CLASS}-left`;
        if (typeof chrome !== "undefined" && chrome.runtime && typeof chrome.runtime.getURL === "function") {
          const logo = document.createElement("img");
          logo.className = `${TOOLBAR_CLASS}-logo`;
          logo.src = chrome.runtime.getURL("icon_favicon.svg");
          logo.alt = "JHK";
          logo.title = "已由 JHK 插件提供詞組消歧與排版增強";
          leftGroup.appendChild(logo);
          const leftSep = document.createElement("span");
          leftSep.className = `${TOOLBAR_CLASS}-sep`;
          leftGroup.appendChild(leftSep);
        }
        const modeGroup = document.createElement("div");
        modeGroup.className = `${TOOLBAR_CLASS}-tabs`;
        const modeDefs = [
          { id: "always", label: "粵拼上標" },
          { id: "hover", label: "懸停盲唱" },
          { id: "original", label: "原版" }
        ];
        const modeButtons = /* @__PURE__ */ new Map();
        for (const m of modeDefs) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = `${TOOLBAR_CLASS}-tab`;
          btn.textContent = m.label;
          btn.addEventListener("click", () => {
            prefs.rubyMode = m.id;
            savePrefs(prefs);
            syncVisibility();
            trackContentEvent("site_enhancer", { site: "feitsui", action: "toggle_ruby" });
          });
          modeButtons.set(m.id, btn);
          modeGroup.appendChild(btn);
        }
        leftGroup.appendChild(modeGroup);
        toolbar.appendChild(leftGroup);
        const rightGroup = document.createElement("div");
        rightGroup.className = `${TOOLBAR_CLASS}-right`;
        const copyLabel = document.createElement("span");
        copyLabel.className = `${TOOLBAR_CLASS}-copy-label`;
        copyLabel.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg><span>複製</span>';
        rightGroup.appendChild(copyLabel);
        const copyPlainBtn = document.createElement("button");
        copyPlainBtn.type = "button";
        copyPlainBtn.className = `${TOOLBAR_CLASS}-link`;
        copyPlainBtn.textContent = "純歌詞";
        copyPlainBtn.title = "複製無水印純歌詞";
        copyPlainBtn.addEventListener("click", async () => {
          const payload = songTitle ? `${songTitle}

${plainLyricsText}` : plainLyricsText;
          const ok = await copyText(payload);
          if (ok) {
            copyPlainBtn.textContent = "已複製";
            copyPlainBtn.classList.add("is-copied");
            setTimeout(() => {
              copyPlainBtn.textContent = "純歌詞";
              copyPlainBtn.classList.remove("is-copied");
            }, 1500);
          }
        });
        rightGroup.appendChild(copyPlainBtn);
        const hasAnyPronunciation = parsedStanzas.some(
          (st) => st.some((r) => !!r.roman || r.wordSegments && r.wordSegments.some((s) => s.type === "word" && s.chars.some((c) => c.primary)))
        );
        if (hasAnyPronunciation) {
          const copyRubyBtn = document.createElement("button");
          copyRubyBtn.type = "button";
          copyRubyBtn.className = `${TOOLBAR_CLASS}-link`;
          copyRubyBtn.textContent = "帶粵拼";
          copyRubyBtn.title = "複製無水印歌詞與詞組消歧粵拼";
          copyRubyBtn.addEventListener("click", async () => {
            const payload = songTitle ? `${songTitle}

${rubyLyricsText}` : rubyLyricsText;
            const ok = await copyText(payload);
            if (ok) {
              copyRubyBtn.textContent = "已複製";
              copyRubyBtn.classList.add("is-copied");
              setTimeout(() => {
                copyRubyBtn.textContent = "帶粵拼";
                copyRubyBtn.classList.remove("is-copied");
              }, 1500);
            }
          });
          rightGroup.appendChild(copyRubyBtn);
        }
        const rightSep = document.createElement("span");
        rightSep.className = `${TOOLBAR_CLASS}-sep`;
        rightGroup.appendChild(rightSep);
        const hoverPopupBtn = document.createElement("button");
        hoverPopupBtn.type = "button";
        hoverPopupBtn.className = `${TOOLBAR_CLASS}-icon-btn`;
        hoverPopupBtn.setAttribute("aria-label", "切換懸停懸浮窗");
        hoverPopupBtn.addEventListener("click", () => {
          prefs.hoverPopup = !prefs.hoverPopup;
          if (prefs.hoverPopup && prefs.sideDict) {
            prefs.sideDict = false;
          }
          savePrefs(prefs);
          if (!prefs.hoverPopup && typeof hidePopupFn === "function") {
            hidePopupFn();
          }
          syncToolbarButtons();
          applyBodyModes();
        });
        rightGroup.appendChild(hoverPopupBtn);
        const sideDictBtn = document.createElement("button");
        sideDictBtn.type = "button";
        sideDictBtn.className = `${TOOLBAR_CLASS}-icon-btn`;
        sideDictBtn.title = "詞典側欄模式（點擊詞組在右側查看完整釋義）";
        sideDictBtn.setAttribute("aria-label", "切換詞典側欄模式");
        sideDictBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"></rect><line x1="15" y1="3" x2="15" y2="21"></line></svg>';
        sideDictBtn.addEventListener("click", () => {
          prefs.sideDict = !prefs.sideDict;
          if (prefs.sideDict) {
            prefs.focusMode = false;
          } else if (selectedRubyEl) {
            selectedRubyEl.classList.remove("jhk-feitsui-ruby-selected");
            selectedRubyEl = null;
          }
          savePrefs(prefs);
          syncToolbarButtons();
          applyBodyModes();
        });
        rightGroup.appendChild(sideDictBtn);
        const focusBtn = document.createElement("button");
        focusBtn.type = "button";
        focusBtn.className = `${TOOLBAR_CLASS}-icon-btn`;
        focusBtn.title = "專注閱讀模式（隱藏側欄與廣告）";
        focusBtn.setAttribute("aria-label", "切換專注閱讀模式");
        focusBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7V4h3"></path><path d="M20 7V4h-3"></path><path d="M4 17v3h3"></path><path d="M20 17v3h-3"></path><line x1="8" y1="10" x2="16" y2="10"></line><line x1="8" y1="14" x2="14" y2="14"></line></svg>';
        focusBtn.addEventListener("click", () => {
          prefs.focusMode = !prefs.focusMode;
          if (prefs.focusMode) {
            prefs.sideDict = false;
            if (selectedRubyEl) {
              selectedRubyEl.classList.remove("jhk-feitsui-ruby-selected");
              selectedRubyEl = null;
            }
          }
          savePrefs(prefs);
          syncToolbarButtons();
          applyBodyModes();
        });
        rightGroup.appendChild(focusBtn);
        const darkBtn = document.createElement("button");
        darkBtn.type = "button";
        darkBtn.className = `${TOOLBAR_CLASS}-icon-btn`;
        darkBtn.title = "深色紙面";
        darkBtn.setAttribute("aria-label", "切換深色紙面");
        const renderDarkIcon = () => {
          darkBtn.innerHTML = prefs.darkMode ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2"></path><path d="M12 20v2"></path><path d="m4.93 4.93 1.41 1.41"></path><path d="m17.66 17.66 1.41 1.41"></path><path d="M2 12h2"></path><path d="M20 12h2"></path><path d="m6.34 17.66-1.41 1.41"></path><path d="m19.07 4.93-1.41 1.41"></path></svg>' : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"></path></svg>';
        };
        darkBtn.addEventListener("click", () => {
          prefs.darkMode = !prefs.darkMode;
          savePrefs(prefs);
          syncToolbarButtons();
          applyBodyModes(true);
        });
        rightGroup.appendChild(darkBtn);
        syncToolbarButtons = () => {
          const hoverEffective = prefs.hoverPopup && !prefs.sideDict;
          hoverPopupBtn.classList.toggle("is-active", hoverEffective);
          hoverPopupBtn.title = hoverEffective ? "懸停彈窗：開啟（點擊切換為純點讀模式）" : prefs.sideDict ? "詞典側欄模式中已關閉懸停彈窗（點擊切回懸停彈窗）" : "純點讀模式：已關閉懸停彈窗，點擊詞組朗讀（點擊恢復懸停彈窗）";
          hoverPopupBtn.innerHTML = hoverEffective ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>' : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path><line x1="2" y1="2" x2="22" y2="22"></line></svg>';
          sideDictBtn.classList.toggle("is-active", prefs.sideDict);
          focusBtn.classList.toggle("is-active", prefs.focusMode && !prefs.sideDict);
          darkBtn.classList.toggle("is-active", prefs.darkMode);
          renderDarkIcon();
        };
        syncToolbarButtons();
        toolbar.appendChild(rightGroup);
        const firstP = rawParagraphs[0];
        article.insertBefore(toolbar, firstP);
        article.insertBefore(lyricsRoot, firstP);
        article.setAttribute(ENHANCED_ATTR, "1");
        article.setAttribute("data-jhk-dict-applied", dictReady ? "1" : "0");
        if (!hasTrackedActivate) {
          hasTrackedActivate = true;
          trackContentEvent("site_enhancer", { site: "feitsui", action: "activate" });
        }
        syncVisibility();
      } finally {
        isApplying = false;
      }
    }
    function run() {
      const article = document.querySelector("article.romanization");
      if (article) {
        enhanceArticle(article);
        if (!observer2) {
          observer2 = new MutationObserver(() => {
            if (isApplying) return;
            const hasEnhanced = article.querySelector(":scope > .jhk-feitsui-lyrics");
            const hasRawP = article.querySelector(":scope > p:not([data-jhk-feitsui-original])");
            if (!hasEnhanced || hasRawP) {
              enhanceArticle(article);
            }
          });
          observer2.observe(article, { childList: true });
        }
      }
    }
    function teardown() {
      if (observer2) {
        observer2.disconnect();
        observer2 = null;
      }
      const article = document.querySelector("article.romanization");
      if (article) {
        const oldToolbar = article.querySelector(`:scope > .${TOOLBAR_CLASS}`);
        if (oldToolbar) oldToolbar.remove();
        const oldEnhanced = article.querySelector(":scope > .jhk-feitsui-lyrics");
        if (oldEnhanced) oldEnhanced.remove();
        article.querySelectorAll(":scope > p[data-jhk-feitsui-original]").forEach((p) => {
          p.style.display = "";
        });
        article.removeAttribute(ENHANCED_ATTR);
        article.removeAttribute("data-jhk-dict-applied");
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
      if (typeof ensureDictionaryReady === "function") {
        Promise.resolve(ensureDictionaryReady()).then(() => {
          onDictionaryLoaded();
        }).catch((err) => {
          console.warn("[JHK Feitsui] dictionary load failed:", err);
        });
      }
    }
    function onDictionaryLoaded() {
      if (!enabled) return;
      const ready = typeof isDictionaryReady === "function" ? !!isDictionaryReady() : true;
      if (!ready) return;
      const article = document.querySelector("article.romanization");
      const alreadyApplied = article && article.getAttribute("data-jhk-dict-applied") === "1";
      if (!dictReady || !alreadyApplied) {
        dictReady = true;
        run();
      }
    }
    if (!isExtensionEnabled || isExtensionEnabled()) {
      setEnabled(true);
    }
    return {
      refresh: run,
      setEnabled,
      syncEnabled: () => setEnabled(!isExtensionEnabled || isExtensionEnabled()),
      onDictionaryLoaded,
      shouldShowHoverPopup: () => !enabled || prefs.hoverPopup && !prefs.sideDict,
      isWordSegmented: () => {
        const article = document.querySelector("article.romanization");
        return !!(article && article.getAttribute("data-jhk-dict-applied") === "1");
      }
    };
  }

  // src/content/cantonese-segmenter.js
  var CJK_CHAR_RE2 = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u{20000}-\u{2FA1F}]/u;
  var WORDSHK_MAX_ID2 = 2e5;
  var MAX_WORD_LEN2 = 8;
  var DEFAULT_COST_CHAR = 184;
  var DEFAULT_COST_WORDSHK = 135;
  var DEFAULT_COST_SUPP = 203;
  var BRIDGE_CURSOR_COST = 110;
  var hasWordshkEntry2 = (entry) => !!entry && Array.isArray(entry.entries) && entry.entries.some((e) => Number(e && e.id) > 0 && Number(e.id) < WORDSHK_MAX_ID2);
  function createWordCostLookup(wordCostsData) {
    const map = /* @__PURE__ */ new Map();
    const defaults = wordCostsData && Array.isArray(wordCostsData.defaults) && wordCostsData.defaults.length >= 3 ? wordCostsData.defaults : [DEFAULT_COST_CHAR, DEFAULT_COST_WORDSHK, DEFAULT_COST_SUPP];
    const [defChar, defWordshk, defSupp] = defaults;
    const buckets = wordCostsData && wordCostsData.buckets || null;
    if (buckets && typeof buckets === "object") {
      for (const [costStr, wordsBlob] of Object.entries(buckets)) {
        const cost = Number(costStr);
        if (!Number.isFinite(cost) || typeof wordsBlob !== "string" || !wordsBlob) continue;
        for (const w of wordsBlob.split("\n")) {
          if (w) map.set(w, cost);
        }
      }
    }
    const lookup = (word, entry = null) => {
      const canon = entry && entry.traditional || word;
      const hitCanon = map.get(canon);
      if (hitCanon !== void 0) return hitCanon;
      const hitWord = canon !== word ? map.get(word) : void 0;
      if (hitWord !== void 0) return hitWord;
      const cpLen = Array.from(String(word || "")).length;
      if (cpLen <= 1) return defChar;
      return hasWordshkEntry2(entry) ? defWordshk : defSupp;
    };
    lookup.hasCorpusData = map.size > 0;
    lookup.defaultSuppCost = defSupp;
    return lookup;
  }
  var fallbackCostLookup = createWordCostLookup(null);
  function viterbiSegmentRun(run, entryOf, costFn, hasCorpusCosts, toSimplified) {
    const n = run.length;
    let tearsAgreedWord = null;
    if (!hasCorpusCosts && typeof toSimplified === "function") {
      const { spans } = getAgreedIcuSegmentation(run.join(""), toSimplified);
      if (spans.size > 0) {
        const parsed = [...spans].map((sp) => sp.split(":").map(Number));
        tearsAgreedWord = (start, finish) => parsed.some(([a, b]) => a < start && start < b || a < finish && finish < b);
      }
    }
    const cost = new Float64Array(n + 1);
    const next = new Int32Array(n + 1);
    const entryAt = new Array(n + 1);
    cost.fill(Infinity);
    cost[n] = 0;
    next[n] = n;
    for (let k = n - 1; k >= 0; k--) {
      for (let len = Math.min(MAX_WORD_LEN2, n - k); len >= 1; len--) {
        const w = run.slice(k, k + len).join("");
        const entry = entryOf(w, run, k);
        if (len > 1 && !entry) continue;
        let wordCost = costFn(w, entry);
        if (len > 1 && tearsAgreedWord && tearsAgreedWord(k, k + len)) {
          wordCost += hasWordshkEntry2(entry) ? 25 : 180;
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
  function segmentTextForFullPageRuby(text, options = {}) {
    const {
      dictionary = null,
      getEntry = null,
      getWordCost = null,
      charReadings = null,
      getCharReadingCounts = null,
      getContextDetails = null,
      toSimplified = null
    } = options;
    const str2 = String(text || "");
    if (!str2) return [];
    const cps = Array.from(str2);
    if (!cps.some((ch) => CJK_CHAR_RE2.test(ch))) {
      return [{ type: "text", text: str2 }];
    }
    const isSwc = isWrittenChineseContext(str2);
    const costFn = typeof getWordCost === "function" ? getWordCost : fallbackCostLookup;
    const hasCorpusCosts = !!costFn.hasCorpusData;
    const rawEntryOf = (w) => {
      const raw = typeof getEntry === "function" ? getEntry(w) : dictionary && dictionary[w];
      return raw && !isMandarinBridgeEntry(raw) ? raw : null;
    };
    const sentenceEntryOf = (w, run, k) => {
      if (run && w.length > 1 && isExcludedSentenceCompound(w, run, k)) return null;
      return rawEntryOf(w);
    };
    const countsOf = (ch) => {
      if (typeof getCharReadingCounts === "function") return getCharReadingCounts(ch);
      return charReadings && charReadings[ch] || null;
    };
    let tjDetails = [];
    if (typeof getContextDetails === "function") {
      try {
        const res = getContextDetails(str2);
        if (Array.isArray(res) && res.length === cps.length) tjDetails = res;
      } catch (_) {
        tjDetails = [];
      }
    }
    const segments = [];
    const pushText = (t) => {
      if (!t) return;
      const prev = segments[segments.length - 1];
      if (prev && prev.type === "text") prev.text += t;
      else segments.push({ type: "text", text: t });
    };
    let i = 0;
    while (i < cps.length) {
      if (!CJK_CHAR_RE2.test(cps[i])) {
        pushText(cps[i]);
        i += 1;
        continue;
      }
      let end = i;
      while (end < cps.length && CJK_CHAR_RE2.test(cps[end])) end += 1;
      const run = cps.slice(i, end);
      const n = run.length;
      const { next, entryAt } = viterbiSegmentRun(run, sentenceEntryOf, costFn, hasCorpusCosts, toSimplified);
      for (let k = 0; k < n; k = next[k]) {
        const len = next[k] - k;
        const wordChars = run.slice(k, next[k]);
        const word = wordChars.join("");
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
            const wordCtxDetails = tjDetails.length === cps.length ? wordChars.map((_, idx) => tjDetails[i + k + idx]) : null;
            best = calibrateSupplementSyllables(wordChars, best, {
              getCharReadingCounts: countsOf,
              contextDetails: wordCtxDetails
            });
          }
          segments.push({
            type: "ruby",
            word,
            chars: wordChars.map((ch, idx) => ({ char: ch, jyutping: best[idx] || "" }))
          });
        } else {
          const rubyChars = wordChars.map((ch, idx) => {
            const charEntry = len === 1 ? entry : rawEntryOf(ch);
            const tj = tjDetails[i + k + idx] || { reading: "", isPhrase: false };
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
            const posReading = len === 1 ? resolvePositionalCharReading(ch, cps, absPos, isSwc, candidates) : "";
            let chosen = "";
            if (candidates.length === 0) {
              chosen = tj.reading || "";
            } else if (posReading) {
              chosen = posReading;
            } else if (tj.isPhrase && tj.reading && candidates.includes(tj.reading)) {
              chosen = tj.reading;
            } else if (freqMap && freqMap.size > 0) {
              const keys = [...freqMap.keys()];
              chosen = keys.reduce((best, r) => (freqMap.get(r) || 0) > (freqMap.get(best) || 0) ? r : best, keys[0]);
            } else if (tj.reading && candidates.includes(tj.reading)) {
              chosen = tj.reading;
            } else {
              chosen = candidates[0];
            }
            return { char: ch, jyutping: chosen };
          });
          if (rubyChars.some((c) => c.jyutping)) {
            segments.push({ type: "ruby", word, chars: rubyChars });
          } else {
            pushText(word);
          }
        }
      }
      i = end;
    }
    return segments;
  }
  function lookupWordAtCursor(searchText, options = {}) {
    const { dictionary = null, getWordCost = null, toSimplified = null } = options;
    if (!searchText || !dictionary) return null;
    const cps = Array.from(String(searchText)).slice(0, 16);
    if (cps.length === 0 || !CJK_CHAR_RE2.test(cps[0])) return null;
    const prefixes = [];
    for (let len = Math.min(MAX_WORD_LEN2, cps.length); len >= 1; len--) {
      const word = cps.slice(0, len).join("");
      const entry = dictionary[word];
      if (entry) prefixes.push({ cpLen: len, word, entry });
    }
    if (prefixes.length === 0) return null;
    if (prefixes.length === 1) {
      const only = prefixes[0];
      return { word: only.word, entry: only.entry, length: only.word.length };
    }
    const costFn = typeof getWordCost === "function" ? getWordCost : fallbackCostLookup;
    const hasCorpusCosts = !!costFn.hasCorpusData;
    const defSuppCost = costFn.defaultSuppCost || DEFAULT_COST_SUPP;
    let runEnd = 0;
    while (runEnd < cps.length && CJK_CHAR_RE2.test(cps[runEnd])) runEnd += 1;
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
        wordCost += hasWordshkEntry2(p.entry) ? 25 : 180;
      }
      if (!hasCorpusCosts) wordCost -= 0.5 * p.cpLen;
      const isAttestedOrCurated = p.cpLen === 1 || isBridge || hasWordshkEntry2(p.entry) || (hasCorpusCosts ? wordCost < defSuppCost : !(tearsAgreedWord && tearsAgreedWord(0, p.cpLen)));
      return {
        ...p,
        total: wordCost + (p.cpLen <= n ? remCost[p.cpLen] : 0),
        isAttestedOrCurated
      };
    });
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
  function extractSubwordCandidates(word, dictionary) {
    if (!word || typeof word !== "string" || !dictionary) return [];
    const cps = Array.from(word);
    if (cps.length <= 1) return [];
    const candidates = [word];
    const seen2 = /* @__PURE__ */ new Set([word]);
    for (let len = cps.length - 1; len >= 2; len--) {
      for (let i = 0; i <= cps.length - len; i++) {
        const sub = cps.slice(i, i + len).join("");
        if (!seen2.has(sub) && dictionary[sub]) {
          seen2.add(sub);
          candidates.push(sub);
        }
      }
    }
    for (const ch of cps) {
      if (!seen2.has(ch) && dictionary[ch]) {
        seen2.add(ch);
        candidates.push(ch);
      }
    }
    return candidates;
  }
  var BRIDGE_PUNCT_ONLY_RE = /^[\s，、。；：！？,.;:!?「」『』（）()《》〈〉—\-·]+$/u;
  function resolveLiteralJyutping(text, options = {}) {
    if (!text || typeof text !== "string") return "";
    const segments = segmentTextForFullPageRuby(text, options);
    const syllables = [];
    for (const seg of segments) {
      if (seg.type === "ruby") {
        for (const c of seg.chars) {
          if (!c.jyutping) return "";
          syllables.push(c.jyutping);
        }
      } else if (seg.text && !BRIDGE_PUNCT_ONLY_RE.test(seg.text)) {
        return "";
      }
    }
    return syllables.length > 0 ? syllables.join(" ") : "";
  }

  // src/content/dom.js
  function isEditableElement(element) {
    if (!element) return false;
    const tagName = element.tagName.toLowerCase();
    if (tagName === "input" || tagName === "textarea") {
      return true;
    }
    if (element.isContentEditable) {
      return true;
    }
    let parent = element.parentElement;
    while (parent) {
      if (parent.isContentEditable) {
        return true;
      }
      parent = parent.parentElement;
    }
    return false;
  }
  var FOREIGN_CJK_LANG_SUBTAGS = /* @__PURE__ */ new Set(["ja", "ko", "vi", "jpn", "kor", "vie"]);
  var FULL_PAGE_RUBY_SKIP_TAGS = /* @__PURE__ */ new Set([
    "script",
    "style",
    "noscript",
    "textarea",
    "input",
    "code",
    "pre",
    "ruby",
    "rt",
    "rp",
    "option",
    "optgroup",
    "title",
    "svg",
    "math"
  ]);
  var FULL_PAGE_RUBY_SKIP_ANCESTOR_SELECTOR = "svg, math, #jyutping-toast-container, #jyutping-popup, #jyutping-shadow-host, #jyutping-jyutfont-hl-host, [data-jhk-tg-ui], ruby.jyutping-ruby-injected, ruby.jyutping-hover-ruby, ruby.jhk-feitsui-ruby";
  function isForeignCjkLangTag(lang) {
    if (!lang || typeof lang !== "string") return false;
    const primary = lang.trim().split(/[-_]/)[0].toLowerCase();
    return FOREIGN_CJK_LANG_SUBTAGS.has(primary);
  }
  function shouldSkipFullPageRubyElement(element) {
    if (!element || !element.tagName) return true;
    const tag = element.tagName.toLowerCase();
    if (FULL_PAGE_RUBY_SKIP_TAGS.has(tag)) return true;
    if (isEditableElement(element)) return true;
    if (typeof element.closest === "function") {
      if (element.closest(FULL_PAGE_RUBY_SKIP_ANCESTOR_SELECTOR)) return true;
      const langEl = element.closest('[lang]:not([lang=""])');
      if (langEl && typeof langEl.getAttribute === "function") {
        if (isForeignCjkLangTag(langEl.getAttribute("lang"))) return true;
      }
    }
    return false;
  }
  function hasEditableFocus() {
    const activeEl = document.activeElement;
    if (!activeEl) return false;
    if (activeEl.closest && (activeEl.closest("#cantonese-popup-dict") || activeEl.closest("#cantonese-translate-popup"))) {
      return false;
    }
    return activeEl.tagName === "INPUT" || activeEl.tagName === "TEXTAREA" || activeEl.isContentEditable || activeEl.getAttribute("contenteditable") === "true" || activeEl.closest && activeEl.closest('[contenteditable="true"]');
  }
  function getDeepestElementAtPoint(x, y) {
    let element = document.elementFromPoint(x, y);
    if (!element) return null;
    while (element && element.shadowRoot) {
      const shadowElement = element.shadowRoot.elementFromPoint(x, y);
      if (!shadowElement || shadowElement === element) break;
      element = shadowElement;
    }
    return element;
  }
  function getCaretRangeFromPointInShadow(x, y) {
    let range = document.caretRangeFromPoint(x, y);
    if (range && range.startContainer.nodeType === Node.TEXT_NODE) {
      return range;
    }
    const element = getDeepestElementAtPoint(x, y);
    if (!element) return null;
    const root = element.getRootNode();
    if (root && root !== document && typeof root.caretRangeFromPoint === "function") {
      range = root.caretRangeFromPoint(x, y);
      if (range && range.startContainer.nodeType === Node.TEXT_NODE) {
        return range;
      }
    }
    const textNodes = getTextNodesIn(element);
    for (const textNode of textNodes) {
      const nodeRange = document.createRange();
      for (let i = 0; i < textNode.textContent.length; i++) {
        try {
          nodeRange.setStart(textNode, i);
          nodeRange.setEnd(textNode, i + 1);
          const rect = nodeRange.getBoundingClientRect();
          if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
            nodeRange.setStart(textNode, i);
            nodeRange.setEnd(textNode, i);
            return nodeRange;
          }
        } catch (e) {
          continue;
        }
      }
    }
    return null;
  }
  function getTextNodesIn(element) {
    const textNodes = [];
    const walker = document.createTreeWalker(
      element,
      NodeFilter.SHOW_TEXT,
      null,
      false
    );
    let node;
    while (node = walker.nextNode()) {
      if (node.textContent.trim()) {
        textNodes.push(node);
      }
    }
    return textNodes;
  }
  function getAccurateOffset(textNode, clientX, clientY, caretHint) {
    const text = textNode.textContent;
    if (!text) return -1;
    const normalizeStart = (idx) => {
      if (idx < 0 || idx >= text.length) return -1;
      const code = text.charCodeAt(idx);
      if (code >= 56320 && code <= 57343 && idx > 0) {
        const prev = text.charCodeAt(idx - 1);
        if (prev >= 55296 && prev <= 56319) return idx - 1;
      }
      return idx;
    };
    const range = document.createRange();
    const checked = /* @__PURE__ */ new Set();
    const hitAt = (rawIdx) => {
      const start = normalizeStart(rawIdx);
      if (start === -1 || checked.has(start)) return -1;
      checked.add(start);
      const cp = text.codePointAt(start);
      if (cp === void 0 || !CJK_CHAR_RE2.test(String.fromCodePoint(cp))) return -1;
      const step = cp > 65535 ? 2 : 1;
      try {
        range.setStart(textNode, start);
        range.setEnd(textNode, Math.min(start + step, text.length));
        const rects = range.getClientRects();
        for (const rect of rects) {
          if (rect.width === 0 || rect.height === 0) continue;
          if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) {
            return start;
          }
        }
      } catch (e) {
      }
      return -1;
    };
    if (typeof caretHint === "number" && caretHint >= 0) {
      for (const candidate of [caretHint, caretHint - 1, caretHint + 1, caretHint - 2, caretHint + 2]) {
        const matched = hitAt(candidate);
        if (matched !== -1) return matched;
      }
      return -1;
    }
    for (let i = 0; i < text.length; ) {
      const matched = hitAt(i);
      if (matched !== -1) return matched;
      const cp = text.codePointAt(i);
      i += cp !== void 0 && cp > 65535 ? 2 : 1;
    }
    return -1;
  }
  var BLOCK_OR_VOID_TAGS = /* @__PURE__ */ new Set([
    "P",
    "DIV",
    "LI",
    "UL",
    "OL",
    "DL",
    "DT",
    "DD",
    "TD",
    "TH",
    "TR",
    "TABLE",
    "THEAD",
    "TBODY",
    "TFOOT",
    "SECTION",
    "ARTICLE",
    "HEADER",
    "FOOTER",
    "NAV",
    "ASIDE",
    "MAIN",
    "BLOCKQUOTE",
    "PRE",
    "FIGURE",
    "FIGCAPTION",
    "DETAILS",
    "SUMMARY",
    "H1",
    "H2",
    "H3",
    "H4",
    "H5",
    "H6",
    "BR",
    "HR",
    "BUTTON",
    "INPUT",
    "TEXTAREA",
    "SELECT",
    "OPTION",
    "SCRIPT",
    "STYLE",
    "NOSCRIPT",
    "SVG",
    "IMG",
    "VIDEO",
    "AUDIO",
    "CANVAS",
    "IFRAME",
    "RUBY",
    "RT",
    "RP",
    "SUP",
    "SUB"
  ]);
  var INLINE_TAGS = /* @__PURE__ */ new Set([
    "SPAN",
    "A",
    "B",
    "STRONG",
    "I",
    "EM",
    "U",
    "S",
    "MARK",
    "SMALL",
    "ABBR",
    "CITE",
    "Q",
    "FONT",
    "INS",
    "DEL",
    "BDI",
    "BDO",
    "TIME",
    "DFN",
    "CODE"
  ]);
  function isTraversableInlineElement(el) {
    if (!el || el.nodeType !== 1) return false;
    const tag = (el.tagName || "").toUpperCase();
    if (BLOCK_OR_VOID_TAGS.has(tag)) return false;
    if (el.id === "jyutping-toast-container" || el.id === "jyutping-popup" || el.id === "jyutping-shadow-host") {
      return false;
    }
    if (el.classList && (el.classList.contains("jyutping-ruby-injected") || el.classList.contains("jyutping-hover-ruby") || el.classList.contains("jhk-feitsui-ruby"))) {
      return false;
    }
    if (typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
      try {
        const st = window.getComputedStyle(el);
        if (st.display === "none" || st.visibility === "hidden") return false;
        return st.display.startsWith("inline");
      } catch (_) {
      }
    }
    return INLINE_TAGS.has(tag);
  }
  function scanInlineText(startTextNode, startOffset, maxUnits = 24) {
    const firstFull = startTextNode && startTextNode.textContent || "";
    const firstTake = Math.min(maxUnits, Math.max(0, firstFull.length - startOffset));
    const firstSlice = firstFull.substring(startOffset, startOffset + firstTake);
    if (firstTake >= maxUnits || !startTextNode) {
      return {
        text: firstSlice,
        resolveEnd(len) {
          return {
            node: startTextNode,
            offset: Math.min(startOffset + Math.max(0, len), firstFull.length)
          };
        }
      };
    }
    const pieces = [{ node: startTextNode, start: startOffset, len: firstTake, fullLen: firstFull.length }];
    let combined = firstSlice;
    let remaining = maxUnits - firstTake;
    const advanceFrom = (node) => {
      let cur = node;
      while (cur) {
        if (cur.nextSibling) return { next: cur.nextSibling, climbedOut: false };
        const parent = cur.parentNode;
        if (!parent || !isTraversableInlineElement(parent)) return null;
        cur = parent;
      }
      return null;
    };
    let step = advanceFrom(startTextNode);
    while (step && remaining > 0) {
      const cur = step.next;
      if (cur.nodeType === 3) {
        const t = cur.textContent || "";
        if (t.length > 0) {
          const take = Math.min(remaining, t.length);
          pieces.push({ node: cur, start: 0, len: take, fullLen: t.length });
          combined += t.substring(0, take);
          remaining -= take;
        }
        step = advanceFrom(cur);
      } else if (cur.nodeType === 1) {
        if (!isTraversableInlineElement(cur)) {
          break;
        }
        if (cur.firstChild) {
          step = { next: cur.firstChild, climbedOut: false };
        } else {
          step = advanceFrom(cur);
        }
      } else {
        step = advanceFrom(cur);
      }
    }
    return {
      text: combined,
      resolveEnd(len) {
        let left = Math.max(0, len);
        for (let i = 0; i < pieces.length; i++) {
          const p = pieces[i];
          if (left <= p.len || i === pieces.length - 1) {
            return { node: p.node, offset: Math.min(p.start + left, p.fullLen) };
          }
          left -= p.len;
        }
        return { node: startTextNode, offset: Math.min(startOffset + left, firstFull.length) };
      }
    };
  }

  // src/content/tts.js
  function createBlobUrlFromDataUri(dataURI) {
    try {
      if (!dataURI.startsWith("data:")) return dataURI;
      const parts = dataURI.split(",");
      const byteString = atob(parts[1]);
      const mimeString = parts[0].split(":")[1].split(";")[0];
      const ab = new ArrayBuffer(byteString.length);
      const ia = new Uint8Array(ab);
      for (let i = 0; i < byteString.length; i++) {
        ia[i] = byteString.charCodeAt(i);
      }
      const blob = new Blob([ab], { type: mimeString });
      return URL.createObjectURL(blob);
    } catch (e) {
      console.error("Data URI to Blob URL failed:", e);
      return dataURI;
    }
  }

  // lang-preferences.js
  var SUPPORTED_UI_LANGS = Object.freeze(["zh-HK", "yue", "zh-CN", "en", "ja", "ko"]);
  var DEFAULT_UI_LANG = "zh-HK";
  var CONTRAST_TARGET_LANGS = Object.freeze(["auto", "zh-Hant", "zh-Hans", "en", "ja", "ko"]);
  var EXPLICIT_CONTRAST_LANGS = Object.freeze(["zh-Hant", "zh-Hans", "en", "ja", "ko"]);
  var AI_EXPLAIN_LANGS = Object.freeze(["auto", "yue", "zh-HK", "zh-CN", "en", "ja", "ko"]);
  var LOCALE_PATHS = Object.freeze({
    "zh-HK": "_locales/zh_TW/messages.json",
    yue: "locales/yue/messages.json",
    "zh-CN": "_locales/zh_CN/messages.json",
    en: "_locales/en/messages.json",
    ja: "_locales/ja/messages.json",
    ko: "_locales/ko/messages.json"
  });
  function matchSupportedUiLang(raw) {
    if (typeof raw !== "string") return null;
    const s = raw.trim();
    if (!s) return null;
    if (SUPPORTED_UI_LANGS.includes(s)) return s;
    const lower = s.toLowerCase().replace(/_/g, "-");
    if (lower === "yue" || lower.startsWith("yue-")) return "yue";
    if (lower === "zh-cn" || lower === "zh-hans" || lower.startsWith("zh-hans-") || lower === "zh-sg") return "zh-CN";
    if (lower === "zh-hk" || lower === "zh-tw" || lower === "zh-mo" || lower === "zh-hant" || lower.startsWith("zh-hant-")) return "zh-HK";
    if (lower === "en" || lower.startsWith("en-")) return "en";
    if (lower === "ja" || lower.startsWith("ja-")) return "ja";
    if (lower === "ko" || lower.startsWith("ko-")) return "ko";
    return null;
  }
  function normalizeUiLang(raw) {
    return matchSupportedUiLang(raw) || DEFAULT_UI_LANG;
  }
  function resolveUiLang(uiLang, extensionLang) {
    return matchSupportedUiLang(uiLang) || matchSupportedUiLang(extensionLang) || DEFAULT_UI_LANG;
  }
  function normalizeContrastTargetLang(stored) {
    return EXPLICIT_CONTRAST_LANGS.includes(stored) ? stored : "auto";
  }
  function resolveContrastTargetLang({
    contrastTargetLang = "auto",
    uiLang = DEFAULT_UI_LANG,
    zhScript = "auto"
  } = {}) {
    const explicit = normalizeContrastTargetLang(contrastTargetLang);
    if (explicit !== "auto") return explicit;
    const ui = normalizeUiLang(uiLang);
    if (ui === "en" || ui === "ja" || ui === "ko") return ui;
    if (ui === "yue") return zhScript === "hans" ? "zh-Hans" : "zh-Hant";
    return zhScript === "hant" ? "zh-Hant" : "zh-Hans";
  }
  function resolveYueDefTargetLang({
    contrastTargetLang = "auto",
    uiLang = DEFAULT_UI_LANG,
    zhScript = "auto"
  } = {}) {
    const explicit = normalizeContrastTargetLang(contrastTargetLang);
    if (explicit !== "auto") return explicit;
    const ui = normalizeUiLang(uiLang);
    if (ui === "en" || ui === "ja" || ui === "ko") return ui;
    if (ui === "zh-CN") return zhScript === "hant" ? "zh-Hant" : "zh-Hans";
    return zhScript === "hans" ? "zh-Hans" : "zh-Hant";
  }

  // src/content/telegram-enhancer.js
  var CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/u;
  var TIER1_CANTONESE_CHAR_RE = /[嘅嗰啲咗冇唔喺嚟佢畀俾搵揾睇諗谂噏呃氹唞瞓攞扐擳捽撳嘢乜喎囉啰㗎咋嘥嚿埞噃啩𠵱𡃁𥄫𨋢撚屌閪]/u;
  var NON_CANTONESE_HAI_COMPOUNDS_RE = /關係|體係|係統|維係|干係|直係|旁係|派係|世係|係數|係列|聯繫/gu;
  var TIER2_CANTONESE_PHRASE_RE = /幾時|几时|邊個|边个|邊度|边度|邊處|边处|點解|点解|點樣|点样|點算|点算|做咩|咩事|係咪|系咪|係咩|咪住|咪搞|好冇|得唔得|有冇|知唔知|可唔可以|使唔使|洗唔洗|唔該|唔该|多謝晒|多谢晒|唔該晒|唔该晒|食晒|睇晒|做晒|講晒|讲晒|用晒|完晒|我哋|你哋|佢哋|呢個|呢个|呢度|嗰個|嗰个|嗰度|一齊|一齐|幫手|帮手|去馬|去马|執字|执字|得閒|得闲|早幾日|早几日|琴日|尋日|寻日|聽日|听日|而家|依家|宜家|陣間|阵间|傾偈|倾偈|傾計|倾计|搞掂|無謂|无谓|求其|是但|犀利|巴閉|巴闭|孤寒|肉酸|核突|老細|老细|拍拖|吹水|食晏|返工|收工|返學|返学|屋企|後生|细路|細路|師兄|巴打|絲打|丝打|無咗|无咗|冇咗/u;
  var EXCLUDED_BUBBLE_ANCESTORS_SELECTOR = ".pinned-container, .HeaderPinnedMessageWrapper, .chatlist, .LeftColumn, .chat-list, .popup, .Modal";
  var IGNORED_MUTATION_SUBTREE_SELECTOR = [
    "[data-jhk-tg-ui]",
    "[data-jhk-tg-orig]",
    ".jhk-tg-trans",
    ".jhk-tg-orig-content",
    '[contenteditable="true"]',
    "input",
    "textarea",
    ".Composer",
    ".message-input-wrapper",
    ".input-message-container",
    ".chat-input",
    "#column-left",
    ".LeftColumn",
    ".chatlist",
    ".chat-list",
    ".pinned-container",
    ".HeaderPinnedMessageWrapper"
  ].join(", ");
  var BUBBLE_SELECTOR = ".bubble[data-mid], .Message[data-message-id]";
  function isOutgoingBubbleFast(bubbleEl) {
    return Boolean(
      bubbleEl && bubbleEl.classList && (bubbleEl.classList.contains("own") || bubbleEl.classList.contains("is-out"))
    );
  }
  var EXCLUDED_MESSAGE_SUBTREE_SELECTOR = [
    ".time",
    ".time-inner",
    "reactions-element",
    ".reactions",
    ".Reactions",
    ".MessageMeta",
    ".message-time",
    ".reply",
    ".EmbeddedMessage",
    ".webpage",
    ".WebPage",
    ".bubble-name",
    ".name",
    ".message-title",
    ".message-subheader",
    "[data-jhk-tg-ui]",
    ".jhk-tg-trans"
  ].join(", ");
  var INSERT_BEFORE_META_SELECTOR = [
    "reactions-element",
    ".reactions",
    ".Reactions",
    ".time",
    ".MessageMeta",
    ".message-time",
    ".webpage",
    ".WebPage"
  ].join(", ");
  var STORAGE_CHAT_MODES_KEY = "jhk_tg_chat_modes_v1";
  var STORAGE_HOVER_DICT_KEY = "jhk_tg_hover_dict_v1";
  var STYLE_ID2 = "jhk-telegram-enhancer-style";
  var SVG_NS = "http://www.w3.org/2000/svg";
  function createHeaderTranslateIcon(doc) {
    const svg = doc.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("width", "13.5");
    svg.setAttribute("height", "13.5");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.45");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("data-jhk-tg-ui", "1");
    const paths = [
      "M2.2 4.1h5.4",
      "M4.9 2.4v1.7",
      "M6.5 4.1c-.35 2.05-1.6 3.7-3.8 4.7",
      "M3.5 5.6c.85 1.15 2 2.1 3.4 2.8",
      "M8.7 13.5l2.15-5.5 2.15 5.5",
      "M9.4 11.8h2.9"
    ];
    for (const d of paths) {
      const p = doc.createElementNS(SVG_NS, "path");
      p.setAttribute("d", d);
      p.setAttribute("data-jhk-tg-ui", "1");
      svg.appendChild(p);
    }
    const slash = doc.createElementNS(SVG_NS, "line");
    slash.setAttribute("class", "jhk-tg-icon-slash");
    slash.setAttribute("x1", "2.1");
    slash.setAttribute("y1", "13.9");
    slash.setAttribute("x2", "13.9");
    slash.setAttribute("y2", "2.1");
    slash.setAttribute("data-jhk-tg-ui", "1");
    svg.appendChild(slash);
    return svg;
  }
  function createHeaderDictIcon(doc) {
    const svg = doc.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("width", "13.5");
    svg.setAttribute("height", "13.5");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.45");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("data-jhk-tg-ui", "1");
    const leftPage = doc.createElementNS(SVG_NS, "path");
    leftPage.setAttribute("d", "M2.2 3.6c1.8-.45 3.8-.45 5.8.45v8.7c-2-.9-4-.9-5.8-.45V3.6z");
    leftPage.setAttribute("data-jhk-tg-ui", "1");
    const rightPage = doc.createElementNS(SVG_NS, "path");
    rightPage.setAttribute("d", "M13.8 3.6c-1.8-.45-3.8-.45-5.8.45v8.7c2-.9 4-.9 5.8-.45V3.6z");
    rightPage.setAttribute("data-jhk-tg-ui", "1");
    const slash = doc.createElementNS(SVG_NS, "line");
    slash.setAttribute("class", "jhk-tg-icon-slash");
    slash.setAttribute("x1", "2.1");
    slash.setAttribute("y1", "13.9");
    slash.setAttribute("x2", "13.9");
    slash.setAttribute("y2", "2.1");
    slash.setAttribute("data-jhk-tg-ui", "1");
    svg.appendChild(leftPage);
    svg.appendChild(rightPage);
    svg.appendChild(slash);
    return svg;
  }
  function buildTelegramHeaderToolbar(doc, { onCycleMode, onToggleHoverDict } = {}) {
    const wrap = doc.createElement("div");
    wrap.className = "jhk-tg-toolbar notranslate";
    wrap.setAttribute("translate", "no");
    wrap.setAttribute("data-jhk-tg-ui", "1");
    function makeSwitchButton(extraClass) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = `jhk-tg-switch-btn ${extraClass} notranslate`;
      btn.setAttribute("translate", "no");
      btn.setAttribute("data-jhk-tg-ui", "1");
      btn.addEventListener("mousedown", (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
      return btn;
    }
    const transBtn = makeSwitchButton("jhk-tg-btn-trans");
    const transIcon = createHeaderTranslateIcon(doc);
    const transLabel = doc.createElement("span");
    transLabel.className = "jhk-tg-btn-label";
    transLabel.setAttribute("data-jhk-tg-ui", "1");
    transLabel.textContent = "自動翻譯";
    transBtn.appendChild(transIcon);
    transBtn.appendChild(transLabel);
    transBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      e.preventDefault();
      if (typeof onCycleMode === "function") onCycleMode();
    });
    const dictBtn = makeSwitchButton("jhk-tg-btn-dict");
    const dictIcon = createHeaderDictIcon(doc);
    const dictLabel = doc.createElement("span");
    dictLabel.className = "jhk-tg-btn-label";
    dictLabel.setAttribute("data-jhk-tg-ui", "1");
    dictLabel.textContent = "懸浮查詞";
    dictBtn.appendChild(dictIcon);
    dictBtn.appendChild(dictLabel);
    dictBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      e.preventDefault();
      if (typeof onToggleHoverDict === "function") onToggleHoverDict();
    });
    wrap.appendChild(transBtn);
    wrap.appendChild(dictBtn);
    function update({ mode = "manual", hoverDictEnabled = true, uiLang = "zh-HK" } = {}) {
      const lower = String(uiLang || "").toLowerCase();
      const isHans = lower === "zh-cn" || lower === "zh-hans";
      const isYue = lower === "yue" || lower.startsWith("yue-");
      const normalizedMode = resolveTelegramChatMode(mode);
      transBtn.setAttribute("data-mode", normalizedMode);
      if (normalizedMode === "auto") {
        const nextLabel = isHans ? "自动翻译" : "自動翻譯";
        const nextTitle = isHans ? "本群粤语内联翻译：自动翻译（点击切换为手动）" : isYue ? "呢個群嘅粵語內聯翻譯：自動翻譯（撳一下轉做手動）" : "本群粵語內聯翻譯：自動翻譯（點擊切換為手動）";
        if (transLabel.textContent !== nextLabel) transLabel.textContent = nextLabel;
        if (transBtn.title !== nextTitle) transBtn.title = nextTitle;
      } else {
        const nextLabel = isHans ? "手动" : "手動";
        const nextTitle = isHans ? "本群粤语内联翻译：手动模式（悬停气泡点击右上角「译」，点击切换回自动翻译）" : isYue ? "呢個群嘅粵語內聯翻譯：手動模式（指住氣泡撳右上角「譯」，再撳轉返自動翻譯）" : "本群粵語內聯翻譯：手動模式（懸停氣泡點擊右上角「譯」，點擊切換回自動翻譯）";
        if (transLabel.textContent !== nextLabel) transLabel.textContent = nextLabel;
        if (transBtn.title !== nextTitle) transBtn.title = nextTitle;
      }
      const nextDictLabel = isHans ? "悬浮查词" : "懸浮查詞";
      const nextDictActive = hoverDictEnabled ? "true" : "false";
      const nextDictTitle = hoverDictEnabled ? isHans ? "本页词典悬浮窗：已开启（点击关闭本页悬浮查词）" : isYue ? "呢頁詞典懸浮窗：開緊（撳一下閂咗呢頁懸浮查詞）" : "本頁詞典懸浮窗：已開啟（點擊關閉本頁懸浮查詞）" : isHans ? "本页词典悬浮窗：已关闭（点击恢复悬浮查词）" : isYue ? "呢頁詞典懸浮窗：熄咗（撳一下開返懸浮查詞）" : "本頁詞典懸浮窗：已關閉（點擊恢復懸浮查詞）";
      if (dictLabel.textContent !== nextDictLabel) dictLabel.textContent = nextDictLabel;
      if (dictBtn.getAttribute("data-active") !== nextDictActive) {
        dictBtn.setAttribute("data-active", nextDictActive);
      }
      if (dictBtn.title !== nextDictTitle) dictBtn.title = nextDictTitle;
    }
    update({ mode: "manual", hoverDictEnabled: true, uiLang: "zh-HK" });
    return {
      el: wrap,
      transBtn,
      dictBtn,
      update
    };
  }
  function isTelegramWebHost(hostname) {
    if (!hostname || typeof hostname !== "string") return false;
    const h = hostname.trim().toLowerCase();
    return h === "web.telegram.org" || /^[a-z0-9-]+\.web\.telegram\.org$/.test(h);
  }
  function resolveTelegramTargetLang({
    uiLang = "zh-HK",
    zhScript = "auto",
    contrastTargetLang = "auto"
  } = {}) {
    return resolveContrastTargetLang({ contrastTargetLang, uiLang, zhScript });
  }
  function hashTelegramText(text) {
    const s = String(text || "");
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }
  function isLikelyCantoneseMessage(text, { hasCantoneseDictWord } = {}) {
    if (!text || typeof text !== "string") return false;
    const cleaned = text.replace(/https?:\/\/\S+/gi, " ").replace(/@[a-zA-Z0-9_]+/g, " ").trim();
    if (!cleaned || !CJK_RE.test(cleaned)) return false;
    if (TIER1_CANTONESE_CHAR_RE.test(cleaned)) return true;
    if (TIER2_CANTONESE_PHRASE_RE.test(cleaned)) return true;
    const withoutMandarinHai = cleaned.replace(NON_CANTONESE_HAI_COMPOUNDS_RE, "");
    if (withoutMandarinHai.includes("係")) return true;
    if (!/喇叭|喇嘛|吖啶/u.test(cleaned) && /[吖喇](?:[！!？?。，,~～）)\]\s]|$)/u.test(cleaned)) {
      return true;
    }
    if (typeof hasCantoneseDictWord === "function" && hasCantoneseDictWord(cleaned)) {
      return true;
    }
    return false;
  }
  function extractCleanNodeText(rootEl) {
    if (!rootEl) return "";
    const chunks = [];
    function walk(node) {
      if (!node) return;
      if (node.nodeType === 3) {
        chunks.push(node.nodeValue || "");
        return;
      }
      if (node.nodeType !== 1) return;
      const el = (
        /** @type {Element} */
        node
      );
      if (el.matches && el.matches(EXCLUDED_MESSAGE_SUBTREE_SELECTOR)) return;
      const tag = el.tagName.toLowerCase();
      if (tag === "br") {
        chunks.push("\n");
        return;
      }
      if (tag === "img") {
        const alt = el.getAttribute("alt");
        if (alt) chunks.push(alt);
        return;
      }
      const isBlock = tag === "p" || tag === "div";
      if (isBlock && chunks.length > 0 && !chunks[chunks.length - 1].endsWith("\n")) {
        chunks.push("\n");
      }
      for (let child = el.firstChild; child; child = child.nextSibling) {
        walk(child);
      }
      if (isBlock && chunks.length > 0 && !chunks[chunks.length - 1].endsWith("\n")) {
        chunks.push("\n");
      }
    }
    for (let child = rootEl.firstChild; child; child = child.nextSibling) {
      walk(child);
    }
    return chunks.join("").replace(/\r\n?/g, "\n").split("\n").map((line) => line.replace(/[ \t\u00a0]+$/g, "").replace(/^[ \t\u00a0]+/g, "")).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  function extractTelegramMessagePayload(bubbleEl) {
    if (!bubbleEl || bubbleEl.nodeType !== 1) return null;
    if (bubbleEl.closest && bubbleEl.closest(EXCLUDED_BUBBLE_ANCESTORS_SELECTOR)) {
      return null;
    }
    if (bubbleEl.classList.contains("service") || bubbleEl.classList.contains("is-service") || bubbleEl.classList.contains("action-message")) {
      return null;
    }
    if (bubbleEl.classList.contains("bubble") && bubbleEl.hasAttribute("data-mid")) {
      const messageId = bubbleEl.getAttribute("data-mid") || "";
      const msgContainer = bubbleEl.querySelector(".bubble-content .message, .message");
      if (!msgContainer) return null;
      const text = extractCleanNodeText(msgContainer);
      if (!text) return null;
      const replyNode = bubbleEl.querySelector(".reply .reply-subtitle, .reply");
      const replyText = replyNode ? (replyNode.textContent || "").replace(/\s+/g, " ").trim() : "";
      const hoverHost = bubbleEl.querySelector(".bubble-content") || bubbleEl;
      return {
        variant: "k",
        messageId,
        isOutgoing: bubbleEl.classList.contains("is-out"),
        text,
        replyText,
        msgContainer,
        hoverHost
      };
    }
    if (bubbleEl.classList.contains("Message") && bubbleEl.hasAttribute("data-message-id")) {
      const messageId = bubbleEl.getAttribute("data-message-id") || "";
      const msgContainer = bubbleEl.querySelector(".content-inner .text-content, .text-content");
      if (!msgContainer) return null;
      const text = extractCleanNodeText(msgContainer);
      if (!text) return null;
      const replyNode = bubbleEl.querySelector(".EmbeddedMessage .message-text, .EmbeddedMessage");
      const replyText = replyNode ? (replyNode.textContent || "").replace(/\s+/g, " ").trim() : "";
      const hoverHost = bubbleEl.querySelector(".content-inner, .message-content") || bubbleEl;
      return {
        variant: "a",
        messageId,
        isOutgoing: bubbleEl.classList.contains("own"),
        text,
        replyText,
        msgContainer,
        hoverHost
      };
    }
    return null;
  }
  function unwrapTelegramOriginalNodes(containerEl) {
    if (!containerEl || !containerEl.querySelectorAll) return;
    containerEl.querySelectorAll(".jhk-tg-orig-content").forEach((wrap) => {
      const parent = wrap.parentNode;
      if (!parent) return;
      while (wrap.firstChild) {
        parent.insertBefore(wrap.firstChild, wrap);
      }
      parent.removeChild(wrap);
      if (typeof parent.normalize === "function") parent.normalize();
    });
  }
  function wrapTelegramOriginalNodes(msgContainer, transEl) {
    if (!msgContainer || msgContainer.querySelector(":scope > .jhk-tg-orig-content")) return;
    const doc = msgContainer.ownerDocument;
    const origWrap = doc.createElement("span");
    origWrap.className = "jhk-tg-orig-content";
    origWrap.setAttribute("data-jhk-tg-orig", "1");
    const toWrap = [];
    for (let node = msgContainer.firstChild; node && node !== transEl; node = node.nextSibling) {
      if (node.nodeType === 1) {
        const el = (
          /** @type {Element} */
          node
        );
        if (el.matches && el.matches(INSERT_BEFORE_META_SELECTOR)) break;
        if (el.hasAttribute && el.hasAttribute("data-jhk-tg-ui")) continue;
      }
      toWrap.push(node);
    }
    if (toWrap.length === 0) return;
    msgContainer.insertBefore(origWrap, toWrap[0]);
    for (const n of toWrap) {
      origWrap.appendChild(n);
    }
  }
  function renderTelegramTranslation(bubbleEl, payload, { status = "done", translation = "", textHash = "", displayMode = "below" } = {}) {
    const resolvedPayload = payload || extractTelegramMessagePayload(bubbleEl);
    if (!resolvedPayload || !resolvedPayload.msgContainer) return null;
    const isReplace = displayMode === "replace";
    const { msgContainer } = resolvedPayload;
    const doc = msgContainer.ownerDocument;
    let transEl = msgContainer.querySelector(":scope > .jhk-tg-trans");
    if (!transEl) {
      transEl = doc.createElement("span");
      transEl.className = "jhk-tg-trans notranslate";
      transEl.setAttribute("translate", "no");
      transEl.setAttribute("data-jhk-tg-ui", "1");
      const dividerEl = doc.createElement("span");
      dividerEl.className = "jhk-tg-trans-divider";
      dividerEl.setAttribute("data-jhk-tg-ui", "1");
      const textEl = doc.createElement("span");
      textEl.className = "jhk-tg-trans-text";
      textEl.setAttribute("data-jhk-tg-ui", "1");
      transEl.appendChild(dividerEl);
      transEl.appendChild(textEl);
      const children = Array.from(msgContainer.children);
      const anchor = children.find(
        (ch) => ch !== transEl && ch.matches && ch.matches(INSERT_BEFORE_META_SELECTOR)
      );
      if (anchor) {
        msgContainer.insertBefore(transEl, anchor);
      } else {
        msgContainer.appendChild(transEl);
      }
    }
    transEl.setAttribute("data-status", status);
    if (textHash) {
      transEl.setAttribute("data-jhk-tg-hash", textHash);
    }
    const textSpan = transEl.querySelector(".jhk-tg-trans-text");
    if (textSpan) {
      textSpan.textContent = status === "loading" ? "粵譯中…" : String(translation || "");
    }
    if (isReplace) {
      if (status === "loading") {
        if (bubbleEl) bubbleEl.setAttribute("data-jhk-tg-display", "loading-replace");
      } else {
        wrapTelegramOriginalNodes(msgContainer, transEl);
        if (bubbleEl) bubbleEl.setAttribute("data-jhk-tg-display", "replace");
      }
    } else {
      unwrapTelegramOriginalNodes(msgContainer);
      if (bubbleEl) bubbleEl.setAttribute("data-jhk-tg-display", "below");
    }
    if (bubbleEl) {
      bubbleEl.setAttribute("data-jhk-tg-translated", status === "done" ? "1" : "loading");
    }
    return transEl;
  }
  function removeTelegramTranslation(bubbleEl) {
    if (!bubbleEl || !bubbleEl.querySelectorAll) return;
    unwrapTelegramOriginalNodes(bubbleEl);
    bubbleEl.querySelectorAll(".jhk-tg-trans").forEach((el) => el.remove());
    bubbleEl.removeAttribute("data-jhk-tg-translated");
    bubbleEl.removeAttribute("data-jhk-tg-display");
  }
  function createTelegramTranslationCache(maxEntries = 600) {
    const limit = Math.max(1, Number(maxEntries) || 600);
    const map = /* @__PURE__ */ new Map();
    return {
      get(key) {
        if (!map.has(key)) return null;
        const val = map.get(key);
        map.delete(key);
        map.set(key, val);
        return val;
      },
      set(key, value) {
        if (!key || typeof value !== "string" || !value) return;
        if (map.has(key)) map.delete(key);
        map.set(key, value);
        if (map.size > limit) {
          const oldestKey = map.keys().next().value;
          map.delete(oldestKey);
        }
      },
      clear() {
        map.clear();
      },
      get size() {
        return map.size;
      }
    };
  }
  function createTelegramBatchScheduler({
    batchWindowMs = 120,
    maxBatchSize = 6,
    translateBatch
  } = {}) {
    const queueMap = /* @__PURE__ */ new Map();
    const inFlightMap = /* @__PURE__ */ new Map();
    let timer = null;
    async function flush() {
      timer = null;
      if (queueMap.size === 0) return;
      const entries = Array.from(queueMap.entries());
      queueMap.clear();
      for (let offset = 0; offset < entries.length; offset += maxBatchSize) {
        const slice = entries.slice(offset, offset + maxBatchSize);
        const batchItems = slice.map(([key, record]) => ({
          id: key,
          text: record.item.text,
          replyContext: record.item.replyContext || "",
          glossaryHints: record.item.glossaryHints || []
        }));
        const batchPromise = (async () => {
          const resultMap = await translateBatch(batchItems);
          return resultMap || {};
        })();
        for (const [key, record] of slice) {
          const itemPromise = batchPromise.then((resMap) => {
            const val = resMap && typeof resMap[key] === "string" ? resMap[key].trim() : "";
            record.resolvers.forEach((r) => r(val));
            return val;
          }).catch((err) => {
            record.rejecters.forEach((rej) => rej(err));
            throw err;
          }).finally(() => {
            inFlightMap.delete(key);
          });
          inFlightMap.set(key, itemPromise);
        }
      }
    }
    return {
      enqueue(item) {
        const key = item && item.key;
        if (!key) return Promise.resolve("");
        if (inFlightMap.has(key)) return inFlightMap.get(key);
        return new Promise((resolve, reject) => {
          const existing = queueMap.get(key);
          if (existing) {
            existing.resolvers.push(resolve);
            existing.rejecters.push(reject);
          } else {
            queueMap.set(key, {
              item,
              resolvers: [resolve],
              rejecters: [reject]
            });
          }
          if (!timer) {
            timer = setTimeout(flush, batchWindowMs);
          }
        });
      },
      cancelPending() {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        for (const [, record] of queueMap) {
          record.resolvers.forEach((r) => r(""));
        }
        queueMap.clear();
      }
    };
  }
  function extractCantoneseGlossaryHints(text, dictionary, maxHints = 5) {
    if (!text || !dictionary || typeof dictionary !== "object") return [];
    const chars = Array.from(text);
    const seen2 = /* @__PURE__ */ new Set();
    const hints = [];
    for (let i = 0; i < chars.length && hints.length < maxHints; ) {
      if (!CJK_RE.test(chars[i])) {
        i++;
        continue;
      }
      let matchedLen = 0;
      for (let len = Math.min(5, chars.length - i); len >= 2; len--) {
        const word = chars.slice(i, i + len).join("");
        const entry = dictionary[word];
        if (!entry || isMandarinBridgeEntry(entry)) continue;
        matchedLen = len;
        if (seen2.has(word)) break;
        const firstDef = entry.entries?.[0]?.defs?.[0];
        const yueGloss = firstDef?.yue ? String(firstDef.yue).replace(/\s+/g, " ").trim() : "";
        const engGloss = firstDef?.eng ? String(firstDef.eng).replace(/\s+/g, " ").trim() : Array.isArray(entry.english) && entry.english[0] ? String(entry.english[0]).trim() : "";
        if (/^\[(?:國|国|普通話|普通话|Mandarin)\]/i.test(yueGloss) || /^\[(?:Mandarin)\]/i.test(engGloss)) {
          continue;
        }
        if (yueGloss || engGloss) {
          seen2.add(word);
          const summary = [yueGloss, engGloss].filter(Boolean).join(" / ").slice(0, 80);
          hints.push(`${word}: ${summary}`);
        }
        break;
      }
      i += matchedLen || 1;
    }
    return hints;
  }
  function detectActiveChatId(doc, loc) {
    const activeChatK = doc.querySelector(".chat.active[data-peer-id], .chat[data-peer-id]");
    if (activeChatK) {
      const peerId = activeChatK.getAttribute("data-peer-id");
      if (peerId) return `peer:${peerId}`;
    }
    const peerTitleK = doc.querySelector(".chat.active .topbar .peer-title, .topbar .peer-title");
    const hash = (loc && loc.hash ? String(loc.hash).trim() : "").replace(/^#/, "");
    if (hash) return `hash:${hash}`;
    if (peerTitleK && peerTitleK.textContent) {
      return `title:${peerTitleK.textContent.trim().slice(0, 48)}`;
    }
    const titleA = doc.querySelector(".MiddleHeader .fullName, .MiddleHeader h3");
    if (titleA && titleA.textContent) {
      return `title:${titleA.textContent.trim().slice(0, 48)}`;
    }
    return "default";
  }
  function resolveTelegramChatMode(saved) {
    return saved === "auto" ? "auto" : "manual";
  }
  function loadChatModesMap() {
    try {
      const raw = window.localStorage.getItem(STORAGE_CHAT_MODES_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (e) {
      return {};
    }
  }
  function saveChatMode(chatId, mode) {
    try {
      const map = loadChatModesMap();
      map[chatId] = mode;
      const keys = Object.keys(map);
      if (keys.length > 200) {
        delete map[keys[0]];
      }
      window.localStorage.setItem(STORAGE_CHAT_MODES_KEY, JSON.stringify(map));
    } catch (e) {
    }
  }
  function loadHoverDictPref() {
    try {
      return window.localStorage.getItem(STORAGE_HOVER_DICT_KEY) !== "0";
    } catch (e) {
      return true;
    }
  }
  function saveHoverDictPref(active2) {
    try {
      window.localStorage.setItem(STORAGE_HOVER_DICT_KEY, active2 ? "1" : "0");
    } catch (e) {
    }
  }
  function injectTelegramStyles(doc) {
    if (doc.getElementById(STYLE_ID2)) return;
    const style = doc.createElement("style");
    style.id = STYLE_ID2;
    style.textContent = `
    .bubble .bubble-content,
    .Message .content-inner,
    .Message .message-content {
      position: relative;
    }
    .jhk-tg-trans {
      display: inline;
      white-space: normal;
      font-size: 0.91em;
      line-height: 1.42;
      color: inherit;
    }
    .jhk-tg-trans-divider {
      display: block;
      height: 0;
      margin: 5px 0 4px;
      border-top: 1px dashed rgba(145, 155, 170, 0.3);
    }
    .bubble.is-out .jhk-tg-trans-divider,
    .Message.own .jhk-tg-trans-divider {
      border-top-color: currentColor;
      opacity: 0.25;
    }
    .jhk-tg-trans-text {
      display: inline;
      white-space: pre-wrap;
      word-break: break-word;
      opacity: 0.8;
    }
    .jhk-tg-trans[data-status="loading"] .jhk-tg-trans-text {
      opacity: 0.5;
      font-size: 0.92em;
    }
    /* 直接覆蓋原文模式（replace）：載入中保持原文不閃白，完成後隱藏原文並以原生正文字號呈現譯文 */
    [data-jhk-tg-display="loading-replace"] .jhk-tg-trans {
      display: none !important;
    }
    [data-jhk-tg-display="replace"] .jhk-tg-orig-content {
      display: none !important;
    }
    [data-jhk-tg-display="replace"] .jhk-tg-trans {
      font-size: 1em;
      line-height: inherit;
    }
    [data-jhk-tg-display="replace"] .jhk-tg-trans-divider {
      display: none !important;
    }
    [data-jhk-tg-display="replace"] .jhk-tg-trans-text {
      opacity: 1;
    }
    /* 頂欄兩個獨立開關容器：完全透明、無共用外框，避免滑塊感 */
    .jhk-tg-toolbar {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 0;
      margin-right: 8px;
      background: transparent;
      border: none;
      color: var(--primary-text-color, inherit);
      flex-shrink: 0;
      user-select: none;
    }
    .jhk-tg-switch-btn {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 28px;
      padding: 0 10px;
      border-radius: 8px;
      border: 1px solid color-mix(in srgb, currentColor 11%, transparent);
      outline: none !important;
      box-shadow: none !important;
      background: transparent;
      color: inherit;
      font-family: inherit;
      font-size: 12px;
      font-weight: 500;
      letter-spacing: 0.01em;
      line-height: 1;
      cursor: pointer;
      user-select: none;
      white-space: nowrap;
      box-sizing: border-box;
      -webkit-tap-highlight-color: transparent;
      transition: background 0.15s ease, border-color 0.15s ease, opacity 0.15s ease;
    }
    .jhk-tg-switch-btn:focus,
    .jhk-tg-switch-btn:focus-visible,
    .jhk-tg-switch-btn:active {
      outline: none !important;
      box-shadow: none !important;
    }
    .jhk-tg-switch-btn svg {
      flex-shrink: 0;
      display: block;
    }
    .jhk-tg-switch-btn .jhk-tg-icon-slash {
      display: none;
    }
    /* 獨立開關 1：自動翻譯 vs 手動 */
    .jhk-tg-btn-trans[data-mode="auto"] {
      background: color-mix(in srgb, currentColor 11%, transparent);
      border-color: color-mix(in srgb, currentColor 22%, transparent);
      opacity: 0.96;
    }
    .jhk-tg-btn-trans[data-mode="manual"] {
      background: transparent;
      border-color: color-mix(in srgb, currentColor 12%, transparent);
      opacity: 0.68;
    }
    /* 獨立開關 2：本頁懸浮查詞 開 vs 關 */
    .jhk-tg-btn-dict[data-active="true"] {
      background: color-mix(in srgb, currentColor 11%, transparent);
      border-color: color-mix(in srgb, currentColor 22%, transparent);
      opacity: 0.96;
    }
    .jhk-tg-btn-dict[data-active="false"] {
      background: transparent;
      border-color: color-mix(in srgb, currentColor 10%, transparent);
      opacity: 0.46;
    }
    .jhk-tg-btn-dict[data-active="false"] .jhk-tg-icon-slash {
      display: block;
    }
    .jhk-tg-switch-btn:hover {
      background: color-mix(in srgb, currentColor 16%, transparent);
      border-color: color-mix(in srgb, currentColor 28%, transparent);
      opacity: 1;
    }
    /* 氣泡右上角按需「譯 / 收起」膠囊：保持原右上角位置（避開左下角 Telegram 愛心回應），並禁用藍色聚焦框 */
    .jhk-tg-hover-btn {
      position: absolute;
      top: -9px;
      right: 8px;
      z-index: 6;
      height: 19px;
      padding: 0 7px;
      border-radius: 999px;
      border: 1px solid rgba(145, 150, 160, 0.28);
      background: rgba(34, 34, 38, 0.92);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      color: rgba(255, 255, 255, 0.88);
      font-family: inherit;
      font-size: 11px;
      font-weight: 500;
      line-height: 17px;
      white-space: nowrap;
      cursor: pointer;
      user-select: none;
      outline: none !important;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.2);
      -webkit-tap-highlight-color: transparent;
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.14s ease, transform 0.14s ease;
    }
    html:not(.night):not(.theme-dark) .jhk-tg-hover-btn {
      background: rgba(255, 255, 255, 0.94);
      color: rgba(24, 28, 34, 0.84);
      border-color: rgba(0, 0, 0, 0.12);
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.08);
    }
    .jhk-tg-hover-btn:focus,
    .jhk-tg-hover-btn:focus-visible,
    .jhk-tg-hover-btn:active {
      outline: none !important;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.2) !important;
    }
    .bubble:hover .jhk-tg-hover-btn,
    .Message:hover .jhk-tg-hover-btn {
      opacity: 0.92;
      pointer-events: auto;
    }
    .jhk-tg-hover-btn:hover {
      opacity: 1 !important;
      transform: translateY(-1px);
    }
    html[data-jhk-tg-mode="off"] .jhk-tg-hover-btn {
      display: none !important;
    }
  `;
    (doc.head || doc.documentElement).appendChild(style);
  }
  function initTelegramEnhancer({
    isExtensionEnabled = () => true,
    getUiLang = () => "zh-HK",
    getZhScript = () => "auto",
    getContrastTargetLang = () => "auto",
    getParagraphTransEngine = () => "bing",
    getParagraphTransMode = () => "below",
    getDictionary = () => null,
    hasCantoneseDictWord,
    onHoverPopupChange
  } = {}) {
    if (typeof window === "undefined" || !isTelegramWebHost(window.location.hostname)) {
      return null;
    }
    let enabled = Boolean(isExtensionEnabled());
    let hoverDictEnabled = loadHoverDictPref();
    const cache = createTelegramTranslationCache(600);
    const skipCache = /* @__PURE__ */ new Map();
    const observedBubbles = /* @__PURE__ */ new WeakSet();
    const dwellTimers = /* @__PURE__ */ new WeakMap();
    let visibleBubbles = /* @__PURE__ */ new Set();
    let mutationScanTimer = null;
    let pendingFullScan = false;
    let pendingHeaderCheck = false;
    const dirtyBubbles = /* @__PURE__ */ new Set();
    let headerToolbar = null;
    let domWriteDepth = 0;
    let cachedChatMode = null;
    let lastHoveredBubble = null;
    function withInternalDomWrite(fn) {
      domWriteDepth++;
      try {
        return fn();
      } finally {
        domWriteDepth--;
      }
    }
    function setSkipCache(key, expireAtMs) {
      if (!key) return;
      if (skipCache.has(key)) skipCache.delete(key);
      skipCache.set(key, expireAtMs);
      if (skipCache.size > 600) {
        const oldestKey = skipCache.keys().next().value;
        skipCache.delete(oldestKey);
      }
    }
    const scheduler = createTelegramBatchScheduler({
      batchWindowMs: 120,
      maxBatchSize: 6,
      translateBatch: (items) => {
        const targetLang = resolveTelegramTargetLang({
          uiLang: getUiLang(),
          zhScript: getZhScript(),
          contrastTargetLang: getContrastTargetLang()
        });
        const engine = getParagraphTransEngine() === "ai" ? "ai" : "bing";
        return new Promise((resolve) => {
          try {
            chrome.runtime.sendMessage(
              {
                action: "translateTelegramBatch",
                items,
                targetLang,
                engine
              },
              (resp) => {
                if (chrome.runtime.lastError || !resp || !resp.success) {
                  resolve({});
                  return;
                }
                resolve(resp.translations || {});
              }
            );
          } catch (e) {
            resolve({});
          }
        });
      }
    });
    function computeCurrentChatMode() {
      const chatId = detectActiveChatId(document, window.location);
      const map = loadChatModesMap();
      return resolveTelegramChatMode(map[chatId]);
    }
    function getCurrentChatMode() {
      if (cachedChatMode === null) {
        cachedChatMode = computeCurrentChatMode();
      }
      return cachedChatMode;
    }
    function syncModeAttribute(mode) {
      const nextVal = enabled ? mode : "off";
      if (document.documentElement.getAttribute("data-jhk-tg-mode") !== nextVal) {
        withInternalDomWrite(() => {
          document.documentElement.setAttribute("data-jhk-tg-mode", nextVal);
        });
      }
    }
    function updateHeaderButtonUI() {
      const mode = getCurrentChatMode();
      syncModeAttribute(mode);
      if (!headerToolbar) return;
      const nextDisplay = enabled ? "inline-flex" : "none";
      withInternalDomWrite(() => {
        if (headerToolbar.el.style.display !== nextDisplay) {
          headerToolbar.el.style.display = nextDisplay;
        }
        headerToolbar.update({ mode, hoverDictEnabled, uiLang: getUiLang() });
      });
    }
    function ensureHeaderToggleMounted() {
      if (!enabled) {
        if (headerToolbar) {
          withInternalDomWrite(() => {
            headerToolbar.el.style.display = "none";
          });
        }
        return;
      }
      const hostBar = document.querySelector(".chat.active .topbar .chat-info-container .chat-utils") || document.querySelector(".topbar .chat-info-container .chat-utils") || document.querySelector(".MiddleHeader .HeaderActions") || document.querySelector(".MiddleHeader .header-tools");
      if (!hostBar) return;
      if (!headerToolbar || !headerToolbar.el.isConnected || headerToolbar.el.parentElement !== hostBar) {
        withInternalDomWrite(() => {
          if (headerToolbar && headerToolbar.el.parentElement) headerToolbar.el.remove();
          headerToolbar = buildTelegramHeaderToolbar(document, {
            onCycleMode: () => {
              const chatId = detectActiveChatId(document, window.location);
              const cur = computeCurrentChatMode();
              const next = cur === "auto" ? "manual" : "auto";
              cachedChatMode = next;
              saveChatMode(chatId, next);
              updateHeaderButtonUI();
              if (next === "manual") {
                scheduler.cancelPending();
                clearAutoRenderedTranslations();
              } else {
                scanChatBubbles();
              }
            },
            onToggleHoverDict: () => {
              hoverDictEnabled = !hoverDictEnabled;
              saveHoverDictPref(hoverDictEnabled);
              updateHeaderButtonUI();
              if (typeof onHoverPopupChange === "function") {
                onHoverPopupChange(hoverDictEnabled);
              }
            }
          });
          hostBar.insertBefore(headerToolbar.el, hostBar.firstChild);
        });
      }
      updateHeaderButtonUI();
    }
    function makeCacheKey(text) {
      const targetLang = resolveTelegramTargetLang({
        uiLang: getUiLang(),
        zhScript: getZhScript(),
        contrastTargetLang: getContrastTargetLang()
      });
      const engine = getParagraphTransEngine() === "ai" ? "ai" : "bing";
      return `${targetLang}|${engine}|${hashTelegramText(text)}`;
    }
    function ensureBubbleHoverButton(bubbleEl, payload) {
      if (!payload || !payload.hoverHost || !CJK_RE.test(payload.text)) return;
      const host = payload.hoverHost;
      if (host.querySelector(":scope > .jhk-tg-hover-btn")) {
        syncBubbleHoverButtonLabel(bubbleEl);
        return;
      }
      withInternalDomWrite(() => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "jhk-tg-hover-btn notranslate";
        btn.setAttribute("translate", "no");
        btn.setAttribute("data-jhk-tg-ui", "1");
        btn.textContent = bubbleEl.getAttribute("data-jhk-tg-translated") === "1" ? "收起" : "譯";
        btn.title = "JHK 粵語翻譯此訊息";
        btn.addEventListener("mousedown", (e) => {
          e.preventDefault();
          e.stopPropagation();
        });
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          e.preventDefault();
          if (bubbleEl.getAttribute("data-jhk-tg-translated") === "1") {
            withInternalDomWrite(() => {
              removeTelegramTranslation(bubbleEl);
              bubbleEl.removeAttribute("data-jhk-tg-manual");
              bubbleEl.setAttribute("data-jhk-tg-dismissed", "1");
            });
            syncBubbleHoverButtonLabel(bubbleEl);
          } else {
            withInternalDomWrite(() => {
              bubbleEl.removeAttribute("data-jhk-tg-dismissed");
              bubbleEl.setAttribute("data-jhk-tg-manual", "1");
            });
            translateBubble(bubbleEl, { forceManual: true });
          }
        });
        host.appendChild(btn);
      });
    }
    function resolveDisplayMode() {
      return getParagraphTransMode() === "replace" ? "replace" : "below";
    }
    function syncBubbleHoverButtonLabel(bubbleEl) {
      if (!bubbleEl) return;
      const btn = bubbleEl.querySelector(".jhk-tg-hover-btn");
      if (!btn) return;
      const isDone = bubbleEl.getAttribute("data-jhk-tg-translated") === "1";
      const isReplaced = bubbleEl.getAttribute("data-jhk-tg-display") === "replace";
      const isHans = String(getUiLang() || "").toLowerCase() === "zh-cn" || String(getUiLang() || "").toLowerCase() === "zh-hans";
      const nextText = isDone ? isReplaced ? "原文" : "收起" : isHans ? "译" : "譯";
      const nextTitle = isDone ? isReplaced ? isHans ? "点击切换回粤语原文" : "點擊切換回粵語原文" : isHans ? "收起译文" : "收起譯文" : isHans ? "JHK 粤语翻译此消息" : "JHK 粵語翻譯此訊息";
      if (btn.textContent !== nextText || btn.title !== nextTitle) {
        withInternalDomWrite(() => {
          if (btn.textContent !== nextText) btn.textContent = nextText;
          if (btn.title !== nextTitle) btn.title = nextTitle;
        });
      }
    }
    async function translateBubble(bubbleEl, { forceManual = false } = {}) {
      if (!enabled || !bubbleEl || !bubbleEl.isConnected) return;
      const mode = getCurrentChatMode();
      if (mode === "off") return;
      if (!forceManual && mode !== "auto") return;
      if (!forceManual && bubbleEl.getAttribute("data-jhk-tg-dismissed") === "1") return;
      if (!forceManual && isOutgoingBubbleFast(bubbleEl)) return;
      const payload = extractTelegramMessagePayload(bubbleEl);
      if (!payload) return;
      if (!forceManual && payload.isOutgoing) return;
      const textHash = hashTelegramText(payload.text);
      const displayMode = resolveDisplayMode();
      const existing = payload.msgContainer.querySelector(":scope > .jhk-tg-trans");
      if (existing && existing.getAttribute("data-jhk-tg-hash") === textHash) {
        const existingStatus = existing.getAttribute("data-status");
        if (existingStatus === "loading") return;
        if (existingStatus === "done" && bubbleEl.getAttribute("data-jhk-tg-display") === displayMode) {
          return;
        }
      }
      const cacheKey = makeCacheKey(payload.text);
      if (!forceManual) {
        const skipUntil = skipCache.get(cacheKey);
        if (skipUntil && Date.now() < skipUntil) return;
      }
      if (!forceManual && !isLikelyCantoneseMessage(payload.text, { hasCantoneseDictWord })) {
        setSkipCache(cacheKey, Infinity);
        return;
      }
      const cached = cache.get(cacheKey);
      if (cached) {
        if (!forceManual && cached.trim() === payload.text.trim()) {
          setSkipCache(cacheKey, Infinity);
          return;
        }
        withInternalDomWrite(() => {
          renderTelegramTranslation(bubbleEl, payload, {
            status: "done",
            translation: cached,
            textHash,
            displayMode
          });
        });
        syncBubbleHoverButtonLabel(bubbleEl);
        return;
      }
      withInternalDomWrite(() => {
        renderTelegramTranslation(bubbleEl, payload, {
          status: "loading",
          translation: "",
          textHash,
          displayMode
        });
      });
      const dict = getDictionary();
      const engine = getParagraphTransEngine() === "ai" ? "ai" : "bing";
      const glossaryHints = engine === "ai" && dict ? extractCantoneseGlossaryHints(payload.text, dict, 5) : [];
      try {
        const translated = await scheduler.enqueue({
          key: cacheKey,
          text: payload.text,
          replyContext: payload.replyText,
          glossaryHints
        });
        if (!bubbleEl.isConnected || !enabled || getCurrentChatMode() === "off") {
          withInternalDomWrite(() => removeTelegramTranslation(bubbleEl));
          return;
        }
        if (!translated) {
          setSkipCache(cacheKey, Date.now() + 3e4);
          withInternalDomWrite(() => removeTelegramTranslation(bubbleEl));
          syncBubbleHoverButtonLabel(bubbleEl);
          return;
        }
        if (!forceManual && translated.trim() === payload.text.trim()) {
          setSkipCache(cacheKey, Infinity);
          withInternalDomWrite(() => removeTelegramTranslation(bubbleEl));
          syncBubbleHoverButtonLabel(bubbleEl);
          return;
        }
        cache.set(cacheKey, translated);
        const freshPayload = extractTelegramMessagePayload(bubbleEl);
        if (freshPayload && hashTelegramText(freshPayload.text) === textHash) {
          withInternalDomWrite(() => {
            renderTelegramTranslation(bubbleEl, freshPayload, {
              status: "done",
              translation: translated,
              textHash,
              displayMode: resolveDisplayMode()
            });
          });
          syncBubbleHoverButtonLabel(bubbleEl);
        }
      } catch (e) {
        setSkipCache(cacheKey, Date.now() + 3e4);
        withInternalDomWrite(() => removeTelegramTranslation(bubbleEl));
        syncBubbleHoverButtonLabel(bubbleEl);
      }
    }
    const intersectionObserver = typeof IntersectionObserver !== "undefined" ? new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const bubbleEl = entry.target;
          if (entry.isIntersecting) {
            visibleBubbles.add(bubbleEl);
            if (!enabled || getCurrentChatMode() !== "auto" || isOutgoingBubbleFast(bubbleEl)) {
              continue;
            }
            const payload = extractTelegramMessagePayload(bubbleEl);
            if (payload && !payload.isOutgoing) {
              const cached = cache.get(makeCacheKey(payload.text));
              if (cached) {
                translateBubble(bubbleEl, { forceManual: false });
                continue;
              }
            }
            const prevTimer = dwellTimers.get(bubbleEl);
            if (prevTimer) clearTimeout(prevTimer);
            const t = setTimeout(() => {
              dwellTimers.delete(bubbleEl);
              if (visibleBubbles.has(bubbleEl)) {
                translateBubble(bubbleEl, { forceManual: false });
              }
            }, 150);
            dwellTimers.set(bubbleEl, t);
          } else {
            visibleBubbles.delete(bubbleEl);
            const prevTimer = dwellTimers.get(bubbleEl);
            if (prevTimer) {
              clearTimeout(prevTimer);
              dwellTimers.delete(bubbleEl);
            }
          }
        }
      },
      { rootMargin: "80px 0px 80px 0px", threshold: 0.05 }
    ) : null;
    function registerBubble(bubbleEl) {
      if (!bubbleEl || bubbleEl.nodeType !== 1) return;
      if (bubbleEl.closest && bubbleEl.closest(EXCLUDED_BUBBLE_ANCESTORS_SELECTOR)) return;
      if (getCurrentChatMode() === "auto" && isOutgoingBubbleFast(bubbleEl) && !bubbleEl.querySelector(".jhk-tg-trans")) {
        if (!observedBubbles.has(bubbleEl)) {
          observedBubbles.add(bubbleEl);
          if (intersectionObserver) intersectionObserver.observe(bubbleEl);
        }
        return;
      }
      const payload = extractTelegramMessagePayload(bubbleEl);
      if (!payload) return;
      const existing = payload.msgContainer.querySelector(":scope > .jhk-tg-trans");
      if (existing) {
        const currentHash = hashTelegramText(payload.text);
        if (existing.getAttribute("data-jhk-tg-hash") !== currentHash) {
          withInternalDomWrite(() => removeTelegramTranslation(bubbleEl));
          syncBubbleHoverButtonLabel(bubbleEl);
          if (visibleBubbles.has(bubbleEl)) {
            translateBubble(bubbleEl, { forceManual: false });
          }
        }
      }
      if (!observedBubbles.has(bubbleEl)) {
        observedBubbles.add(bubbleEl);
        if (intersectionObserver) {
          intersectionObserver.observe(bubbleEl);
        } else {
          translateBubble(bubbleEl, { forceManual: false });
        }
      } else if ((visibleBubbles.has(bubbleEl) || !intersectionObserver) && !existing) {
        translateBubble(bubbleEl, { forceManual: false });
      }
    }
    let hasTrackedActivate = false;
    function scanChatBubbles() {
      if (!enabled) return;
      cachedChatMode = computeCurrentChatMode();
      withInternalDomWrite(() => injectTelegramStyles(document));
      ensureHeaderToggleMounted();
      const bubbles = document.querySelectorAll(BUBBLE_SELECTOR);
      if (bubbles.length > 0 && !hasTrackedActivate) {
        hasTrackedActivate = true;
        trackContentEvent("site_enhancer", { site: "telegram", action: "activate" });
      }
      bubbles.forEach((b) => registerBubble(b));
    }
    function clearAllRenderedTranslations() {
      withInternalDomWrite(() => {
        unwrapTelegramOriginalNodes(document);
        document.querySelectorAll(".jhk-tg-trans").forEach((el) => el.remove());
        document.querySelectorAll("[data-jhk-tg-translated], [data-jhk-tg-display]").forEach((el) => {
          el.removeAttribute("data-jhk-tg-translated");
          el.removeAttribute("data-jhk-tg-display");
          el.removeAttribute("data-jhk-tg-manual");
          syncBubbleHoverButtonLabel(el);
        });
      });
    }
    function clearAutoRenderedTranslations() {
      withInternalDomWrite(() => {
        document.querySelectorAll("[data-jhk-tg-translated]").forEach((el) => {
          if (el.getAttribute("data-jhk-tg-manual") === "1") return;
          removeTelegramTranslation(el);
          syncBubbleHoverButtonLabel(el);
        });
      });
    }
    function flushScheduledScan() {
      mutationScanTimer = null;
      if (!enabled) return;
      const doFull = pendingFullScan;
      const doHeader = pendingHeaderCheck;
      pendingFullScan = false;
      pendingHeaderCheck = false;
      if (doFull) {
        dirtyBubbles.clear();
        scanChatBubbles();
        return;
      }
      cachedChatMode = computeCurrentChatMode();
      if (doHeader || !headerToolbar || !headerToolbar.el.isConnected) {
        ensureHeaderToggleMounted();
      }
      if (dirtyBubbles.size > 0) {
        const batch = Array.from(dirtyBubbles);
        dirtyBubbles.clear();
        for (const b of batch) {
          if (b && b.isConnected) registerBubble(b);
        }
      }
    }
    function scheduleFlush() {
      if (!enabled || mutationScanTimer) return;
      mutationScanTimer = setTimeout(flushScheduledScan, 120);
    }
    function scheduleFullScan() {
      if (!enabled) return;
      pendingFullScan = true;
      scheduleFlush();
    }
    document.addEventListener(
      "mouseover",
      (e) => {
        if (!enabled || getCurrentChatMode() === "off") return;
        const target = e.target;
        const bubbleEl = target && target.closest ? target.closest(BUBBLE_SELECTOR) : null;
        if (!bubbleEl || bubbleEl === lastHoveredBubble) return;
        lastHoveredBubble = bubbleEl;
        const payload = extractTelegramMessagePayload(bubbleEl);
        if (payload) ensureBubbleHoverButton(bubbleEl, payload);
      },
      true
    );
    const mutationObserver = new MutationObserver((mutations) => {
      if (!enabled || domWriteDepth > 0 || pendingFullScan) return;
      let queued = false;
      for (const m of mutations) {
        if (m.type === "characterData") {
          const parent = m.target && m.target.parentElement;
          if (!parent || parent.closest && parent.closest(IGNORED_MUTATION_SUBTREE_SELECTOR)) continue;
          const bubble = parent.closest ? parent.closest(BUBBLE_SELECTOR) : null;
          if (bubble) {
            dirtyBubbles.add(bubble);
            queued = true;
          }
          continue;
        }
        if (m.type !== "childList") continue;
        const targetEl = m.target && m.target.nodeType === 1 ? m.target : m.target && m.target.parentElement;
        if (targetEl && targetEl.closest && targetEl.closest(IGNORED_MUTATION_SUBTREE_SELECTOR)) continue;
        for (const node of m.addedNodes) {
          if (node.nodeType !== 1) continue;
          const el = (
            /** @type {Element} */
            node
          );
          if (el.matches && el.matches(IGNORED_MUTATION_SUBTREE_SELECTOR)) continue;
          if (el.matches && el.matches(BUBBLE_SELECTOR)) {
            dirtyBubbles.add(el);
            queued = true;
            continue;
          }
          const ancBubble = el.closest ? el.closest(BUBBLE_SELECTOR) : null;
          if (ancBubble) {
            if (el.matches && el.matches(EXCLUDED_MESSAGE_SUBTREE_SELECTOR)) continue;
            dirtyBubbles.add(ancBubble);
            queued = true;
            continue;
          }
          if (el.matches && el.matches(".MiddleHeader, .topbar, .chat-info-container, #MiddleColumn") || el.querySelector && el.querySelector(".MiddleHeader, .topbar")) {
            pendingHeaderCheck = true;
            queued = true;
          }
          if (el.querySelectorAll) {
            const nested = el.querySelectorAll(BUBBLE_SELECTOR);
            if (nested.length > 0) {
              nested.forEach((nb) => dirtyBubbles.add(nb));
              queued = true;
            }
          }
        }
      }
      if (queued) scheduleFlush();
    });
    if (document.body) {
      mutationObserver.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true
      });
    }
    window.addEventListener("hashchange", () => {
      if (enabled) scheduleFullScan();
    });
    if (enabled) {
      scanChatBubbles();
    }
    return {
      setEnabled(nextEnabled) {
        const next = Boolean(nextEnabled);
        if (next === enabled) return;
        enabled = next;
        if (!enabled) {
          if (mutationScanTimer) {
            clearTimeout(mutationScanTimer);
            mutationScanTimer = null;
          }
          pendingFullScan = false;
          pendingHeaderCheck = false;
          dirtyBubbles.clear();
          scheduler.cancelPending();
          clearAllRenderedTranslations();
          if (headerToolbar) {
            withInternalDomWrite(() => {
              headerToolbar.el.style.display = "none";
            });
          }
          syncModeAttribute("off");
        } else {
          scanChatBubbles();
        }
      },
      shouldShowHoverPopup() {
        return hoverDictEnabled;
      },
      refreshTranslations() {
        if (!enabled) return;
        skipCache.clear();
        clearAllRenderedTranslations();
        scanChatBubbles();
      }
    };
  }

  // src/content/paragraph-translate.js
  var CJK_CHAR_GLOBAL_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/gu;
  var KANA_OR_HANGUL_GLOBAL_RE = /[\u3040-\u30ff\uac00-\ud7af]/gu;
  var LATIN_LETTER_GLOBAL_RE = /[A-Za-zÀ-ÖØ-öø-ÿ]/gu;
  var HANT_DISTINCT_SET = new Set(
    "這個們說沒會發對現時東車書長門問間開關國語學體實經進動種樣點從還讓覺認議論設記識證評詞譯試話該請讀課誰調談謝資賽贊贏達遠連遲選際陸陳險隨隱難頁預領題風飛飯館馬驗魚鳥齊龍愛備筆邊標處傳創帶單當導燈遞斷隊爾婦復蓋構購顧觀漢號護懷壞歡環擊繼價堅檢見薦漸講節潔僅驚競舊劇據懼塊虧類禮聯練療臨鄰亂麼夢滅腦盤憑啟簽權勸確熱榮軟殺傷燒紹審聲勝聖師濕詩勢釋視壽輸屬術樹數雙順絲訴雖歲損縮態嘆聽統頭圖團脫灣萬網違圍為維偉衛溫聞穩無務誤習戲細顯憲縣線鄉響項寫興須續懸尋訓訊壓嚴顏厭養藥業葉醫儀藝億憶義異陰銀飲應營擁優憂郵猶與獄譽園員圓緣願躍粵閱運雜載暫擇澤責賊贈戰張漲賬織職執紙質滯鐘終眾晝驟諸囑築專轉賺莊裝壯狀總縱組鑽"
  );
  var HANS_DISTINCT_SET = new Set(
    "这个们说没会发对现时东车书长门问间开关国语学体实经进动种样点从还让觉认议论设记识证评词译试话该请读课谁调谈谢资赛赞赢达远连迟选际陆陈险随隐难页预领题风飞饭馆马验鱼鸟齐龙爱备笔边标处传创带单当导灯递断队尔妇复盖构购顾观汉号护怀坏欢环击继价坚检见荐渐讲节洁仅惊竞旧剧据惧块亏类礼联练疗临邻乱么梦灭脑盘凭启签权劝确热荣软杀伤烧绍审声胜圣师湿诗势释视寿输属术树数双顺丝诉虽岁损缩态叹听统头图团脱湾万网违围为维伟卫温闻稳无务误习戏细显宪县线乡响项写兴须续悬寻训讯压严颜厌养药业叶医仪艺亿忆义异阴银饮应营拥优忧邮犹与狱誉园员圆缘愿跃粤阅运杂载暂择泽责贼赠战张涨账织职执纸质滞钟终众昼骤诸嘱筑专转赚庄装壮状总纵组钻"
  );
  var ALLOWED_TAGS2 = /* @__PURE__ */ new Set([
    "A",
    "B",
    "I",
    "EM",
    "STRONG",
    "SPAN",
    "BR",
    "CODE",
    "SUB",
    "SUP",
    "MARK",
    "U",
    "S",
    "SMALL",
    "DEL",
    "INS",
    "ABBR",
    "WBR",
    "BDI",
    "BDO",
    "Q",
    "CITE",
    "TIME",
    "RUBY",
    "RT",
    "RP"
  ]);
  var DROP_TAGS = /* @__PURE__ */ new Set([
    "SCRIPT",
    "STYLE",
    "IFRAME",
    "OBJECT",
    "EMBED",
    "LINK",
    "META",
    "BASE",
    "FORM",
    "INPUT",
    "TEXTAREA",
    "BUTTON",
    "SELECT",
    "OPTION",
    "SVG",
    "MATH",
    "NOSCRIPT",
    "TEMPLATE",
    "CANVAS",
    "AUDIO",
    "VIDEO",
    "SOURCE",
    "TRACK"
  ]);
  var ALLOWED_ATTRS = { A: /* @__PURE__ */ new Set(["href", "title"]) };
  var EMPTY = /* @__PURE__ */ new Set();
  function isSafeHref(value) {
    const v = (value || "").trim().toLowerCase();
    return !(v.startsWith("javascript:") || v.startsWith("data:") || v.startsWith("vbscript:"));
  }
  function sanitizeTranslatedHtml(html) {
    if (!html) return "";
    const template = document.createElement("template");
    template.innerHTML = html;
    const root = template.content;
    const elements = Array.from(root.querySelectorAll("*"));
    for (const el of elements) {
      if (!root.contains(el)) continue;
      const tag = el.tagName;
      if (DROP_TAGS.has(tag)) {
        el.remove();
        continue;
      }
      if (!ALLOWED_TAGS2.has(tag)) {
        const parent = el.parentNode;
        if (parent) {
          while (el.firstChild) parent.insertBefore(el.firstChild, el);
          parent.removeChild(el);
        }
        continue;
      }
      const allowed = ALLOWED_ATTRS[tag] || EMPTY;
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        if (!allowed.has(name) || name === "href" && !isSafeHref(attr.value)) {
          el.removeAttribute(attr.name);
        }
      }
      if (tag === "A" && el.hasAttribute("href")) {
        el.setAttribute("target", "_blank");
        el.setAttribute("rel", "noopener noreferrer");
      }
    }
    return template.innerHTML;
  }
  function classifyParagraphRegister(text, { toSimplified, hasCantoneseDictWord } = {}) {
    const cleaned = String(text || "").replace(/https?:\/\/\S+/gi, " ").replace(/@[a-zA-Z0-9_]+/g, " ").trim();
    if (!cleaned) return "foreign";
    const cjkMatches = cleaned.match(CJK_CHAR_GLOBAL_RE) || [];
    const kanaHangulMatches = cleaned.match(KANA_OR_HANGUL_GLOBAL_RE) || [];
    const latinMatches = cleaned.match(LATIN_LETTER_GLOBAL_RE) || [];
    if (kanaHangulMatches.length >= 2 && kanaHangulMatches.length >= cjkMatches.length * 0.4) {
      return "foreign";
    }
    if (cjkMatches.length === 0) {
      return "foreign";
    }
    if (isLikelyCantoneseMessage(cleaned, { hasCantoneseDictWord })) {
      return "cantonese";
    }
    if (cjkMatches.length < 2 && latinMatches.length > 4) {
      return "foreign";
    }
    let hantCount = 0;
    let hansCount = 0;
    for (const ch of cjkMatches) {
      if (HANS_DISTINCT_SET.has(ch)) {
        hansCount++;
      } else if (HANT_DISTINCT_SET.has(ch)) {
        hantCount++;
      } else if (typeof toSimplified === "function") {
        const simp = toSimplified(ch);
        if (simp && simp !== ch) {
          hantCount++;
        }
      }
    }
    if (hansCount > hantCount) {
      return "mandarin_hans";
    }
    return "written_hant";
  }
  function resolveParagraphTranslationPlan(text, {
    configuredDirection = "auto",
    uiLang = "zh-HK",
    zhScript = "auto",
    contrastTargetLang = "auto",
    toSimplified,
    hasCantoneseDictWord
  } = {}) {
    const register = classifyParagraphRegister(text, { toSimplified, hasCantoneseDictWord });
    const targetForYueSource = resolveTelegramTargetLang({ uiLang, zhScript, contrastTargetLang });
    if (configuredDirection === "yue_to_target") {
      return {
        register,
        effectiveDirection: "yue_to_target",
        sourceLang: "yue",
        targetLang: targetForYueSource,
        speakSide: "source"
      };
    }
    if (configuredDirection === "target_to_yue") {
      const sourceLang2 = register === "mandarin_hans" ? "zh-Hans" : register === "written_hant" ? "zh-Hant" : "auto";
      return {
        register,
        effectiveDirection: "target_to_yue",
        sourceLang: sourceLang2,
        targetLang: "yue",
        speakSide: "translation"
      };
    }
    if (register === "cantonese") {
      return {
        register,
        effectiveDirection: "yue_to_target",
        sourceLang: "yue",
        targetLang: targetForYueSource,
        speakSide: "source"
      };
    }
    const sourceLang = register === "mandarin_hans" ? "zh-Hans" : register === "written_hant" ? "zh-Hant" : "auto";
    return {
      register,
      effectiveDirection: "target_to_yue",
      sourceLang,
      targetLang: "yue",
      speakSide: "translation"
    };
  }
  var FULL_PAGE_EXCLUDED_ANCESTOR_SELECTOR = [
    "nav",
    "footer",
    "header",
    "aside",
    "pre",
    "code",
    "script",
    "style",
    "noscript",
    "svg",
    "button",
    "select",
    "textarea",
    "input",
    '[role="navigation"]',
    '[role="menubar"]',
    '[role="toolbar"]',
    '[contenteditable="true"]',
    "#jyutping-shadow-host",
    "#cantonese-popup-dict",
    "#cantonese-translate-popup",
    "#jyutping-toast-container",
    ".jyutping-cantonese-trans",
    "[data-jhk-tg-ui]",
    ".bubble[data-mid]",
    ".Message[data-message-id]"
  ].join(", ");
  var SEMANTIC_BLOCK_TAGS = /* @__PURE__ */ new Set([
    "P",
    "LI",
    "BLOCKQUOTE",
    "H1",
    "H2",
    "H3",
    "H4",
    "H5",
    "H6",
    "DD",
    "DT",
    "FIGCAPTION",
    "TD",
    "TH"
  ]);
  var NESTED_BLOCK_QUERY = "p, li, blockquote, h1, h2, h3, h4, h5, h6, dd, dt, figcaption, td, th, pre, table, ul, ol";
  function hasDirectMeaningfulText(divEl) {
    for (let child = divEl.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 3 && child.nodeValue && child.nodeValue.trim().length > 0) {
        return true;
      }
    }
    return false;
  }
  function collectFullPageTranslatableBlocks(rootEl) {
    if (!rootEl || !rootEl.querySelectorAll) return [];
    const candidates = Array.from(
      rootEl.querySelectorAll(
        "p, li, blockquote, h1, h2, h3, h4, h5, h6, dd, dt, figcaption, td, th, div"
      )
    );
    const selected = [];
    for (const el of candidates) {
      if (!el || el.nodeType !== 1) continue;
      if (el.isContentEditable) continue;
      if (el.closest && el.closest(FULL_PAGE_EXCLUDED_ANCESTOR_SELECTOR)) continue;
      const tag = el.tagName;
      if (tag === "DIV") {
        if (!hasDirectMeaningfulText(el)) continue;
        if (el.querySelector(NESTED_BLOCK_QUERY)) continue;
        const childDivs = Array.from(el.querySelectorAll("div"));
        if (childDivs.some((d) => hasDirectMeaningfulText(d))) continue;
      } else if (SEMANTIC_BLOCK_TAGS.has(tag)) {
        if (el.querySelector("p, li, blockquote, h1, h2, h3, h4, h5, h6, td, th")) continue;
      } else {
        continue;
      }
      const rawText = (el.textContent || "").replace(/\s+/g, " ").trim();
      if (!rawText) continue;
      const cjkCount = (rawText.match(CJK_CHAR_GLOBAL_RE) || []).length;
      const latinCount = (rawText.match(LATIN_LETTER_GLOBAL_RE) || []).length;
      const minCjk = tag === "DIV" ? 4 : 3;
      if (cjkCount < minCjk && !(latinCount >= 12 && /\s/.test(rawText))) {
        continue;
      }
      selected.push(el);
    }
    return selected;
  }

  // wordbook-membership.js
  var DEFAULT_FOLDER_ID = "default";
  function normalizeFolderIds(ids) {
    const out = [];
    if (!Array.isArray(ids)) return out;
    for (const id of ids) {
      if (typeof id === "string" && id && !out.includes(id)) out.push(id);
    }
    return out;
  }
  function folderIdsOf(word) {
    const ids = normalizeFolderIds(word && word.folderIds);
    if (ids.length) return ids;
    const single = word && typeof word.folderId === "string" && word.folderId ? word.folderId : DEFAULT_FOLDER_ID;
    return [single];
  }
  function setFolders(word, ids, fallbackId = DEFAULT_FOLDER_ID) {
    const next = normalizeFolderIds(ids);
    if (!next.length) next.push(fallbackId || DEFAULT_FOLDER_ID);
    word.folderIds = next;
    word.folderId = next[0];
    return word;
  }
  function restoreToFolders(word, knownIds, fallbackId = DEFAULT_FOLDER_ID) {
    const known = knownIds instanceof Set ? knownIds : new Set(knownIds || []);
    const kept = folderIdsOf(word).filter((id) => known.has(id));
    setFolders(word, kept, fallbackId);
    delete word.deletedAt;
    return word;
  }

  // src/content/wordbook-storage.js
  var WORDBOOK_KEY = "wordbook";
  var WORDBOOK_FOLDERS_KEY = "wordbook_folders";
  var WORDBOOK_DEFAULT_FOLDER_KEY = "wordbook_default_folder_id";
  var TRASH_AUTO_PURGE_MS = 30 * 24 * 60 * 60 * 1e3;
  var DEFAULT_FOLDER = {
    id: "default",
    name: "生詞本",
    nameI18nKey: "folderDefault",
    color: "default",
    createdAt: 0,
    isDefault: true
  };
  function generateId() {
    return "w_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
  }
  async function getFolders() {
    return new Promise((resolve) => {
      chrome.storage.local.get([WORDBOOK_FOLDERS_KEY, WORDBOOK_DEFAULT_FOLDER_KEY], (res) => {
        let folders = res[WORDBOOK_FOLDERS_KEY];
        let defaultId = res[WORDBOOK_DEFAULT_FOLDER_KEY] || "default";
        if (!Array.isArray(folders) || folders.length === 0) {
          folders = [{ ...DEFAULT_FOLDER }];
          chrome.storage.local.set({
            [WORDBOOK_FOLDERS_KEY]: folders,
            [WORDBOOK_DEFAULT_FOLDER_KEY]: "default"
          });
        }
        let hasDefault = false;
        folders.forEach((f) => {
          if (f.id === defaultId) {
            f.isDefault = true;
            hasDefault = true;
          } else {
            f.isDefault = false;
          }
        });
        if (!hasDefault && folders.length > 0) {
          folders[0].isDefault = true;
          defaultId = folders[0].id;
          chrome.storage.local.set({ [WORDBOOK_DEFAULT_FOLDER_KEY]: defaultId });
        }
        resolve(folders);
      });
    });
  }
  async function getDefaultFolderId() {
    return new Promise((resolve) => {
      chrome.storage.local.get([WORDBOOK_DEFAULT_FOLDER_KEY], (res) => {
        resolve(res[WORDBOOK_DEFAULT_FOLDER_KEY] || "default");
      });
    });
  }
  async function getWordbook() {
    return new Promise((resolve) => {
      chrome.storage.local.get([WORDBOOK_KEY], (result) => {
        let list = result[WORDBOOK_KEY] || [];
        const now = Date.now();
        let hasExpired = false;
        const purged = list.filter((w) => {
          if (w.deletedAt && now - w.deletedAt > TRASH_AUTO_PURGE_MS) {
            hasExpired = true;
            return false;
          }
          return true;
        });
        if (hasExpired) {
          chrome.storage.local.set({ [WORDBOOK_KEY]: purged });
          resolve(purged);
        } else {
          resolve(list);
        }
      });
    });
  }
  async function addWord(wordData) {
    wordData = { ...wordData, english: cleanGlossList(wordData.english) };
    const wordbook = await getWordbook();
    const defaultFolderId = await getDefaultFolderId();
    const existingIndex = wordbook.findIndex((w) => w.character === wordData.character);
    if (existingIndex !== -1) {
      const existing = wordbook[existingIndex];
      if (existing.deletedAt) {
        existing.timestamp = Date.now();
        if (wordData.jyutping) existing.jyutping = wordData.jyutping;
        if (wordData.yale) existing.yale = wordData.yale;
        if (wordData.english && wordData.english.length > 0) existing.english = wordData.english;
        const known = (await getFolders()).map((f) => f.id);
        restoreToFolders(existing, known, wordData.folderId || defaultFolderId || "default");
        wordbook.splice(existingIndex, 1);
        wordbook.unshift(existing);
        return new Promise((resolve) => {
          chrome.storage.local.set({ [WORDBOOK_KEY]: wordbook }, () => {
            resolve({ success: true, isNew: true, entry: existing, restoredFromTrash: true });
          });
        });
      }
      return { success: true, isNew: false, entry: existing };
    }
    const entry = {
      id: generateId(),
      character: wordData.character,
      simplified: wordData.simplified || wordData.character,
      jyutping: wordData.jyutping || "",
      yale: wordData.yale || "",
      english: wordData.english || [],
      timestamp: Date.now(),
      sourceUrl: wordData.sourceUrl || "",
      sourceTitle: wordData.sourceTitle || "",
      tags: [],
      notes: "",
      entry_id: wordData.entry_id || null
      // APP-compatible dictionary entry ID
    };
    setFolders(entry, normalizeFolderIds(wordData.folderIds).length ? wordData.folderIds : [wordData.folderId], defaultFolderId || "default");
    wordbook.unshift(entry);
    return new Promise((resolve) => {
      chrome.storage.local.set({ [WORDBOOK_KEY]: wordbook }, () => {
        resolve({ success: true, isNew: true, entry });
      });
    });
  }
  async function isWordSaved(character) {
    const wordbook = await getWordbook();
    return wordbook.some((w) => w.character === character && !w.deletedAt);
  }
  async function removeWordByCharacter(character) {
    const wordbook = await getWordbook();
    const item = wordbook.find((w) => w.character === character && !w.deletedAt);
    if (!item) return false;
    item.deletedAt = Date.now();
    return new Promise((resolve) => {
      chrome.storage.local.set({ [WORDBOOK_KEY]: wordbook }, () => {
        resolve(true);
      });
    });
  }

  // src/shared/wordbook-key.js
  function wordbookCharacter(word, entry) {
    if (!word || !entry) return word;
    const traditional = typeof entry.traditional === "string" ? entry.traditional.trim() : "";
    if (traditional && traditional !== word && entry.simplified === word) return traditional;
    return word;
  }

  // src/content/popup-hide-lifecycle.js
  function createPopupHideLifecycle({
    hide,
    isMouseOverPopup,
    isAutoHideBlocked = () => false,
    getHideDelay = (delay) => delay,
    setTimer = (fn, ms) => setTimeout(fn, ms),
    clearTimer = (id) => clearTimeout(id)
  } = {}) {
    if (typeof hide !== "function") throw new TypeError("hide is required");
    if (typeof isMouseOverPopup !== "function") throw new TypeError("isMouseOverPopup is required");
    let hideTimer = null;
    let awaitingExpandEntry = false;
    function cancelScheduledHide() {
      if (hideTimer !== null) {
        clearTimer(hideTimer);
        hideTimer = null;
      }
    }
    function beginExpandAwaitingEntry() {
      awaitingExpandEntry = true;
      cancelScheduledHide();
    }
    function endExpandAwaitingEntry() {
      awaitingExpandEntry = false;
    }
    function isAwaitingExpandEntry() {
      return awaitingExpandEntry;
    }
    function canAutoHide() {
      if (awaitingExpandEntry) return false;
      return !isAutoHideBlocked();
    }
    function scheduleHide(delay = 150, meta = void 0) {
      cancelScheduledHide();
      if (!canAutoHide()) return false;
      hideTimer = setTimer(() => {
        hideTimer = null;
        if (!isMouseOverPopup() && canAutoHide()) hide(meta);
      }, getHideDelay(delay));
      return true;
    }
    function hideNow() {
      cancelScheduledHide();
      if (!canAutoHide() || isMouseOverPopup()) return false;
      hide();
      return true;
    }
    function applyDismissDecision(decision) {
      if (!decision || decision.action === "keep") {
        cancelScheduledHide();
        return "keep";
      }
      if (decision.action === "grace") {
        if (!canAutoHide()) return "blocked";
        if (hideTimer === null || decision.approaching) {
          scheduleHide(decision.delay, { fromGraceTimer: true });
        }
        return "grace";
      }
      return hideNow() ? "hidden" : "blocked";
    }
    function shouldIgnoreHover(event) {
      if (!awaitingExpandEntry) return false;
      if (event && event.isTriggerKey) {
        endExpandAwaitingEntry();
        return false;
      }
      return true;
    }
    function notePointerInsidePopup() {
      endExpandAwaitingEntry();
      cancelScheduledHide();
    }
    function reconcile({ popupVisible }) {
      if (popupVisible) return false;
      const stale = awaitingExpandEntry || hideTimer !== null;
      if (stale) {
        endExpandAwaitingEntry();
        cancelScheduledHide();
      }
      return stale;
    }
    function notifyHidden() {
      endExpandAwaitingEntry();
      cancelScheduledHide();
    }
    return {
      cancelScheduledHide,
      beginExpandAwaitingEntry,
      endExpandAwaitingEntry,
      isAwaitingExpandEntry,
      canAutoHide,
      scheduleHide,
      hideNow,
      applyDismissDecision,
      shouldIgnoreHover,
      notePointerInsidePopup,
      notifyHidden,
      reconcile,
      hasPendingHide: () => hideTimer !== null
    };
  }

  // src/content/popup-render-mode.js
  function resolvePopupRenderMode({ displayStyle, forceFull = false, inPlaceNavigation = false, showingFull = false }) {
    if (forceFull) return "full";
    if (inPlaceNavigation && showingFull) return "full";
    if (displayStyle === "ruby") return "ruby";
    if (displayStyle === "compact") return "compact";
    return "full";
  }
  var EXPAND_KEY_MAP = Object.freeze({
    alt: "Alt",
    ctrl: "Control",
    shift: "Shift",
    meta: "Meta"
  });
  function resolveCompactExpandKeyAction({
    displayStyle,
    expandKey,
    key,
    popupVisible,
    showingFull,
    isEditable = false,
    hadNonModifierKeyPressed = false,
    otherModifiersHeld = false
  }) {
    if (displayStyle !== "compact" && displayStyle !== "ruby") return "ignore";
    const expectedKey = EXPAND_KEY_MAP[expandKey];
    if (!expectedKey || key !== expectedKey) return "ignore";
    if (isEditable || hadNonModifierKeyPressed || otherModifiersHeld) return "ignore";
    if (!popupVisible) return "ignore";
    return showingFull ? "collapse" : "expand";
  }

  // src/content/popup-qa-layout.js
  var POPUP_WIDTH = 320;
  var POPUP_EXPANDED_WIDTH = 640;
  var QA_DBLCLICK_EXCLUDE = [
    "textarea",
    "input",
    "button",
    ".see-also-link",
    ".has-examples",
    ".pos-tab-pill",
    ".popup-report-form"
  ].join(", ");
  function shouldOpenQaOnDblclick(target) {
    const el = target && target.nodeType === 1 ? target : target?.parentElement;
    if (!el || typeof el.closest !== "function") return false;
    return !el.closest(QA_DBLCLICK_EXCLUDE);
  }
  function applyQaWidth(activePopup) {
    const inner = activePopup.querySelector(".popup-inner");
    if (activePopup.id === "cantonese-translate-popup") {
      const w = `${POPUP_WIDTH}px`;
      activePopup.style.setProperty("width", w, "important");
      activePopup.style.setProperty("min-width", w, "important");
      activePopup.style.setProperty("max-width", w, "important");
      if (inner) {
        inner.style.setProperty("width", "100%", "important");
        inner.style.setProperty("max-width", "100%", "important");
        inner.style.setProperty("min-width", "100%", "important");
        inner.style.setProperty("box-sizing", "border-box", "important");
      }
      return;
    }
    activePopup.style.removeProperty("min-width");
    activePopup.style.removeProperty("max-width");
    setExamplesExpanded(activePopup, activePopup.classList.contains("expanded-mode"));
  }
  function setExamplesExpanded(popup, expanded) {
    popup.classList.toggle("expanded-mode", expanded);
    popup.style.removeProperty("max-width");
    popup.style.removeProperty("min-width");
    popup.style.setProperty("width", `${expanded ? POPUP_EXPANDED_WIDTH : POPUP_WIDTH}px`);
  }

  // src/content/report-context.js
  var SENTENCE_END_CHARS = /* @__PURE__ */ new Set(["。", "！", "？", "!", "?", "；", ";", "\n", "\r"]);
  function isSentenceBoundary(text, idx) {
    const ch = text[idx];
    if (!ch) return true;
    if (SENTENCE_END_CHARS.has(ch)) return true;
    if (ch === ".") {
      const prev = text[idx - 1] || "";
      const next = text[idx + 1] || "";
      if (/\d/.test(prev) && /\d/.test(next)) return false;
      return !next || /\s/.test(next);
    }
    return false;
  }
  function extractReportSentence(fullText, word, charOffsetHint = -1) {
    const raw = typeof fullText === "string" ? fullText : "";
    if (!raw.trim()) return { fullSentence: "", previewParts: null };
    const target = typeof word === "string" ? word.trim() : "";
    if (!target) {
      const clean = raw.replace(/\s+/g, " ").trim();
      const clipped = clean.length > 90 ? clean.slice(0, 88) + "…" : clean;
      return {
        fullSentence: clean.slice(0, 300),
        previewParts: { before: clipped, match: "", after: "" }
      };
    }
    let matchIdx = -1;
    if (charOffsetHint >= 0) {
      let bestDist = Infinity;
      let pos = raw.indexOf(target);
      while (pos !== -1) {
        const dist = Math.abs(pos - charOffsetHint);
        if (dist < bestDist) {
          bestDist = dist;
          matchIdx = pos;
        }
        pos = raw.indexOf(target, pos + 1);
      }
    } else {
      matchIdx = raw.indexOf(target);
    }
    if (matchIdx === -1) {
      const clean = raw.replace(/\s+/g, " ").trim();
      const clipped = clean.length > 90 ? clean.slice(0, 88) + "…" : clean;
      return {
        fullSentence: clean.slice(0, 300),
        previewParts: { before: clipped, match: "", after: "" }
      };
    }
    let sentStart = matchIdx;
    while (sentStart > 0 && !isSentenceBoundary(raw, sentStart - 1)) {
      sentStart--;
    }
    let sentEnd = matchIdx + target.length;
    while (sentEnd < raw.length && !isSentenceBoundary(raw, sentEnd)) {
      sentEnd++;
    }
    if (sentEnd < raw.length && raw[sentEnd] !== "\n" && raw[sentEnd] !== "\r") {
      sentEnd++;
    }
    const rawBefore = raw.slice(sentStart, matchIdx).replace(/\s+/g, " ").trimStart();
    const rawAfter = raw.slice(matchIdx + target.length, sentEnd).replace(/\s+/g, " ").trimEnd();
    const fullSentence = `${rawBefore}${target}${rawAfter}`.trim();
    const beforeChars = Array.from(rawBefore);
    const afterChars = Array.from(rawAfter);
    const before = beforeChars.length > 34 ? "…" + beforeChars.slice(-26).join("") : rawBefore;
    const after = afterChars.length > 56 ? afterChars.slice(0, 52).join("") + "…" : rawAfter;
    return {
      fullSentence: fullSentence.length > 320 ? fullSentence.slice(0, 320) + "…" : fullSentence,
      previewParts: {
        before,
        match: target,
        after
      }
    };
  }

  // src/content/popup-placement.js
  var PLACEMENT_DEFAULTS = Object.freeze({
    arrowHeight: 8,
    // 箭頭高度
    gap: 2,
    // 箭頭與文字的間距
    edge: 8,
    // 與視口邊緣保持的安全距離
    ceilingRatio: 0.5,
    // 最高佔視口高度比例
    maxCeiling: 440,
    // 絕對上限
    minCeiling: 220,
    // 上限的下限（矮視口時仍保證可讀）
    comfortableHeight: 240,
    // 單側舒適折疊閱讀門檻（標題帶 + 粵拼 + 約 3 條釋義），選邊不依賴個別詞條長度
    lockMinHeight: 180,
    // 同一視覺行鎖定方向的最低維持高度（180..240 遲滯帶，避免臨界行抖動）
    minUsableHeight: 120,
    // 單側空間低於此值視為「放不下」，進入覆蓋模式
    arrowInset: 16
    // 箭頭距離彈窗左右邊緣的最小距離（避開圓角）
  });
  function resolveSameLineLock(lastLine, rect, scrollY, now, isPopupOpen, opts = {}) {
    if (!lastLine || lastLine.side !== "above" && lastLine.side !== "below") return void 0;
    const graceMs = opts.graceMs ?? 2200;
    if (!isPopupOpen && now - lastLine.ts > graceMs) return void 0;
    const h = Math.max(14, rect.height ?? rect.bottom - rect.top ?? 22);
    const docMidY = (rect.top + rect.bottom) / 2 + scrollY;
    const tolerance = Math.max(16, Math.max(h, lastLine.lineHeight || h) * 0.65);
    if (Math.abs(docMidY - lastLine.docMidY) <= tolerance) {
      return lastLine.side;
    }
    return void 0;
  }
  function computeAnchoredPlacement({
    anchorRect,
    popupWidth,
    contentHeight,
    viewportWidth,
    viewportHeight,
    preferredSide = "below",
    lockSide,
    align = "center",
    minLeft,
    showArrow = true,
    options = {}
  }) {
    const o = { ...PLACEMENT_DEFAULTS, ...options };
    const offset = o.arrowHeight + o.gap;
    const edge = o.edge;
    const ceiling = Math.max(o.minCeiling, Math.min(o.maxCeiling, Math.round(viewportHeight * o.ceilingRatio)));
    const wanted = Math.max(0, Math.min(contentHeight, ceiling));
    const comfortable = Math.min(o.comfortableHeight, ceiling);
    const lockFloor = Math.min(o.lockMinHeight, comfortable);
    const spaceBelow = Math.max(0, viewportHeight - anchorRect.bottom - offset - edge);
    const spaceAbove = Math.max(0, anchorRect.top - offset - edge);
    const spaceOf = (side2) => side2 === "above" ? spaceAbove : spaceBelow;
    const other = (side2) => side2 === "above" ? "below" : "above";
    const preferred = preferredSide === "above" ? "above" : "below";
    let side;
    if ((lockSide === "above" || lockSide === "below") && spaceOf(lockSide) >= lockFloor) {
      side = lockSide;
    } else if (spaceOf(preferred) >= comfortable) {
      side = preferred;
    } else if (spaceOf(other(preferred)) >= comfortable) {
      side = other(preferred);
    } else {
      side = spaceAbove > spaceBelow ? "above" : "below";
    }
    let maxHeight;
    let top;
    let overlapsAnchor = false;
    const sideSpace = spaceOf(side);
    if (sideSpace >= Math.min(wanted, o.minUsableHeight)) {
      maxHeight = Math.floor(Math.min(ceiling, sideSpace));
      const height2 = Math.min(contentHeight, maxHeight);
      top = side === "below" ? anchorRect.bottom + offset : anchorRect.top - offset - height2;
    } else {
      maxHeight = Math.floor(Math.max(0, Math.min(ceiling, viewportHeight - edge * 2)));
      const height2 = Math.min(contentHeight, maxHeight);
      top = side === "below" ? anchorRect.bottom + offset : anchorRect.top - offset - height2;
      top = Math.max(edge, Math.min(top, viewportHeight - edge - height2));
    }
    const height = Math.min(contentHeight, maxHeight);
    if (top < anchorRect.bottom && top + height > anchorRect.top) overlapsAnchor = true;
    const centerX = anchorRect.left + anchorRect.width / 2;
    const minArrowOffset = Math.max(o.arrowInset + 8, 24);
    let left = align === "left" ? Math.min(anchorRect.left, centerX - minArrowOffset) : centerX - popupWidth / 2;
    const leftFloor = typeof minLeft === "number" ? minLeft : edge;
    if (left < leftFloor) left = leftFloor;
    if (left + popupWidth > viewportWidth - edge) left = viewportWidth - popupWidth - edge;
    if (left < edge) left = Math.min(edge, Math.max(0, viewportWidth - popupWidth) / 2);
    const relCenter = centerX - left;
    const arrowLeft = Math.max(o.arrowInset, Math.min(relCenter, popupWidth - o.arrowInset));
    const centerInside = relCenter >= 0 && relCenter <= popupWidth;
    let arrow;
    if (!showArrow || overlapsAnchor || !centerInside) arrow = "hidden";
    else arrow = side === "below" ? "up" : "down";
    return { left, top, side, maxHeight, height, arrow, arrowLeft, overlapsAnchor };
  }

  // src/content/highlight-boxes.js
  var NON_SPOKEN_CP_RE = /^[\p{P}\p{S}\s]+$/u;
  function sameVisualLine(a, b) {
    const hA = a.bottom - a.top;
    const hB = b.bottom - b.top;
    if (!(hA > 0) || !(hB > 0)) return false;
    const overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    return overlap > 0 && overlap >= Math.min(hA, hB) * 0.5;
  }
  function unionLineRect(a, b) {
    const left = Math.min(a.left, b.left);
    const right = Math.max(a.right, b.right);
    const top = Math.min(a.top, b.top);
    const bottom = Math.max(a.bottom, b.bottom);
    return { left, right, top, bottom, width: right - left, height: bottom - top };
  }
  function normalizeRect(r) {
    const left = r.left;
    const right = r.right !== void 0 ? r.right : r.left + (r.width || 0);
    const top = r.top;
    const bottom = r.bottom !== void 0 ? r.bottom : r.top + (r.height || 0);
    return { left, right, top, bottom, width: right - left, height: bottom - top };
  }
  function groupRectsIntoLines(rects) {
    if (!rects) return [];
    const lines = [];
    for (let i = 0; i < rects.length; i++) {
      const raw = rects[i];
      if (!raw) continue;
      const r = normalizeRect(raw);
      if (!(r.width > 0) || !(r.height > 0)) continue;
      const existing = lines.find((line) => sameVisualLine(line, r));
      if (existing) {
        Object.assign(existing, unionLineRect(existing, r));
      } else {
        lines.push(r);
      }
    }
    return lines;
  }
  function pickNearestLineIndex(lines, point, padding = 6) {
    if (!lines || lines.length <= 1 || !point) return 0;
    if (point.x === 0 && point.y === 0) return 0;
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < lines.length; i++) {
      const r = lines[i];
      const dx = Math.max(r.left - padding - point.x, 0, point.x - (r.right + padding));
      const dy = Math.max(r.top - padding - point.y, 0, point.y - (r.bottom + padding));
      const dist = Math.hypot(dx, dy);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
    return best;
  }
  function splitPronunciationSyllables(word, pronunciation) {
    const trimmed = String(pronunciation || "").trim();
    if (!word || !trimmed) return null;
    const chars = Array.from(String(word));
    const syllables = trimmed.split(/\s+/).filter(Boolean);
    if (syllables.length === 0) return null;
    if (chars.length === syllables.length) {
      return syllables;
    }
    const spokenIndices = [];
    for (let i = 0; i < chars.length; i++) {
      if (!NON_SPOKEN_CP_RE.test(chars[i])) spokenIndices.push(i);
    }
    if (spokenIndices.length === syllables.length) {
      const mapped = new Array(chars.length).fill("");
      for (let j = 0; j < spokenIndices.length; j++) {
        mapped[spokenIndices[j]] = syllables[j];
      }
      return mapped;
    }
    return null;
  }
  function buildRubyLineChunks({
    word,
    pronunciation,
    charRects = [],
    fallbackRects = [],
    anchorPoint = null
  }) {
    const trimmed = String(pronunciation || "").trim();
    if (!trimmed) return [];
    const perChar = splitPronunciationSyllables(word, trimmed);
    const normChars = Array.from(charRects || []).map((r) => r ? normalizeRect(r) : null);
    if (perChar && normChars.length === perChar.length && normChars.every((r) => r && r.width > 0 && r.height > 0)) {
      const rawParts = [];
      for (let i = 0; i < normChars.length; i++) {
        const rect = normChars[i];
        const seg = perChar[i];
        const last = rawParts[rawParts.length - 1];
        if (last && sameVisualLine(last.rect, rect)) {
          if (seg) last.syllables.push(seg);
          last.rect = unionLineRect(last.rect, rect);
        } else {
          rawParts.push({
            syllables: seg ? [seg] : [],
            rect: { ...rect }
          });
        }
      }
      const parts = rawParts.map((p) => ({ reading: p.syllables.join(" "), rect: p.rect, isAnchor: false })).filter((p) => p.reading.length > 0).map((p, idx, arr) => {
        const openLeft = idx > 0;
        const openRight = idx < arr.length - 1;
        let align = "center";
        if (!openLeft && openRight) align = "right";
        else if (openLeft && !openRight) align = "left";
        return { ...p, openLeft, openRight, align };
      });
      if (parts.length > 0) {
        const anchorIdx2 = pickNearestLineIndex(parts.map((p) => p.rect), anchorPoint);
        parts[anchorIdx2].isAnchor = true;
        return parts;
      }
    }
    const lines = groupRectsIntoLines(normChars.length > 0 ? normChars : fallbackRects);
    if (lines.length === 0) return [];
    const anchorIdx = pickNearestLineIndex(lines, anchorPoint);
    return [{
      reading: trimmed,
      rect: lines[anchorIdx],
      isAnchor: true,
      openLeft: false,
      openRight: false,
      align: "center"
    }];
  }
  function computeRubyChunkHorizontalLeft({
    rect,
    chipWidth,
    align = "center",
    viewportWidth = 1024,
    margin = 5
  }) {
    const right = rect.right !== void 0 ? rect.right : rect.left + rect.width;
    let rawLeft;
    if (align === "right") {
      rawLeft = right - chipWidth;
    } else if (align === "left") {
      rawLeft = rect.left;
    } else {
      rawLeft = rect.left + rect.width / 2 - chipWidth / 2;
    }
    const edgePad = align === "left" || align === "right" ? 0 : margin;
    const maxLeft = Math.max(edgePad, viewportWidth - chipWidth - edgePad);
    return Math.max(edgePad, Math.min(rawLeft, maxLeft));
  }
  function buildDashedBorderFragments(clientRects, opts = {}) {
    if (!clientRects) return [];
    const pad = opts.pad ?? 2;
    const scrollX = opts.scrollX ?? 0;
    const scrollY = opts.scrollY ?? 0;
    const lines = [];
    for (let i = 0; i < clientRects.length; i++) {
      const r = clientRects[i];
      if (!r || !(r.width > 0) || !(r.height > 0)) continue;
      const prev = lines[lines.length - 1];
      if (prev) {
        const overlapY = Math.min(r.bottom, prev.bottom) - Math.max(r.top, prev.top);
        const minH = Math.min(r.height, prev.bottom - prev.top);
        if (overlapY > minH * 0.35) {
          prev.left = Math.min(prev.left, r.left);
          prev.right = Math.max(prev.right, r.right);
          prev.top = Math.min(prev.top, r.top);
          prev.bottom = Math.max(prev.bottom, r.bottom);
          continue;
        }
      }
      lines.push({
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom
      });
    }
    return lines.map((line, idx) => {
      const openLeft = idx > 0;
      const openRight = idx < lines.length - 1;
      let borderRadius = "3px";
      if (openLeft && openRight) borderRadius = "0";
      else if (openRight) borderRadius = "3px 0 0 3px";
      else if (openLeft) borderRadius = "0 3px 3px 0";
      return {
        top: line.top + scrollY - pad,
        left: line.left + scrollX - pad,
        width: line.right - line.left + pad * 2,
        height: line.bottom - line.top + pad * 2,
        openLeft,
        openRight,
        borderRadius
      };
    });
  }
  function buildJyutfontHighlightFragments(clientRects, opts = {}) {
    const scrollX = opts.scrollX ?? 0;
    const scrollY = opts.scrollY ?? 0;
    const lines = groupRectsIntoLines(clientRects);
    return lines.map((line) => ({
      top: line.top + scrollY,
      left: line.left + scrollX,
      width: line.width,
      height: line.height,
      borderRadius: "0"
    }));
  }
  function resolveJyutfontHighlightPaint({
    styleKey = "yellow",
    onDark = false,
    lightUnderline = "rgba(138, 28, 28, 0.55)",
    darkUnderline = "rgba(255, 180, 150, 0.75)"
  } = {}) {
    const blendMode = onDark ? "screen" : "multiply";
    switch (styleKey) {
      case "blue":
        return {
          blendMode,
          background: "rgba(96, 165, 250, 0.35)",
          underlineStyle: "none",
          underlineColor: "",
          underlineBottomPx: 0,
          underlineHeightPx: 0
        };
      case "red":
        return {
          blendMode,
          background: "rgba(248, 113, 113, 0.35)",
          underlineStyle: "none",
          underlineColor: "",
          underlineBottomPx: 0,
          underlineHeightPx: 0
        };
      case "green":
        return {
          blendMode,
          background: "rgba(74, 222, 128, 0.35)",
          underlineStyle: "none",
          underlineColor: "",
          underlineBottomPx: 0,
          underlineHeightPx: 0
        };
      case "gray":
        return {
          blendMode,
          background: "rgba(156, 163, 175, 0.30)",
          underlineStyle: "none",
          underlineColor: "",
          underlineBottomPx: 0,
          underlineHeightPx: 0
        };
      case "underline-dashed":
        return {
          blendMode,
          background: "transparent",
          underlineStyle: "dashed",
          underlineColor: "#888",
          underlineBottomPx: 2.5,
          underlineHeightPx: 1.5
        };
      case "yellow":
      default:
        return onDark ? {
          blendMode: "screen",
          background: "rgba(255, 205, 140, 0.16)",
          underlineStyle: "solid",
          underlineColor: darkUnderline,
          underlineBottomPx: 2.5,
          underlineHeightPx: 1.5
        } : {
          blendMode: "multiply",
          background: "rgba(222, 170, 80, 0.20)",
          underlineStyle: "solid",
          underlineColor: lightUnderline,
          underlineBottomPx: 2.5,
          underlineHeightPx: 1.5
        };
    }
  }

  // src/content/hover-intent.js
  var HOVER_INTENT_DEFAULTS = Object.freeze({
    graceMs: 300,
    // 明顯斜向朝彈窗移動時的寬限時間
    aimGraceMs: 180,
    // 完整彈窗左翼突出時，向左水平起手（移往詞頭／喇叭手腕弧線初段）的短暫瞄準緩衝；停駐期滿即自動重掃鄰字
    compactAimGraceMs: 130,
    // 精簡小籤右翼紫荊花突出時，向右水平起手滑入紫荊花正下方的短暫瞄準緩衝
    minDiagonalSlope: 0.15,
    // 斜向移往彈窗的最小斜率門檻（約 8.5°），將斜移與純水平閱讀掃詞精準分流
    allowLeftHorizontalAim: true,
    // 是否在彈窗左翼明顯突出於單詞左側時，為向左水平起手保留短暫手腕弧線緩衝
    allowRightFlowerAim: false,
    // 精簡音標小籤開啟右側紫荊花按鈕時，是否為右翼正下方的水平起手保留短暫手腕緩衝
    edgeSlack: 24,
    // 安全多邊形在彈窗兩側的放寬（容許斜向切入彈窗邊角與紫荊花按鈕）
    anchorSlack: 8,
    // 安全多邊形在詞語遠端底邊的微幅放寬
    targetDepth: 48,
    // 多邊形延伸進彈窗內部的目標深度（涵蓋紫荊花按鈕與詞頭標題帶）
    awayTolerance: 3,
    // 容許手腕橫掃起手時最多 3px 的反向微沉抖動；超過則視為明確移離
    tolerance: 2
    // 命中測試容差（次像素 / 邊框）
  });
  function pointInRect(p, r, tol = 0) {
    if (!p || !r) return false;
    return p.x >= r.left - tol && p.x <= r.right + tol && p.y >= r.top - tol && p.y <= r.bottom + tol;
  }
  function isCaretInsideWordRange(range, node, offset) {
    if (!range || !node || typeof offset !== "number" || offset < 0) return false;
    if (range.collapsed) return false;
    try {
      if (!range.isPointInRange(node, offset)) return false;
      if (node === range.endContainer && offset >= range.endOffset) return false;
      return true;
    } catch (_) {
      return false;
    }
  }
  function cross(o, a, b) {
    return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  }
  function pointInTriangle(p, a, b, c) {
    const d1 = cross(p, a, b);
    const d2 = cross(p, b, c);
    const d3 = cross(p, c, a);
    const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
    const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
    return !(hasNeg && hasPos);
  }
  function facingEdge(anchorRect, popupRect, tol = 2) {
    if (!anchorRect || !popupRect) return null;
    if (popupRect.top >= anchorRect.bottom - tol) return "top";
    if (popupRect.bottom <= anchorRect.top + tol) return "bottom";
    return null;
  }
  function inCorridor(pointer, anchorRect, popupRect, edge, tol = 2) {
    if (!pointer || !anchorRect || !popupRect || !edge) return false;
    const nearY = edge === "top" ? anchorRect.bottom : anchorRect.top;
    const farY = edge === "top" ? popupRect.top : popupRect.bottom;
    const yMin = Math.min(nearY, farY) - tol;
    const yMax = Math.max(nearY, farY) + tol;
    if (pointer.y < yMin || pointer.y > yMax) return false;
    const span = farY - nearY;
    const t = span === 0 ? 1 : Math.max(0, Math.min(1, (pointer.y - nearY) / span));
    const l = anchorRect.left + (popupRect.left - anchorRect.left) * t;
    const r = anchorRect.right + (popupRect.right - anchorRect.right) * t;
    return pointer.x >= l - tol && pointer.x <= r + tol;
  }
  function inSafeHull(pointer, anchorRect, popupRect, edge, opts = {}) {
    if (!pointer || !anchorRect || !popupRect || !edge) return false;
    const o = { ...HOVER_INTENT_DEFAULTS, ...opts };
    const farAnchorY = edge === "top" ? anchorRect.top : anchorRect.bottom;
    const edgeY = edge === "top" ? popupRect.top : popupRect.bottom;
    const popupHeight = Math.max(0, popupRect.bottom - popupRect.top);
    const deepY = edge === "top" ? popupRect.top + Math.min(o.targetDepth, popupHeight) : popupRect.bottom - Math.min(o.targetDepth, popupHeight);
    const yMin = Math.min(farAnchorY, deepY) - o.tolerance;
    const yMax = Math.max(farAnchorY, deepY) + o.tolerance;
    if (pointer.y < yMin || pointer.y > yMax) return false;
    const anchorL = anchorRect.left - o.anchorSlack;
    const anchorR = anchorRect.right + o.anchorSlack;
    const popupL = Math.min(anchorL, popupRect.left - o.edgeSlack);
    const popupR = Math.max(anchorR, popupRect.right + o.edgeSlack);
    const span = edgeY - farAnchorY;
    const t = span === 0 ? 1 : Math.max(0, Math.min(1, (pointer.y - farAnchorY) / span));
    const l = anchorL + (popupL - anchorL) * t;
    const r = anchorR + (popupR - anchorR) * t;
    return pointer.x >= l - o.tolerance && pointer.x <= r + o.tolerance;
  }
  function decideHoverDismiss({ pointer, prevPointer = null, exitPointer = null, anchorRect, popupRect, options = {} }) {
    const o = { ...HOVER_INTENT_DEFAULTS, ...options };
    if (!pointer) return { action: "hide", delay: 0, reason: "no-pointer" };
    if (anchorRect && pointInRect(pointer, anchorRect, 0)) return { action: "keep", delay: 0, reason: "on-anchor" };
    if (popupRect && pointInRect(pointer, popupRect, o.tolerance)) return { action: "keep", delay: 0, reason: "on-popup" };
    if (!popupRect || !anchorRect) return { action: "hide", delay: 0, reason: "no-popup" };
    const edge = facingEdge(anchorRect, popupRect);
    if (!edge) return { action: "hide", delay: 0, reason: "no-facing-edge" };
    const stepApex = prevPointer || exitPointer || pointer;
    const stepDx = pointer.x - stepApex.x;
    const stepDy = pointer.y - stepApex.y;
    const stepTowardDy = edge === "top" ? stepDy : -stepDy;
    const absStepDx = Math.abs(stepDx);
    const exitDx = exitPointer ? pointer.x - exitPointer.x : stepDx;
    const exitDy = exitPointer ? pointer.y - exitPointer.y : stepDy;
    const exitTowardDy = edge === "top" ? exitDy : -exitDy;
    const absExitDx = Math.abs(exitDx);
    const distNow = distanceToRect(pointer, popupRect);
    const distPrev = prevPointer ? distanceToRect(prevPointer, popupRect) : distNow;
    const backingOutOfCorridor = stepTowardDy < -o.tolerance;
    if (!backingOutOfCorridor && inCorridor(pointer, anchorRect, popupRect, edge, o.tolerance)) {
      return { action: "keep", delay: 0, reason: "in-corridor" };
    }
    const movingVerticallyAway = stepTowardDy < -o.awayTolerance;
    if (!movingVerticallyAway) {
      const stepDiagonal = stepTowardDy >= 0.6 && stepTowardDy >= absStepDx * o.minDiagonalSlope;
      const exitDiagonal = exitPointer !== null && stepTowardDy >= 0 && exitTowardDy >= 1.2 && exitTowardDy >= absExitDx * o.minDiagonalSlope;
      const hasDiagonalAngle = stepDiagonal || exitDiagonal;
      const leftWingProtrudes = popupRect.left < anchorRect.left - 20;
      const isLeftHorizontalAim = o.allowLeftHorizontalAim !== false && leftWingProtrudes && stepDx < -0.5;
      const rightWingProtrudes = popupRect.right > anchorRect.right + 10;
      const isRightFlowerAim = o.allowRightFlowerAim === true && rightWingProtrudes && stepDx > 0.5 && pointer.x <= popupRect.right + 12;
      if (hasDiagonalAngle || isLeftHorizontalAim || isRightFlowerAim) {
        const edgeY = edge === "top" ? popupRect.top : popupRect.bottom;
        const left = popupRect.left - o.edgeSlack;
        const right = popupRect.right + o.edgeSlack;
        const triApex = exitPointer || prevPointer;
        const inHull = inSafeHull(pointer, anchorRect, popupRect, edge, o);
        const inVelocityTri = !!(triApex && stepTowardDy >= 0 && pointInTriangle(pointer, triApex, { x: left, y: edgeY }, { x: right, y: edgeY }));
        if (inHull || inVelocityTri) {
          const approaching = prevPointer !== null && distNow + 0.5 < distPrev;
          const delay = approaching || hasDiagonalAngle ? o.graceMs : isRightFlowerAim ? o.compactAimGraceMs : o.aimGraceMs;
          return { action: "grace", delay, reason: "toward-popup", approaching };
        }
      }
    }
    return { action: "hide", delay: 0, reason: "away" };
  }
  function isGhostLeave(pointer, popupRect, tol = 1) {
    return pointInRect(pointer, popupRect, tol);
  }
  function decideShrinkHold({ pointer, prevPointer = null, holdRect, popupRect, pad = 8, tolerance = 2 }) {
    if (!pointer || !holdRect) return { action: "release", reason: "no-hold" };
    const area = popupRect ? { left: Math.min(holdRect.left, popupRect.left), top: Math.min(holdRect.top, popupRect.top), right: Math.max(holdRect.right, popupRect.right), bottom: Math.max(holdRect.bottom, popupRect.bottom) } : holdRect;
    if (!pointInRect(pointer, area, pad)) return { action: "release", reason: "left-hold-area" };
    if (popupRect && prevPointer) {
      const now = distanceToRect(pointer, popupRect);
      const before = distanceToRect(prevPointer, popupRect);
      if (now > before + tolerance) return { action: "release", reason: "moving-away" };
    }
    return { action: "keep", reason: "within-hold" };
  }
  function distanceToRect(p, r) {
    const dx = Math.max(r.left - p.x, 0, p.x - r.right);
    const dy = Math.max(r.top - p.y, 0, p.y - r.bottom);
    return Math.hypot(dx, dy);
  }

  // src/content/hover-guards.js
  function healHoverGuards(flags, env) {
    const next = { ...flags };
    const healed = [];
    const anyPopupVisible = !!env.popupVisible || !!env.translateVisible;
    if (next.isMouseOverPopup) {
      if (!anyPopupVisible) {
        next.isMouseOverPopup = false;
        healed.push("isMouseOverPopup:hidden");
      } else if (env.pointerInPopup === false) {
        next.isMouseOverPopup = false;
        healed.push("isMouseOverPopup:pointer-outside");
      }
    }
    if (next.isSelecting && typeof env.buttons === "number" && env.buttons === 0) {
      next.isSelecting = false;
      healed.push("isSelecting:no-button");
    }
    if (next.hasUserSelection && env.selectionEmpty === true) {
      next.hasUserSelection = false;
      healed.push("hasUserSelection:empty");
    }
    if (next.justNavigated && !env.popupVisible) {
      next.justNavigated = false;
      healed.push("justNavigated:hidden");
    }
    return { flags: next, healed };
  }
  function resetHoverGuards() {
    return { isMouseOverPopup: false, isSelecting: false, hasUserSelection: false, justNavigated: false };
  }
  function isStaleFrame(scheduledAt, now, maxAgeMs = 250) {
    return scheduledAt > 0 && now - scheduledAt > maxAgeMs;
  }

  // bookcloth-editions.js
  var IVORY = "#FFF7F3";
  var ON_CLOTH_ALPHA = Object.freeze({ body: 0.94, secondary: 0.88, graphic: 0.7, disc: 0.12, press: 0.06 });
  var PETAL_ALPHA = 61 / 255;
  var GLOW_ALPHA_LIGHT = 36 / 255;
  var GLOW_ALPHA_DARK = 31 / 255;
  var tone = (edge, mid, deep, petal, glow, glowAlpha, petalAlpha = PETAL_ALPHA) => Object.freeze({ edge, mid, deep, petal, petalAlpha, glow, glowAlpha });
  var LINEN_INK = "#211A17";
  var EDITIONS = Object.freeze([
    Object.freeze({
      id: "wine",
      names: { "zh-HK": "酒紅", yue: "酒紅", "zh-CN": "酒红", en: "Wine", ja: "ワイン", ko: "와인" },
      light: tone("#8A333E", "#6E2831", "#541D23", "#2A0A10", "#F0B8BC", GLOW_ALPHA_LIGHT),
      dark: tone("#7C2D38", "#61222B", "#46171D", "#1C0509", "#F0B8BC", GLOW_ALPHA_DARK),
      hub: { x: 0.62, y: 0.3 },
      turn: 0,
      mirrored: false
    }),
    Object.freeze({
      id: "harbour",
      names: { "zh-HK": "維港靛", yue: "維港靛", "zh-CN": "维港靛", en: "Harbour", ja: "ハーバー", ko: "하버" },
      light: tone("#394C70", "#2C3C5C", "#1E2A44", "#0B1224", "#B9C8EA", GLOW_ALPHA_LIGHT),
      dark: tone("#314263", "#263450", "#19233A", "#070C1A", "#B9C8EA", GLOW_ALPHA_DARK),
      hub: { x: 0.7, y: 0.55 },
      turn: 0.08,
      mirrored: false
    }),
    Object.freeze({
      id: "pine",
      names: { "zh-HK": "松綠", yue: "松綠", "zh-CN": "松绿", en: "Pine", ja: "パイン", ko: "파인" },
      light: tone("#2F4F44", "#2A463C", "#1C322A", "#0A1C15", "#BFE0D0", GLOW_ALPHA_LIGHT),
      dark: tone("#2E4C41", "#233B32", "#172A23", "#06140F", "#BFE0D0", GLOW_ALPHA_DARK),
      hub: { x: 0.56, y: 0.1 },
      turn: 0.31,
      mirrored: true
    }),
    Object.freeze({
      id: "puerh",
      names: { "zh-HK": "普洱", yue: "普洱", "zh-CN": "普洱", en: "Pu-erh", ja: "プーアル", ko: "보이차" },
      light: tone("#684128", "#5A3823", "#402616", "#200F06", "#ECCFA8", GLOW_ALPHA_LIGHT),
      dark: tone("#664028", "#4E301E", "#372012", "#170A04", "#ECCFA8", GLOW_ALPHA_DARK),
      hub: { x: 0.74, y: 0.02 },
      turn: 0.55,
      mirrored: false
    }),
    Object.freeze({
      id: "aubergine",
      names: { "zh-HK": "茄紫", yue: "茄紫", "zh-CN": "茄紫", en: "Aubergine", ja: "オーベルジーヌ", ko: "가지색" },
      light: tone("#5E3A5C", "#482B48", "#331C34", "#180A1A", "#E2C2E0", GLOW_ALPHA_LIGHT),
      dark: tone("#53324F", "#3F253D", "#2B172B", "#110613", "#E2C2E0", GLOW_ALPHA_DARK),
      hub: { x: 0.52, y: 0.62 },
      turn: 0.72,
      mirrored: true
    }),
    Object.freeze({
      id: "ink",
      names: { "zh-HK": "墨", yue: "墨", "zh-CN": "墨", en: "Ink", ja: "墨", ko: "먹" },
      light: tone("#4C4245", "#3A3134", "#282023", "#0E090B", "#E6D6D8", GLOW_ALPHA_LIGHT),
      dark: tone("#453B3E", "#342B2E", "#231B1E", "#080405", "#E6D6D8", GLOW_ALPHA_DARK),
      hub: { x: 0.8, y: 0.4 },
      turn: 0.9,
      mirrored: false
    }),
    // 素麻：未漂白的檔案亞麻布面。唯一的淺色布面——前景改用暖深炭墨（onCloth），花瓣是極淡的暖褐「素壓」，
    // 白色花瓣像布面受光；細紙紋加上一層橫向的麻紗紋理。點綴色用克制的 JHK 深紅。
    // app 的 bookcloth.dart 與 ios/JyutShared/Bookcloth.swift 也有這一款（色值相同）；三處都不加入每日輪換（見 DAILY_EDITION_IDS）。
    Object.freeze({
      id: "linen",
      names: { "zh-HK": "素麻", yue: "素麻", "zh-CN": "素麻", en: "Linen", ja: "リネン", ko: "리넨" },
      light: tone("#F1EBDF", "#E7DECF", "#DCD1BE", "#5E4C38", "#FFFFFF", 0.4, 0.075),
      dark: tone("#E6DDCD", "#DBD0BD", "#CFC2AB", "#56442F", "#FFFFFF", 0.32, 0.075),
      hub: { x: 0.58, y: 0.48 },
      turn: 0.42,
      mirrored: true,
      lightCloth: true,
      onCloth: LINEN_INK,
      // 淺布在白色網頁上需要清楚的邊：標題帶下緣 / 精簡標籤邊框（line）與選區浮窗書脊（spine）用麻線色
      line: "#B3A186",
      spine: "#8F7C63",
      speck: "#7A6650",
      accent: { light: "#8A1C1C", lightHover: "#A82626", dark: "#E8A39B", darkHover: "#F2C2BB" }
    })
  ]);
  var EDITION_IDS = Object.freeze(EDITIONS.map((e) => e.id));
  var DAILY_EDITION_IDS = Object.freeze(["wine", "harbour", "pine", "puerh", "aubergine", "ink"]);
  var DEFAULT_EDITION = "wine";
  var DAILY = "daily";
  var THEME_VERSION = 2;
  function editionById(id) {
    return EDITIONS.find((e) => e.id === id) || null;
  }
  function editionForDate(date = /* @__PURE__ */ new Date()) {
    const day = Math.round((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(2026, 0, 1)) / 864e5);
    const n = DAILY_EDITION_IDS.length;
    return editionById(DAILY_EDITION_IDS[(day % n + n) % n]);
  }
  function onClothColor(edition) {
    return edition && edition.onCloth || IVORY;
  }
  function resolveEdition(setting, date = /* @__PURE__ */ new Date()) {
    if (setting === DAILY) return editionForDate(date);
    return editionById(setting) || editionById(DEFAULT_EDITION);
  }
  function hexToRgb(hex) {
    const h = String(hex).replace("#", "");
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  }
  function rgbToHex(rgb) {
    return "#" + rgb.map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, "0")).join("");
  }
  function mix(a, b, t) {
    const A = hexToRgb(a);
    const B = hexToRgb(b);
    return rgbToHex(A.map((c, i) => c + (B[i] - c) * t));
  }
  function rgba(hex, alpha) {
    const [r, g, b] = hexToRgb(hex);
    return `rgba(${r}, ${g}, ${b}, ${+alpha.toFixed(3)})`;
  }
  var LIGHT_PAPER = "#FBF7F1";
  var LIGHT_INK = "#2A2224";
  var DARK_PAPER = "#1C1A1A";
  var DARK_INK = "#ECE6E1";
  function paperPalette(edition, surface) {
    const e = edition || editionById(DEFAULT_EDITION);
    if (surface === "dark") {
      const bg = e.lightCloth ? mix(DARK_PAPER, e.spine || e.dark.deep, 0.06) : mix(DARK_PAPER, e.dark.deep, 0.18);
      const accent2 = e.accent ? e.accent.dark : mix(e.light.glow, e.light.edge, 0.15);
      return {
        surface: "dark",
        bg,
        text: DARK_INK,
        muted: mix(DARK_INK, bg, 0.3),
        label: mix(DARK_INK, bg, 0.42),
        accent: accent2,
        accentHover: e.accent ? e.accent.darkHover : mix(accent2, IVORY, 0.35),
        defColor: mix(DARK_INK, bg, 0.3),
        exampleBg: mix(bg, IVORY, 0.03),
        border: rgba(IVORY, 0.13),
        divider: rgba(IVORY, 0.08),
        dividerStrong: rgba(IVORY, 0.12),
        btnBg: rgba(IVORY, 0.07),
        btnHover: rgba(IVORY, 0.12),
        activeBg: rgba(accent2, 0.12),
        highlightUnderline: rgba(accent2, 0.8)
      };
    }
    const accent = e.accent ? e.accent.light : e.light.mid;
    return {
      surface: "light",
      bg: LIGHT_PAPER,
      text: LIGHT_INK,
      muted: mix(LIGHT_INK, LIGHT_PAPER, 0.28),
      label: mix(LIGHT_INK, LIGHT_PAPER, 0.32),
      accent,
      accentHover: e.accent ? e.accent.lightHover : e.light.edge,
      defColor: mix(LIGHT_INK, LIGHT_PAPER, 0.28),
      exampleBg: mix(LIGHT_PAPER, e.light.edge, 0.035),
      border: rgba(e.spine || e.light.deep, e.spine ? 0.4 : 0.26),
      divider: rgba(e.spine || e.light.deep, 0.09),
      dividerStrong: rgba(e.spine || e.light.deep, 0.14),
      btnBg: rgba(e.spine || e.light.deep, 0.06),
      btnHover: rgba(e.spine || e.light.deep, 0.1),
      activeBg: rgba(accent, 0.07),
      highlightUnderline: rgba(accent, 0.6)
    };
  }
  function buildThemeVars(edition, surface) {
    const e = edition || editionById(DEFAULT_EDITION);
    const p = paperPalette(e, surface);
    const t = surface === "dark" ? e.dark : e.light;
    return {
      "--popup-bg": p.bg,
      "--popup-border": p.border,
      "--popup-text": p.text,
      "--popup-text-muted": p.muted,
      "--popup-text-label": p.label,
      "--popup-accent": p.accent,
      "--popup-accent-hover": p.accentHover,
      "--popup-word-color": onClothColor(e),
      "--popup-def-color": p.defColor,
      "--popup-def-yue": p.text,
      "--popup-divider": p.divider,
      "--popup-divider-strong": p.dividerStrong,
      "--popup-example-bg": p.exampleBg,
      "--popup-btn-bg": p.btnBg,
      "--popup-btn-hover": p.btnHover,
      "--popup-btn-speaking": p.accent,
      "--popup-btn-speaking-text": surface === "dark" ? p.bg : IVORY,
      "--popup-active-bg": p.activeBg,
      "--jy-cloth-edge": t.edge,
      "--jy-cloth-mid": t.mid,
      "--jy-cloth-deep": t.deep,
      // 箭頭接在布面受光的上緣：取 edge 與 mid 之間
      "--jy-cloth-arrow": mix(t.edge, t.mid, 0.4),
      // 布面前景（標題詞頭、齒輪、精簡標籤拼音）與其透明度級別
      "--jy-on-cloth": onClothColor(e),
      "--jy-on-cloth-secondary": rgba(onClothColor(e), ON_CLOTH_ALPHA.secondary),
      "--jy-on-cloth-graphic": rgba(onClothColor(e), ON_CLOTH_ALPHA.graphic),
      "--jy-on-cloth-disc": rgba(onClothColor(e), e.lightCloth ? 0.08 : ON_CLOTH_ALPHA.disc),
      // 布面邊線（標題帶下緣、精簡標籤邊框、箭頭描邊）與選區浮窗書脊
      "--jy-cloth-line": e.line || t.deep,
      "--jy-cloth-spine": e.spine || t.mid
    };
  }
  function clothAssetPath(id, surface) {
    return `assets/bookcloth/${id}-${surface === "dark" ? "dark" : "light"}.svg`;
  }
  function paperAssetPath(surface) {
    return `assets/bookcloth/paper-${surface === "dark" ? "dark" : "light"}.svg`;
  }
  var THEME_MODES = Object.freeze(["manual", "follow_system", "follow_page", "auto_time"]);
  function parseHm(v, fallback) {
    const [h, m] = String(v || fallback).split(":").map(Number);
    return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
  }
  function resolveSurface({ mode, surface, now = /* @__PURE__ */ new Date(), dayStart = "07:00", nightStart = "19:00", systemDark = false, pageDark = false }) {
    if (mode === "follow_system") return systemDark ? "dark" : "light";
    if (mode === "follow_page") return pageDark ? "dark" : "light";
    if (mode === "auto_time") {
      const cur = now.getHours() * 60 + now.getMinutes();
      const d = parseHm(dayStart, "07:00");
      const n = parseHm(nightStart, "19:00");
      const isDay = d < n ? cur >= d && cur < n : cur >= d || cur < n;
      return isDay ? "light" : "dark";
    }
    return surface === "dark" ? "dark" : "light";
  }
  var LEGACY_THEME_MAP = Object.freeze({
    classic: ["wine", "light"],
    academic: ["wine", "light"],
    // 香港紅
    hk_red: ["wine", "light"],
    bookcloth: ["wine", "light"],
    ocean: ["harbour", "light"],
    mint: ["pine", "light"],
    warm: ["puerh", "light"],
    dark: ["ink", "dark"],
    night: ["ink", "dark"],
    // 深邃夜色
    ink: ["ink", "dark"],
    // 墨韻（舊版深灰主題）
    glass: ["ink", "dark"]
    // 毛玻璃
  });
  function migrateLegacyThemeSettings(stored = {}) {
    if (Number(stored.popupThemeVersion) >= THEME_VERSION) return null;
    const mode = THEME_MODES.includes(stored.popupThemeMode) ? stored.popupThemeMode : "manual";
    const map = (key) => {
      if (key === DAILY || EDITION_IDS.includes(key)) {
        if (key in LEGACY_THEME_MAP) return LEGACY_THEME_MAP[key];
        return [key, "light"];
      }
      return LEGACY_THEME_MAP[key] || null;
    };
    let edition;
    let surface;
    if (mode === "manual") {
      [edition, surface] = map(stored.popupTheme) || [DEFAULT_EDITION, "light"];
    } else {
      const picked = map(stored.popupThemeDay) || map(stored.popupThemeNight) || map(stored.popupTheme) || [DEFAULT_EDITION, "light"];
      edition = picked[0];
      surface = stored.popupSurface === "dark" ? "dark" : "light";
    }
    return {
      set: { popupTheme: edition, popupSurface: surface, popupThemeMode: mode, popupThemeVersion: THEME_VERSION },
      remove: ["popupThemeDay", "popupThemeNight"]
    };
  }
  function normalizeThemeSettings(stored = {}) {
    const migrated = migrateLegacyThemeSettings(stored);
    const s = migrated ? { ...stored, ...migrated.set } : stored;
    const popupTheme = s.popupTheme === DAILY || EDITION_IDS.includes(s.popupTheme) ? s.popupTheme : DEFAULT_EDITION;
    return {
      popupTheme,
      popupSurface: s.popupSurface === "dark" ? "dark" : "light",
      popupThemeMode: THEME_MODES.includes(s.popupThemeMode) ? s.popupThemeMode : "manual",
      popupThemeDayStart: s.popupThemeDayStart || "07:00",
      popupThemeNightStart: s.popupThemeNightStart || "19:00"
    };
  }

  // src/content/tts-fallback.js
  function resolveTtsFallbackText(failure, pending, currentSessionId) {
    if (!pending || !pending.text) return "";
    if (pending.sessionId !== currentSessionId) return "";
    const failedSession = failure && failure.sessionId;
    if (failedSession && failedSession !== pending.sessionId) return "";
    return pending.text;
  }

  // src/shared/ruby-tab-palette.js
  var RUBY_NEUTRAL_TAB_PALETTE = Object.freeze({
    tabBg: "#37393B",
    tabFg: "#ECEEF2",
    chipWash: "rgba(148, 154, 164, 0.24)",
    washLight: "transparent",
    ruleLight: "#787C82",
    washDark: "transparent",
    ruleDark: "#A8ADB5"
  });
  var RUBY_TAB_PALETTES = Object.freeze({
    "ruby-red": Object.freeze({
      tabBg: "#4D2329",
      tabFg: "#FFB3C1",
      chipWash: "rgba(224, 62, 82, 0.26)",
      washLight: "rgba(224, 62, 82, 0.22)",
      ruleLight: "#E03E52",
      washDark: "rgba(224, 62, 82, 0.28)",
      ruleDark: "#FF758F"
    }),
    "ruby-blue": Object.freeze({
      tabBg: "#233758",
      tabFg: "#A8CEFF",
      chipWash: "rgba(59, 130, 246, 0.28)",
      washLight: "rgba(59, 130, 246, 0.22)",
      ruleLight: "#3B82F6",
      washDark: "rgba(59, 130, 246, 0.28)",
      ruleDark: "#60A5FA"
    }),
    "ruby-green": Object.freeze({
      tabBg: "#1B4835",
      tabFg: "#7CEAB9",
      chipWash: "rgba(31, 191, 122, 0.28)",
      washLight: "rgba(31, 191, 122, 0.22)",
      ruleLight: "#1FBF7A",
      washDark: "rgba(31, 191, 122, 0.28)",
      ruleDark: "#5FE0A3"
    }),
    "ruby-orange": Object.freeze({
      tabBg: "#544515",
      tabFg: "#FDE047",
      chipWash: "rgba(234, 179, 8, 0.28)",
      washLight: "rgba(234, 179, 8, 0.24)",
      ruleLight: "#EAB308",
      washDark: "rgba(234, 179, 8, 0.28)",
      ruleDark: "#FDE047"
    }),
    "ruby-purple": Object.freeze({
      tabBg: "#3A2C58",
      tabFg: "#D2C4FF",
      chipWash: "rgba(139, 92, 246, 0.28)",
      washLight: "rgba(139, 92, 246, 0.22)",
      ruleLight: "#8B5CF6",
      washDark: "rgba(139, 92, 246, 0.28)",
      ruleDark: "#A78BFA"
    })
  });
  function normalizeRubyRtBackground(val) {
    if (val === true || val === "solid") return "solid";
    if (val === false || val === "none") return "none";
    if (val === "fade") return "fade";
    if (val === "tab") return "tab";
    return "tab";
  }
  function resolveRubyTabPalette(rubyHoverStyle, isDark) {
    const isDashedVariant = rubyHoverStyle === "ruby-underline" || rubyHoverStyle === "ruby-border";
    const base = isDashedVariant ? RUBY_NEUTRAL_TAB_PALETTE : RUBY_TAB_PALETTES[rubyHoverStyle] || RUBY_TAB_PALETTES["ruby-red"];
    return {
      tabBg: base.tabBg,
      tabFg: base.tabFg,
      chipWash: base.chipWash,
      wash: isDark ? base.washDark : base.washLight,
      rule: isDark ? base.ruleDark : base.ruleLight,
      useDoubleRule: !isDashedVariant
    };
  }

  // src/content/zh-translations.js
  var ZH_DATA_FILE = "dictionary-zh.json";
  var ZH_CHARMAP_FILE = "zh-hant-to-hans.json";
  function isChineseUiLang(uiLang) {
    return typeof uiLang === "string" && /^(zh|yue)/i.test(uiLang.trim());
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

  // src/content/to-jyutping-lite.js
  var ONSET = ["", "b", "p", "m", "f", "d", "t", "n", "l", "g", "k", "ng", "gw", "kw", "w", "h", "z", "c", "s", "j"];
  var NUCLEUS = ["aa", "a", "e", "i", "o", "u"];
  var RHYME = ["oe", "oen", "oeng", "oet", "oek", "eoi", "eon", "eot", "yu", "yun", "yut", "m", "ng"];
  var CODA = ["", "i", "u", "m", "n", "ng", "p", "t", "k"];
  function decodeJyutping(id) {
    const final = Math.floor(id % 402 / 6);
    return ONSET[Math.floor(id / 402)] + (final >= 54 ? RHYME[final - 54] : NUCLEUS[Math.floor(final / 9)] + CODA[final % 9]) + (id % 6 + 1);
  }
  function parseTrie(data) {
    const root = /* @__PURE__ */ new Map();
    const s = Array.from(data);
    const nodes = [root];
    const depths = [0];
    for (let i = 1; nodes.length && i < s.length; ) {
      let p = nodes[nodes.length - 1];
      let d = depths[depths.length - 1];
      while (i < s.length && s[i].codePointAt(0) >= 256) {
        const u = /* @__PURE__ */ new Map();
        p.set(s[i++], u);
        p = u;
        d++;
      }
      const values = [];
      while (i < s.length && s[i].codePointAt(0) < 123) {
        const w = [];
        for (let c = 0; c < d; ) {
          w.push(decodeJyutping((s[i++].charCodeAt(0) - 33) * 90 + (s[i++].charCodeAt(0) - 33)));
          if (s[i] === "~") i++;
          else c++;
        }
        values.push(w.join(" "));
      }
      if (values.length) p.v = values;
      if (s[i] === "{") {
        i++;
        nodes.push(p);
        depths.push(d);
      } else if (s[i] === "}") {
        i++;
        nodes.pop();
        depths.pop();
      }
    }
    return root;
  }
  function createToJyutpingLexicon(text) {
    const root = parseTrie(String(text || ""));
    const nodeOf = (word) => {
      let t = root;
      for (const ch of Array.from(String(word || ""))) {
        t = t.get(ch);
        if (!t) return null;
      }
      return t === root ? null : t;
    };
    return {
      /** 逐字讀音（前向最長匹配），與 to-jyutping 的 getJyutpingList 相同：[[字, 讀音|null], …] */
      get(s) {
        const r = [];
        for (let a = Array.from(String(s || "")), i = 0; i < a.length; ) {
          let t = root;
          let c = "";
          let k = i;
          for (let j = i; j < a.length; j++) {
            const u = t.get(a[j]);
            if (!u) break;
            t = u;
            if (u.v) {
              c = u.v[0];
              k = j;
            }
          }
          if (k === i) r.push([a[i++], c || null]);
          else for (const d = c.split(" "), n = i; i <= k; i++) r.push([a[i], d[i - n]]);
        }
        return r;
      },
      /**
       * 逐字讀音並標記是否命中多字上下文詞組：[{ char, reading, isPhrase }, …]。
       * 全網注音時僅在 isPhrase === true 時採納 to-jyutping 的語境消歧，避免單字書面預設音蓋過粵典口語高頻音。
       */
      getWithPhraseFlags(s) {
        const r = [];
        for (let a = Array.from(String(s || "")), i = 0; i < a.length; ) {
          let t = root;
          let c = "";
          let k = i;
          for (let j = i; j < a.length; j++) {
            const u = t.get(a[j]);
            if (!u) break;
            t = u;
            if (u.v) {
              c = u.v[0];
              k = j;
            }
          }
          if (k === i) {
            r.push({ char: a[i++], reading: c || "", isPhrase: false });
          } else {
            for (const d = c.split(" "), n = i; i <= k; i++) {
              r.push({ char: a[i], reading: d[i - n] || "", isPhrase: true });
            }
          }
        }
        return r;
      },
      /** 這個詞（多字或單字）是否為詞表的詞條 */
      has(word) {
        const n = nodeOf(word);
        return !!(n && n.v);
      },
      /** 詞條的全部讀音（詞表次序，第一個為最常用），沒有則 [] */
      readings(word) {
        const n = nodeOf(word);
        return n && n.v ? n.v.slice() : [];
      }
    };
  }

  // src/content/jyutfont-injector.js
  var JYUTFONT_FAMILY = "JHKJyutpingSans";
  var JYUTFONT_SMALL_FAMILY = "JHKJyutpingSansSmall";
  var JYUTFONT_TINY_FAMILY = "JHKJyutpingSansTiny";
  var JYUTFONT_ASSET_PATH = "fonts/jyutfont/JHKJyutpingSans.woff2";
  var JYUTFONT_UNICODE_RANGE = "U+2E80-2FDF,U+3000-303F,U+3400-4DBF,U+4E00-9FFF,U+F900-FAFF,U+FE30-FE4F,U+FF00-FFEF,U+20000-323AF";
  var STYLE_ID3 = "jyutping-jyutfont-styles";
  var ATTR_STACK = "data-jhk-jyutfont";
  var ATTR_TIGHT = "data-jhk-jyutfont-tight";
  var ATTR_SMALL = "data-jhk-jyutfont-small";
  var ATTR_TINY = "data-jhk-jyutfont-tiny";
  var ATTR_NATIVE_RUBY = "data-jhk-jyutfont-native-ruby";
  var HAN_RE = new RegExp("\\p{Script=Han}", "u");
  var MONOSPACED_RE = /mono|courier|consol|menlo|monaco|等寬|等幅/i;
  var SKIP_SELECTOR = "script,style,noscript,textarea,input,option,optgroup,title,code,pre,kbd,samp,svg,rt,rp,#jyutping-popup,#jyutping-toast-container,#jyutping-longpress-ring,#jyutping-jyutfont-hl-host,[data-jhk-tg-ui]";
  var COMPACT_CONTROL_SELECTOR = 'button,[role="button"],summary,select';
  var ALL_JYUTFONT_FAMILIES = /* @__PURE__ */ new Set([
    JYUTFONT_FAMILY,
    JYUTFONT_SMALL_FAMILY,
    JYUTFONT_TINY_FAMILY
  ]);
  var MARK_DELAY = 100;
  var active = false;
  var currentToneStyle = "superscript";
  var runId = 0;
  var fontLoadPromise = null;
  var loadedDocumentRef = null;
  var stacks = [];
  var seen = /* @__PURE__ */ new WeakSet();
  var observer = null;
  var pendingRoots = /* @__PURE__ */ new Set();
  var markTimer = null;
  function normalizeFullPageRubyEngine(raw) {
    return raw === "jyutfont" ? "jyutfont" : "ruby";
  }
  function resolveJyutfontFeatureSettings(toneDisplayStyle) {
    if (toneDisplayStyle === "hidden") return '"ss02"';
    if (toneDisplayStyle === "normal") return '"ss03"';
    return "normal";
  }
  function setJyutfontToneStyle(toneDisplayStyle) {
    currentToneStyle = toneDisplayStyle === "hidden" || toneDisplayStyle === "normal" ? toneDisplayStyle : "superscript";
    if (active) syncStylesheet();
  }
  function parseFontStack(value) {
    return (String(value || "").match(/\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^,]+)/g) || []).map((f) => f.trim()).filter(Boolean);
  }
  function unquoteFamily(family) {
    return String(family || "").replace(/^(["'])(.*)\1$/, "$2");
  }
  function isMonospaceStack(stack) {
    const names = stack.map(unquoteFamily);
    return names.some((n) => n === "monospace" || n === "ui-monospace") || MONOSPACED_RE.test(names[0] || "");
  }
  function resolveJyutfontFamilyForElement(el, fontSize) {
    if (!Number.isFinite(fontSize) || fontSize <= 0 || fontSize >= 15.5) {
      return JYUTFONT_FAMILY;
    }
    if (el && typeof el.closest === "function" && el.closest(COMPACT_CONTROL_SELECTOR)) {
      return JYUTFONT_FAMILY;
    }
    if (fontSize <= 12.5) {
      return JYUTFONT_TINY_FAMILY;
    }
    return JYUTFONT_SMALL_FAMILY;
  }
  async function loadJyutfontFace() {
    if (typeof FontFace === "undefined" || typeof document === "undefined" || !document.fonts) {
      return true;
    }
    if (fontLoadPromise && loadedDocumentRef === document) {
      return fontLoadPromise;
    }
    loadedDocumentRef = document;
    fontLoadPromise = (async () => {
      try {
        const runtime = typeof chrome !== "undefined" && chrome.runtime && typeof chrome.runtime.getURL === "function" ? chrome.runtime : null;
        const url = runtime ? runtime.getURL(JYUTFONT_ASSET_PATH) : `/${JYUTFONT_ASSET_PATH}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buffer = await res.arrayBuffer();
        const baseDesc = {
          weight: "100 900",
          style: "normal",
          unicodeRange: JYUTFONT_UNICODE_RANGE
        };
        const faces = [
          new FontFace(JYUTFONT_FAMILY, buffer, baseDesc),
          new FontFace(JYUTFONT_SMALL_FAMILY, buffer, { ...baseDesc, sizeAdjust: "122%" }),
          new FontFace(JYUTFONT_TINY_FAMILY, buffer, { ...baseDesc, sizeAdjust: "134%" })
        ];
        await Promise.all(faces.map((f) => f.load()));
        for (const f of faces) document.fonts.add(f);
        return true;
      } catch (err) {
        console.warn("[JHK Jyutfont] Failed to load JHKJyutpingSans.woff2:", err);
        fontLoadPromise = null;
        loadedDocumentRef = null;
        return false;
      }
    })();
    return fontLoadPromise;
  }
  function getOrCreateStyleEl() {
    let el = document.getElementById(STYLE_ID3);
    if (!el) {
      el = document.createElement("style");
      el.id = STYLE_ID3;
      (document.head || document.documentElement).appendChild(el);
    }
    return el;
  }
  function syncStylesheet() {
    if (!active) return;
    const el = getOrCreateStyleEl();
    const fontRules = stacks.map((entry, i) => `[${ATTR_STACK}="${i}"]{font-family:"${entry.family}",${entry.stack}!important}`).join("\n");
    const feat = resolveJyutfontFeatureSettings(currentToneStyle);
    const featRule = feat !== "normal" ? `
[${ATTR_STACK}]{font-feature-settings:${feat}!important}` : "";
    el.textContent = `${fontRules}${featRule}
[${ATTR_TIGHT}]{line-height:2.15!important}
[${ATTR_SMALL}]{line-height:2.45!important}
[${ATTR_TINY}]{line-height:2.65!important}
[${ATTR_NATIVE_RUBY}],[${ATTR_NATIVE_RUBY}] *{font-feature-settings:"ss01"!important}`;
  }
  function hasVisibleNativeRt(ruby) {
    const rts = ruby.querySelectorAll("rt");
    if (!rts.length) return false;
    for (const rt of rts) {
      if (!rt.textContent || !rt.textContent.trim()) continue;
      const cs = getComputedStyle(rt);
      if (cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0") {
        return true;
      }
    }
    return false;
  }
  function shouldSkipParent(parent) {
    if (!parent || parent.closest(SKIP_SELECTOR)) return true;
    if (parent.isContentEditable) return true;
    return false;
  }
  function hanHoldersIn(roots) {
    const holders = /* @__PURE__ */ new Set();
    for (const root of roots) {
      if (!root || !root.isConnected) continue;
      if (root.nodeType === Node.TEXT_NODE) {
        const parent = root.parentElement;
        if (!shouldSkipParent(parent) && HAN_RE.test(root.nodeValue || "")) {
          const ruby = parent.closest("ruby");
          if (ruby && hasVisibleNativeRt(ruby)) {
            ruby.setAttribute(ATTR_NATIVE_RUBY, "");
          } else {
            holders.add(parent);
          }
        }
        continue;
      }
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          const parent = node.parentElement;
          if (shouldSkipParent(parent)) return NodeFilter.FILTER_REJECT;
          return HAN_RE.test(node.nodeValue || "") ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
        }
      });
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const parent = n.parentElement;
        if (!parent) continue;
        const ruby = parent.closest("ruby");
        if (ruby && hasVisibleNativeRt(ruby)) {
          ruby.setAttribute(ATTR_NATIVE_RUBY, "");
        } else {
          holders.add(parent);
        }
      }
    }
    return holders;
  }
  function markRoots(roots) {
    if (!active) return;
    const holders = hanHoldersIn(roots);
    const candidates = [...holders].filter((el) => !seen.has(el) && !el.hasAttribute(ATTR_STACK)).map((el) => {
      seen.add(el);
      const cs = getComputedStyle(el);
      const stack = parseFontStack(cs.fontFamily || "sans-serif");
      while (stack.length > 0 && ALL_JYUTFONT_FAMILIES.has(unquoteFamily(stack[0] || ""))) {
        stack.shift();
      }
      const fontSize = Number.parseFloat(cs.fontSize);
      const lineHeight = Number.parseFloat(cs.lineHeight);
      const family = resolveJyutfontFamilyForElement(el, fontSize);
      let sizeTier = "normal";
      if (family === JYUTFONT_TINY_FAMILY) sizeTier = "tiny";
      else if (family === JYUTFONT_SMALL_FAMILY) sizeTier = "small";
      const minLhRatio = sizeTier === "tiny" ? 2.55 : sizeTier === "small" ? 2.35 : 2.05;
      const tight = cs.lineHeight === "normal" || Number.isFinite(fontSize) && Number.isFinite(lineHeight) && lineHeight < minLhRatio * fontSize;
      return { el, family, stack, tight, sizeTier };
    }).filter(({ stack }) => stack.length > 0 && !isMonospaceStack(stack));
    const prevCount = stacks.length;
    for (const { el, family, stack, tight, sizeTier } of candidates) {
      const stackStr = stack.join(",");
      const key = `${family}::${stackStr}`;
      let index = stacks.findIndex((s) => s.key === key);
      if (index === -1) {
        index = stacks.push({ key, family, stack: stackStr }) - 1;
      }
      el.setAttribute(ATTR_STACK, String(index));
      if (sizeTier === "tiny") {
        if (tight) el.setAttribute(ATTR_TINY, "");
      } else if (sizeTier === "small") {
        if (tight) el.setAttribute(ATTR_SMALL, "");
      } else if (tight) {
        el.setAttribute(ATTR_TIGHT, "");
      }
    }
    if (stacks.length > prevCount || !document.getElementById(STYLE_ID3)) {
      syncStylesheet();
    }
  }
  function flushPending() {
    markTimer = null;
    if (!active || !pendingRoots.size) return;
    const roots = [...pendingRoots];
    pendingRoots.clear();
    markRoots(roots);
  }
  async function enableJyutfontAnnotations(options = {}) {
    if (options && options.toneStyle !== void 0) {
      currentToneStyle = options.toneStyle === "hidden" || options.toneStyle === "normal" ? options.toneStyle : "superscript";
    }
    const myRun = ++runId;
    const loaded = await loadJyutfontFace();
    if (!loaded || myRun !== runId) return false;
    active = true;
    if (document.body) {
      markRoots([document.body]);
      if (!observer) {
        observer = new MutationObserver((records) => {
          if (!active) return;
          for (const record of records) {
            if (record.type === "characterData") {
              pendingRoots.add(record.target);
            } else {
              for (const node of record.addedNodes) pendingRoots.add(node);
            }
          }
          if (pendingRoots.size && markTimer === null) {
            markTimer = setTimeout(flushPending, MARK_DELAY);
          }
        });
        observer.observe(document.body, { childList: true, characterData: true, subtree: true });
      }
    }
    return true;
  }
  function disableJyutfontAnnotations() {
    runId++;
    active = false;
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (markTimer !== null) {
      clearTimeout(markTimer);
      markTimer = null;
    }
    pendingRoots.clear();
    if (typeof document !== "undefined") {
      const styleEl = document.getElementById(STYLE_ID3);
      if (styleEl) styleEl.remove();
      document.querySelectorAll(
        `[${ATTR_STACK}],[${ATTR_TIGHT}],[${ATTR_SMALL}],[${ATTR_TINY}],[${ATTR_NATIVE_RUBY}]`
      ).forEach((el) => {
        el.removeAttribute(ATTR_STACK);
        el.removeAttribute(ATTR_TIGHT);
        el.removeAttribute(ATTR_SMALL);
        el.removeAttribute(ATTR_TINY);
        el.removeAttribute(ATTR_NATIVE_RUBY);
      });
    }
    stacks = [];
    seen = /* @__PURE__ */ new WeakSet();
  }
  function isJyutfontActive() {
    return active;
  }

  // src/content/index.js
  (function() {
    "use strict";
    const contentScriptId = Math.random().toString(36).slice(2);
    document.documentElement.setAttribute("data-jyutping-tts-owner", contentScriptId);
    let dictionary = {};
    let popup = null;
    let popupArrow = null;
    let isEnabled = true;
    let displayMode = "jyutping";
    let toneStyle = "superscript";
    let popupDisplayStyle = "full";
    let popupAlign = "left";
    let feitsuiEnhancer = null;
    let telegramEnhancer = null;
    let lyricSentenceReadings = null;
    let lyricToJyutping = null;
    let lyricToSimplified = null;
    let simplifiedCharMapPromise = null;
    let sharedWordCostLookup = null;
    let wordCostsLoadPromise = null;
    let lyricSentenceReadingsSettled = false;
    let lyricSentenceReadingsPromise = null;
    let sharedCompoundReadings = null;
    let sharedCompoundReadingsSource = null;
    const feitsuiFallbackTransCache = /* @__PURE__ */ new Map();
    const feitsuiFallbackPending = /* @__PURE__ */ new Map();
    function fetchExtensionAsset(file) {
      const manifest = chrome.runtime.getManifest();
      return fetch(chrome.runtime.getURL(file) + "?v=" + manifest.version, { cache: "no-cache" }).then((response) => {
        if (!response.ok) throw new Error("HTTP " + response.status);
        return response;
      });
    }
    function ensureSimplifiedCharMapLoaded() {
      if (lyricToSimplified) return Promise.resolve();
      if (!simplifiedCharMapPromise) {
        simplifiedCharMapPromise = fetchExtensionAsset("zh-hant-to-hans.json").then((r) => r.json()).then((data) => {
          lyricToSimplified = createCharConverter(data);
        }).catch((err) => {
          simplifiedCharMapPromise = null;
          throw err;
        });
      }
      return simplifiedCharMapPromise;
    }
    function ensureWordCostsLoaded() {
      if (sharedWordCostLookup) return Promise.resolve();
      if (!wordCostsLoadPromise) {
        wordCostsLoadPromise = fetchExtensionAsset("word-costs.json").then((r) => r.json()).then((data) => {
          sharedWordCostLookup = createWordCostLookup(data);
          if (feitsuiEnhancer) feitsuiEnhancer.onDictionaryLoaded();
        }).catch((err) => {
          wordCostsLoadPromise = null;
          console.warn("[JHK Segmenter] word-costs.json 載入失敗：", err && (err.message || err));
        });
      }
      return wordCostsLoadPromise;
    }
    function ensureSegmenterAssetsLoaded() {
      if (!lyricSentenceReadingsPromise) {
        lyricSentenceReadingsPromise = Promise.allSettled([
          fetchExtensionAsset("char-readings.json").then((r) => r.json()).then((data) => {
            lyricSentenceReadings = data && data.chars || null;
          }),
          fetchExtensionAsset("vendor/to-jyutping/trie.txt").then((r) => r.text()).then((text) => {
            lyricToJyutping = createToJyutpingLexicon(text);
          }),
          ensureWordCostsLoaded(),
          ensureSimplifiedCharMapLoaded()
        ]).then((results) => {
          const labels = ["char-readings.json", "to-jyutping 詞表", "word-costs.json", "zh-hant-to-hans.json"];
          results.forEach((res, idx) => {
            if (res.status === "rejected") {
              console.warn(`[JHK Segmenter] ${labels[idx]} 載入失敗：`, res.reason && (res.reason.message || res.reason));
            }
          });
          lyricSentenceReadingsSettled = true;
          if (feitsuiEnhancer) feitsuiEnhancer.onDictionaryLoaded();
        });
      }
      return lyricSentenceReadingsPromise;
    }
    function getSharedCharReadingCounts(ch) {
      if (lyricSentenceReadings) {
        if (lyricSentenceReadings[ch]) return lyricSentenceReadings[ch];
        const tradCh = dictionary && dictionary[ch] && dictionary[ch].traditional;
        if (tradCh && lyricSentenceReadings[tradCh]) return lyricSentenceReadings[tradCh];
      }
      if (!dictionary) return null;
      if (sharedCompoundReadingsSource !== dictionary) {
        sharedCompoundReadings = buildCharReadingCounts(dictionary);
        sharedCompoundReadingsSource = dictionary;
      }
      return sharedCompoundReadings.get(ch) || null;
    }
    function getEffectiveEntryJyutping(word, entry) {
      if (!entry) return "";
      if (!isMandarinBridgeEntry(entry)) return entry.jyutping || "";
      const headword = entry.traditional || word || "";
      const rawJp = (entry.jyutping || "").trim();
      if (rawJp && dictionary && Object.keys(dictionary).length > 0) {
        const c0 = Array.isArray(entry.cantonese) ? entry.cantonese[0] : null;
        const sameAsCounterpart = c0 && c0 !== headword && dictionary[c0] && dictionary[c0].jyutping === rawJp;
        if (!sameAsCounterpart) {
          const cjkChars = Array.from(headword).filter((ch) => CJK_CHAR_RE2.test(ch));
          const syls = rawJp.split(/\s+/).filter(Boolean);
          if (cjkChars.length > 0 && cjkChars.length === syls.length) {
            const allCharsMatch = cjkChars.every((ch, i) => {
              const ce = dictionary[ch];
              if (!ce) return true;
              if (ce.jyutping === syls[i]) return true;
              return Array.isArray(ce.entries) && ce.entries.some(
                (sub) => Array.isArray(sub.pronunciations) && sub.pronunciations.some((p) => p && p.jyutping === syls[i])
              );
            });
            if (allCharsMatch) return rawJp;
          }
        }
      }
      if (dictionary && Object.keys(dictionary).length > 0) {
        return resolveLiteralJyutping(headword, {
          dictionary,
          getWordCost: sharedWordCostLookup || null,
          getCharReadingCounts: getSharedCharReadingCounts,
          getContextDetails: (s) => lyricToJyutping ? lyricToJyutping.getWithPhraseFlags(s) : null
        });
      }
      return "";
    }
    function buildFeitsuiFallbackEntry(word, jyutping, engText) {
      const jp = String(jyutping || "").trim();
      const yale = jp ? jyutpingToYale(jp) : "";
      const eng = engText || machineTranslateText(currentLang).prompt;
      return {
        traditional: word,
        simplified: lyricToSimplified ? lyricToSimplified(word) : word,
        jyutping: jp,
        yale,
        english: [eng],
        examples: [null],
        entries: [{
          id: 0,
          pos: "",
          pronunciations: jp ? [{ jyutping: jp, yale }] : [],
          defs: [{ yue: "", eng, egs: [] }]
        }],
        _feitsuiFallback: true,
        _feitsuiNeedsTranslation: !engText
      };
    }
    function requestFeitsuiFallbackTranslation(word) {
      if (!word) return Promise.resolve("");
      const cached = feitsuiFallbackTransCache.get(word);
      if (cached) return Promise.resolve(cached);
      const pending = feitsuiFallbackPending.get(word);
      if (pending) return pending;
      const request = new Promise((resolve) => {
        try {
          chrome.runtime.sendMessage(
            { action: "translateYueDef", text: word, targetLang: "en", engine: "google" },
            (resp) => {
              if (chrome.runtime.lastError) {
                resolve("");
                return;
              }
              resolve(resp && resp.success && resp.translation ? String(resp.translation).trim() : "");
            }
          );
        } catch (_) {
          resolve("");
        }
      }).then((translated) => {
        feitsuiFallbackPending.delete(word);
        if (translated) feitsuiFallbackTransCache.set(word, translated);
        return translated;
      });
      feitsuiFallbackPending.set(word, request);
      return request;
    }
    function mountFeitsuiTranslateButton(popupMain, word, jyutping, rect) {
      const host = popupMain && popupMain.querySelector(".def-content-text");
      if (!host || host.querySelector(".jhk-mt-btn")) return;
      const text = machineTranslateText(currentLang);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "jhk-mt-btn";
      btn.textContent = text.action;
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (btn.disabled) return;
        btn.disabled = true;
        btn.textContent = text.busy;
        requestFeitsuiFallbackTranslation(word).then((translated) => {
          if (!translated) {
            btn.disabled = false;
            btn.textContent = text.failed;
            return;
          }
          if (currentWord === word && popup && popup.style.display !== "none") {
            showPopup({ word, entry: buildFeitsuiFallbackEntry(word, jyutping, translated) }, rect);
          }
        });
      });
      host.appendChild(document.createTextNode(" "));
      host.appendChild(btn);
    }
    let popupThemeMode = "manual";
    let popupTheme = "wine";
    let popupSurface = "light";
    let popupThemeDayStart = "07:00";
    let popupThemeNightStart = "19:00";
    let ttsEnabled = true;
    let ttsEngine = "edgeTts";
    let edgeTtsMode = "default";
    let edgeTtsUrl = "";
    const EDGE_TTS_DEFAULT_URL = "https://jyut.hk/api/tts";
    let azureTtsKey = "";
    let azureTtsRegion = "";
    let azureTtsVoice = "zh-HK-HiuMaanNeural";
    let ttsRate = 0.9;
    let customZhFont = "";
    let customEnFont = "";
    let currentRange = null;
    let highlightSpans = [];
    let highlightOverlay = null;
    let jyutfontHlHost = null;
    let jyutfontHlRoot = null;
    let highlightedRubyElement = null;
    let activePopupRubyElement = null;
    let highlightStyle = "yellow";
    let rubyHoverStyle = "ruby-red";
    let rubyRtBackground = "tab";
    let currentWord = null;
    let currentActiveReading = null;
    let currentContextSentence = "";
    let hoverModifier = "none";
    let compactExpandKey = "none";
    let isMouseOverPopup = false;
    let popupShowingFull = false;
    let lastModifierState = { altKey: false, ctrlKey: false, shiftKey: false, metaKey: false };
    const popupLifecycle = createPopupHideLifecycle({
      hide: (meta) => {
        hidePopup();
        if (meta && meta.fromGraceTimer && isEnabled && !isMouseOverPopup && (currentMouseX !== 0 || currentMouseY !== 0)) {
          handleMouseOver({ clientX: currentMouseX, clientY: currentMouseY, ...lastModifierState });
        }
      },
      isMouseOverPopup: () => isMouseOverPopup,
      isAutoHideBlocked: () => !!(popup && popup.querySelector(".popup-qa-container")) || // 主彈窗問答開啟
      !!(translatePopup && translatePopup.querySelector(".popup-qa-container")) || // 翻譯浮窗問答開啟
      !!(popup && popup.classList.contains("jyutping-popup-pinned")) || // AI 翻譯中
      isReportFormOpen() || // 報告表單開啟（明確操作，僅 Esc / 點擊外部關閉）
      !!(translatePopup && translatePopup.classList.contains("jyutping-popup-pinned")),
      // 翻譯浮窗顯示時給更長的移動時間
      getHideDelay: (delay) => translatePopup && translatePopup.style.display !== "none" ? Math.max(delay, 300) : delay
    });
    let justNavigated = false;
    let resetHoverGuardsHook = null;
    const pointerHistory = [];
    let anchorExitPoint = null;
    let hoverMoveRaf = 0;
    let hoverMoveRafAt = 0;
    let pendingHoverEvent = null;
    function isElementShown(el) {
      return !!el && el.style.display !== "none" && el.isConnected;
    }
    function isPointerInAnyPopup(x, y) {
      const pt2 = { x, y };
      for (const el of [popup, translatePopup, popupSubwordsFlyout]) {
        if (!isElementShown(el)) continue;
        if (el === popupSubwordsFlyout && !isElementShown(popup)) continue;
        if (pointInRect(pt2, el.getBoundingClientRect(), 12)) return true;
      }
      return false;
    }
    function isBrowserSelectionEmpty() {
      try {
        const sel = window.getSelection();
        return !sel || sel.rangeCount === 0 || sel.isCollapsed || sel.toString().trim().length === 0;
      } catch (e) {
        return true;
      }
    }
    function isPointerInFocusedEditable(targetElement) {
      if (!targetElement || !hasEditableFocus()) return false;
      let active2 = document.activeElement;
      while (active2 && active2.shadowRoot && active2.shadowRoot.activeElement) active2 = active2.shadowRoot.activeElement;
      if (!active2) return false;
      return active2 === targetElement || active2.contains(targetElement) || targetElement.contains && targetElement.contains(active2);
    }
    function cancelHoverFrame() {
      if (hoverMoveRaf) cancelAnimationFrame(hoverMoveRaf);
      hoverMoveRaf = 0;
      hoverMoveRafAt = 0;
      pendingHoverEvent = null;
    }
    function isReportFormOpen() {
      const form = popup && popup.querySelector(".popup-report-form");
      return !!form && form.style.display === "flex" && popup.style.display !== "none";
    }
    function recordPointer(x, y) {
      const now = performance.now();
      const last = pointerHistory[pointerHistory.length - 1];
      if (last && Math.hypot(x - last.x, y - last.y) < 1 && now - last.t < 16) {
        last.x = x;
        last.y = y;
        last.t = now;
        return;
      }
      pointerHistory.push({ x, y, t: now });
      while (pointerHistory.length > 32 || pointerHistory.length > 2 && now - pointerHistory[0].t > 350) pointerHistory.shift();
    }
    function rememberAnchorPointer(x, y) {
      if (currentWord) {
        anchorExitPoint = { x, y, word: currentWord };
      }
    }
    function getAnchorExitPoint() {
      if (!anchorExitPoint || !currentWord || anchorExitPoint.word !== currentWord) return null;
      return { x: anchorExitPoint.x, y: anchorExitPoint.y };
    }
    function getPointer() {
      const last = pointerHistory[pointerHistory.length - 1];
      return last ? { x: last.x, y: last.y } : { x: currentMouseX, y: currentMouseY };
    }
    function getPointerApex() {
      if (pointerHistory.length < 2) return null;
      const last = pointerHistory[pointerHistory.length - 1];
      for (let i = pointerHistory.length - 2; i >= 0; i--) {
        const p = pointerHistory[i];
        if (last.t - p.t >= 60 && Math.hypot(last.x - p.x, last.y - p.y) >= 2) {
          return { x: p.x, y: p.y };
        }
      }
      return { x: pointerHistory[0].x, y: pointerHistory[0].y };
    }
    let popupShrinkHold = null;
    function beginPopupShrinkHold() {
      if (!popup || popup.style.display === "none") return;
      const r = popup.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const prev = popupShrinkHold && popupShrinkHold.rect;
      popupShrinkHold = {
        rect: prev ? { top: Math.min(prev.top, r.top), bottom: Math.max(prev.bottom, r.bottom), left: Math.min(prev.left, r.left), right: Math.max(prev.right, r.right) } : { top: r.top, bottom: r.bottom, left: r.left, right: r.right }
      };
    }
    function isShrinkHoldKeeping() {
      if (!popupShrinkHold) return false;
      if (!popup || popup.style.display === "none") {
        popupShrinkHold = null;
        return false;
      }
      const d = decideShrinkHold({
        pointer: getPointer(),
        prevPointer: getPointerApex(),
        holdRect: popupShrinkHold.rect,
        popupRect: popup.getBoundingClientRect()
      });
      if (d.action === "keep") return true;
      popupShrinkHold = null;
      return false;
    }
    function holdPopupHeight() {
      const inner = popup && popup.querySelector(".popup-inner");
      if (!inner) return;
      const h = Math.max(inner.offsetHeight, parseFloat(inner.style.minHeight) || 0);
      if (h > 0) inner.style.minHeight = h + "px";
    }
    function releasePopupHeightHold() {
      const inner = popup && popup.querySelector(".popup-inner");
      if (inner) inner.style.minHeight = "";
    }
    let compactExpandBtn = true;
    let rubyFadeMask = null;
    let _currentSubwordRoot = "";
    let currentSubwordCandidates = [];
    let popupSubwordsFlyout = null;
    let enableSubwordsFlyout = true;
    let flyoutHideTimeout = null;
    let flyoutDwellTimeout = null;
    const FLYOUT_DWELL_MS = 200;
    let lastPopupResult = null;
    let lastPopupRect = null;
    let popupAnchor = null;
    let lastLinePlacement = null;
    let popupResizeObserver = null;
    let popupRepositionRaf = 0;
    let lastTranslateRect = null;
    let currentMouseX = 0;
    let currentMouseY = 0;
    let paragraphTransKey = "shift";
    let paragraphTransMode = "below";
    let paragraphTransEngine = "bing";
    let paraTransSeq = 0;
    const pendingParaTrans = /* @__PURE__ */ new Map();
    let isFullPageTransActive = false;
    let fullPageIntersectionObserver = null;
    let fullPageMutationObserver = null;
    let fullPageMutationTimer = null;
    let fullPageObservedBlocks = /* @__PURE__ */ new WeakSet();
    let fullPageDwellTimers = /* @__PURE__ */ new WeakMap();
    let fullPageQueue = [];
    let fullPageInFlight = 0;
    const FULL_PAGE_MAX_CONCURRENCY = 3;
    let activeQAContext = {
      word: "",
      sentence: "",
      originalTranslation: "",
      history: []
    };
    function clearQAContext() {
      activeQAContext = {
        word: "",
        sentence: "",
        originalTranslation: "",
        history: []
      };
    }
    let transLangs = ["zh-Hans", "en"];
    let transTrigger = "dblclick";
    let transHoverEngine = "bing";
    let translatePopup = null;
    let pendingTranslateWord = null;
    let aiEnabled = false;
    let aiLongPressTimer = null;
    let aiAnimationTimer = null;
    let ignoreNextRubyClick = false;
    const popupI18n = {
      "zh-HK": {
        translating: "翻譯中...",
        mandarin: "普",
        english: "英",
        japanese: "日",
        korean: "韓",
        aiExplaining: "AI 釋義中...",
        aiTranslating: "AI 翻譯中...",
        bingTranslating: "Bing 翻譯中...",
        retranslateBing: "點擊使用 Bing 重新翻譯",
        aiAnalyzing: "AI 分析中...",
        dictError: "錯誤",
        aiTranslateFailed: "AI 翻譯失敗，點擊使用 Bing 重新翻譯",
        noPronunciation: "找不到該詞的讀音",
        speak: "發音",
        copy: "複製",
        cantConnect: "無法連接字典伺服器",
        wordbookSaved: "已加入生詞本",
        wordbookExists: "此詞已在生詞本中",
        wordbookRemoved: "已從生詞本移除",
        wordbookSaveFailed: "收藏失敗，請重試",
        jyutpingLabel: "粵拼",
        seeAlsoCantonese: "粵語說法：",
        seeAlsoMandarin: "普通話：",
        seeAlsoSynonym: "近義：",
        seeAlsoAntonym: "反義：",
        seeAlsoVariant: "異體：",
        aiInputPlaceholder: "輸入追問... (Enter 發送)",
        speakThisPr: "點擊朗讀此讀音",
        badgeClickToTranslate: "點擊翻譯此釋義",
        retranslateAi: "點擊使用 AI 重新翻譯",
        hoverSubwords: "懸停查看相關詞與單字",
        sense: "釋義",
        examples: "例句",
        playExample: "播放例句",
        dictBtnReport: "反饋",
        dictReportTitle: "反饋問題",
        dictBookmarkAdd: "加入生詞本",
        optSettingsTitle: "設定",
        dictReportWord: "詞語：",
        optSentenceLabel: "句子：",
        dictReportPlaceholder: "請描述具體的錯誤（例如讀音不正確、釋義有誤等）...",
        wordbookNoteCancel: "取消",
        dictReportSend: "發送",
        reportSending: "發送中...",
        reportSent: "✓ 已發送",
        reportFailed: "❌ 發送失敗",
        reportNetworkError: "❌ 網絡錯誤",
        badgeClickToRestore: "點擊切換回粵語原文",
        badgeTranslationError: "翻譯失敗",
        badgeTranslating: "翻譯中..."
      },
      "yue": {
        translating: "翻譯緊...",
        mandarin: "普",
        english: "英",
        japanese: "日",
        korean: "韓",
        aiExplaining: "AI 解釋緊...",
        aiTranslating: "AI 翻譯緊...",
        bingTranslating: "Bing 翻譯緊...",
        retranslateBing: "撳一下改用 Bing 重新翻譯",
        aiAnalyzing: "AI 分析緊...",
        dictError: "出錯",
        aiTranslateFailed: "AI 翻譯失敗，撳一下改用 Bing 再試",
        noPronunciation: "搵唔到呢個詞嘅讀音",
        speak: "讀音",
        copy: "複製",
        cantConnect: "連唔到詞典伺服器",
        wordbookSaved: "已經加咗入生詞本",
        wordbookExists: "呢個詞已經喺生詞本入面",
        wordbookRemoved: "已經由生詞本刪走",
        wordbookSaveFailed: "儲唔到，唔該再試下",
        jyutpingLabel: "粵拼",
        seeAlsoCantonese: "粵語講法：",
        seeAlsoMandarin: "普通話：",
        seeAlsoSynonym: "近義：",
        seeAlsoAntonym: "反義：",
        seeAlsoVariant: "異體：",
        aiInputPlaceholder: "繼續追問... (撳 Enter 送出)",
        speakThisPr: "撳一下讀呢個音",
        badgeClickToTranslate: "撳一下翻譯呢條解釋",
        retranslateAi: "撳一下改用 AI 重新翻譯",
        hoverSubwords: "指住睇相關詞同單字",
        sense: "解釋",
        examples: "例句",
        playExample: "播例句讀音",
        dictBtnReport: "報錯",
        dictReportTitle: "報錯 / 提議",
        dictBookmarkAdd: "加落生詞本",
        optSettingsTitle: "設定",
        dictReportWord: "詞語：",
        optSentenceLabel: "原句：",
        dictReportPlaceholder: "唔該講下邊度有問題（例如讀音唔啱、解釋有誤等）...",
        wordbookNoteCancel: "取消",
        dictReportSend: "送出",
        reportSending: "送出緊...",
        reportSent: "✓ 送出咗",
        reportFailed: "❌ 送唔出",
        reportNetworkError: "❌ 網絡出錯",
        badgeClickToRestore: "撳一下轉返做粵語原文",
        badgeTranslationError: "翻譯失敗",
        badgeTranslating: "翻譯緊..."
      },
      "zh-CN": {
        translating: "翻译中...",
        mandarin: "普",
        english: "英",
        japanese: "日",
        korean: "韩",
        aiExplaining: "AI 释义中...",
        aiTranslating: "AI 翻译中...",
        bingTranslating: "Bing 翻译中...",
        retranslateBing: "点击使用 Bing 重新翻译",
        aiAnalyzing: "AI 分析中...",
        dictError: "错误",
        aiTranslateFailed: "AI 翻译失败，点击使用 Bing 重新翻译",
        noPronunciation: "找不到该词的读音",
        speak: "发音",
        copy: "复制",
        cantConnect: "无法连接字典服务器",
        wordbookSaved: "已加入生词本",
        wordbookExists: "此词已在生词本中",
        wordbookRemoved: "已从生词本移除",
        wordbookSaveFailed: "收藏失败，请重试",
        jyutpingLabel: "粤拼",
        seeAlsoCantonese: "粤语说法：",
        seeAlsoMandarin: "普通话：",
        seeAlsoSynonym: "近义：",
        seeAlsoAntonym: "反义：",
        seeAlsoVariant: "异体：",
        aiInputPlaceholder: "输入追问... (Enter 发送)",
        speakThisPr: "点击朗读此读音",
        badgeClickToTranslate: "点击翻译此释义",
        retranslateAi: "点击使用 AI 重新翻译",
        hoverSubwords: "悬停查看相关词与单字",
        sense: "释义",
        examples: "例句",
        playExample: "播放例句",
        dictBtnReport: "反馈",
        dictReportTitle: "反馈问题",
        dictBookmarkAdd: "加入生词本",
        optSettingsTitle: "设置",
        dictReportWord: "词语：",
        optSentenceLabel: "句子：",
        dictReportPlaceholder: "请描述具体的错误（例如读音不正确、释义有误等）...",
        wordbookNoteCancel: "取消",
        dictReportSend: "发送",
        reportSending: "发送中...",
        reportSent: "✓ 已发送",
        reportFailed: "❌ 发送失败",
        reportNetworkError: "❌ 网络错误",
        badgeClickToRestore: "点击切换回粤语原文",
        badgeTranslationError: "翻译失败",
        badgeTranslating: "翻译中..."
      },
      "en": {
        translating: "Translating...",
        mandarin: "CN",
        english: "EN",
        japanese: "JA",
        korean: "KO",
        aiExplaining: "AI explaining...",
        aiTranslating: "AI Translating...",
        bingTranslating: "Bing Translating...",
        retranslateBing: "Click to retranslate with Bing",
        aiAnalyzing: "AI Analyzing...",
        dictError: "Error",
        aiTranslateFailed: "AI translation failed, click to retry with Bing",
        noPronunciation: "Pronunciation not found",
        speak: "Speak",
        copy: "Copy",
        cantConnect: "Cannot connect to server",
        wordbookSaved: "Saved to Word Book",
        wordbookExists: "Already in Word Book",
        wordbookRemoved: "Removed from Word Book",
        wordbookSaveFailed: "Save failed, please retry",
        jyutpingLabel: "Jyutping",
        seeAlsoCantonese: "Cantonese:",
        seeAlsoMandarin: "Mandarin:",
        seeAlsoSynonym: "Synonyms:",
        seeAlsoAntonym: "Antonyms:",
        seeAlsoVariant: "Variants:",
        aiInputPlaceholder: "Ask follow-up question... (Enter to send)",
        speakThisPr: "Click to pronounce",
        badgeClickToTranslate: "Click to translate definition",
        retranslateAi: "Click to retranslate with AI",
        hoverSubwords: "Hover to view related words",
        sense: "Sense",
        examples: "Examples",
        playExample: "Play example audio",
        dictBtnReport: "Report",
        dictReportTitle: "Report Issue",
        dictBookmarkAdd: "Add to Word Book",
        optSettingsTitle: "Settings",
        dictReportWord: "Word: ",
        optSentenceLabel: "Sentence: ",
        dictReportPlaceholder: "Please describe the issue (e.g. incorrect pronunciation, definition error)...",
        wordbookNoteCancel: "Cancel",
        dictReportSend: "Send",
        reportSending: "Sending...",
        reportSent: "✓ Sent",
        reportFailed: "❌ Failed",
        reportNetworkError: "❌ Network Error",
        badgeClickToRestore: "Click to restore original Cantonese",
        badgeTranslationError: "Translation failed",
        badgeTranslating: "Translating..."
      },
      "ja": {
        translating: "翻訳中...",
        mandarin: "普",
        english: "英",
        japanese: "日",
        korean: "韓",
        aiExplaining: "AI 解説中...",
        aiTranslating: "AI 翻訳中...",
        bingTranslating: "Bing 翻訳中...",
        retranslateBing: "クリックして Bing で再翻訳",
        aiAnalyzing: "AI 分析中...",
        dictError: "エラー",
        aiTranslateFailed: "AI翻訳に失敗しました。クリックしてBingで再試行",
        noPronunciation: "発音が見つかりません",
        speak: "発音",
        copy: "コピー",
        cantConnect: "サーバーに接続できません",
        wordbookSaved: "単語帳に保存しました",
        wordbookExists: "単語帳に登録済み",
        wordbookRemoved: "単語帳から削除しました",
        wordbookSaveFailed: "保存に失敗しました",
        jyutpingLabel: "広東語ピンイン",
        seeAlsoCantonese: "広東語：",
        seeAlsoMandarin: "普通話：",
        seeAlsoSynonym: "類義語：",
        seeAlsoAntonym: "対義語：",
        seeAlsoVariant: "異体字：",
        aiInputPlaceholder: "質問を入力... (Enter で送信)",
        speakThisPr: "クリックして発音を聴く",
        badgeClickToTranslate: "クリックして翻訳",
        retranslateAi: "クリックして AI で再翻訳",
        hoverSubwords: "ホバーして関連語句を表示",
        sense: "語義",
        examples: "例文",
        playExample: "例文を再生",
        dictBtnReport: "報告",
        dictReportTitle: "問題を報告",
        dictBookmarkAdd: "単語帳に追加",
        optSettingsTitle: "設定",
        dictReportWord: "単語：",
        optSentenceLabel: "例文：",
        dictReportPlaceholder: "問題の詳細（発音の誤り、意味の誤りなど）を入力してください...",
        wordbookNoteCancel: "キャンセル",
        dictReportSend: "送信",
        reportSending: "送信中...",
        reportSent: "✓ 送信完了",
        reportFailed: "❌ 送信失敗",
        reportNetworkError: "❌ 通信エラー",
        badgeClickToRestore: "クリックして広東語の原文に戻す",
        badgeTranslationError: "翻訳に失敗しました",
        badgeTranslating: "翻訳中..."
      },
      "ko": {
        translating: "번역 중...",
        mandarin: "普",
        english: "英",
        japanese: "日",
        korean: "韓",
        aiExplaining: "AI 설명 중...",
        aiTranslating: "AI 번역 중...",
        bingTranslating: "Bing 번역 중...",
        retranslateBing: "Bing으로 다시 번역하려면 클릭",
        aiAnalyzing: "AI 분석 중...",
        dictError: "오류",
        aiTranslateFailed: "AI 번역 실패, Bing으로 다시 시도하려면 클릭",
        noPronunciation: "발음을 찾을 수 없습니다",
        speak: "발음",
        copy: "복사",
        cantConnect: "서버에 연결할 수 없습니다",
        wordbookSaved: "단어장에 저장됨",
        wordbookExists: "이미 단어장에 있음",
        wordbookRemoved: "단어장에서 삭제됨",
        wordbookSaveFailed: "저장 실패, 다시 시도해주세요",
        jyutpingLabel: "쿳핑",
        seeAlsoCantonese: "광둥어 표현:",
        seeAlsoMandarin: "보통화:",
        seeAlsoSynonym: "유의어:",
        seeAlsoAntonym: "반의어:",
        seeAlsoVariant: "이체자:",
        aiInputPlaceholder: "추가 질문 입력... (Enter 전송)",
        speakThisPr: "클릭하여 발음 듣기",
        badgeClickToTranslate: "클릭하여 뜻 번역",
        retranslateAi: "클릭하여 AI 재번역",
        hoverSubwords: "마우스를 올려 관련 어휘 보기",
        sense: "의미",
        examples: "예문",
        playExample: "예문 재생",
        dictBtnReport: "신고",
        dictReportTitle: "문제 신고",
        dictBookmarkAdd: "단어장에 추가",
        optSettingsTitle: "설정",
        dictReportWord: "단어: ",
        optSentenceLabel: "문장: ",
        dictReportPlaceholder: "구체적인 문제(예: 발음 오류, 의미 오류 등)를 설명해주세요...",
        wordbookNoteCancel: "취소",
        dictReportSend: "전송",
        reportSending: "전송 중...",
        reportSent: "✓ 전송 완료",
        reportFailed: "❌ 전송 실패",
        reportNetworkError: "❌ 네트워크 오류",
        badgeClickToRestore: "클릭하여 원래 광둥어로 전환",
        badgeTranslationError: "번역 실패",
        badgeTranslating: "번역 중..."
      }
    };
    const POS_TRANSLATIONS = {
      "名詞": { "en": "Noun", "ja": "名詞", "ko": "명사", "zh-CN": "名词", "zh-HK": "名詞" },
      "動詞": { "en": "Verb", "ja": "動詞", "ko": "동사", "zh-CN": "动词", "zh-HK": "動詞" },
      "形容詞": { "en": "Adj", "ja": "形容詞", "ko": "형용사", "zh-CN": "形容词", "zh-HK": "形容詞" },
      "副詞": { "en": "Adv", "ja": "副詞", "ko": "부사", "zh-CN": "副词", "zh-HK": "副詞" },
      "數詞": { "en": "Num", "ja": "数詞", "ko": "수사", "zh-CN": "数词", "zh-HK": "數詞" },
      "量詞": { "en": "Clf", "ja": "量詞", "ko": "양사", "zh-CN": "量词", "zh-HK": "量詞" },
      "代詞": { "en": "Pron", "ja": "代名詞", "ko": "대명사", "zh-CN": "代词", "zh-HK": "代詞" },
      "介詞": { "en": "Prep", "ja": "前置詞", "ko": "전치사", "zh-CN": "介词", "zh-HK": "介詞" },
      "連詞": { "en": "Conj", "ja": "接続詞", "ko": "접속사", "zh-CN": "连词", "zh-HK": "連詞" },
      "助詞": { "en": "Part", "ja": "助詞", "ko": "조사", "zh-CN": "助词", "zh-HK": "助詞" },
      "嘆詞": { "en": "Interj", "ja": "感嘆詞", "ko": "감탄사", "zh-CN": "叹词", "zh-HK": "嘆詞" },
      "擬聲詞": { "en": "Onom", "ja": "擬声語", "ko": "의성어", "zh-CN": "拟声词", "zh-HK": "擬聲詞" },
      "語素": { "en": "Morph", "ja": "形態素", "ko": "형태소", "zh-CN": "语素", "zh-HK": "語素" },
      "成語": { "en": "Idiom", "ja": "成句", "ko": "성어", "zh-CN": "成语", "zh-HK": "成語" },
      "慣用語": { "en": "Phrase", "ja": "慣用句", "ko": "관용구", "zh-CN": "惯用语", "zh-HK": "慣用語" },
      "熟語": { "en": "Idiom", "ja": "熟語", "ko": "숙어", "zh-CN": "熟语", "zh-HK": "熟語" },
      "詞綴": { "en": "Affix", "ja": "接辞", "ko": "접사", "zh-CN": "词缀", "zh-HK": "詞綴" },
      "人名": { "en": "Name", "ja": "人名", "ko": "인명", "zh-CN": "人名", "zh-HK": "人名" },
      "地名": { "en": "Place", "ja": "地名", "ko": "지명", "zh-CN": "地名", "zh-HK": "地名" }
    };
    let currentLang = "zh-HK";
    function translatePos(posStr) {
      if (!posStr) return pt("sense") || "釋義";
      const trimmed = String(posStr).trim();
      const lookupLang = currentLang === "yue" ? "zh-HK" : currentLang;
      if (POS_TRANSLATIONS[trimmed] && POS_TRANSLATIONS[trimmed][lookupLang]) {
        return POS_TRANSLATIONS[trimmed][lookupLang];
      }
      return trimmed;
    }
    const pt = (key) => (popupI18n[currentLang] || popupI18n["zh-HK"])[key] || key;
    function updatePopupActionButtons() {
      if (!popup) return;
      const reportBtn = popup.querySelector(".popup-report-btn");
      if (reportBtn) {
        reportBtn.title = pt("dictReportTitle");
        const span = reportBtn.querySelector("span");
        if (span) span.textContent = pt("dictBtnReport");
      }
      const bookmarkBtn = popup.querySelector(".popup-bookmark-btn");
      if (bookmarkBtn) {
        bookmarkBtn.title = pt("dictBookmarkAdd");
      }
      const settingsBtn = popup.querySelector(".popup-settings-btn");
      if (settingsBtn) {
        settingsBtn.title = pt("optSettingsTitle");
      }
      const formTitle = popup.querySelector(".report-form-title");
      if (formTitle) formTitle.textContent = pt("dictReportTitle");
      const wordLabel = popup.querySelector(".report-word-label");
      if (wordLabel) wordLabel.textContent = pt("dictReportWord");
      const sentLabel = popup.querySelector(".report-sentence-label");
      if (sentLabel) sentLabel.textContent = pt("optSentenceLabel");
      const textarea = popup.querySelector(".report-textarea");
      if (textarea) textarea.placeholder = pt("dictReportPlaceholder");
      const sendBtn = popup.querySelector(".report-send-btn");
      if (sendBtn && !sendBtn.classList.contains("is-sent")) sendBtn.textContent = pt("dictReportSend");
    }
    let storedUiLang;
    let storedExtensionLang;
    chrome.storage.local.get(["extensionLang", "uiLang"], (res) => {
      storedUiLang = res ? res.uiLang : void 0;
      storedExtensionLang = res ? res.extensionLang : void 0;
      if (storedUiLang || storedExtensionLang) {
        currentLang = resolveUiLang(storedUiLang, storedExtensionLang);
        updatePopupActionButtons();
        onDefTranslationPrefChanged();
      }
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && (changes.extensionLang || changes.uiLang)) {
        if (changes.uiLang) storedUiLang = changes.uiLang.newValue;
        if (changes.extensionLang) storedExtensionLang = changes.extensionLang.newValue;
        const nextLang = resolveUiLang(storedUiLang, storedExtensionLang);
        if (nextLang !== currentLang) {
          currentLang = nextLang;
          yueDefTranslationCache.clear();
          updatePopupActionButtons();
          onDefTranslationPrefChanged();
          if (telegramEnhancer) telegramEnhancer.refreshTranslations();
          if (isFullPageTransActive) refreshFullPageTranslation();
        }
      }
    });
    const toastI18n = {
      "zh-HK": {
        toastRubyEnabled: "全文粵語注音已開啟。<br>如遇排版重疊，請刷新網頁 (F5) 以適應高度。",
        toastRubyDisabled: "全文粵語注音已關閉。<br>如遇排版異常，請刷新網頁 (F5)。"
      },
      yue: {
        toastRubyEnabled: "成頁粵語注音開咗。<br>如果字行疊埋一齊，重新整理網頁 (F5) 就會自動調好行高。",
        toastRubyDisabled: "成頁粵語注音熄咗。<br>如果排版有古怪，重新整理網頁 (F5) 就得。"
      },
      "zh-CN": {
        toastRubyEnabled: "全文粤语注音已开启。<br>如遇排版重叠，请刷新网页 (F5) 以适应高度。",
        toastRubyDisabled: "全文粤语注音已关闭。<br>如遇排版异常，请刷新网页 (F5)。"
      },
      "en": {
        toastRubyEnabled: "Full-page Cantonese Ruby enabled.<br>If layouts overlap, refresh page (F5) to adjust height.",
        toastRubyDisabled: "Full-page Cantonese Ruby disabled.<br>If layouts are abnormal, refresh page (F5)."
      },
      "ja": {
        toastRubyEnabled: "全ページ広東語ルビが有効になりました。<br>レイアウトが崩れる場合は、ページを更新 (F5) してください。",
        toastRubyDisabled: "全ページ広東語ルビが無効になりました。<br>表示がおかしい場合は、ページを更新 (F5) してください。"
      },
      "ko": {
        toastRubyEnabled: "전체 페이지 광둥어 발음기호가 활성화되었습니다.<br>레이아웃이 겹치면 페이지를 새로고침(F5) 해주세요.",
        toastRubyDisabled: "전체 페이지 광둥어 발음기호가 비활성화되었습니다.<br>표시가 비정상적이면 페이지를 새로고침(F5) 해주세요."
      }
    };
    const tt = (key) => (toastI18n[currentLang] || toastI18n["zh-HK"])[key] || key;
    function resolveEffectivePopupTheme(targetElement = null) {
      let pageDark = false;
      if (popupThemeMode === "follow_page") {
        const el = targetElement || (currentRange && currentRange.startContainer ? currentRange.startContainer.nodeType === Node.TEXT_NODE ? currentRange.startContainer.parentElement : currentRange.startContainer : document.body);
        pageDark = isElementOnDarkBackground(el);
      }
      const systemDark = popupThemeMode === "follow_system" && !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
      return {
        edition: resolveEdition(popupTheme),
        surface: resolveSurface({
          mode: popupThemeMode,
          surface: popupSurface,
          dayStart: popupThemeDayStart,
          nightStart: popupThemeNightStart,
          systemDark,
          pageDark
        })
      };
    }
    function applyHighlightEditionColor(edition) {
      try {
        let el = document.getElementById("jyutping-hl-edition");
        if (!el) {
          el = document.createElement("style");
          el.id = "jyutping-hl-edition";
          (document.head || document.documentElement).appendChild(el);
        }
        const light = paperPalette(edition, "light").highlightUnderline;
        const dark = paperPalette(edition, "dark").highlightUnderline;
        el.textContent = `::highlight(jyutping-highlight-yellow), .jyutping-highlight.hl-yellow { text-decoration-color: ${light} !important; }
::highlight(jyutping-highlight-yellow-dark), .jyutping-highlight.hl-yellow.hl-on-dark { text-decoration-color: ${dark} !important; }`;
      } catch (e) {
      }
    }
    function applyPopupTheme(_legacyThemeName = null, targetElement = null) {
      if (!popup) return;
      const { edition, surface } = resolveEffectivePopupTheme(targetElement);
      const vars = buildThemeVars(edition, surface);
      let clothUrl = "";
      let paperUrl = "";
      try {
        clothUrl = `url("${chrome.runtime.getURL(clothAssetPath(edition.id, surface))}")`;
        paperUrl = `url("${chrome.runtime.getURL(paperAssetPath(surface))}")`;
      } catch (e) {
      }
      for (const el of [popup, translatePopup]) {
        if (!el) continue;
        for (const [prop, value] of Object.entries(vars)) el.style.setProperty(prop, value);
        if (clothUrl) el.style.setProperty("--jy-bookcloth-img", clothUrl);
        if (paperUrl) el.style.setProperty("--jy-paper-img", paperUrl);
        el.classList.add("popup-theme-bookcloth");
        el.classList.toggle("jy-surface-dark", surface === "dark");
        el.dataset.edition = edition.id;
      }
      applyHighlightEditionColor(edition);
      if (customZhFont) {
        popup.style.setProperty("--popup-font-zh", customZhFont);
        popup.style.setProperty("--popup-headword-font", customZhFont);
        if (translatePopup) translatePopup.style.setProperty("--popup-font-zh", customZhFont);
      } else {
        popup.style.removeProperty("--popup-font-zh");
        popup.style.removeProperty("--popup-headword-font");
        if (translatePopup) translatePopup.style.removeProperty("--popup-font-zh");
      }
      if (customEnFont) {
        popup.style.setProperty("--popup-font-en", customEnFont);
        if (translatePopup) translatePopup.style.setProperty("--popup-font-en", customEnFont);
      } else {
        popup.style.removeProperty("--popup-font-en");
        if (translatePopup) translatePopup.style.removeProperty("--popup-font-en");
      }
    }
    const ttsCache = /* @__PURE__ */ new Map();
    const TTS_CACHE_MAX = 20;
    let pendingTtsText = "";
    let pendingTtsSessionId = -1;
    let pendingTtsFallback = null;
    let shadowRoot = null;
    async function createShadowHost() {
      const oldHost = document.getElementById("jyutping-shadow-host");
      if (oldHost) oldHost.remove();
      const oldJfHlHost = document.getElementById("jyutping-jyutfont-hl-host");
      if (oldJfHlHost) oldJfHlHost.remove();
      const oldHostStyles = document.getElementById("jyutping-host-styles");
      if (oldHostStyles) oldHostStyles.remove();
      jyutfontHlHost = document.createElement("div");
      jyutfontHlHost.id = "jyutping-jyutfont-hl-host";
      jyutfontHlHost.style.cssText = "position: absolute; top: 0; left: 0; width: 0; height: 0; overflow: visible; z-index: 2147483640; pointer-events: none; mix-blend-mode: multiply; display: none;";
      jyutfontHlRoot = jyutfontHlHost.attachShadow({ mode: "closed" });
      const host = document.createElement("div");
      host.id = "jyutping-shadow-host";
      host.style.cssText = "position: absolute; top: 0; left: 0; width: 0; height: 0; overflow: visible; z-index: 2147483647; pointer-events: none;";
      shadowRoot = host.attachShadow({ mode: "closed" });
      try {
        const extRootUrl = chrome.runtime.getURL("");
        const cssUrl = chrome.runtime.getURL("popup.css");
        const resp = await fetch(cssUrl);
        const cssText = (await resp.text()).replace(/chrome-extension:\/\/__MSG_@@extension_id__\//g, extRootUrl);
        const style = document.createElement("style");
        style.textContent = cssText;
        shadowRoot.appendChild(style);
      } catch (e) {
        console.error("[Jyutping] Failed to load popup.css into Shadow DOM:", e);
      }
      highlightOverlay = document.createElement("div");
      highlightOverlay.id = "jyutping-highlight-overlay";
      highlightOverlay.style.cssText = "position: absolute; top: 0; left: 0; width: 0; height: 0; overflow: visible; pointer-events: none; z-index: 2147483640; display: none;";
      shadowRoot.appendChild(highlightOverlay);
      const hostStyle = document.createElement("style");
      hostStyle.id = "jyutping-host-styles";
      hostStyle.textContent = `
      @font-face {
        font-family: "HanaMinB";
        src: url("${chrome.runtime.getURL("fonts/HanaMinB.ttf")}");
        font-display: swap;
      }

      /* ========== 文字高亮樣式 ========== */
      .jyutping-highlight {
        font-size: inherit !important;
      }
      /* 預設高亮：柔和暖色底 + 細墨紅下劃線（取代刺眼的螢光黃色塊）；深色網頁改用亮暖色版本 */
      ::highlight(jyutping-highlight-yellow), .jyutping-highlight.hl-yellow, .jyutping-highlight:not([class*="hl-"]) {
        background-color: rgba(222, 170, 80, 0.20) !important;
        text-decoration: underline solid rgba(138, 28, 28, 0.55) !important;
        text-decoration-thickness: 1.5px !important;
        text-underline-offset: 3px !important;
      }
      ::highlight(jyutping-highlight-yellow-dark), .jyutping-highlight.hl-yellow.hl-on-dark {
        background-color: rgba(255, 205, 140, 0.16) !important;
        text-decoration: underline solid rgba(255, 180, 150, 0.75) !important;
        text-decoration-thickness: 1.5px !important;
        text-underline-offset: 3px !important;
      }
      ::highlight(jyutping-highlight-blue), .jyutping-highlight.hl-blue {
        background-color: rgba(96, 165, 250, 0.35) !important;
      }
      ::highlight(jyutping-highlight-red), .jyutping-highlight.hl-red {
        background-color: rgba(248, 113, 113, 0.35) !important;
      }
      ::highlight(jyutping-highlight-green), .jyutping-highlight.hl-green {
        background-color: rgba(74, 222, 128, 0.35) !important;
      }
      ::highlight(jyutping-highlight-gray), .jyutping-highlight.hl-gray {
        background-color: rgba(156, 163, 175, 0.3) !important;
      }
      ::highlight(jyutping-highlight-underline-dashed), .jyutping-highlight.hl-underline-dashed {
        background-color: transparent !important;
        text-decoration: underline dashed !important;
        text-decoration-color: #888 !important;
        text-underline-offset: 3px !important;
        text-decoration-thickness: 1.5px !important;
      }
      ::highlight(jyutping-highlight-border-dashed), .jyutping-highlight.hl-border-dashed {
        background-color: transparent !important;
        outline: 1.5px dashed #888 !important;
        outline-offset: 2px !important;
        border-radius: 3px !important;
      }

      /* ========== AI 長按進度環 ========== */
      #jyutping-longpress-ring {
        position: fixed !important;
        pointer-events: none !important;
        z-index: 2147483647 !important;
        width: 28px !important; height: 28px !important;
        transform: translate(-50%, -50%) scale(1) !important;
        opacity: 0 !important;
        transition: opacity 0.1s ease, transform 0s !important;
        display: block !important;
      }
      #jyutping-longpress-ring.active {
        opacity: 1 !important;
        transform: translate(-50%, -50%) scale(1) !important;
        transition: opacity 0.1s ease, transform 0s !important;
      }
      #jyutping-longpress-ring.done {
        opacity: 0 !important;
        transform: translate(-50%, -50%) scale(1) !important;
        transition: opacity 0.2s ease-out !important;
      }
      #jyutping-longpress-ring svg {
        display: block !important; width: 28px !important; height: 28px !important; overflow: visible !important;
      }
      #jyutping-longpress-ring .ring-track {
        fill: none !important; stroke: rgba(0, 0, 0, 0.1) !important; stroke-width: 3 !important;
      }
      #jyutping-longpress-ring .ring-progress {
        fill: none !important; stroke: rgba(138, 28, 28, 0.85) !important; stroke-width: 3 !important;
        stroke-linecap: round !important; stroke-dasharray: 69.115 !important; stroke-dashoffset: 69.115 !important;
        transform: rotate(-90deg) !important; transform-origin: center !important; transition: stroke-dashoffset 0s !important;
      }
      #jyutping-longpress-ring.active .ring-progress {
        stroke-dashoffset: 0 !important; transition: stroke-dashoffset 500ms linear !important;
      }

      /* ========== Toast 提示框 ========== */
      #jyutping-toast-container {
        position: fixed; top: 16px; left: 50%; transform: translateX(-50%);
        z-index: 2147483647; display: flex; flex-direction: column;
        align-items: center; gap: 8px; pointer-events: none;
      }
      .jyutping-toast {
        display: inline-flex; align-items: center; gap: 8px;
        background: rgba(30, 30, 30, 0.88); color: #f0f0f0;
        border: none; border-radius: 20px; padding: 8px 18px 8px 14px;
        box-shadow: 0 4px 20px rgba(0, 0, 0, 0.25);
        backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
        font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
        font-size: 13px; font-weight: 500; line-height: 1.4;
        max-width: 320px; word-wrap: break-word; pointer-events: auto;
        opacity: 0; transform: translateY(-12px) scale(0.95);
        transition: opacity 0.25s ease, transform 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);
      }
      .jyutping-toast.show { opacity: 1; transform: translateY(0) scale(1); }
      .jyutping-toast-success { background: rgba(120, 30, 30, 0.72) !important; color: #fff !important; backdrop-filter: blur(16px) saturate(180%) !important; -webkit-backdrop-filter: blur(16px) saturate(180%) !important; border: 1px solid rgba(255, 255, 255, 0.15) !important; }
      .jyutping-toast-error { background: rgba(60, 60, 60, 0.92) !important; color: #f0f0f0 !important; }

      /* ========== Translation Highlight ========== */
      ::highlight(jyutping-translate-hl) {
        background-color: rgba(255, 213, 79, 0.5) !important;
        color: inherit !important;
      }

      /* ========== 懸停注音 (Ruby) 原生 CSS Custom Highlight 樣式（零 DOM 注入、零文字抖動） ========== */
      ::highlight(jyutping-ruby-tab-red) {
        background-color: rgba(224, 62, 82, 0.22) !important;
        color: inherit !important;
        text-decoration: underline double #E03E52 2px !important;
        text-underline-offset: 3px !important;
      }
      ::highlight(jyutping-ruby-tab-red-dark) {
        background-color: rgba(224, 62, 82, 0.28) !important;
        color: inherit !important;
        text-decoration: underline double #FF758F 2px !important;
        text-underline-offset: 3px !important;
      }
      ::highlight(jyutping-ruby-tab-blue) {
        background-color: rgba(59, 130, 246, 0.22) !important;
        color: inherit !important;
        text-decoration: underline double #3B82F6 2px !important;
        text-underline-offset: 3px !important;
      }
      ::highlight(jyutping-ruby-tab-blue-dark) {
        background-color: rgba(59, 130, 246, 0.28) !important;
        color: inherit !important;
        text-decoration: underline double #60A5FA 2px !important;
        text-underline-offset: 3px !important;
      }
      ::highlight(jyutping-ruby-tab-green) {
        background-color: rgba(31, 191, 122, 0.22) !important;
        color: inherit !important;
        text-decoration: underline double #1FBF7A 2px !important;
        text-underline-offset: 3px !important;
      }
      ::highlight(jyutping-ruby-tab-green-dark) {
        background-color: rgba(31, 191, 122, 0.28) !important;
        color: inherit !important;
        text-decoration: underline double #5FE0A3 2px !important;
        text-underline-offset: 3px !important;
      }
      ::highlight(jyutping-ruby-tab-orange) {
        background-color: rgba(234, 179, 8, 0.24) !important;
        color: inherit !important;
        text-decoration: underline double #EAB308 2px !important;
        text-underline-offset: 3px !important;
      }
      ::highlight(jyutping-ruby-tab-orange-dark) {
        background-color: rgba(234, 179, 8, 0.28) !important;
        color: inherit !important;
        text-decoration: underline double #FDE047 2px !important;
        text-underline-offset: 3px !important;
      }
      ::highlight(jyutping-ruby-tab-purple) {
        background-color: rgba(139, 92, 246, 0.22) !important;
        color: inherit !important;
        text-decoration: underline double #8B5CF6 2px !important;
        text-underline-offset: 3px !important;
      }
      ::highlight(jyutping-ruby-tab-purple-dark) {
        background-color: rgba(139, 92, 246, 0.28) !important;
        color: inherit !important;
        text-decoration: underline double #A78BFA 2px !important;
        text-underline-offset: 3px !important;
      }
      ::highlight(jyutping-ruby-tab-underline) {
        background-color: transparent !important;
        color: inherit !important;
        text-decoration: underline dashed #787C82 1.5px !important;
        text-underline-offset: 3px !important;
      }
      ::highlight(jyutping-ruby-tab-underline-dark) {
        background-color: transparent !important;
        color: inherit !important;
        text-decoration: underline dashed #A8ADB5 1.5px !important;
        text-underline-offset: 3px !important;
      }
      ::highlight(jyutping-ruby-tab-border) {
        background-color: transparent !important;
        color: inherit !important;
      }
      ::highlight(jyutping-ruby-tab-border-dark) {
        background-color: transparent !important;
        color: inherit !important;
      }
      ::highlight(jyutping-ruby-ink-red) {
        background-color: transparent !important; color: #8A1C1C !important;
      }
      ::highlight(jyutping-ruby-ink-red-dark) {
        background-color: transparent !important; color: #EA8085 !important;
      }
      ::highlight(jyutping-ruby-ink-border), ::highlight(jyutping-ruby-ink-border-dark) {
        background-color: transparent !important; color: inherit !important;
      }
      ::highlight(jyutping-ruby-ink-blue) { background-color: transparent !important; color: #2B4C7E !important; }
      ::highlight(jyutping-ruby-ink-blue-dark) { background-color: transparent !important; color: #8AB0E8 !important; }
      ::highlight(jyutping-ruby-ink-green) { background-color: transparent !important; color: #2A5C48 !important; }
      ::highlight(jyutping-ruby-ink-green-dark) { background-color: transparent !important; color: #82C9A8 !important; }
      ::highlight(jyutping-ruby-ink-orange) { background-color: transparent !important; color: #8C4A1C !important; }
      ::highlight(jyutping-ruby-ink-orange-dark) { background-color: transparent !important; color: #E5A86E !important; }
      ::highlight(jyutping-ruby-ink-purple) { background-color: transparent !important; color: #5C3566 !important; }
      ::highlight(jyutping-ruby-ink-purple-dark) { background-color: transparent !important; color: #C99CE0 !important; }
      ::highlight(jyutping-ruby-ink-underline) {
        background-color: transparent !important; color: inherit !important;
        text-decoration: underline dashed #787C82 1.5px !important; text-underline-offset: 3px !important;
      }
      ::highlight(jyutping-ruby-ink-underline-dark) {
        background-color: transparent !important; color: inherit !important;
        text-decoration: underline dashed #A8ADB5 1.5px !important; text-underline-offset: 3px !important;
      }

      /* ========== 懸停注音 (Ruby) 舊瀏覽器 Fallback 樣式（不加任何 padding 以免抖動） ========== */
      ruby.jyutping-hover-ruby {
        cursor: pointer; line-height: inherit; position: relative !important; display: inline !important;
      }
      /* 提升層級以保證高亮樣式正常顯示 */
      ruby.jyutping-hover-ruby:hover,
      ruby.jyutping-hover-ruby.jyutping-popup-active {
        z-index: 2147483640 !important;
      }
      ruby.jyutping-hover-ruby:hover,
      ruby.jyutping-hover-ruby.jyutping-popup-active {
        color: var(--ruby-hover-color, #8A1C1C) !important;
      }
      ruby.jyutping-hover-ruby.hl-ruby-red { --ruby-hover-color: #8A1C1C; }
      ruby.jyutping-hover-ruby.hl-ruby-underline,
      ruby.jyutping-hover-ruby.hl-ruby-border { --ruby-hover-color: #787C82; color: inherit !important; }
      ruby.jyutping-hover-ruby.hl-ruby-blue { --ruby-hover-color: #2B4C7E; }
      ruby.jyutping-hover-ruby.hl-ruby-green { --ruby-hover-color: #2A5C48; }
      ruby.jyutping-hover-ruby.hl-ruby-orange { --ruby-hover-color: #8C4A1C; }
      ruby.jyutping-hover-ruby.hl-ruby-purple { --ruby-hover-color: #5C3566; }
      /* 暗色背景自適應：依用戶所選書布色系切換為對應的高對比亮色墨水 */
      ruby.jyutping-hover-ruby.dark-bg,
      ruby.jyutping-hover-ruby.dark-bg.hl-ruby-red { --ruby-hover-color: #EA8085; }
      ruby.jyutping-hover-ruby.dark-bg.hl-ruby-underline,
      ruby.jyutping-hover-ruby.dark-bg.hl-ruby-border { --ruby-hover-color: #A8ADB5; color: inherit !important; }
      ruby.jyutping-hover-ruby.dark-bg.hl-ruby-blue { --ruby-hover-color: #8AB0E8; }
      ruby.jyutping-hover-ruby.dark-bg.hl-ruby-green { --ruby-hover-color: #82C9A8; }
      ruby.jyutping-hover-ruby.dark-bg.hl-ruby-orange { --ruby-hover-color: #E5A86E; }
      ruby.jyutping-hover-ruby.dark-bg.hl-ruby-purple { --ruby-hover-color: #C99CE0; }
      ruby.jyutping-hover-ruby.hl-ruby-underline:hover,
      ruby.jyutping-hover-ruby.hl-ruby-underline.jyutping-popup-active {
        text-decoration: underline dashed var(--ruby-hover-color, #8A1C1C) !important;
        text-underline-offset: 3px !important; text-decoration-thickness: 1.5px !important;
      }
      ruby.jyutping-hover-ruby.hl-ruby-border:hover,
      ruby.jyutping-hover-ruby.hl-ruby-border.jyutping-popup-active {
        outline: none !important;
      }
      /* 書籤色籤 Fallback：保留原文字色，零 padding，使用 text-decoration 雙底線避免撐開行內盒模型 */
      ruby.jyutping-hover-ruby.tab-bg,
      ruby.jyutping-hover-ruby.tab-bg:hover,
      ruby.jyutping-hover-ruby.tab-bg.jyutping-popup-active {
        color: inherit !important;
        background-color: var(--ruby-tab-wash, rgba(224, 62, 82, 0.22)) !important;
        padding: 0 !important;
        border-radius: 0 !important;
      }
      ruby.jyutping-hover-ruby.tab-bg:not(.hl-ruby-underline):not(.hl-ruby-border) {
        text-decoration: underline double var(--ruby-tab-rule, #E03E52) 2px !important;
        text-underline-offset: 3px !important;
      }
      ruby.jyutping-hover-ruby.tab-bg.hl-ruby-underline {
        text-decoration: underline dashed var(--ruby-tab-rule, #E03E52) 1.5px !important;
        text-underline-offset: 3px !important;
      }

      /* ========== 全文注音 (Ruby) 樣式 ========== */
      ruby.jyutping-ruby-injected {
        ruby-align: center; ruby-position: over;
        line-height: 2.0 !important; margin: 0 0.15em !important; cursor: pointer;
      }
      ruby.jyutping-ruby-injected:hover,
      ruby.jyutping-ruby-injected.jyutping-popup-active,
      ruby.jyutping-ruby-injected:hover rt,
      ruby.jyutping-ruby-injected.jyutping-popup-active rt {
        color: #991b1b !important;
      }
      ruby.jyutping-ruby-injected:hover.jyutping-clicked-hover rt {
        opacity: 1 !important;
      }
      /* 暗色背景自適應 */
      ruby.jyutping-ruby-injected.dark-bg:hover,
      ruby.jyutping-ruby-injected.dark-bg.jyutping-popup-active,
      ruby.jyutping-ruby-injected.dark-bg:hover rt,
      ruby.jyutping-ruby-injected.dark-bg.jyutping-popup-active rt {
        color: #FFD54F !important;
      }
      ruby.jyutping-ruby-injected.dark-bg:hover.jyutping-clicked-hover rt,
      ruby.jyutping-ruby-injected.dark-bg.speaking rt {
        opacity: 1 !important;
      }
      ruby.jyutping-ruby-injected:hover.jyutping-clicked-hover rt,
      ruby.jyutping-ruby-injected.speaking rt {
        opacity: 1 !important;
      }
      ruby.jyutping-ruby-injected rt {
        font-family: var(--jyutping-rt-font, system-ui, -apple-system, sans-serif) !important;
        font-size: 0.5em !important;
        font-weight: var(--jyutping-rt-font-weight, normal) !important;
        font-style: var(--jyutping-rt-font-style, normal) !important;
        letter-spacing: -0.05em !important; padding: 0 0.15em !important;
        color: var(--jyutping-rt-color, inherit) !important;
        opacity: var(--jyutping-rt-opacity, 0.6) !important;
        user-select: none; white-space: nowrap !important;
        transform: scale(0.9); transform-origin: center bottom;
      }
      ruby.jyutping-ruby-injected > rt::after {
        content: attr(data-rt);
      }

      /* ========== 段落粵語翻譯（內聯於原文下方，灰色半透明以示區別）========== */
      .jyutping-cantonese-trans {
        opacity: 0.65 !important;
        margin-top: 0.15em !important;
        /* 繼承自原塊的字體/排版（淺克隆保留了 class），此處僅淡化以示區別 */
      }
      .jyutping-cantonese-trans-replace {
        opacity: 1 !important;
        margin-top: 0 !important;
      }
      .jyutping-cantonese-trans .jyutping-cantonese-trans-loading {
        opacity: 0.85;
        display: inline-flex !important;
        align-items: center !important;
        justify-content: flex-start !important;
        gap: 8px !important;
        width: fit-content !important;
      }
      .jyutping-loading-spinner {
        display: inline-block !important;
        width: 14px !important;
        height: 14px !important;
        margin: 0 !important;
        padding: 0 !important;
        flex-shrink: 0 !important;
        border: 2px solid currentColor !important;
        border-right-color: transparent !important;
        border-radius: 50% !important;
        animation: jyutping-spin 0.75s linear infinite !important;
      }
      @keyframes jyutping-spin {
        100% { transform: rotate(360deg); }
      }
      
      /* Speaker Button in Paragraph Translation */
      .jyutping-speaker-btn {
        background: transparent; border: none; outline: none !important; box-shadow: none !important; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; padding: 2px; margin-left: 6px; color: inherit; opacity: 0.6; transition: opacity 0.2s, color 0.2s; vertical-align: middle; -webkit-tap-highlight-color: transparent;
      }
      .jyutping-speaker-btn:focus,
      .jyutping-speaker-btn:focus-visible,
      .jyutping-speaker-btn:active {
        outline: none !important;
        box-shadow: none !important;
      }
      .jyutping-speaker-btn:hover {
        opacity: 1;
      }
      .jyutping-speaker-btn .tts-wave {
        opacity: 0.4;
        transition: opacity 0.2s;
      }
      .jyutping-speaker-btn:hover .tts-wave {
        opacity: 0.8;
      }
      .jyutping-speaker-btn.speaking {
        color: #8A1C1C !important;
        opacity: 1;
      }
      .jyutping-speaker-btn.speaking .tts-wave-1 {
        animation: tts-wave-anim 1.5s infinite;
      }
      .jyutping-speaker-btn.speaking .tts-wave-2 {
        animation: tts-wave-anim 1.5s infinite 0.3s;
      }
      @keyframes tts-wave-anim {
        0%, 100% { opacity: 0; }
        50% { opacity: 1; }
      }
    `;
      document.head.appendChild(hostStyle);
      document.body.appendChild(jyutfontHlHost);
      document.body.appendChild(host);
    }
    async function init() {
      await createShadowHost();
      createPopup();
      createTranslatePopup();
      loadSettings();
      setupEventListeners();
      const lookupCantoneseLyricWord = (text) => {
        if (!text || !/[\u4e00-\u9fff]/.test(text)) return null;
        for (let len = Math.min(text.length, 8); len > 0; len--) {
          const w = text.substring(0, len);
          const ent = dictionary[w];
          if (ent && !isMandarinBridgeEntry(ent)) {
            return { word: w, entry: ent, length: len };
          }
        }
        return null;
      };
      const getCantoneseLyricEntry = (w) => {
        const ent = dictionary && dictionary[w];
        return ent && !isMandarinBridgeEntry(ent) ? ent : null;
      };
      feitsuiEnhancer = initFeitsuiEnhancer({
        speakCantonese: (text, { targetBtn, preferWordshk } = {}) => speakCantonese(text, targetBtn || null, { preferWordshk: !!preferWordshk }),
        // 初始先等待 loadSettings() 回報真實開關狀態，避免插件關閉時閃一下再撤銷或白白載入詞庫
        isExtensionEnabled: () => false,
        lookupWord: lookupCantoneseLyricWord,
        getEntry: getCantoneseLyricEntry,
        getWordCost: (w, e) => sharedWordCostLookup ? sharedWordCostLookup(w, e) : null,
        getCharReadingCounts: getSharedCharReadingCounts,
        getContextReadings: (line) => lyricToJyutping ? lyricToJyutping.get(line) : null,
        getContextDetails: (line) => lyricToJyutping ? lyricToJyutping.getWithPhraseFlags(line) : null,
        toSimplified: (text) => lyricToSimplified ? lyricToSimplified(text) : text,
        getWordEntry: (w, jp) => {
          if (dictionary && dictionary[w]) return dictionary[w];
          if (!w || !jp) return null;
          return buildFeitsuiFallbackEntry(w, jp, feitsuiFallbackTransCache.get(w));
        },
        translateWord: (w) => requestFeitsuiFallbackTranslation(w),
        getMachineTranslateText: () => machineTranslateText(currentLang),
        localizeEntry: (entryObj) => {
          if (isZhDefMode()) ensureZhTranslationsLoaded();
          return localizeEntryForDisplay(entryObj);
        },
        getCurrentLang: () => currentLang,
        isWordSavedFn: (w) => isWordInWordbook(w),
        toggleSaveWordFn: async (w, entry, contextLine) => {
          const saved = await isWordInWordbook(w, entry);
          if (saved) {
            await removeWordFromWordbook(w, entry);
            trackContentEvent("wordbook_action", { action: "remove", source: "feitsui" });
            showToast(pt("wordbookRemoved"), 1500, "success");
            return false;
          }
          await addWord({
            character: wordbookKeyOf(w, entry),
            simplified: entry?.simplified || w,
            jyutping: entry?.jyutping || "",
            yale: entry?.jyutping ? jyutpingToYale(entry.jyutping) : "",
            english: entry ? localizeLegacyForDisplay(entry).english || [] : [],
            context: contextLine || "",
            sourceUrl: window.location.href,
            sourceTitle: document.title
          });
          showToast(pt("wordbookSaved"), 1500, "success");
          return true;
        },
        hidePopupFn: () => hidePopup(),
        isDictionaryReady: () => lyricSentenceReadingsSettled && !!(dictionary && Object.keys(dictionary).length > 0),
        ensureDictionaryReady: () => Promise.all([loadDictionary(), ensureSegmenterAssetsLoaded()])
      });
      telegramEnhancer = initTelegramEnhancer({
        // 同上：等待 loadSettings() 回報真實開關狀態後再啟動掃描，避免擴展關閉時發起請求
        isExtensionEnabled: () => false,
        getUiLang: () => currentLang,
        getZhScript: () => zhScriptSetting,
        getContrastTargetLang: () => contrastTargetLangSetting,
        getParagraphTransEngine: () => paragraphTransEngine,
        getParagraphTransMode: () => paragraphTransMode,
        getDictionary: () => dictionary && Object.keys(dictionary).length > 0 ? dictionary : null,
        onHoverPopupChange: (hoverActive) => {
          if (!hoverActive) {
            hidePopup();
            hideTranslatePopup();
          }
        }
      });
    }
    let hasUserSelection = false;
    function createTranslatePopup() {
      translatePopup = document.createElement("div");
      translatePopup.id = "cantonese-translate-popup";
      translatePopup.style.display = "none";
      translatePopup.style.position = "absolute";
      translatePopup.style.left = "-9999px";
      translatePopup.style.top = "-9999px";
      shadowRoot.appendChild(translatePopup);
      translatePopup.addEventListener("mousedown", (e) => {
        if (e.target.closest(".popup-qa-container")) {
          e.stopPropagation();
          return;
        }
        const tag = e.target.tagName.toLowerCase();
        if (tag === "textarea" || tag === "input") {
          e.stopPropagation();
          return;
        }
        e.preventDefault();
        e.stopPropagation();
      });
      translatePopup.addEventListener("mouseenter", () => {
        isMouseOverPopup = true;
        cancelScheduledHide();
      });
      translatePopup.addEventListener("mouseleave", (e) => {
        if (isGhostLeave({ x: e.clientX, y: e.clientY }, translatePopup.getBoundingClientRect())) return;
        isMouseOverPopup = false;
        scheduleHidePopup();
      });
      translatePopup.addEventListener("dblclick", (e) => {
        if (e.target.closest("textarea") || e.target.closest("input") || e.target.closest("button")) {
          return;
        }
        e.stopPropagation();
        showPopupQA(translatePopup);
      });
    }
    let longPressRing = null;
    function createLongPressRing() {
      if (longPressRing) return;
      longPressRing = document.createElement("div");
      longPressRing.id = "jyutping-longpress-ring";
      longPressRing.innerHTML = `
      <svg width="28" height="28" viewBox="0 0 28 28">
        <circle cx="14" cy="14" r="12" fill="none" stroke="rgba(139, 92, 246, 0.2)" stroke-width="3"></circle>
        <circle class="ring-progress" cx="14" cy="14" r="12" fill="none" stroke="#8b5cf6" stroke-width="3" 
          stroke-dasharray="75.4" stroke-dashoffset="75.4" stroke-linecap="round" 
          transform="rotate(-90 14 14)"></circle>
      </svg>
    `;
      document.body.appendChild(longPressRing);
    }
    function startLongPressAnimation(x, y) {
      if (!longPressRing) createLongPressRing();
      longPressRing.style.left = x + "px";
      longPressRing.style.top = y + "px";
      longPressRing.classList.remove("done");
      longPressRing.offsetHeight;
      longPressRing.classList.add("active");
    }
    function cancelLongPressAnimation() {
      if (aiAnimationTimer) {
        clearTimeout(aiAnimationTimer);
        aiAnimationTimer = null;
      }
      if (!longPressRing) return;
      longPressRing.classList.remove("active");
      longPressRing.classList.remove("done");
      longPressRing.style.opacity = "0";
      const progressCircle = longPressRing.querySelector(".ring-progress");
      if (progressCircle) {
        progressCircle.style.transition = "none";
        progressCircle.style.strokeDashoffset = "69.1";
      }
    }
    function getBestRectForRange(range) {
      if (!range) return null;
      const lines = groupRectsIntoLines(range.getClientRects());
      if (lines.length === 0) return null;
      if (lines.length === 1) return lines[0];
      const point = currentMouseX !== 0 || currentMouseY !== 0 ? { x: currentMouseX, y: currentMouseY } : null;
      return lines[pickNearestLineIndex(lines, point)];
    }
    function getCharRectsFromRange(range) {
      if (!range) return [];
      const rects = [];
      const collectSlice = (node, startOff, endOff) => {
        const text = node.data || node.textContent || "";
        let i = startOff;
        while (i < endOff) {
          const cp = text.codePointAt(i);
          const step = cp !== void 0 && cp > 65535 ? 2 : 1;
          const next = Math.min(i + step, endOff);
          const charRange = document.createRange();
          charRange.setStart(node, i);
          charRange.setEnd(node, next);
          const rawRects = charRange.getClientRects();
          let chosen = null;
          for (let k = 0; k < rawRects.length; k++) {
            if (rawRects[k].width > 0 && rawRects[k].height > 0) {
              chosen = rawRects[k];
              break;
            }
          }
          if (!chosen && rawRects[0]) chosen = rawRects[0];
          if (chosen) {
            rects.push({
              left: chosen.left,
              right: chosen.right,
              top: chosen.top,
              bottom: chosen.bottom,
              width: chosen.width,
              height: chosen.height
            });
          }
          i = next;
        }
      };
      if (range.startContainer === range.endContainer && range.startContainer.nodeType === Node.TEXT_NODE) {
        collectSlice(range.startContainer, range.startOffset, range.endOffset);
        return rects;
      }
      const root = range.commonAncestorContainer;
      if (!root) return rects;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let started = false;
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (n === range.startContainer) {
          started = true;
          const endOff = n === range.endContainer ? range.endOffset : n.length;
          collectSlice(n, range.startOffset, endOff);
          if (n === range.endContainer) break;
        } else if (started) {
          const endOff = n === range.endContainer ? range.endOffset : n.length;
          collectSlice(n, 0, endOff);
          if (n === range.endContainer) break;
        }
      }
      return rects;
    }
    function positionTranslatePopup(rect) {
      if (!rect) return;
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;
      const popupWidth = translatePopup.offsetWidth || 200;
      const popupHeight = translatePopup.offsetHeight || 60;
      const ARROW_HEIGHT = 8;
      const GAP = 2;
      let left;
      let top;
      let arrowDirection = "up";
      const highlightCenterX = rect.left + rect.width / 2;
      left = highlightCenterX - popupWidth / 2;
      if (left + popupWidth > viewportWidth - 5) left = viewportWidth - popupWidth - 5;
      if (left < 5) left = 5;
      if (rect.bottom + GAP + ARROW_HEIGHT + popupHeight <= viewportHeight) {
        top = rect.bottom + GAP + ARROW_HEIGHT;
        arrowDirection = "up";
      } else {
        top = rect.top - popupHeight - GAP - ARROW_HEIGHT;
        arrowDirection = "down";
        if (top < 5) {
          top = 5;
          arrowDirection = "up";
        }
      }
      translatePopup.style.position = "absolute";
      translatePopup.style.left = Math.max(5, left + window.scrollX) + "px";
      translatePopup.style.top = top + window.scrollY + "px";
      const translatePopupArrow = translatePopup.querySelector(".popup-arrow");
      if (translatePopupArrow) {
        translatePopupArrow.className = "popup-arrow popup-arrow-" + arrowDirection;
        let arrowCenter = highlightCenterX - left;
        arrowCenter = Math.max(16, Math.min(arrowCenter, popupWidth - 16));
        translatePopupArrow.style.left = arrowCenter + "px";
      }
    }
    function requestTranslation(text) {
      if (!transLangs || transLangs.length === 0) return;
      const chineseRatio = (text.match(/[\u4e00-\u9fff]/g) || []).length / text.length;
      if (chineseRatio < 0.3) return;
      if (transHoverEngine === "ai" && aiEnabled) {
        let fakeTranslations = {};
        transLangs.forEach((lang) => {
          fakeTranslations[lang] = pt("aiTranslating");
        });
        showTranslatePopup(text, fakeTranslations, false);
        let rows;
        if (translatePopup && translatePopup.style.display !== "none") {
          rows = translatePopup.querySelectorAll(".translate-row");
        } else if (popup && popup.style.display !== "none") {
          rows = popup.querySelectorAll(".translate-row");
        }
        if (rows) {
          rows.forEach((row) => {
            const textEl = row.querySelector(".translate-text");
            const labelEl = row.querySelector(".translate-label");
            const key = row.dataset.key;
            if (textEl) textEl.style.opacity = "0.5";
            if (labelEl) {
              let labelName = "AI";
              if (key === "zh-Hans") labelName = pt("mandarin");
              else if (key === "en") labelName = pt("english");
              else if (key === "ja") labelName = pt("japanese");
              else if (key === "ko") labelName = pt("korean");
              labelEl.textContent = labelName;
              labelEl.classList.add("translate-label-ai");
              labelEl.title = pt("retranslateBing");
            }
          });
        }
        transLangs.forEach((lang) => {
          let langName = "";
          if (lang === "zh-Hans") langName = "現代標準漢語（普通話）";
          else if (lang === "en") langName = "英文";
          else if (lang === "ja") langName = "日文";
          else if (lang === "ko") langName = "韓文";
          chrome.runtime.sendMessage({
            action: "aiTranslateSentenceLang",
            text,
            targetLang: langName,
            key: lang
          });
        });
      } else {
        showTranslatePopup(text, null, true);
        chrome.runtime.sendMessage({
          action: "translate",
          text,
          transLangs
        });
      }
    }
    let currentSentenceTranslationText = "";
    function showTranslatePopup(originalText, translations, loading) {
      cancelScheduledHide();
      if (originalText !== null && typeof originalText !== "undefined") {
        currentSentenceTranslationText = originalText;
        activeQAContext.word = "";
        activeQAContext.sentence = originalText;
        activeQAContext.history = [];
      }
      if (!loading && translations) {
        activeQAContext.originalTranslation = Object.values(translations).join("; ");
      }
      if (popup && popup.style.display !== "none" && !popup.classList.contains("compact-mode") && !popup.classList.contains("popup-ruby-mode")) {
        const translateDiv = popup.querySelector(".popup-translate");
        if (translateDiv) {
          if (loading) {
            translateDiv.innerHTML = `<div class="translate-loading">${pt("translating")}</div>`;
          } else {
            let rows = "";
            if (translations) {
              const keys = Object.keys(translations);
              for (const key of keys) {
                let label = "";
                let langName = "";
                if (key === "zh-Hans") {
                  label = pt("mandarin");
                  langName = "現代標準漢語（普通話）";
                } else if (key === "en") {
                  label = pt("english");
                  langName = "英文";
                } else if (key === "ja") {
                  label = pt("japanese");
                  langName = "日文";
                } else if (key === "ko") {
                  label = pt("korean");
                  langName = "韓文";
                }
                const rowText = encodeURIComponent(currentSentenceTranslationText || activeQAContext.sentence || "");
                rows += `<div class="translate-row" data-key="${key}" data-lang="${langName}" data-text="${rowText}"><span class="translate-label translate-label-${key}" title="${pt("retranslateAi")}" style="cursor: pointer;">${label}</span><span class="translate-text">${translations[key] || ""}</span></div>`;
              }
            }
            translateDiv.innerHTML = rows;
            translateDiv.querySelectorAll(".translate-label").forEach((labelEl) => {
              labelEl.addEventListener("click", (e) => {
                e.stopPropagation();
                const row = labelEl.closest(".translate-row");
                const key = row.dataset.key;
                const langName = row.dataset.lang;
                const rawSentence = decodeURIComponent(row.dataset.text || "") || currentSentenceTranslationText || activeQAContext.sentence || "";
                const textEl = row.querySelector(".translate-text");
                if (popup) popup.classList.add("jyutping-popup-pinned");
                if (translatePopup) translatePopup.classList.add("jyutping-popup-pinned");
                if (labelEl.classList.contains("translate-label-ai")) {
                  labelEl.classList.remove("translate-label-ai");
                  if (key === "zh-Hans") labelEl.textContent = pt("mandarin");
                  else if (key === "en") labelEl.textContent = pt("english");
                  else if (key === "ja") labelEl.textContent = pt("japanese");
                  else if (key === "ko") labelEl.textContent = pt("korean");
                  labelEl.title = pt("retranslateAi");
                  if (textEl) {
                    textEl.textContent = pt("bingTranslating");
                    textEl.style.opacity = "0.5";
                  }
                  chrome.runtime.sendMessage({
                    action: "bingTranslateSentenceLang",
                    text: rawSentence,
                    targetLang: key,
                    key
                  });
                } else {
                  if (textEl) {
                    textEl.textContent = pt("aiTranslating");
                    textEl.style.opacity = "0.5";
                  }
                  let labelName = "AI";
                  if (key === "zh-Hans") labelName = pt("mandarin");
                  else if (key === "en") labelName = pt("english");
                  else if (key === "ja") labelName = pt("japanese");
                  else if (key === "ko") labelName = pt("korean");
                  labelEl.textContent = labelName;
                  labelEl.title = pt("retranslateBing");
                  labelEl.classList.add("translate-label-ai");
                  chrome.runtime.sendMessage({
                    action: "aiTranslateSentenceLang",
                    text: rawSentence,
                    targetLang: langName || "現代標準漢語（普通話）",
                    key
                  });
                }
              });
            });
          }
          translateDiv.style.display = "block";
          return;
        }
      }
      if (!translatePopup) return;
      let innerContent = "";
      if (loading) {
        innerContent = `
        <div class="translate-header">${pt("translating")}</div>
        <div class="translate-body" style="opacity:0.5;">${originalText}</div>
      `;
      } else {
        let rows = "";
        if (translations) {
          const keys = Object.keys(translations);
          for (const key of keys) {
            let label = "";
            let langName = "";
            if (key === "zh-Hans") {
              label = pt("mandarin");
              langName = "現代標準漢語（普通話）";
            } else if (key === "en") {
              label = pt("english");
              langName = "英文";
            } else if (key === "ja") {
              label = pt("japanese");
              langName = "日文";
            } else if (key === "ko") {
              label = pt("korean");
              langName = "韓文";
            }
            const rowText = encodeURIComponent(currentSentenceTranslationText || activeQAContext.sentence || "");
            rows += `<div class="translate-row" data-key="${key}" data-lang="${langName}" data-text="${rowText}"><span class="translate-label translate-label-${key}" title="${pt("retranslateAi")}" style="cursor: pointer;">${label}</span><span class="translate-text">${translations[key] || ""}</span></div>`;
          }
        }
        innerContent = rows;
      }
      translatePopup.innerHTML = `
      <div class="popup-inner">
        ${innerContent}
      </div>
      <div class="popup-arrow"></div>
    `;
      translatePopup.querySelectorAll(".translate-label").forEach((labelEl) => {
        labelEl.addEventListener("click", (e) => {
          e.stopPropagation();
          const row = labelEl.closest(".translate-row");
          if (!row) return;
          const key = row.dataset.key;
          const langName = row.dataset.lang;
          const rawSentence = decodeURIComponent(row.dataset.text || "") || currentSentenceTranslationText || activeQAContext.sentence || "";
          const textEl = row.querySelector(".translate-text");
          if (popup) popup.classList.add("jyutping-popup-pinned");
          if (translatePopup) translatePopup.classList.add("jyutping-popup-pinned");
          if (labelEl.classList.contains("translate-label-ai")) {
            labelEl.classList.remove("translate-label-ai");
            if (key === "zh-Hans") labelEl.textContent = pt("mandarin");
            else if (key === "en") labelEl.textContent = pt("english");
            else if (key === "ja") labelEl.textContent = pt("japanese");
            else if (key === "ko") labelEl.textContent = pt("korean");
            labelEl.title = pt("retranslateAi");
            if (textEl) {
              textEl.textContent = pt("bingTranslating");
              textEl.style.opacity = "0.5";
            }
            chrome.runtime.sendMessage({
              action: "bingTranslateSentenceLang",
              text: rawSentence,
              targetLang: key,
              key
            });
          } else {
            if (textEl) {
              textEl.textContent = pt("aiTranslating");
              textEl.style.opacity = "0.5";
            }
            let labelName = "AI";
            if (key === "zh-Hans") labelName = pt("mandarin");
            else if (key === "en") labelName = pt("english");
            else if (key === "ja") labelName = pt("japanese");
            else if (key === "ko") labelName = pt("korean");
            labelEl.textContent = labelName;
            labelEl.title = pt("retranslateBing");
            labelEl.classList.add("translate-label-ai");
            chrome.runtime.sendMessage({
              action: "aiTranslateSentenceLang",
              text: rawSentence,
              targetLang: langName || "現代標準漢語（普通話）",
              key
            });
          }
        });
      });
      translatePopup.style.display = "block";
      translatePopup.style.setProperty("width", "max-content", "important");
      translatePopup.style.setProperty("min-width", "0", "important");
      translatePopup.style.setProperty("max-width", "320px", "important");
      const inner = translatePopup.querySelector(".popup-inner");
      if (inner) {
        inner.style.setProperty("width", "auto", "important");
        inner.style.setProperty("max-width", "100%", "important");
        inner.style.setProperty("min-width", "0", "important");
        inner.style.setProperty("box-sizing", "border-box", "important");
      }
      applyPopupTheme();
      let posRect = null;
      const selection = window.getSelection();
      if (selection.rangeCount > 0) {
        const range = selection.getRangeAt(0);
        posRect = getBestRectForRange(range);
        if (typeof CSS !== "undefined" && CSS.highlights) {
          try {
            const highlight = new Highlight(range);
            CSS.highlights.set("jyutping-translate-hl", highlight);
          } catch (e) {
            console.warn("CSS Custom Highlights API failed:", e);
          }
        }
      }
      if (!posRect && typeof currentRange !== "undefined" && currentRange) {
        posRect = getBestRectForRange(currentRange);
      }
      if (posRect) {
        lastTranslateRect = posRect;
        positionTranslatePopup(posRect);
      }
    }
    function hideTranslatePopup() {
      if (translatePopup) {
        translatePopup.classList.remove("jyutping-popup-pinned");
        translatePopup.style.display = "none";
        translatePopup.style.removeProperty("width");
        translatePopup.style.removeProperty("min-width");
        translatePopup.style.removeProperty("max-width");
        const inner = translatePopup.querySelector(".popup-inner");
        if (inner) {
          inner.style.removeProperty("width");
          inner.style.removeProperty("max-width");
          inner.style.removeProperty("min-width");
          inner.style.removeProperty("box-sizing");
        }
        const qaContainer = translatePopup.querySelector(".popup-qa-container");
        if (qaContainer) {
          qaContainer.remove();
        }
        const qaUpperDisplay = translatePopup.querySelector(".qa-upper-display");
        if (qaUpperDisplay) {
          qaUpperDisplay.remove();
        }
        if (inner) {
          Array.from(inner.children).forEach((child) => {
            if (child.className !== "popup-qa-container" && child.className !== "qa-upper-display") {
              child.style.display = "";
            }
          });
        }
      }
      if (typeof CSS !== "undefined" && CSS.highlights) {
        CSS.highlights.delete("jyutping-translate-hl");
      }
      clearQAContext();
    }
    function getSurroundingSentence(rangeToUse) {
      let targetNode = null;
      if (rangeToUse) {
        try {
          targetNode = rangeToUse.startContainer;
        } catch (e) {
        }
      }
      if (!targetNode) {
        const selection = window.getSelection();
        if (selection && selection.rangeCount > 0) {
          try {
            targetNode = selection.getRangeAt(0).startContainer;
          } catch (e) {
          }
        }
      }
      if (!targetNode) return "";
      const blockTags = ["P", "DIV", "LI", "TD", "TH", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "ARTICLE", "SECTION"];
      let el = targetNode.nodeType === Node.TEXT_NODE ? targetNode.parentElement : targetNode;
      while (el && !blockTags.includes(el.tagName)) {
        el = el.parentElement;
      }
      if (!el) {
        el = targetNode.nodeType === Node.TEXT_NODE ? targetNode.parentElement : targetNode;
      }
      const text = (el.textContent || "").trim();
      return text.length > 500 ? text.substring(0, 500) + "..." : text;
    }
    function requestAiTranslation(word, rectOverride = null) {
      if (!word) return;
      const sentence = getSurroundingSentence(currentRange);
      console.log("[AI] requestAiTranslation, word:", word, "sentence:", sentence.substring(0, 80));
      activeQAContext.word = word;
      activeQAContext.sentence = sentence;
      activeQAContext.originalTranslation = pt("aiTranslating");
      activeQAContext.history = [];
      let targetRect = rectOverride;
      if (!targetRect) {
        const selection = window.getSelection();
        if (selection.rangeCount > 0 && !selection.isCollapsed) {
          targetRect = getBestRectForRange(selection.getRangeAt(0));
        } else if (typeof currentRange !== "undefined" && currentRange) {
          targetRect = getBestRectForRange(currentRange);
        }
      }
      activeQAContext.targetRect = targetRect;
      if (translatePopup && translatePopup.style.display !== "none") {
        translatePopup.innerHTML = "";
        translatePopup.style.display = "none";
      }
      showAiResult(word, pt("aiAnalyzing"), targetRect);
      chrome.runtime.sendMessage({
        action: "aiTranslate",
        word,
        sentence
      });
    }
    const AI_SPARKLE_ICON_SVG = `<svg class="ai-sparkle-svg" viewBox="0 0 24 24" width="15" height="15" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M10 2L12.39 7.61L18 10L12.39 12.39L10 18L7.61 12.39L2 10L7.61 7.61L10 2Z" fill="#F59E0B"/><path d="M19 15L20.19 17.81L23 19L20.19 20.19L19 23L17.81 20.19L15 19L17.81 17.81L19 15Z" fill="#FBBF24"/></svg>`;
    const AI_LOADING_SPARKLE_SVG = `<svg class="ai-sparkle-svg ai-sparkle-loading" viewBox="0 0 24 24" width="15" height="15" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M10 2L12.39 7.61L18 10L12.39 12.39L10 18L7.61 12.39L2 10L7.61 7.61L10 2Z" fill="#F59E0B"/><path d="M19 15L20.19 17.81L23 19L20.19 20.19L19 23L17.81 20.19L15 19L17.81 17.81L19 15Z" fill="#FBBF24"/></svg>`;
    const AI_ERROR_ICON_SVG = `<svg class="ai-error-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="#EF4444" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>`;
    function showAiResult(word, explanation, targetRect = null) {
      const isError = explanation.startsWith("❌");
      const isLoading = explanation.includes("AI 分析中") || explanation.includes("AI analyzing");
      const cleanText = explanation.replace(/^[✨❌]\s*/, "");
      let prefixSvg = AI_SPARKLE_ICON_SVG;
      if (isError) {
        prefixSvg = AI_ERROR_ICON_SVG;
      } else if (isLoading) {
        prefixSvg = AI_LOADING_SPARKLE_SVG;
      }
      let renderedText = "";
      if (isLoading) {
        renderedText = `<div class="ai-loading-row" style="display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; font-size: 13px; color: var(--popup-text, #333);">${prefixSvg}<span>${cleanText}</span></div>`;
      } else if (isError) {
        renderedText = `<div class="ai-error-row" style="display: flex; align-items: flex-start; gap: 6px; color: #EF4444; font-size: 13px;">${prefixSvg}<div style="flex: 1;">${renderMarkdown(cleanText)}</div></div>`;
      } else {
        const renderedMarkdown = renderMarkdown(cleanText);
        if (renderedMarkdown.startsWith("<div")) {
          renderedText = renderedMarkdown.replace(/^<div([^>]*)>/, `<div$1>${prefixSvg}`);
        } else {
          renderedText = `${prefixSvg}${renderedMarkdown}`;
        }
      }
      if (popup && popup.style.display !== "none" && !popup.classList.contains("compact-mode") && !popup.classList.contains("popup-ruby-mode")) {
        const translateDiv = popup.querySelector(".popup-translate");
        if (translateDiv) {
          const existingAiText = translateDiv.querySelector(".ai-text");
          if (existingAiText) {
            existingAiText.innerHTML = renderedText;
          } else {
            translateDiv.innerHTML = `
            <div class="ai-result">
              <div class="ai-text" style="white-space: pre-wrap;">${renderedText}</div>
            </div>
          `;
          }
          translateDiv.style.display = "block";
          return;
        }
      }
      if (!translatePopup) return;
      if (translatePopup.style.display !== "none") {
        const aiText = translatePopup.querySelector(".ai-text");
        const isQA = translatePopup.querySelector(".popup-qa-container");
        if (aiText && !isQA) {
          aiText.innerHTML = renderedText;
          const finalRect = targetRect || lastTranslateRect;
          if (finalRect) {
            lastTranslateRect = finalRect;
            positionTranslatePopup(finalRect);
          }
          return;
        }
      }
      translatePopup.innerHTML = `
      <div class="popup-inner">
        <div class="ai-result">
          <div class="ai-text" style="white-space: pre-wrap;">${renderedText}</div>
        </div>
      </div>
      <div class="popup-arrow"></div>
    `;
      translatePopup.style.display = "block";
      translatePopup.style.setProperty("width", "max-content", "important");
      translatePopup.style.setProperty("min-width", "0", "important");
      translatePopup.style.setProperty("max-width", "320px", "important");
      const inner = translatePopup.querySelector(".popup-inner");
      if (inner) {
        inner.style.setProperty("width", "auto", "important");
        inner.style.setProperty("max-width", "100%", "important");
        inner.style.setProperty("min-width", "0", "important");
        inner.style.setProperty("box-sizing", "border-box", "important");
      }
      applyPopupTheme();
      let posRect = targetRect;
      if (!posRect) {
        const selection = window.getSelection();
        if (selection.rangeCount > 0 && !selection.isCollapsed) {
          const range = selection.getRangeAt(0);
          posRect = getBestRectForRange(range);
        }
        if (!posRect && typeof currentRange !== "undefined" && currentRange) {
          posRect = getBestRectForRange(currentRange);
        }
        if (!posRect && lastTranslateRect) {
          posRect = lastTranslateRect;
        }
      }
      if (posRect) {
        lastTranslateRect = posRect;
        positionTranslatePopup(posRect);
      }
    }
    function wordbookKeyOf(word, entry) {
      return wordbookCharacter(word, entry || dictionary && dictionary[word]);
    }
    async function isWordInWordbook(word, entry) {
      const key = wordbookKeyOf(word, entry);
      if (await isWordSaved(key)) return true;
      return key !== word && isWordSaved(word);
    }
    async function removeWordFromWordbook(word, entry) {
      const key = wordbookKeyOf(word, entry);
      const removed = await removeWordByCharacter(key);
      if (key === word) return removed;
      return await removeWordByCharacter(word) || removed;
    }
    async function saveCurrentWordToWordbook(overrideEntry) {
      const word = currentWord;
      if (!word) return;
      const entry = overrideEntry || dictionary && dictionary[word];
      try {
        const reading = !overrideEntry && currentActiveReading && currentActiveReading.word === word ? currentActiveReading : null;
        const result = await addWord({
          character: wordbookKeyOf(word, entry),
          simplified: entry ? entry.simplified : word,
          jyutping: reading ? reading.jyutping : entry ? entry.jyutping : "",
          yale: reading ? reading.yale || jyutpingToYale(reading.jyutping) : entry ? jyutpingToYale(entry.jyutping) : "",
          english: reading ? reading.english || [] : entry ? localizeLegacyForDisplay(entry).english || [] : [],
          sourceUrl: window.location.href,
          sourceTitle: document.title,
          entry_id: entry && entry.entries && entry.entries[0] ? entry.entries[0].id : null
        });
        updateBookmarkBtnState(true);
        if (result.isNew) {
          trackContentEvent("wordbook_action", { action: "add", source: "popup" });
          showToast(pt("wordbookSaved"), 1500, "success");
        } else {
          showToast(pt("wordbookExists"), 1500, "success");
        }
      } catch (e) {
        console.error("[Wordbook] Save failed:", e);
        showToast(pt("wordbookSaveFailed"), 1500, "error");
      }
    }
    function updateBookmarkBtnState(isSaved) {
      if (!popup) return;
      const btn = popup.querySelector(".popup-bookmark-btn");
      if (!btn) return;
      const svg = btn.querySelector("svg");
      if (!svg) return;
      if (isSaved) {
        svg.innerHTML = '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" fill="#D4AF37" stroke="#D4AF37" stroke-width="1.5"></polygon>';
        btn.title = pt("wordbookRemoved").replace("已從", "從").replace("移除", "生詞本移除");
      } else {
        svg.innerHTML = '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" fill="none" stroke="currentColor" stroke-width="1.5"></polygon>';
        btn.title = pt("wordbookSaved");
      }
    }
    function createPopup() {
      let existingPopup = document.getElementById("cantonese-popup-dict");
      if (existingPopup) {
        existingPopup.remove();
      }
      if (popupResizeObserver) {
        popupResizeObserver.disconnect();
        popupResizeObserver = null;
      }
      popupAnchor = null;
      popup = document.createElement("div");
      popup.id = "cantonese-popup-dict";
      popup.style.display = "none";
      popup.style.position = "absolute";
      popup.style.left = "-9999px";
      popup.style.top = "-9999px";
      popupArrow = document.createElement("div");
      popupArrow.className = "popup-arrow";
      popup.innerHTML = `
      <div class="popup-inner" style="border-radius: inherit; overflow: hidden; width: 100%; height: 100%; display: flex; flex-direction: column; position: relative;">
        <!-- 右上角操作按鈕區（包含報告和設定） -->
        <div class="popup-actions-wrapper" style="position: absolute; top: 10px; right: 10px; display: flex; align-items: center; z-index: 10;">
          <!-- 報告錯誤按鈕 (預設隱藏，hover wrapper 時滑出) -->
          <div class="popup-report-btn" title="${pt("dictReportTitle")}" style="cursor: pointer; opacity: 0; width: 0; min-width: 0; overflow: hidden; transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1); display: flex; align-items: center; justify-content: center; height: 24px; border-radius: 4px; background-color: var(--popup-divider); margin-right: 0; color: var(--popup-text); font-size: 12px; white-space: nowrap; padding: 0;">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 4px; flex-shrink: 0;">
              <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"></path>
              <line x1="4" y1="22" x2="4" y2="15"></line>
            </svg>
            <span style="transform: translateY(-0.5px)">${pt("dictBtnReport")}</span>
          </div>
          <!-- 生詞本收藏按鈕 -->
          <div class="popup-bookmark-btn" title="${pt("dictBookmarkAdd")}" style="cursor: pointer; opacity: 0; width: 0; overflow: hidden; transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1); display: flex; align-items: center; justify-content: center; height: 24px; width: 0; border-radius: 4px; background-color: var(--popup-divider); margin-right: 0; color: var(--popup-text); padding: 0;">
            <svg width="14" height="14" viewBox="0 0 24 24" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0;">
              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" fill="none" stroke="currentColor" stroke-width="1.5"></polygon>
            </svg>
          </div>
          <!-- 設定按鈕 -->
          <div class="popup-settings-btn" title="${pt("optSettingsTitle")}" style="cursor: pointer; opacity: 0.4; transition: opacity 0.2s; display: flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 4px;">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--popup-text, currentColor)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0;">
              <circle cx="12" cy="12" r="3"></circle>
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
            </svg>
          </div>
        </div>
        <div class="popup-container">
          <div class="popup-main"></div>
          <div class="popup-examples" style="display:none;"></div>
        </div>
        <div class="popup-translate" style="display:none;"></div>
        
        <!-- 內聯報告表單（書布標題帶 + 檔案紙面正文，開啟時釘選直至點擊 ✕ 或發送完成） -->
        <div class="popup-report-form" style="display:none;">
          <div class="report-form-header">
            <span class="report-form-title-wrap">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"></path>
                <line x1="4" y1="22" x2="4" y2="15"></line>
              </svg>
              <span class="report-form-title">${pt("dictReportTitle")}</span>
            </span>
            <button type="button" class="report-cancel-icon" aria-label="Close">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <line x1="18" y1="6" x2="6" y2="18"></line>
                <line x1="6" y1="6" x2="18" y2="18"></line>
              </svg>
            </button>
          </div>
          <div class="report-form-body">
            <div class="report-context-card">
              <div class="report-word-row">
                <span class="report-word-label">${pt("dictReportWord")}</span>
                <span class="report-word-preview"></span>
                <span class="report-jp-preview"></span>
              </div>
              <div class="report-sentence-row">
                <span class="report-sentence-label">${pt("optSentenceLabel")}</span>
                <span class="report-sentence-preview"></span>
              </div>
            </div>
            <textarea class="report-textarea" placeholder="${pt("dictReportPlaceholder")}"></textarea>
            <div class="report-form-footer">
              <span class="report-status-msg"></span>
              <button type="button" class="report-send-btn">${pt("dictReportSend")}</button>
            </div>
          </div>
        </div>
      </div>
    `;
      popup.appendChild(popupArrow);
      popupSubwordsFlyout = document.createElement("div");
      popupSubwordsFlyout.className = "popup-subwords-flyout";
      popupSubwordsFlyout.style.display = "none";
      popup.appendChild(popupSubwordsFlyout);
      shadowRoot.appendChild(popup);
      const actionsWrapper = popup.querySelector(".popup-actions-wrapper");
      const settingsBtn = popup.querySelector(".popup-settings-btn");
      const reportBtn = popup.querySelector(".popup-report-btn");
      const bookmarkBtn = popup.querySelector(".popup-bookmark-btn");
      const popupContainer = popup.querySelector(".popup-container");
      const popupTranslate = popup.querySelector(".popup-translate");
      const reportForm = popup.querySelector(".popup-report-form");
      actionsWrapper.addEventListener("mouseenter", () => {
        if (reportForm.style.display === "flex") return;
        settingsBtn.style.opacity = "1";
        settingsBtn.style.backgroundColor = "var(--popup-divider)";
        reportBtn.style.opacity = "1";
        reportBtn.style.width = "auto";
        reportBtn.style.minWidth = "58px";
        reportBtn.style.padding = "0 8px";
        reportBtn.style.marginRight = "4px";
        bookmarkBtn.style.opacity = "1";
        bookmarkBtn.style.width = "24px";
        bookmarkBtn.style.padding = "0 5px";
        bookmarkBtn.style.marginRight = "4px";
      });
      actionsWrapper.addEventListener("mouseleave", () => {
        settingsBtn.style.opacity = "0.4";
        settingsBtn.style.backgroundColor = "transparent";
        reportBtn.style.opacity = "0";
        reportBtn.style.width = "0";
        reportBtn.style.minWidth = "0";
        reportBtn.style.padding = "0";
        reportBtn.style.marginRight = "0";
        reportBtn.style.backgroundColor = "var(--popup-divider)";
        bookmarkBtn.style.opacity = "0";
        bookmarkBtn.style.width = "0";
        bookmarkBtn.style.padding = "0";
        bookmarkBtn.style.marginRight = "0";
        bookmarkBtn.style.backgroundColor = "var(--popup-divider)";
      });
      reportBtn.addEventListener("mouseenter", () => {
        reportBtn.style.backgroundColor = "var(--popup-divider-strong)";
      });
      reportBtn.addEventListener("mouseleave", () => {
        reportBtn.style.backgroundColor = "var(--popup-divider)";
      });
      bookmarkBtn.addEventListener("mouseenter", () => {
        bookmarkBtn.style.backgroundColor = "var(--popup-divider-strong)";
      });
      bookmarkBtn.addEventListener("mouseleave", () => {
        bookmarkBtn.style.backgroundColor = "var(--popup-divider)";
      });
      bookmarkBtn.addEventListener("click", async (e) => {
        e.preventDefault();
        e.stopPropagation();
        bookmarkBtn.style.transition = "transform 0.2s cubic-bezier(0.34, 1.56, 0.64, 1)";
        bookmarkBtn.style.transform = "scale(1.3)";
        setTimeout(() => {
          bookmarkBtn.style.transform = "scale(1)";
        }, 200);
        const saved = await isWordInWordbook(currentWord);
        if (saved) {
          await removeWordFromWordbook(currentWord);
          trackContentEvent("wordbook_action", { action: "remove", source: "popup" });
          updateBookmarkBtnState(false);
          showToast(pt("wordbookRemoved"), 1500, "success");
        } else {
          await saveCurrentWordToWordbook();
        }
      });
      let activeReportSnapshot = { word: "", jyutping: "", sentence: "" };
      const resolveCurrentReportSentence = (wordToFind) => {
        let blockEl = null;
        let rawOffset = -1;
        if (currentRange && currentRange.startContainer) {
          const blockTags = ["P", "DIV", "LI", "TD", "TH", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "ARTICLE", "SECTION"];
          let el = currentRange.startContainer.nodeType === Node.TEXT_NODE ? currentRange.startContainer.parentElement : currentRange.startContainer;
          while (el && !blockTags.includes(el.tagName)) el = el.parentElement;
          blockEl = el || (currentRange.startContainer.nodeType === Node.TEXT_NODE ? currentRange.startContainer.parentElement : currentRange.startContainer);
          if (blockEl) {
            try {
              const pre = document.createRange();
              pre.selectNodeContents(blockEl);
              pre.setEnd(currentRange.startContainer, currentRange.startOffset);
              rawOffset = pre.toString().length;
            } catch (_) {
              rawOffset = -1;
            }
          }
        }
        const sourceText = blockEl && blockEl.textContent || currentContextSentence || "";
        return extractReportSentence(sourceText, wordToFind, rawOffset);
      };
      const resetReportFormDOM = () => {
        reportForm.style.display = "none";
        popupContainer.style.display = "";
        actionsWrapper.style.display = "flex";
        const textarea = popup.querySelector(".report-textarea");
        if (textarea) {
          textarea.value = "";
          textarea.classList.remove("is-empty-error");
        }
        const statusMsg = popup.querySelector(".report-status-msg");
        if (statusMsg) statusMsg.textContent = "";
        const sendBtn = popup.querySelector(".report-send-btn");
        if (sendBtn) {
          sendBtn.textContent = pt("dictReportSend");
          sendBtn.classList.remove("is-sent");
          sendBtn.style.opacity = "1";
          sendBtn.style.pointerEvents = "auto";
        }
      };
      reportBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        cancelScheduledHide();
        if (popup.classList.contains("expanded-mode")) {
          setExamplesExpanded(popup, false);
        }
        if (popupSubwordsFlyout) popupSubwordsFlyout.style.display = "none";
        releasePopupHeightHold();
        popupContainer.style.display = "none";
        if (popupTranslate) popupTranslate.style.display = "none";
        reportForm.style.display = "flex";
        actionsWrapper.style.display = "none";
        const formTitle = popup.querySelector(".report-form-title");
        if (formTitle) formTitle.textContent = pt("dictReportTitle");
        const wordLabel = popup.querySelector(".report-word-label");
        if (wordLabel) wordLabel.textContent = pt("dictReportWord");
        const sentLabel = popup.querySelector(".report-sentence-label");
        if (sentLabel) sentLabel.textContent = pt("optSentenceLabel");
        const textarea = popup.querySelector(".report-textarea");
        if (textarea) {
          textarea.placeholder = pt("dictReportPlaceholder");
          textarea.value = "";
          textarea.classList.remove("is-empty-error");
        }
        const statusMsg = popup.querySelector(".report-status-msg");
        if (statusMsg) statusMsg.textContent = "";
        const sendBtn = popup.querySelector(".report-send-btn");
        if (sendBtn) {
          sendBtn.textContent = pt("dictReportSend");
          sendBtn.classList.remove("is-sent");
          sendBtn.style.opacity = "1";
          sendBtn.style.pointerEvents = "auto";
        }
        const wordSnap = currentWord || lastPopupResult && lastPopupResult.word || "";
        const entrySnap = wordSnap && dictionary && dictionary[wordSnap] || lastPopupResult && lastPopupResult.entry || null;
        const rawJp = currentActiveReading && currentActiveReading.jyutping || getEffectiveEntryJyutping(wordSnap, entrySnap) || "";
        const displayJp = rawJp && toneStyle === "superscript" ? convertToSuperscriptTone(rawJp) : rawJp;
        const sentInfo = resolveCurrentReportSentence(wordSnap);
        activeReportSnapshot = {
          word: wordSnap || "未知",
          jyutping: rawJp,
          sentence: sentInfo.fullSentence || wordSnap || "未知"
        };
        const wordPreview = popup.querySelector(".report-word-preview");
        if (wordPreview) wordPreview.textContent = activeReportSnapshot.word;
        const jpPreview = popup.querySelector(".report-jp-preview");
        if (jpPreview) jpPreview.textContent = displayJp ? `(${displayJp})` : "";
        const sentenceRow = popup.querySelector(".report-sentence-row");
        const sentencePreview = popup.querySelector(".report-sentence-preview");
        if (sentenceRow && sentencePreview) {
          sentencePreview.textContent = "";
          if (sentInfo.previewParts && sentInfo.fullSentence && sentInfo.fullSentence !== wordSnap) {
            sentenceRow.style.display = "";
            const { before, match, after } = sentInfo.previewParts;
            if (before) sentencePreview.appendChild(document.createTextNode(before));
            if (match) {
              const mark = document.createElement("mark");
              mark.className = "report-word-mark";
              mark.textContent = match;
              sentencePreview.appendChild(mark);
            }
            if (after) sentencePreview.appendChild(document.createTextNode(after));
          } else {
            sentenceRow.style.display = "none";
          }
        }
        schedulePopupReposition();
        if (textarea) {
          requestAnimationFrame(() => textarea.focus({ preventScroll: true }));
        }
      });
      reportForm.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
          e.preventDefault();
          const sendBtn = popup.querySelector(".report-send-btn");
          if (sendBtn) sendBtn.click();
        }
      });
      reportForm.addEventListener("keyup", (e) => e.stopPropagation());
      reportForm.addEventListener("keypress", (e) => e.stopPropagation());
      const reportTextarea = popup.querySelector(".report-textarea");
      if (reportTextarea) {
        reportTextarea.addEventListener("input", () => {
          reportTextarea.classList.remove("is-empty-error");
          const statusMsg = popup.querySelector(".report-status-msg");
          if (statusMsg) statusMsg.textContent = "";
        });
      }
      const dismissReportPopup = (e) => {
        if (e) {
          e.preventDefault();
          e.stopPropagation();
        }
        resetReportFormDOM();
        hidePopup();
      };
      popup.querySelector(".report-cancel-icon").addEventListener("click", dismissReportPopup);
      popup.querySelector(".report-send-btn").addEventListener("click", async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const textarea = popup.querySelector(".report-textarea");
        const statusMsg = popup.querySelector(".report-status-msg");
        const userDesc = textarea ? textarea.value.trim() : "";
        if (!userDesc) {
          if (textarea) {
            textarea.classList.add("is-empty-error");
            textarea.focus({ preventScroll: true });
          }
          return;
        }
        const btn = e.currentTarget;
        if (statusMsg) statusMsg.textContent = "";
        btn.textContent = pt("reportSending");
        btn.style.opacity = "0.8";
        btn.style.pointerEvents = "none";
        const snapWord = activeReportSnapshot.word || currentWord || "未知";
        const snapJp = activeReportSnapshot.jyutping ? ` (${activeReportSnapshot.jyutping})` : "";
        const snapSent = activeReportSnapshot.sentence || currentContextSentence || "未知";
        const subject = `[JHK 詞典反饋] ${snapWord}`;
        const message = `【詞語】：${snapWord}${snapJp}
【句子】：${snapSent}
【頁面】：${window.location.href}

【問題描述】：
${userDesc}`;
        let sentOk = false;
        try {
          const response = await chrome.runtime.sendMessage({
            action: "submitFeedback",
            payload: {
              subject,
              source: "JHK Extension 劃詞反饋",
              message
            }
          });
          if (!response) throw new Error("no response from background");
          const result = response.result || {};
          if (response.ok && result.success) {
            sentOk = true;
            btn.textContent = pt("reportSent");
            btn.classList.add("is-sent");
            btn.style.opacity = "1";
          } else {
            if (statusMsg) statusMsg.textContent = pt("reportFailed");
            console.error("Email API Error:", result);
          }
        } catch (error) {
          if (statusMsg) statusMsg.textContent = pt("reportNetworkError");
          console.error("Network Error:", error);
        }
        if (sentOk) {
          setTimeout(() => {
            resetReportFormDOM();
            hidePopup();
          }, 900);
        } else {
          btn.textContent = pt("dictReportSend");
          btn.style.opacity = "1";
          btn.style.pointerEvents = "auto";
        }
      });
      settingsBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        chrome.runtime.sendMessage({ action: "openOptionsPage" });
      });
      popup.addEventListener("mouseenter", () => {
        isMouseOverPopup = true;
        justNavigated = false;
        popupShrinkHold = null;
        popupLifecycle.notePointerInsidePopup();
      });
      popup.addEventListener("mousemove", () => {
        if (!popupLifecycle.isAwaitingExpandEntry()) return;
        isMouseOverPopup = true;
        popupLifecycle.notePointerInsidePopup();
      });
      popup.addEventListener("mouseleave", (e) => {
        const pointer = { x: e.clientX, y: e.clientY };
        const stillInsidePopup = popup.classList.contains("popup-ruby-mode") ? Array.from(popup.querySelectorAll(".ruby-floating-text")).some((chip) => isGhostLeave(pointer, chip.getBoundingClientRect())) : isGhostLeave(pointer, popup.getBoundingClientRect());
        if (stillInsidePopup) return;
        isMouseOverPopup = false;
        recordPointer(e.clientX, e.clientY);
        if (isReportFormOpen()) return;
        if (isShrinkHoldKeeping()) return;
        if (justNavigated) return;
        requestHoverDismiss();
      });
      popup.addEventListener("mousedown", (e) => {
        if (e.target.closest(".popup-qa-container")) {
          e.stopPropagation();
          return;
        }
        if (e.target.closest(".popup-report-form") && !e.target.closest("button")) {
          e.stopPropagation();
          return;
        }
        const tag = e.target.tagName.toLowerCase();
        if (tag === "textarea" || tag === "input") {
          e.stopPropagation();
          return;
        }
        e.preventDefault();
        e.stopPropagation();
      });
      popup.addEventListener("dblclick", (e) => {
        if (!shouldOpenQaOnDblclick(e.target)) return;
        e.stopPropagation();
        showPopupQA(popup);
      });
    }
    let dictionaryLoadPromise = null;
    let dictionaryRetryAfter = 0;
    function loadDictionary() {
      ensureZhTranslationsLoaded();
      ensureWordCostsLoaded();
      if (!dictionaryLoadPromise && Date.now() >= dictionaryRetryAfter) {
        dictionaryLoadPromise = (async () => {
          try {
            const manifest = chrome.runtime.getManifest();
            const url = chrome.runtime.getURL("dictionary.json") + "?v=" + manifest.version;
            const response = await fetch(url, { cache: "no-cache" });
            if (!response.ok) throw new Error("HTTP " + response.status);
            dictionary = await response.json();
            console.log("粵語詞典已載入，詞條數：", Object.keys(dictionary).length);
            if (feitsuiEnhancer) feitsuiEnhancer.onDictionaryLoaded();
          } catch (error) {
            console.warn("載入詞典失敗：", error.message || error);
            dictionaryRetryAfter = Date.now() + 2e3;
            dictionaryLoadPromise = null;
          }
        })();
      }
      return dictionaryLoadPromise || Promise.resolve();
    }
    let defTranslationLangSetting;
    let zhScriptSetting = "auto";
    let contrastTargetLangSetting = "auto";
    function needZhSimplified() {
      return resolveZhSimplified(zhScriptSetting, currentLang);
    }
    const zhTranslations = createZhTranslationLoader({ getUrl: (file) => chrome.runtime.getURL(file) });
    function isZhDefMode() {
      return resolveDefTranslationLang(defTranslationLangSetting, currentLang) === "zh";
    }
    function ensureZhTranslationsLoaded() {
      if (!isZhDefMode()) return;
      const needSimp = needZhSimplified();
      if (zhTranslations.isReady(needSimp)) return;
      zhTranslations.ensure(needSimp).then(() => {
        if (isZhDefMode() && popup && popup.style.display !== "none" && popupShowingFull && lastPopupResult && !popup.querySelector(".popup-qa-container")) {
          showPopup(lastPopupResult, null, true);
        }
      }).catch((err) => {
        console.warn("[ZH] 載入普通話釋義失敗：", err && err.message ? err.message : err);
      });
    }
    function onZhScriptChanged() {
      if (!isZhDefMode()) return;
      const needSimp = needZhSimplified();
      const redraw = () => {
        if (popup && popup.style.display !== "none" && popupShowingFull && lastPopupResult && !popup.querySelector(".popup-qa-container")) {
          showPopup(lastPopupResult, null, true);
        }
      };
      if (zhTranslations.isReady(needSimp)) redraw();
      else zhTranslations.ensure(needSimp).then(redraw).catch((err) => {
        console.warn("[ZH] 載入普通話字表失敗：", err && err.message ? err.message : err);
      });
    }
    function onDefTranslationPrefChanged() {
      if (isZhDefMode() && dictionaryLoadPromise) ensureZhTranslationsLoaded();
    }
    function localizeEntryForDisplay(entryObj) {
      if (!isZhDefMode()) return entryObj;
      const needSimp = needZhSimplified();
      if (!zhTranslations.isReady(needSimp)) return entryObj;
      return localizeEntryDefs(entryObj, zhTranslations.getData(), zhTranslations.getConverter(needSimp));
    }
    function localizeLegacyForDisplay(dictEntry) {
      if (!dictEntry || !isZhDefMode()) return dictEntry;
      const needSimp = needZhSimplified();
      if (!zhTranslations.isReady(needSimp)) return dictEntry;
      return localizeLegacyEntry(dictEntry, zhTranslations.getData(), zhTranslations.getConverter(needSimp));
    }
    let fullPageRubyEngine = "ruby";
    let fullPageRubyBootstrapped = false;
    let toneDisplayStyle = "normal";
    let rubyTextOpacity = "0.85";
    let rubyTextStyle = "default";
    let rubyDictionaryColor = "#999999";
    let enableAutoTranslateYueDefs = false;
    let autoTranslateYueDefsEngine = "google";
    let yueDefDisplayMode = "expand";
    const yueDefTranslationCache = /* @__PURE__ */ new Map();
    async function activateCurrentFullPageRuby() {
      if (!isEnabled || !isFullPageRubyActive) return true;
      if (fullPageRubyEngine === "jyutfont") {
        return enableJyutfontAnnotations({ toneStyle: toneDisplayStyle });
      }
      if (!dictionary || Object.keys(dictionary).length === 0 || !lyricSentenceReadingsSettled) {
        await Promise.all([loadDictionary(), ensureSegmenterAssetsLoaded()]);
      }
      if (!isEnabled || !isFullPageRubyActive || fullPageRubyEngine !== "ruby") return true;
      injectRubyAnnotations(document.body);
      startRubyObserver();
      return true;
    }
    function deactivateAllFullPageRuby() {
      stopRubyObserver();
      removeRubyAnnotations(document.body);
      disableJyutfontAnnotations();
    }
    async function applyFullPageRubyEngineChange(nextRaw) {
      const next = normalizeFullPageRubyEngine(nextRaw);
      if (next === fullPageRubyEngine) return;
      fullPageRubyEngine = next;
      if (!isFullPageRubyActive || !isEnabled) return;
      deactivateAllFullPageRuby();
      await activateCurrentFullPageRuby();
    }
    function loadSettings() {
      chrome.storage.local.get(["azureTtsKey"], (localResult) => {
        azureTtsKey = localResult && localResult.azureTtsKey || "";
      });
      chrome.storage.sync.get([
        "enabled",
        "displayMode",
        "toneStyle",
        "rubyRtBackground",
        "hoverModifier",
        "compactExpandKey",
        "popupDisplayStyle",
        "popupAlign",
        "popupTheme",
        "popupThemeMode",
        "popupThemeDay",
        "popupThemeNight",
        "popupSurface",
        "popupThemeVersion",
        "popupThemeDayStart",
        "popupThemeNightStart",
        "customZhFont",
        "customEnFont",
        "highlightStyle",
        "rubyHoverStyle",
        "compactExpandBtn",
        "enableSubwordsFlyout",
        "ttsEnabled",
        "ttsEngine",
        "edgeTtsMode",
        "edgeTtsUrl",
        "azureTtsRegion",
        "azureTtsVoice",
        "ttsRate",
        "fullPageRubyEngine",
        "toneDisplayStyle",
        "rubyTextOpacity",
        "rubyTextStyle",
        "rubyDictionaryColor",
        "transLang",
        "transLangs",
        "transTrigger",
        "transHoverEngine",
        "paragraphTransKey",
        "paragraphTransMode",
        "paragraphTransEngine",
        "enableAutoTranslateYueDefs",
        "autoTranslateYueDefsTargetLang",
        "autoTranslateYueDefsEngine",
        "yueDefDisplayMode",
        "defTranslationLang",
        "zhScript",
        "contrastTargetLang"
      ], (result) => {
        defTranslationLangSetting = result.defTranslationLang;
        zhScriptSetting = normalizeZhScript(result.zhScript);
        contrastTargetLangSetting = normalizeContrastTargetLang(result.contrastTargetLang);
        onDefTranslationPrefChanged();
        if (result.enabled !== void 0) isEnabled = result.enabled !== false;
        if (feitsuiEnhancer) feitsuiEnhancer.setEnabled(isEnabled);
        if (telegramEnhancer) telegramEnhancer.setEnabled(isEnabled);
        enableSubwordsFlyout = result.enableSubwordsFlyout !== false;
        yueDefDisplayMode = result.yueDefDisplayMode || "expand";
        displayMode = result.displayMode || "jyutping";
        toneStyle = result.toneStyle || "superscript";
        rubyRtBackground = normalizeRubyRtBackground(result.rubyRtBackground);
        hoverModifier = result.hoverModifier || "none";
        compactExpandKey = result.compactExpandKey || "none";
        paragraphTransKey = result.paragraphTransKey || "shift";
        paragraphTransMode = result.paragraphTransMode || "below";
        paragraphTransEngine = result.paragraphTransEngine || "bing";
        popupDisplayStyle = result.popupDisplayStyle || "full";
        popupAlign = result.popupAlign === "center" ? "center" : "left";
        ({ popupTheme, popupSurface, popupThemeMode, popupThemeDayStart, popupThemeNightStart } = normalizeThemeSettings(result));
        customZhFont = result.customZhFont || "";
        customEnFont = result.customEnFont || "";
        highlightStyle = result.highlightStyle || "yellow";
        rubyHoverStyle = result.rubyHoverStyle || "ruby-red";
        compactExpandBtn = result.compactExpandBtn !== false;
        applyPopupTheme();
        ttsEnabled = result.ttsEnabled !== false;
        if (!ttsEnabled) detachAudioUnlockListeners();
        ttsEngine = result.ttsEngine || "edgeTts";
        edgeTtsMode = result.edgeTtsMode || "default";
        edgeTtsUrl = result.edgeTtsUrl || "";
        azureTtsRegion = result.azureTtsRegion || "";
        azureTtsVoice = result.azureTtsVoice || "zh-HK-HiuMaanNeural";
        ttsRate = result.ttsRate || 0.9;
        fullPageRubyEngine = normalizeFullPageRubyEngine(result.fullPageRubyEngine);
        toneDisplayStyle = result.toneDisplayStyle || "normal";
        setJyutfontToneStyle(toneDisplayStyle);
        rubyTextOpacity = result.rubyTextOpacity || "0.85";
        rubyTextStyle = result.rubyTextStyle || "default";
        rubyDictionaryColor = result.rubyDictionaryColor || "#999999";
        enableAutoTranslateYueDefs = result.enableAutoTranslateYueDefs === true;
        autoTranslateYueDefsEngine = result.autoTranslateYueDefsEngine || "google";
        let tls = result.transLangs;
        if (!tls && result.transLang) {
          if (result.transLang === "both") tls = ["zh-Hans", "en"];
          else if (result.transLang === "mandarin") tls = ["zh-Hans"];
          else if (result.transLang === "english") tls = ["en"];
        }
        if (!tls) tls = ["zh-Hans", "en"];
        transLangs = tls;
        transTrigger = result.transTrigger || "dblclick";
        transHoverEngine = result.transHoverEngine || "bing";
        document.documentElement.style.setProperty("--jyutping-rt-opacity", rubyTextStyle === "dictionary" ? "1" : rubyTextOpacity, "important");
        if (rubyTextStyle === "dictionary") {
          document.documentElement.style.setProperty("--jyutping-rt-font", '"Chiron Hei HK WS", "Microsoft YaHei", sans-serif', "important");
          document.documentElement.style.setProperty("--jyutping-rt-font-style", "italic", "important");
          document.documentElement.style.setProperty("--jyutping-rt-color", rubyDictionaryColor, "important");
          document.documentElement.style.setProperty("--jyutping-rt-font-weight", "normal", "important");
          document.documentElement.style.setProperty("-webkit-font-smoothing", "antialiased", "important");
        } else {
          if (customEnFont) {
            document.documentElement.style.setProperty("--jyutping-rt-font", customEnFont, "important");
          } else {
            document.documentElement.style.removeProperty("--jyutping-rt-font");
          }
          document.documentElement.style.setProperty("--jyutping-rt-font-style", "normal", "important");
          document.documentElement.style.setProperty("--jyutping-rt-color", "inherit", "important");
          document.documentElement.style.setProperty("--jyutping-rt-font-weight", "normal", "important");
          document.documentElement.style.setProperty("-webkit-font-smoothing", "auto", "important");
        }
        if (!fullPageRubyBootstrapped) {
          fullPageRubyBootstrapped = true;
          if (isFullPageRubyActive && isEnabled) {
            console.log("[Content] Auto-restoring Jyutping Full Page Ruby from sessionStorage, engine:", fullPageRubyEngine);
            activateCurrentFullPageRuby();
          }
        }
      });
      chrome.storage.local.get(["aiEnabled"], (result) => {
        aiEnabled = result.aiEnabled === true;
        console.log("[AI] loadSettings, aiEnabled:", aiEnabled);
      });
    }
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "sync") {
        if (changes.defTranslationLang) {
          defTranslationLangSetting = changes.defTranslationLang.newValue;
          onDefTranslationPrefChanged();
        }
        if (changes.zhScript) {
          const next = normalizeZhScript(changes.zhScript.newValue);
          if (next !== zhScriptSetting) {
            zhScriptSetting = next;
            onZhScriptChanged();
            if (telegramEnhancer) telegramEnhancer.refreshTranslations();
          }
        }
        if (changes.contrastTargetLang) {
          const next = normalizeContrastTargetLang(changes.contrastTargetLang.newValue);
          if (next !== contrastTargetLangSetting) {
            contrastTargetLangSetting = next;
            yueDefTranslationCache.clear();
            if (telegramEnhancer) telegramEnhancer.refreshTranslations();
            if (isFullPageTransActive) refreshFullPageTranslation();
          }
        }
        if (changes.enabled !== void 0) {
          isEnabled = changes.enabled.newValue !== false;
          if (isEnabled) reEnableHover();
          if (isFullPageRubyActive) {
            if (isEnabled) activateCurrentFullPageRuby();
            else deactivateAllFullPageRuby();
          }
          if (feitsuiEnhancer) feitsuiEnhancer.setEnabled(isEnabled);
          if (telegramEnhancer) telegramEnhancer.setEnabled(isEnabled);
        }
        if (changes.popupDisplayStyle) {
          popupDisplayStyle = changes.popupDisplayStyle.newValue || "full";
        }
        if (changes.popupAlign) {
          popupAlign = changes.popupAlign.newValue === "center" ? "center" : "left";
          if (isFullPopupVisible()) positionFullPopup();
        }
        if (changes.displayMode) {
          displayMode = changes.displayMode.newValue || "jyutping";
          refreshInjectedRubyFormatting();
        }
        if (changes.toneStyle) {
          toneStyle = changes.toneStyle.newValue || "superscript";
        }
        if (changes.rubyRtBackground) {
          rubyRtBackground = normalizeRubyRtBackground(changes.rubyRtBackground.newValue);
        }
        if (changes.hoverModifier) {
          hoverModifier = changes.hoverModifier.newValue || "none";
        }
        if (changes.compactExpandKey) {
          compactExpandKey = changes.compactExpandKey.newValue || "none";
        }
        if (changes.popupTheme || changes.popupThemeMode || changes.popupSurface || changes.popupThemeVersion || changes.popupThemeDayStart || changes.popupThemeNightStart) {
          chrome.storage.sync.get(["popupTheme", "popupThemeMode", "popupSurface", "popupThemeVersion", "popupThemeDay", "popupThemeNight", "popupThemeDayStart", "popupThemeNightStart"], (res) => {
            ({ popupTheme, popupSurface, popupThemeMode, popupThemeDayStart, popupThemeNightStart } = normalizeThemeSettings(res || {}));
            applyPopupTheme();
          });
        }
        if (changes.customZhFont) {
          customZhFont = changes.customZhFont.newValue || "";
          applyPopupTheme();
        }
        if (changes.customEnFont) {
          customEnFont = changes.customEnFont.newValue || "";
          applyPopupTheme();
          if (rubyTextStyle !== "dictionary") {
            if (customEnFont) {
              document.documentElement.style.setProperty("--jyutping-rt-font", customEnFont, "important");
            } else {
              document.documentElement.style.removeProperty("--jyutping-rt-font");
            }
          }
        }
        if (changes.highlightStyle) {
          highlightStyle = changes.highlightStyle.newValue || "yellow";
        }
        if (changes.enableSubwordsFlyout !== void 0) {
          enableSubwordsFlyout = changes.enableSubwordsFlyout.newValue !== false;
        }
        if (changes.rubyHoverStyle) {
          rubyHoverStyle = changes.rubyHoverStyle.newValue || "ruby-red";
        }
        if (changes.compactExpandBtn) {
          compactExpandBtn = changes.compactExpandBtn.newValue !== false;
        }
        if (changes.ttsEnabled !== void 0) {
          ttsEnabled = changes.ttsEnabled.newValue !== false;
          if (ttsEnabled) attachAudioUnlockListeners();
          else releaseAudioContext();
        }
        if (changes.ttsEngine) {
          ttsEngine = changes.ttsEngine.newValue || "edgeTts";
        }
        if (changes.edgeTtsMode) {
          edgeTtsMode = changes.edgeTtsMode.newValue || "default";
        }
        if (changes.edgeTtsUrl) {
          edgeTtsUrl = changes.edgeTtsUrl.newValue || "";
        }
        if (changes.azureTtsRegion) {
          azureTtsRegion = changes.azureTtsRegion.newValue || "";
        }
        if (changes.azureTtsVoice) {
          azureTtsVoice = changes.azureTtsVoice.newValue || "zh-HK-HiuMaanNeural";
        }
        if (changes.ttsRate) {
          ttsRate = changes.ttsRate.newValue || 0.9;
        }
        if (changes.paragraphTransKey) {
          paragraphTransKey = changes.paragraphTransKey.newValue || "shift";
        }
        if (changes.paragraphTransMode) {
          paragraphTransMode = changes.paragraphTransMode.newValue || "below";
          if (telegramEnhancer) telegramEnhancer.refreshTranslations();
          if (isFullPageTransActive) refreshFullPageTranslation();
        }
        if (changes.paragraphTransEngine) {
          paragraphTransEngine = changes.paragraphTransEngine.newValue || "bing";
          if (telegramEnhancer) telegramEnhancer.refreshTranslations();
          if (isFullPageTransActive) refreshFullPageTranslation();
        }
        if (changes.uiTheme) {
          applyPopupTheme();
        }
        if (changes.fullPageRubyEngine) {
          applyFullPageRubyEngineChange(changes.fullPageRubyEngine.newValue);
        }
        if (changes.toneDisplayStyle) {
          toneDisplayStyle = changes.toneDisplayStyle.newValue || "normal";
          setJyutfontToneStyle(toneDisplayStyle);
          refreshInjectedRubyFormatting();
        }
        if (changes.rubyTextOpacity) {
          rubyTextOpacity = changes.rubyTextOpacity.newValue;
          document.documentElement.style.setProperty("--jyutping-rt-opacity", rubyTextStyle === "dictionary" ? "1" : rubyTextOpacity, "important");
        }
        if (changes.rubyDictionaryColor) {
          rubyDictionaryColor = changes.rubyDictionaryColor.newValue;
          if (rubyTextStyle === "dictionary") {
            document.documentElement.style.setProperty("--jyutping-rt-color", rubyDictionaryColor, "important");
          }
        }
        if (changes.rubyTextStyle) {
          rubyTextStyle = changes.rubyTextStyle.newValue;
          document.documentElement.style.setProperty("--jyutping-rt-opacity", rubyTextStyle === "dictionary" ? "1" : rubyTextOpacity, "important");
          if (rubyTextStyle === "dictionary") {
            document.documentElement.style.setProperty("--jyutping-rt-font", '"Chiron Hei HK WS", "Microsoft YaHei", sans-serif', "important");
            document.documentElement.style.setProperty("--jyutping-rt-font-style", "italic", "important");
            document.documentElement.style.setProperty("--jyutping-rt-color", rubyDictionaryColor, "important");
            document.documentElement.style.setProperty("--jyutping-rt-font-weight", "normal", "important");
            document.documentElement.style.setProperty("-webkit-font-smoothing", "antialiased", "important");
          } else {
            if (customEnFont) {
              document.documentElement.style.setProperty("--jyutping-rt-font", customEnFont, "important");
            } else {
              document.documentElement.style.removeProperty("--jyutping-rt-font");
            }
            document.documentElement.style.setProperty("--jyutping-rt-font-style", "normal", "important");
            document.documentElement.style.setProperty("--jyutping-rt-color", "inherit", "important");
            document.documentElement.style.setProperty("--jyutping-rt-font-weight", "normal", "important");
            document.documentElement.style.setProperty("-webkit-font-smoothing", "auto", "important");
          }
        }
        if (changes.transLangs) {
          transLangs = changes.transLangs.newValue;
        } else if (changes.transLang && !changes.transLangs) {
          let tls = changes.transLang.newValue;
          if (tls === "both") transLangs = ["zh-Hans", "en"];
          else if (tls === "mandarin") transLangs = ["zh-Hans"];
          else if (tls === "english") transLangs = ["en"];
        } else if (changes.transTrigger) {
          transTrigger = changes.transTrigger.newValue;
        } else if (changes.transHoverEngine) {
          transHoverEngine = changes.transHoverEngine.newValue;
        }
        if (changes.enableAutoTranslateYueDefs) {
          enableAutoTranslateYueDefs = changes.enableAutoTranslateYueDefs.newValue === true;
        } else if (changes.autoTranslateYueDefsEngine) {
          autoTranslateYueDefsEngine = changes.autoTranslateYueDefsEngine.newValue;
        } else if (changes.yueDefDisplayMode) {
          yueDefDisplayMode = changes.yueDefDisplayMode.newValue || "expand";
        }
      } else if (area === "local") {
        if (changes.aiEnabled) {
          aiEnabled = changes.aiEnabled.newValue === true;
          console.log("[AI] Dynamic update from storage.onChanged (local), aiEnabled:", aiEnabled);
        }
      }
    });
    let lastSpeakTime = 0;
    let lastSpeakKey = "";
    let ttsPlaybackTimer = null;
    let activeSpeakerBtn = null;
    let activeSpeakingRuby = null;
    let webAudioCtx = null;
    const audioBufferCache = /* @__PURE__ */ new Map();
    const AUDIO_BUFFER_CACHE_MAX = 150;
    let activeAudioSourceNodes = [];
    let currentHtmlAudio = null;
    let currentAudioSessionId = 0;
    function unlockAudioContext() {
      try {
        if (!webAudioCtx) {
          webAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
        }
        if (webAudioCtx && webAudioCtx.state === "suspended") {
          webAudioCtx.resume().catch(() => {
          });
        }
      } catch (_) {
      }
      return webAudioCtx;
    }
    const AUDIO_UNLOCK_EVENTS = ["pointerdown", "keydown", "touchend"];
    let audioUnlockListenersAttached = false;
    function handleFirstGesture() {
      if (!ttsEnabled) return;
      unlockAudioContext();
      if (webAudioCtx) detachAudioUnlockListeners();
    }
    function detachAudioUnlockListeners() {
      if (!audioUnlockListenersAttached) return;
      AUDIO_UNLOCK_EVENTS.forEach((evt) => {
        document.removeEventListener(evt, handleFirstGesture, { capture: true });
      });
      audioUnlockListenersAttached = false;
    }
    function attachAudioUnlockListeners() {
      if (audioUnlockListenersAttached || webAudioCtx) return;
      AUDIO_UNLOCK_EVENTS.forEach((evt) => {
        document.addEventListener(evt, handleFirstGesture, { capture: true, passive: true });
      });
      audioUnlockListenersAttached = true;
    }
    function releaseAudioContext() {
      stopActiveAudioNodes();
      audioBufferCache.clear();
      if (webAudioCtx) {
        try {
          webAudioCtx.close();
        } catch (_) {
        }
        webAudioCtx = null;
      }
    }
    attachAudioUnlockListeners();
    function base64ToArrayBuffer(base64DataUri) {
      try {
        const base64 = base64DataUri.includes(",") ? base64DataUri.split(",")[1] : base64DataUri;
        const binaryString = atob(base64);
        const len = binaryString.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }
        return bytes.buffer;
      } catch (e) {
        return null;
      }
    }
    function stopActiveAudioNodes() {
      activeAudioSourceNodes.forEach((node) => {
        try {
          node.onended = null;
          node.stop();
        } catch (_) {
        }
        releaseSourceChain(node);
      });
      activeAudioSourceNodes = [];
      if (currentHtmlAudio) {
        try {
          currentHtmlAudio.onended = null;
          currentHtmlAudio.onerror = null;
          currentHtmlAudio.ontimeupdate = null;
          currentHtmlAudio.pause();
        } catch (_) {
        }
        currentHtmlAudio = null;
      }
    }
    async function getAudioBuffer(url) {
      if (audioBufferCache.has(url)) {
        const cached = audioBufferCache.get(url);
        audioBufferCache.delete(url);
        audioBufferCache.set(url, cached);
        return cached;
      }
      const ctx = unlockAudioContext();
      if (!ctx) throw new Error("AudioContext unavailable");
      const resp = await fetch(url);
      const arrayBuffer = await resp.arrayBuffer();
      const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
      if (audioBufferCache.size >= AUDIO_BUFFER_CACHE_MAX) {
        audioBufferCache.delete(audioBufferCache.keys().next().value);
      }
      audioBufferCache.set(url, audioBuffer);
      return audioBuffer;
    }
    function concatenateAudioBuffers(buffers) {
      if (!buffers || buffers.length === 0) return null;
      if (buffers.length === 1) return buffers[0];
      const numChannels = Math.max(...buffers.map((b) => b.numberOfChannels));
      const sampleRate = buffers[0].sampleRate;
      let totalLength = 0;
      for (let i = 0; i < buffers.length; i++) {
        totalLength += buffers[i].length;
      }
      const outputBuffer = webAudioCtx.createBuffer(numChannels, totalLength, sampleRate);
      const gains = buffers.map((b) => computeNormalizedGain(b));
      for (let channel = 0; channel < numChannels; channel++) {
        const outputData = outputBuffer.getChannelData(channel);
        let offset = 0;
        for (let i = 0; i < buffers.length; i++) {
          const buf = buffers[i];
          const gain = gains[i];
          const inputData = buf.getChannelData(Math.min(channel, buf.numberOfChannels - 1));
          const len = inputData.length;
          for (let k = 0; k < len; k++) {
            outputData[offset + k] = inputData[k] * gain;
          }
          offset += len;
        }
      }
      bufferGainCache.set(outputBuffer, 1);
      return outputBuffer;
    }
    function splitJyutpingTokens(text) {
      if (!text || typeof text !== "string") return [];
      return text.trim().split(/\s+/).filter(Boolean);
    }
    function wrapSyllablesInSpans(text) {
      if (!text || typeof text !== "string") return text || "";
      const parts = text.split(/(\s+)/);
      let syllableIndex = 0;
      return parts.map((part) => {
        if (/^\s+$/.test(part)) {
          return part;
        }
        const idx = syllableIndex++;
        return `<span class="syllable-item" data-syllable-index="${idx}">${part}</span>`;
      }).join("");
    }
    function highlightSpeakingSyllable(container, activeIndex) {
      if (!container) return;
      const syllableEls = container.querySelectorAll(".syllable-item");
      syllableEls.forEach((el, idx) => {
        if (idx === activeIndex) {
          el.classList.add("speaking-active");
        } else {
          el.classList.remove("speaking-active");
        }
      });
    }
    async function playSyllablesSeamless(sessionId, syllables, rate = 1, onEnd = null, onSyllableChange = null) {
      stopActiveAudioNodes();
      if (!webAudioCtx) {
        webAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
      }
      if (webAudioCtx.state === "suspended") {
        await webAudioCtx.resume().catch(() => {
        });
      }
      try {
        const buffers = [];
        for (const syl of syllables) {
          const localUrl = chrome.runtime.getURL(`audio/jyutping_female/${syl}.mp3`);
          try {
            const buf = await getAudioBuffer(localUrl);
            if (buf) buffers.push(buf);
          } catch (e) {
            console.warn("[Audio] Failed to load syllable buffer for:", syl, e);
          }
        }
        if (sessionId !== currentAudioSessionId) return false;
        if (buffers.length !== syllables.length || buffers.length === 0) {
          console.warn(`[Audio] Incomplete syllables loaded (${buffers.length}/${syllables.length}), fallback to full word TTS`);
          return false;
        }
        const mergedBuffer = concatenateAudioBuffers(buffers);
        if (!mergedBuffer) return false;
        if (sessionId !== currentAudioSessionId) return false;
        const source = webAudioCtx.createBufferSource();
        source.buffer = mergedBuffer;
        const effectiveRate = syllables.length > 1 ? (rate || 1) * 1.2 : rate || 1;
        source.playbackRate.value = effectiveRate;
        let accumulatedTimeMs = 0;
        for (let i = 0; i < buffers.length; i++) {
          const sylIndex = i;
          const startMs = accumulatedTimeMs;
          const durationMs = buffers[i].duration / effectiveRate * 1e3;
          accumulatedTimeMs += durationMs;
          setTimeout(() => {
            if (sessionId === currentAudioSessionId) {
              if (onSyllableChange) onSyllableChange(sylIndex);
            }
          }, startMs);
        }
        connectNormalized(webAudioCtx, source, source.buffer);
        source.onended = () => {
          source.onended = null;
          releaseSourceChain(source);
          const idx = activeAudioSourceNodes.indexOf(source);
          if (idx !== -1) activeAudioSourceNodes.splice(idx, 1);
          if (sessionId === currentAudioSessionId) {
            if (onSyllableChange) onSyllableChange(-1);
            if (onEnd) onEnd();
          }
        };
        activeAudioSourceNodes.push(source);
        source.start(0);
        trackContentEvent("tts_play", { engine: "localAudio", source: "popup" });
        onPlaybackActuallyStarted(mergedBuffer.duration / effectiveRate);
        return true;
      } catch (err) {
        console.warn("[Audio] Seamless syllable playback error:", err);
        return false;
      }
    }
    function startSpeakerAnimation(btn = null) {
      if (activeSpeakerBtn) {
        activeSpeakerBtn.classList.remove("speaking");
      }
      if (activeSpeakingRuby) {
        activeSpeakingRuby.classList.remove("speaking");
        activeSpeakingRuby = null;
      }
      activeSpeakerBtn = btn || (popup ? popup.querySelector(".pronunciation-section .tts-speaker-btn") : null);
      if (activeSpeakerBtn) activeSpeakerBtn.classList.add("speaking");
      if (ttsPlaybackTimer) {
        clearTimeout(ttsPlaybackTimer);
        ttsPlaybackTimer = null;
      }
    }
    function startRubySpeakingState(rubyEl) {
      if (activeSpeakingRuby) {
        activeSpeakingRuby.classList.remove("speaking");
      }
      activeSpeakingRuby = rubyEl;
      if (activeSpeakingRuby) activeSpeakingRuby.classList.add("speaking");
      if (popup && popup.classList.contains("popup-ruby-mode")) {
        const floatingText = popup.querySelector(".ruby-floating-text");
        if (floatingText) {
          floatingText.style.opacity = "1";
        }
      }
    }
    function clearSpeakerVisualState() {
      if (activeSpeakerBtn) {
        activeSpeakerBtn.classList.remove("speaking");
        activeSpeakerBtn = null;
      }
      if (activeSpeakingRuby) {
        activeSpeakingRuby.classList.remove("speaking");
        activeSpeakingRuby = null;
      }
      if (ttsPlaybackTimer) {
        clearTimeout(ttsPlaybackTimer);
        ttsPlaybackTimer = null;
      }
      if (popup) {
        popup.querySelectorAll(".syllable-item.speaking-active").forEach((el) => el.classList.remove("speaking-active"));
      }
    }
    function stopSpeakerAnimation() {
      stopActiveAudioNodes();
      clearSpeakerVisualState();
    }
    function onPlaybackActuallyStarted(realDurationSec) {
      if (ttsPlaybackTimer) {
        clearTimeout(ttsPlaybackTimer);
        ttsPlaybackTimer = null;
      }
      const hasDuration = typeof realDurationSec === "number" && isFinite(realDurationSec) && realDurationSec > 0;
      const backstopMs = hasDuration ? realDurationSec * 1e3 + 2e3 : 3e4;
      ttsPlaybackTimer = setTimeout(clearSpeakerVisualState, backstopMs);
    }
    const TARGET_PEAK = 0.85;
    const TARGET_VOICE_RMS = 0.18;
    const MAX_MAKEUP = 4;
    const MIN_GAIN = 0.25;
    const bufferGainCache = /* @__PURE__ */ new WeakMap();
    function computeNormalizedGain(audioBuffer) {
      const cached = bufferGainCache.get(audioBuffer);
      if (cached !== void 0) return cached;
      let peak = 0;
      const channels = audioBuffer.numberOfChannels;
      const dataLen = audioBuffer.length;
      const step = dataLen > 4e5 ? 4 : 1;
      for (let ch = 0; ch < channels; ch++) {
        const data = audioBuffer.getChannelData(ch);
        for (let i = 0; i < dataLen; i += step) {
          const abs = Math.abs(data[i]);
          if (abs > peak) peak = abs;
        }
      }
      if (peak < 1e-3) {
        bufferGainCache.set(audioBuffer, 1);
        return 1;
      }
      const threshold = Math.max(0.015, peak * 0.08);
      let voiceSumSq = 0;
      let voiceSamples = 0;
      for (let ch = 0; ch < channels; ch++) {
        const data = audioBuffer.getChannelData(ch);
        for (let i = 0; i < dataLen; i += step) {
          const abs = Math.abs(data[i]);
          if (abs >= threshold) {
            voiceSumSq += abs * abs;
            voiceSamples++;
          }
        }
      }
      const voiceRms = voiceSamples > 0 ? Math.sqrt(voiceSumSq / voiceSamples) : peak * 0.5;
      const byRms = TARGET_VOICE_RMS / voiceRms;
      const byPeak = TARGET_PEAK / peak;
      const gain = Math.max(MIN_GAIN, Math.min(byPeak, byRms, MAX_MAKEUP));
      bufferGainCache.set(audioBuffer, gain);
      return gain;
    }
    function connectNormalized(ctx, source, audioBuffer) {
      const gainNode = ctx.createGain();
      gainNode.gain.value = computeNormalizedGain(audioBuffer);
      source.connect(gainNode);
      gainNode.connect(ctx.destination);
      source._outGain = gainNode;
      return gainNode;
    }
    function releaseSourceChain(source) {
      if (!source) return;
      try {
        source.disconnect();
      } catch (_) {
      }
      if (source._outGain) {
        try {
          source._outGain.disconnect();
        } catch (_) {
        }
        source._outGain = null;
      }
    }
    function playHtmlAudioFallback(src, sessionId) {
      if (sessionId !== currentAudioSessionId) return;
      const audio = new Audio(src);
      currentHtmlAudio = audio;
      audio.volume = 0.85;
      audio.onplaying = () => {
        if (sessionId === currentAudioSessionId) onPlaybackActuallyStarted(audio.duration);
      };
      audio.ontimeupdate = () => {
        if (sessionId === currentAudioSessionId && audio.duration && audio.currentTime >= audio.duration - 0.05) stopSpeakerAnimation();
      };
      audio.onended = () => {
        if (sessionId === currentAudioSessionId) stopSpeakerAnimation();
      };
      audio.onerror = () => {
        if (sessionId === currentAudioSessionId) stopSpeakerAnimation();
      };
      audio.play().catch((err) => {
        console.warn("[Content] TTS Playback failed:", err);
        if (sessionId === currentAudioSessionId) stopSpeakerAnimation();
      });
    }
    async function speakCantonese(text, targetBtn = null, options = {}) {
      if (!ttsEnabled) return;
      unlockAudioContext();
      let textToSpeak = text;
      let entry = dictionary && dictionary[text] ? dictionary[text] : null;
      if (entry && entry.traditional) {
        textToSpeak = entry.traditional;
      }
      let jyutpingHint = typeof options === "object" && options && options.jyutping ? options.jyutping : "";
      if (!jyutpingHint && entry && entry.jyutping) {
        jyutpingHint = entry.jyutping;
      }
      const preferWordshk = Boolean(options && options.preferWordshk);
      const onSyllableChange = typeof options === "object" && options && typeof options.onSyllableChange === "function" ? options.onSyllableChange : null;
      const now = Date.now();
      const speakKey = `${textToSpeak}|${jyutpingHint}`;
      if (now - lastSpeakTime < 300 && speakKey === lastSpeakKey) {
        return;
      }
      lastSpeakTime = now;
      lastSpeakKey = speakKey;
      startSpeakerAnimation(targetBtn);
      const sessionId = ++currentAudioSessionId;
      async function fallbackToTtsEngine() {
        if (sessionId !== currentAudioSessionId) return;
        stopActiveAudioNodes();
        pendingTtsSessionId = sessionId;
        pendingTtsFallback = ["edgeTts", "googleTts", "azureTts"].includes(ttsEngine) ? { sessionId, text: textToSpeak } : null;
        const estimatedDurationMs = (textToSpeak.length * 500 + 1e3) / ttsRate;
        const timeoutMs = Math.max(8e3, Math.min(estimatedDurationMs + 8e3, 3e4));
        ttsPlaybackTimer = setTimeout(() => {
          if (sessionId === currentAudioSessionId) clearSpeakerVisualState();
        }, timeoutMs);
        try {
          if (ttsEngine === "webSpeech") {
            speakWithWebSpeech(textToSpeak);
          } else if (ttsEngine === "chromeTts") {
            speakWithChromeTts(textToSpeak);
          } else if (ttsEngine === "edgeTts") {
            const baseUrl = edgeTtsMode === "custom" ? edgeTtsUrl : EDGE_TTS_DEFAULT_URL;
            await speakWithEdgeTts(textToSpeak, baseUrl, jyutpingHint, sessionId);
          } else if (ttsEngine === "googleTts") {
            chrome.runtime.sendMessage({
              action: "googleTtsSpeak",
              text: textToSpeak,
              rate: ttsRate,
              sessionId
            });
          } else if (ttsEngine === "azureTts") {
            if (!azureTtsKey || !azureTtsRegion) {
              throw new Error("請先在設定中配置 Azure Speech API Key 和區域");
            }
            chrome.runtime.sendMessage({
              action: "azureTtsSpeak",
              text: textToSpeak,
              jyutping: jyutpingHint,
              azureKey: azureTtsKey,
              azureRegion: azureTtsRegion,
              azureVoice: azureTtsVoice,
              rate: ttsRate,
              sessionId
            });
          }
        } catch (error) {
          if (error && error.message && error.message.includes("Extension context invalidated")) {
            console.warn("[Jyutping Extension] Extension context invalidated. Please refresh the page.");
            if (sessionId === currentAudioSessionId) stopSpeakerAnimation();
            return;
          }
          console.error("TTS error:", error);
          pendingTtsFallback = null;
          if (sessionId === currentAudioSessionId) stopSpeakerAnimation();
          showTtsFallbackToastOnce();
          speakWithWebSpeech(textToSpeak);
        }
      }
      if (preferWordshk && jyutpingHint) {
        const syllables = splitJyutpingTokens(jyutpingHint.toLowerCase());
        if (syllables.length > 0) {
          const played = await playSyllablesSeamless(sessionId, syllables, ttsRate || 1, stopSpeakerAnimation, onSyllableChange);
          if (played) return;
          if (sessionId !== currentAudioSessionId) return;
        }
      }
      const cacheKey = `${ttsEngine}:${ttsRate}:${textToSpeak}:${jyutpingHint}`;
      if (["edgeTts", "googleTts", "azureTts"].includes(ttsEngine)) {
        const cachedAudio = ttsCache.get(cacheKey);
        if (cachedAudio) {
          if (sessionId !== currentAudioSessionId) return;
          stopActiveAudioNodes();
          const ctx = unlockAudioContext();
          if (ctx && ctx.state !== "closed") {
            fetch(cachedAudio).then((res) => res.arrayBuffer()).then((ab) => ctx.decodeAudioData(ab.slice(0))).then((audioBuffer) => {
              if (sessionId !== currentAudioSessionId) return;
              const source = ctx.createBufferSource();
              source.buffer = audioBuffer;
              connectNormalized(ctx, source, audioBuffer);
              source.onended = () => {
                releaseSourceChain(source);
                if (sessionId === currentAudioSessionId) {
                  stopSpeakerAnimation();
                  const idx = activeAudioSourceNodes.indexOf(source);
                  if (idx !== -1) activeAudioSourceNodes.splice(idx, 1);
                }
              };
              activeAudioSourceNodes.push(source);
              source.start(0);
              onPlaybackActuallyStarted(audioBuffer.duration);
            }).catch(() => playHtmlAudioFallback(cachedAudio, sessionId));
          } else {
            playHtmlAudioFallback(cachedAudio, sessionId);
          }
          return;
        }
      }
      pendingTtsText = cacheKey;
      await fallbackToTtsEngine();
    }
    function showTtsFallbackToastOnce() {
      if (window.hasShownTtsFallbackToast) return;
      showToast("🔊 語音服務連線異常，已自動降級為系統本機發音。<br>請檢查網絡或刷新網頁。", 4e3);
      window.hasShownTtsFallbackToast = true;
    }
    function handleCloudTtsFailed(request) {
      const text = resolveTtsFallbackText(request, pendingTtsFallback, currentAudioSessionId);
      if (!text) return;
      pendingTtsFallback = null;
      pendingTtsText = "";
      pendingTtsSessionId = -1;
      showTtsFallbackToastOnce();
      speakWithWebSpeech(text);
    }
    function speakWithWebSpeech(text) {
      trackContentEvent("tts_play", { engine: "webSpeech", source: "popup" });
      speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "zh-HK";
      utterance.rate = ttsRate;
      utterance.volume = 0.85;
      utterance.onend = stopSpeakerAnimation;
      utterance.onerror = stopSpeakerAnimation;
      const voices = speechSynthesis.getVoices();
      const cantoneseVoice = voices.find(
        (v) => v.lang === "zh-HK" || v.lang.startsWith("zh-HK")
      );
      if (cantoneseVoice) utterance.voice = cantoneseVoice;
      speechSynthesis.speak(utterance);
    }
    function speakWithChromeTts(text) {
      chrome.runtime.sendMessage({
        action: "chromeTtsSpeak",
        text,
        options: { lang: "zh-HK", rate: ttsRate }
      });
    }
    async function speakWithEdgeTts(text, baseUrl, jyutping = "", sessionId = 0) {
      baseUrl = baseUrl || EDGE_TTS_DEFAULT_URL;
      chrome.runtime.sendMessage({
        action: "edgeTtsSpeak",
        text,
        jyutping,
        baseUrl,
        rate: ttsRate,
        sessionId
      });
    }
    function setupEventListeners() {
      let isSelecting = false;
      document.addEventListener("mousemove", (e) => {
        currentMouseX = e.clientX;
        currentMouseY = e.clientY;
        lastModifierState = { altKey: !!e.altKey, ctrlKey: !!e.ctrlKey, shiftKey: !!e.shiftKey, metaKey: !!e.metaKey };
        recordPointer(e.clientX, e.clientY);
        {
          const wasSelecting = isSelecting;
          const { flags, healed } = healHoverGuards(
            { isMouseOverPopup, isSelecting, hasUserSelection, justNavigated },
            {
              buttons: e.buttons,
              popupVisible: isElementShown(popup),
              translateVisible: isElementShown(translatePopup),
              pointerInPopup: isMouseOverPopup ? isPointerInAnyPopup(e.clientX, e.clientY) : null,
              selectionEmpty: hasUserSelection ? isBrowserSelectionEmpty() : null
            }
          );
          if (healed.length) {
            ({ isMouseOverPopup, isSelecting, hasUserSelection, justNavigated } = flags);
            if (wasSelecting && !isSelecting && !isBrowserSelectionEmpty()) {
              const t = window.getSelection().toString().trim();
              hasUserSelection = t.length > 1 && /[\u4e00-\u9fff]/.test(t);
            }
          }
          popupLifecycle.reconcile({ popupVisible: isElementShown(popup) });
          if (hoverMoveRaf && isStaleFrame(hoverMoveRafAt, performance.now())) cancelHoverFrame();
        }
        if (!isEnabled || isSelecting) return;
        loadDictionary();
        if (popup && popup.querySelector(".popup-qa-container")) return;
        if (translatePopup && translatePopup.querySelector(".popup-qa-container")) return;
        if (hasUserSelection) {
          if (isMouseOverPopup) return;
          const selection = window.getSelection();
          if (selection.rangeCount > 0) {
            const range = selection.getRangeAt(0);
            const rects = range.getClientRects();
            let isOverSelection = false;
            for (let i = 0; i < rects.length; i++) {
              const rect = rects[i];
              if (e.clientX >= rect.left - 20 && e.clientX <= rect.right + 20 && e.clientY >= rect.top - 20 && e.clientY <= rect.bottom + 20) {
                isOverSelection = true;
                break;
              }
            }
            if (!isOverSelection) {
              if (canAutoHide()) {
                hidePopup(true);
              }
            }
          }
          return;
        }
        if (isMouseOverPopup) return;
        if (justNavigated) return;
        const targetElement = document.elementFromPoint(e.clientX, e.clientY);
        if (isPointerInFocusedEditable(targetElement)) return;
        if (isEditableElement2(targetElement)) {
          return;
        }
        pendingHoverEvent = e;
        if (!hoverMoveRaf) {
          hoverMoveRafAt = performance.now();
          hoverMoveRaf = requestAnimationFrame(() => {
            hoverMoveRaf = 0;
            hoverMoveRafAt = 0;
            const ev = pendingHoverEvent;
            pendingHoverEvent = null;
            if (ev && !isMouseOverPopup) handleMouseOver(ev);
          });
        }
      });
      const resetHoverOnFocusLoss = () => {
        ({ isMouseOverPopup, isSelecting, hasUserSelection, justNavigated } = resetHoverGuards());
        if (!isBrowserSelectionEmpty()) {
          const t = window.getSelection().toString().trim();
          hasUserSelection = t.length > 1 && /[\u4e00-\u9fff]/.test(t);
        }
        cancelHoverFrame();
        popupLifecycle.reconcile({ popupVisible: isElementShown(popup) });
      };
      window.addEventListener("blur", resetHoverOnFocusLoss);
      document.addEventListener("visibilitychange", resetHoverOnFocusLoss);
      resetHoverGuardsHook = resetHoverOnFocusLoss;
      document.addEventListener("mouseleave", () => {
        if (!canAutoHide()) return;
        if (hasEditableFocus()) {
          if (popup) popup.style.display = "none";
          popupLifecycle.notifyHidden();
          isMouseOverPopup = false;
          return;
        }
        hidePopup();
      });
      document.addEventListener("mousedown", (e) => {
        if (!isEnabled) return;
        if (e.button !== 0) return;
        const path = e.composedPath ? e.composedPath() : [];
        if (path.some((el) => el.id === "jyutping-shadow-host" || el.id === "cantonese-popup-dict" || el.id === "cantonese-translate-popup")) {
          return;
        }
        if (isReportFormOpen()) return;
        if (hasUserSelection) {
          const selection = window.getSelection();
          const textToSpeak = selection.toString().trim();
          if (textToSpeak.length > 1e3) return;
          if (selection.rangeCount > 0 && textToSpeak) {
            const range = selection.getRangeAt(0);
            const rects = range.getClientRects();
            let clickInSelection = false;
            const pad = 10;
            for (const rect of rects) {
              if (e.clientX >= rect.left - pad && e.clientX <= rect.right + pad && e.clientY >= rect.top - pad && e.clientY <= rect.bottom + pad) {
                clickInSelection = true;
                break;
              }
            }
            if (clickInSelection) {
              e.preventDefault();
              const textToSpeak2 = selection.toString().trim();
              const rangeRect = getBestRectForRange(range);
              const btn = showSelectionSpeakerPopup(rangeRect, textToSpeak2);
              speakCantonese(textToSpeak2, btn);
              let wasSelectionLongPressTriggered = false;
              let isDragging = false;
              const startX = e.clientX;
              const startY = e.clientY;
              console.log("[AI-SelectionLongPress] isAiOn:", aiEnabled);
              if (aiEnabled) {
                if (aiLongPressTimer) {
                  clearTimeout(aiLongPressTimer);
                  cancelLongPressAnimation();
                }
                const selectedWord = selection.toString().trim();
                console.log("[AI-SelectionLongPress] Setting timers synchronously for word:", selectedWord);
                aiAnimationTimer = setTimeout(() => {
                  startLongPressAnimation(e.clientX, e.clientY);
                }, 150);
                aiLongPressTimer = setTimeout(() => {
                  aiLongPressTimer = null;
                  if (!isDragging) {
                    wasSelectionLongPressTriggered = true;
                    console.log("[AI-SelectionLongPress] Triggered AI translation for:", selectedWord);
                    if (longPressRing) {
                      longPressRing.classList.add("done");
                      setTimeout(() => {
                        longPressRing.classList.remove("done");
                        longPressRing.classList.remove("active");
                      }, 300);
                    }
                    requestAiTranslation(selectedWord, rangeRect);
                  } else {
                    cancelLongPressAnimation();
                  }
                }, 650);
              }
              const onDragMove = (moveEvt) => {
                const dx = moveEvt.clientX - startX;
                const dy = moveEvt.clientY - startY;
                if (dx * dx + dy * dy > 400) {
                  isDragging = true;
                  if (aiLongPressTimer) {
                    clearTimeout(aiLongPressTimer);
                    aiLongPressTimer = null;
                    cancelLongPressAnimation();
                  }
                  document.removeEventListener("mousemove", onDragMove);
                }
              };
              document.addEventListener("mousemove", onDragMove);
              const onSelectionClickEnd = () => {
                document.removeEventListener("mousemove", onDragMove);
                if (wasSelectionLongPressTriggered) {
                  ignoreNextRubyClick = true;
                  setTimeout(() => {
                    ignoreNextRubyClick = false;
                  }, 100);
                }
                if (transTrigger === "click" && !wasSelectionLongPressTriggered && !isDragging) {
                  requestTranslation(textToSpeak2);
                }
              };
              document.addEventListener("mouseup", onSelectionClickEnd, { once: true });
              return;
            }
          }
          hasUserSelection = false;
          window.getSelection().removeAllRanges();
          hideTranslatePopup();
          cancelLongPressAnimation();
        }
        let clickedHighlightSpan = e.target.closest && e.target.closest(".jyutping-highlight");
        let clickedRuby = e.target.closest && (e.target.closest(".jyutping-ruby-injected") || e.target.closest(".jyutping-hover-ruby"));
        let clickInHighlight = false;
        let wordToSpeak = null;
        if (clickedHighlightSpan) {
          clickInHighlight = true;
          wordToSpeak = currentWord;
        } else if (clickedRuby) {
          clickInHighlight = true;
          wordToSpeak = clickedRuby.dataset.word;
          if (wordToSpeak) {
            currentWord = wordToSpeak;
            try {
              currentRange = document.createRange();
              currentRange.selectNodeContents(clickedRuby);
            } catch (err) {
            }
          }
        } else if (currentWord && currentRange) {
          const rects = typeof currentRange.getClientRects === "function" ? Array.from(currentRange.getClientRects()) : [currentRange.getBoundingClientRect()];
          const hitSegment = rects.some(
            (r) => r.width > 0 && r.height > 0 && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom
          );
          if (hitSegment) {
            clickInHighlight = true;
            wordToSpeak = currentWord;
          }
        }
        if (!clickInHighlight) {
          console.log("[AI-LongPress] Mousedown outside highlight. e.target:", e.target.tagName, e.target.className, "popup is:", popup, "popup.contains:", popup ? popup.contains(e.target) : "null");
          const previousWord = currentWord;
          handleMouseOver(e);
          const newTarget = document.elementFromPoint(e.clientX, e.clientY);
          clickedHighlightSpan = newTarget && newTarget.closest && newTarget.closest(".jyutping-highlight");
          if (clickedHighlightSpan) {
            clickInHighlight = true;
            wordToSpeak = currentWord;
          } else if (currentWord && currentRange && currentWord !== previousWord) {
            clickInHighlight = true;
            wordToSpeak = currentWord;
          } else if (currentWord && currentRange) {
            const rect = currentRange.getBoundingClientRect();
            const pad = 10;
            if (rect.width > 0 && rect.height > 0 && e.clientX >= rect.left - pad && e.clientX <= rect.right + pad && e.clientY >= rect.top - pad && e.clientY <= rect.bottom + pad) {
              clickInHighlight = true;
              wordToSpeak = currentWord;
            }
          }
        }
        if (clickInHighlight && wordToSpeak) {
          console.log("[AI-LongPress] Mousedown inside target word:", wordToSpeak);
          const startX = e.clientX;
          const startY = e.clientY;
          let isDragging = false;
          const sel = window.getSelection();
          let savedRange = null;
          if (sel.rangeCount > 0 && sel.toString().trim()) {
            savedRange = sel.getRangeAt(0).cloneRange();
          }
          pendingTranslateWord = wordToSpeak;
          speakCantonese(wordToSpeak);
          if (clickedRuby) {
            startRubySpeakingState(clickedRuby);
          }
          let wasWordLongPressTriggered = false;
          console.log("[AI-LongPress] isAiOn:", aiEnabled);
          let initialTargetRect = null;
          if (typeof currentRange !== "undefined" && currentRange) {
            initialTargetRect = getBestRectForRange(currentRange);
          }
          if (aiEnabled) {
            if (aiLongPressTimer) {
              clearTimeout(aiLongPressTimer);
              cancelLongPressAnimation();
            }
            console.log("[AI-LongPress] Setting timers synchronously.");
            aiAnimationTimer = setTimeout(() => {
              console.log("[AI-LongPress] Starting animation");
              startLongPressAnimation(startX, startY);
            }, 150);
            aiLongPressTimer = setTimeout(() => {
              console.log("[AI-LongPress] Trigger timer fired! isDragging:", isDragging);
              aiLongPressTimer = null;
              if (!isDragging) {
                wasWordLongPressTriggered = true;
                console.log("[AI-LongPress] Triggering AI translation for:", wordToSpeak);
                if (longPressRing) {
                  longPressRing.classList.add("done");
                  setTimeout(() => {
                    longPressRing.classList.remove("done");
                    longPressRing.classList.remove("active");
                  }, 300);
                }
                requestAiTranslation(wordToSpeak, initialTargetRect);
              } else {
                cancelLongPressAnimation();
              }
            }, 650);
          }
          const onDragMove = (moveEvt) => {
            if (typeof moveEvt.buttons === "number" && moveEvt.buttons === 0) {
              document.removeEventListener("mousemove", onDragMove);
              return;
            }
            const dx = moveEvt.clientX - startX;
            const dy = moveEvt.clientY - startY;
            const distSq = dx * dx + dy * dy;
            if (distSq > 400) {
              console.log("[AI-LongPress] Drag detected (distance > 20px):", Math.sqrt(distSq), "cancelling long press");
              isDragging = true;
              isSelecting = true;
              currentWord = null;
              hidePopup();
              if (aiLongPressTimer) {
                clearTimeout(aiLongPressTimer);
                aiLongPressTimer = null;
                cancelLongPressAnimation();
              }
              pendingTranslateWord = null;
              document.removeEventListener("mousemove", onDragMove);
            }
          };
          document.addEventListener("mousemove", onDragMove);
          const onDragEnd = () => {
            console.log("[AI-LongPress] Mouseup on target word. isDragging:", isDragging, "wasWordLongPressTriggered:", wasWordLongPressTriggered);
            document.removeEventListener("mousemove", onDragMove);
            if (wasWordLongPressTriggered) {
              ignoreNextRubyClick = true;
              setTimeout(() => {
                ignoreNextRubyClick = false;
              }, 100);
            }
            if (!isDragging && savedRange) {
              const s = window.getSelection();
              s.removeAllRanges();
              s.addRange(savedRange);
            }
            if (!isDragging && !wasWordLongPressTriggered && transTrigger === "click" && pendingTranslateWord) {
              requestTranslation(pendingTranslateWord);
              pendingTranslateWord = null;
            }
          };
          document.addEventListener("mouseup", onDragEnd, { once: true });
          return;
        }
        pendingTranslateWord = null;
        isSelecting = true;
        currentWord = null;
        popupLifecycle.endExpandAwaitingEntry();
        if (hasEditableFocus()) {
          if (popup) popup.style.display = "none";
          popupLifecycle.notifyHidden();
          isMouseOverPopup = false;
          return;
        }
        hidePopup();
        cancelLongPressAnimation();
      }, true);
      document.addEventListener("click", (e) => {
        if (!isEnabled) return;
        if (ignoreNextRubyClick) return;
        const ruby = e.target.closest(".jyutping-ruby-injected");
        if (ruby) {
          startRubySpeakingState(ruby);
          ruby.classList.add("jyutping-clicked-hover");
        }
      });
      document.addEventListener("dblclick", (e) => {
        if (!isEnabled) return;
        const path = e.composedPath ? e.composedPath() : [];
        if (path.some((el) => el.id === "jyutping-shadow-host" || el.id === "cantonese-popup-dict" || el.id === "cantonese-translate-popup")) {
          return;
        }
        if (isReportFormOpen()) return;
        const ruby = e.target.closest(".jyutping-ruby-injected");
        if (ruby) {
          e.preventDefault();
          window.getSelection().removeAllRanges();
          let word = ruby.dataset.word;
          if (word && dictionary && dictionary[word]) {
            currentWord = word;
            try {
              currentRange = document.createRange();
              currentRange.selectNodeContents(ruby);
            } catch (err) {
            }
            const bestRect = currentRange ? getBestRectForRange(currentRange) : null;
            showPopup({ word, entry: dictionary[word] }, bestRect || ruby.getBoundingClientRect(), true);
          }
          return;
        }
        if (pendingTranslateWord) {
          e.preventDefault();
          window.getSelection().removeAllRanges();
          if (transTrigger === "dblclick") {
            requestTranslation(pendingTranslateWord);
          }
          pendingTranslateWord = null;
          return;
        }
        if (hasUserSelection) {
          const selection = window.getSelection();
          const text = selection.toString().trim();
          if (text) {
            e.preventDefault();
            if (transTrigger === "dblclick") {
              requestTranslation(text);
            }
          }
        }
      });
      document.addEventListener("mouseup", (e) => {
        if (aiLongPressTimer) {
          console.log("[AI] mouseup 清除長按計時器");
          clearTimeout(aiLongPressTimer);
          aiLongPressTimer = null;
          cancelLongPressAnimation();
        }
        if (!isSelecting) return;
        setTimeout(() => {
          isSelecting = false;
          const selection = window.getSelection();
          const selectedText = selection.toString().trim();
          if (selectedText.length > 1 && /[\u4e00-\u9fff]/.test(selectedText)) {
            hasUserSelection = true;
            if (!isReportFormOpen()) hidePopup();
          } else {
            hasUserSelection = false;
          }
        }, 50);
      }, true);
      document.addEventListener("scroll", () => {
        if (isReportFormOpen()) return;
        if (popup && popup.querySelector(".popup-qa-container")) return;
        if (translatePopup && translatePopup.querySelector(".popup-qa-container")) return;
        hidePopup();
        const sel = window.getSelection();
        if (!sel || sel.toString().trim().length === 0) {
          hasUserSelection = false;
        }
        hideTranslatePopup();
        if (aiLongPressTimer) {
          clearTimeout(aiLongPressTimer);
          aiLongPressTimer = null;
        }
        cancelLongPressAnimation();
      }, true);
      document.addEventListener("mousedown", (e) => {
        if (!isEnabled || paragraphTransKey !== "longpress") return;
        if (e.button !== 0) return;
        if (hasUserSelection) return;
        const path = e.composedPath ? e.composedPath() : [];
        if (path.some((el) => el.id === "jyutping-shadow-host" || el.id === "cantonese-popup-dict" || el.id === "cantonese-translate-popup")) return;
        const startX = e.clientX, startY = e.clientY;
        if (!findTranslatableBlock(startX, startY)) return;
        let triggered = false;
        let animTimer = setTimeout(() => {
          startLongPressAnimation(startX, startY);
        }, 150);
        let pressTimer = setTimeout(() => {
          pressTimer = null;
          triggered = true;
          if (longPressRing) {
            longPressRing.classList.add("done");
            setTimeout(() => {
              longPressRing.classList.remove("done");
              longPressRing.classList.remove("active");
            }, 300);
          }
          translateBlockAtPoint(startX, startY);
        }, 600);
        const cleanup = () => {
          if (animTimer) {
            clearTimeout(animTimer);
            animTimer = null;
          }
          if (pressTimer) {
            clearTimeout(pressTimer);
            pressTimer = null;
            cancelLongPressAnimation();
          }
          document.removeEventListener("mousemove", onMove);
          document.removeEventListener("mouseup", onUp, true);
        };
        const onMove = (mv) => {
          const dx = mv.clientX - startX, dy = mv.clientY - startY;
          if (dx * dx + dy * dy > 64) cleanup();
        };
        const onUp = () => {
          if (triggered) {
            const onClick = (ce) => {
              ce.preventDefault();
              ce.stopPropagation();
              document.removeEventListener("click", onClick, true);
            };
            document.addEventListener("click", onClick, true);
            setTimeout(() => document.removeEventListener("click", onClick, true), 400);
          }
          cleanup();
        };
        document.addEventListener("mousemove", onMove);
        document.addEventListener("mouseup", onUp, true);
      }, true);
      function isEditableElement2(target, evt = null) {
        const real = evt && typeof evt.composedPath === "function" && evt.composedPath()[0] || target;
        if (real && real.tagName) {
          const tagName = real.tagName;
          if (tagName === "INPUT" || tagName === "TEXTAREA" || tagName === "SELECT") return true;
          if (real.isContentEditable) return true;
        }
        const shadowActive = shadowRoot && shadowRoot.activeElement;
        if (shadowActive && (shadowActive.tagName === "INPUT" || shadowActive.tagName === "TEXTAREA" || shadowActive.isContentEditable)) {
          return true;
        }
        const active2 = document.activeElement;
        if (active2 && (active2.tagName === "INPUT" || active2.tagName === "TEXTAREA" || active2.isContentEditable)) {
          return true;
        }
        return false;
      }
      const lastParaKeyTapTime = {};
      let hadNonModifierKeyPressed = false;
      document.addEventListener("keydown", (e) => {
        if (e.key !== "Shift" && e.key !== "Alt" && e.key !== "Control" && e.key !== "Meta") {
          hadNonModifierKeyPressed = true;
        } else if (!e.repeat) {
          hadNonModifierKeyPressed = false;
        }
        if (e.key === "Escape") {
          if (isReportFormOpen()) return;
          lastLinePlacement = null;
          hidePopup();
          hideTranslatePopup();
          hasUserSelection = false;
        }
        const keyMap = { "alt": "Alt", "ctrl": "Control", "shift": "Shift", "meta": "Meta" };
        if (popupDisplayStyle === "full" && !isReportFormOpen() && !isEditableElement2(e.target, e) && e.key === keyMap[hoverModifier] && currentMouseX !== 0 && currentMouseY !== 0) {
          console.log("[Debug] Trigger key pressed! Key:", e.key, "mouseX:", currentMouseX, "mouseY:", currentMouseY);
          handleMouseOver({
            clientX: currentMouseX,
            clientY: currentMouseY,
            altKey: e.altKey || e.key === "Alt",
            ctrlKey: e.ctrlKey || e.key === "Control",
            shiftKey: e.shiftKey || e.key === "Shift",
            metaKey: e.metaKey || e.key === "Meta",
            isTriggerKey: true
          });
          if (popupDisplayStyle === "full" && ttsEnabled && currentWord && dictionary[currentWord]) {
            speakCantonese(dictionary[currentWord].traditional || currentWord);
          }
        }
      });
      document.addEventListener("keyup", (e) => {
        if (!isEnabled || isReportFormOpen()) return;
        const editable = isEditableElement2(e.target, e);
        if (editable) return;
        if (hadNonModifierKeyPressed) return;
        const key = e.key;
        const otherModifiersHeld = key === "Shift" && (e.ctrlKey || e.altKey || e.metaKey) || key === "Alt" && (e.ctrlKey || e.shiftKey || e.metaKey) || key === "Control" && (e.altKey || e.shiftKey || e.metaKey) || key === "Meta" && (e.altKey || e.shiftKey || e.ctrlKey);
        const popupVisible = !!(popup && popup.style.display !== "none" && lastPopupResult);
        const expandAction = resolveCompactExpandKeyAction({
          displayStyle: popupDisplayStyle,
          expandKey: compactExpandKey,
          key,
          popupVisible,
          showingFull: popupShowingFull,
          isEditable: editable,
          hadNonModifierKeyPressed,
          otherModifiersHeld
        });
        if (expandAction === "expand") {
          const expandRect = (currentRange ? getBestRectForRange(currentRange) : null) || lastPopupRect;
          popupLifecycle.beginExpandAwaitingEntry();
          showPopup(lastPopupResult, expandRect, true);
          return;
        }
        if (expandAction === "collapse") {
          popupLifecycle.endExpandAwaitingEntry();
          if (!isMouseOverPopup && lastPopupResult) {
            const collapseRect = (currentRange ? getBestRectForRange(currentRange) : null) || lastPopupRect;
            showPopup(lastPopupResult, collapseRect, false);
          } else {
            hidePopup();
          }
          return;
        }
        if (paragraphTransKey === "off" || paragraphTransKey === "longpress") return;
        const now = Date.now();
        if (paragraphTransKey === "double_shift" && key === "Shift") {
          if (e.ctrlKey || e.altKey || e.metaKey) return;
          const last = lastParaKeyTapTime["Shift"] || 0;
          if (now - last < 350) {
            lastParaKeyTapTime["Shift"] = 0;
            translateBlockAtPoint(currentMouseX, currentMouseY);
          } else {
            lastParaKeyTapTime["Shift"] = now;
          }
        } else if (paragraphTransKey === "double_alt" && key === "Alt") {
          if (e.ctrlKey || e.shiftKey || e.metaKey) return;
          const last = lastParaKeyTapTime["Alt"] || 0;
          if (now - last < 350) {
            lastParaKeyTapTime["Alt"] = 0;
            translateBlockAtPoint(currentMouseX, currentMouseY);
          } else {
            lastParaKeyTapTime["Alt"] = now;
          }
        } else if (paragraphTransKey === "double_ctrl" && key === "Control") {
          if (e.altKey || e.shiftKey || e.metaKey) return;
          const last = lastParaKeyTapTime["Control"] || 0;
          if (now - last < 350) {
            lastParaKeyTapTime["Control"] = 0;
            translateBlockAtPoint(currentMouseX, currentMouseY);
          } else {
            lastParaKeyTapTime["Control"] = now;
          }
        } else if (paragraphTransKey === "shift" && key === "Shift") {
          if (!e.ctrlKey && !e.altKey && !e.metaKey) {
            translateBlockAtPoint(currentMouseX, currentMouseY);
          }
        } else if (paragraphTransKey === "alt" && key === "Alt") {
          if (!e.ctrlKey && !e.shiftKey && !e.metaKey) {
            translateBlockAtPoint(currentMouseX, currentMouseY);
          }
        } else if (paragraphTransKey === "ctrl" && key === "Control") {
          if (!e.altKey && !e.shiftKey && !e.metaKey) {
            translateBlockAtPoint(currentMouseX, currentMouseY);
          }
        } else if (paragraphTransKey === "meta" && key === "Meta") {
          if (!e.altKey && !e.shiftKey && !e.ctrlKey) {
            translateBlockAtPoint(currentMouseX, currentMouseY);
          }
        }
      });
    }
    function handleMouseOver(e) {
      if (!isEnabled) return;
      if (isReportFormOpen()) return;
      if (telegramEnhancer && !telegramEnhancer.shouldShowHoverPopup()) return;
      const targetNode = e.target;
      if (targetNode && (targetNode.id === "jyutping-shadow-host" || targetNode.closest && (targetNode.closest("#cantonese-popup-dict") || targetNode.closest("#cantonese-translate-popup") || targetNode.closest("#jhk-feitsui-side-dict")))) {
        return;
      }
      if (!e.isTriggerKey && popup && popup.querySelector(".popup-qa-container")) return;
      if (!e.isTriggerKey && translatePopup && translatePopup.querySelector(".popup-qa-container")) return;
      if (!e.isTriggerKey && translatePopup && translatePopup.style.display !== "none") {
        if (!isMouseOverPopup) {
          scheduleHidePopup();
        }
        return;
      }
      if (!e.isTriggerKey && isMouseOverPopup) return;
      if (!e.isTriggerKey && isShrinkHoldKeeping()) {
        cancelScheduledHide();
        return;
      }
      if (popupLifecycle.shouldIgnoreHover(e)) return;
      const modifierPressed = popupDisplayStyle === "compact" || popupDisplayStyle === "ruby" || hoverModifier === "none" || hoverModifier === "alt" && e.altKey || hoverModifier === "ctrl" && e.ctrlKey || hoverModifier === "shift" && e.shiftKey || hoverModifier === "meta" && e.metaKey;
      const clientX = e.clientX;
      const clientY = e.clientY;
      let originalPointerEvents = "";
      let originalTranslatePointerEvents = "";
      if (e.isTriggerKey) {
        if (popup) {
          originalPointerEvents = popup.style.pointerEvents;
          popup.style.pointerEvents = "none";
        }
        if (translatePopup) {
          originalTranslatePointerEvents = translatePopup.style.pointerEvents;
          translatePopup.style.pointerEvents = "none";
        }
      }
      const targetElement = document.elementFromPoint(clientX, clientY);
      if (e.isTriggerKey) {
        if (popup) popup.style.pointerEvents = originalPointerEvents;
        if (translatePopup) translatePopup.style.pointerEvents = originalTranslatePointerEvents;
      }
      if (!e.isTriggerKey && targetElement && (targetElement.id === "jyutping-shadow-host" || targetElement.closest("#cantonese-popup-dict") || targetElement.closest("#cantonese-translate-popup") || targetElement.closest("[data-jhk-tg-ui]"))) {
        return;
      }
      if (!e.isTriggerKey && isElementShown(popup)) {
        const anchorRect = getCurrentAnchorRect();
        const popupRect = popup.getBoundingClientRect();
        const nowPt = { x: clientX, y: clientY };
        if (anchorRect && pointInRect(nowPt, anchorRect, 0)) {
          rememberAnchorPointer(clientX, clientY);
        } else {
          const navDecision = decideHoverDismiss({
            pointer: nowPt,
            prevPointer: getPointerApex(),
            exitPointer: getAnchorExitPoint(),
            anchorRect,
            popupRect,
            options: {
              allowLeftHorizontalAim: popupShowingFull,
              allowRightFlowerAim: !popupShowingFull && compactExpandBtn
            }
          });
          if (navDecision.reason === "on-popup" || navDecision.reason === "in-corridor" || navDecision.reason === "toward-popup") {
            popupLifecycle.applyDismissDecision(navDecision);
            return;
          }
        }
      }
      const rubyElement = targetElement && targetElement.closest(".jyutping-ruby-injected");
      if (rubyElement) {
        cancelScheduledHide();
        const word = rubyElement.dataset.word;
        if (word && dictionary[word]) {
          justNavigated = false;
          if (currentWord !== word || highlightedRubyElement !== rubyElement) {
            removeHighlight();
            highlightedRubyElement = rubyElement;
            currentWord = word;
            currentContextSentence = word;
            currentRange = document.createRange();
            currentRange.selectNodeContents(rubyElement);
          }
          const result2 = { word, entry: dictionary[word] };
          const actualModifierPressed = hoverModifier === "alt" && e.altKey || hoverModifier === "ctrl" && e.ctrlKey || hoverModifier === "shift" && e.shiftKey || hoverModifier === "meta" && e.metaKey;
          if (actualModifierPressed) {
            const bestRect = currentRange ? getBestRectForRange(currentRange) : null;
            console.log("[Debug] hover-ruby early block actualModifierPressed. bestRect:", bestRect);
            showPopup(result2, bestRect || rubyElement.getBoundingClientRect());
          } else {
            scheduleHideIfMouseOutside();
          }
        } else {
          maybeScheduleHide();
        }
        return;
      }
      const feitsuiRuby = targetElement && targetElement.closest(".jhk-feitsui-ruby");
      if (feitsuiRuby) {
        if (feitsuiEnhancer && dictionary && Object.keys(dictionary).length > 0 && !feitsuiEnhancer.isWordSegmented()) {
          feitsuiEnhancer.onDictionaryLoaded();
          return;
        }
        if (feitsuiEnhancer && !feitsuiEnhancer.shouldShowHoverPopup()) {
          hidePopup();
          return;
        }
        cancelScheduledHide();
        const word = feitsuiRuby.dataset.word;
        const fallbackJp = feitsuiRuby.dataset.jp || "";
        const dictEntry = word && dictionary[word] ? dictionary[word] : null;
        if (word && (dictEntry || fallbackJp)) {
          justNavigated = false;
          if (currentWord !== word || highlightedRubyElement !== feitsuiRuby) {
            removeHighlight();
            highlightedRubyElement = feitsuiRuby;
            feitsuiRuby.classList.add("jhk-feitsui-ruby-active");
            currentWord = word;
            currentContextSentence = feitsuiRuby.dataset.line || word;
            currentRange = document.createRange();
            currentRange.selectNodeContents(feitsuiRuby);
          }
          const rect = feitsuiRuby.getBoundingClientRect();
          const entry = dictEntry || buildFeitsuiFallbackEntry(word, fallbackJp, feitsuiFallbackTransCache.get(word));
          const result2 = { word, entry };
          if (modifierPressed) {
            showPopup(result2, rect);
          } else {
            scheduleHideIfMouseOutside();
          }
        } else {
          maybeScheduleHide();
        }
        return;
      }
      if (targetElement && (targetElement.classList.contains("jyutping-highlight") || targetElement.closest(".jyutping-hover-ruby"))) {
        if (!popup || popup.getAttribute("data-current-word") === currentWord) {
          cancelScheduledHide();
        }
        if (modifierPressed && popup && currentWord && dictionary[currentWord]) {
          console.log("[Debug] highlight early block modifierPressed=true. word:", currentWord);
          if (popup.style.display === "none" || popup.getAttribute("data-current-word") !== currentWord) {
            const result2 = { word: currentWord, entry: dictionary[currentWord] };
            const bestRect = currentRange ? getBestRectForRange(currentRange) : null;
            console.log("[Debug] highlight early block calling showPopup. bestRect:", bestRect);
            showPopup(result2, bestRect || (currentRange ? currentRange.getBoundingClientRect() : {
              left: clientX,
              right: clientX,
              top: clientY,
              bottom: clientY,
              width: 0,
              height: 0
            }));
          }
        }
        return;
      }
      if (e.isTriggerKey) {
        if (popup) popup.style.pointerEvents = "none";
        if (translatePopup) translatePopup.style.pointerEvents = "none";
      }
      let range = getCaretRangeFromPointInShadow(clientX, clientY);
      if (e.isTriggerKey) {
        if (popup) popup.style.pointerEvents = originalPointerEvents;
        if (translatePopup) translatePopup.style.pointerEvents = originalTranslatePointerEvents;
      }
      if (!range) {
        maybeScheduleHide();
        return;
      }
      const textNode = range.startContainer;
      if (textNode.nodeType !== Node.TEXT_NODE) {
        maybeScheduleHide();
        return;
      }
      const offset = getAccurateOffset(textNode, clientX, clientY, range.startOffset);
      if (offset === -1) {
        maybeScheduleHide();
        return;
      }
      if (currentWord && currentRange && isCaretInsideWordRange(currentRange, textNode, offset)) {
        if (!popup || popup.getAttribute("data-current-word") === currentWord) {
          cancelScheduledHide();
        }
        if (modifierPressed && popup && dictionary[currentWord]) {
          if (popup.style.display === "none" || popup.getAttribute("data-current-word") !== currentWord) {
            justNavigated = false;
            const bestRect = getBestRectForRange(currentRange);
            showPopup(
              { word: currentWord, entry: dictionary[currentWord], length: Array.from(currentWord).length },
              bestRect || currentRange.getBoundingClientRect()
            );
          }
        }
        return;
      }
      const scanned = scanInlineText(textNode, offset, 24);
      const parentBlockText = textNode.parentElement && textNode.parentElement.textContent || textNode.textContent || "";
      currentContextSentence = parentBlockText.trim();
      const result = lookupWord(scanned.text);
      if (result) {
        if (result.word === currentWord && (highlightSpans.length > 0 || highlightedRubyElement) && popup && popup.style.display !== "none") {
          cancelScheduledHide();
          return;
        }
        justNavigated = false;
        if (highlightSpans.length > 0 || highlightedRubyElement) {
          removeHighlight();
          if (e.isTriggerKey) {
            if (popup) popup.style.pointerEvents = "none";
            if (translatePopup) translatePopup.style.pointerEvents = "none";
          }
          range = getCaretRangeFromPointInShadow(clientX, clientY);
          if (e.isTriggerKey) {
            if (popup) popup.style.pointerEvents = originalPointerEvents;
            if (translatePopup) translatePopup.style.pointerEvents = originalTranslatePointerEvents;
          }
          if (!range || range.startContainer.nodeType !== Node.TEXT_NODE) {
            maybeScheduleHide();
            return;
          }
        }
        const freshTextNode = range.startContainer;
        const freshOffset = getAccurateOffset(freshTextNode, clientX, clientY, range.startOffset);
        if (freshOffset === -1) {
          maybeScheduleHide();
          return;
        }
        const freshScan = scanInlineText(freshTextNode, freshOffset, 24);
        const endTarget = freshScan.resolveEnd(result.length);
        highlightText(freshTextNode, freshOffset, result, endTarget);
        currentWord = result.word;
        if (currentRange) {
          const bestRect = getBestRectForRange(currentRange);
          if (modifierPressed || popupDisplayStyle === "ruby" || popupDisplayStyle === "compact") {
            showPopup(result, bestRect || currentRange.getBoundingClientRect());
          } else {
            scheduleHideIfMouseOutside();
          }
        } else {
          if (modifierPressed || popupDisplayStyle === "ruby" || popupDisplayStyle === "compact") {
            showPopup(result, {
              left: clientX,
              right: clientX,
              top: clientY,
              bottom: clientY,
              width: 0,
              height: 0
            });
          } else {
            scheduleHideIfMouseOutside();
          }
        }
      } else {
        maybeScheduleHide();
      }
    }
    function lookupWord(text) {
      return lookupWordAtCursor(text, {
        dictionary,
        getWordCost: sharedWordCostLookup || null,
        toSimplified: lyricToSimplified || null
      });
    }
    function getSubwordCandidates(word) {
      return extractSubwordCandidates(word, dictionary);
    }
    function scheduleHideFlyout() {
      if (flyoutHideTimeout) clearTimeout(flyoutHideTimeout);
      flyoutHideTimeout = setTimeout(() => {
        if (popupSubwordsFlyout) popupSubwordsFlyout.style.display = "none";
        flyoutHideTimeout = null;
      }, 200);
    }
    function cancelHideFlyout() {
      if (flyoutHideTimeout) {
        clearTimeout(flyoutHideTimeout);
        flyoutHideTimeout = null;
      }
    }
    function showSelectionSpeakerPopup(rect, textToSpeak) {
      if (!popup) return null;
      const popupMain = popup.querySelector(".popup-main");
      const popupExamples = popup.querySelector(".popup-examples");
      const popupTranslate = popup.querySelector(".popup-translate");
      const actionsWrapper = popup.querySelector(".popup-actions-wrapper");
      const reportForm = popup.querySelector(".popup-report-form");
      if (popupExamples) popupExamples.style.display = "none";
      if (popupTranslate) popupTranslate.style.display = "none";
      if (actionsWrapper) actionsWrapper.style.display = "none";
      if (reportForm) reportForm.style.display = "none";
      popup.classList.remove("expanded-mode");
      hideTranslatePopup();
      applyCompactStyles();
      popup.classList.add("compact-mode");
      popupMain.innerHTML = `
      <div class="compact-pronunciation" style="padding: 2px 8px;">
        <button class="tts-speaker-btn speaking" title="播放發音" style="background: transparent; border: none; cursor: pointer; display: flex; align-items: center; justify-content: center; padding: 4px; margin: 0; color: var(--popup-accent);">
          <svg class="tts-speaker-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
            <path class="tts-wave tts-wave-1" d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>
            <path class="tts-wave tts-wave-2" d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>
          </svg>
        </button>
      </div>
    `;
      const speakerBtn = popupMain.querySelector(".tts-speaker-btn");
      if (speakerBtn) {
        speakerBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          speakCantonese(textToSpeak, speakerBtn);
        });
      }
      if (rect) {
        popup.style.visibility = "hidden";
        popup.style.display = "block";
        const popupWidth = popup.offsetWidth || 44;
        const popupHeight = popup.offsetHeight || 36;
        const viewportWidth = window.innerWidth;
        const ARROW_HEIGHT = 8;
        const GAP = 2;
        let left = rect.left + rect.width / 2 - popupWidth / 2;
        if (left + popupWidth > viewportWidth - 5) left = viewportWidth - popupWidth - 5;
        if (left < 5) left = 5;
        let top = rect.top - popupHeight - GAP - ARROW_HEIGHT;
        let arrowDirection = "down";
        if (top < 5) {
          top = rect.bottom + GAP + ARROW_HEIGHT;
          arrowDirection = "up";
        }
        popup.style.position = "absolute";
        popup.style.left = left + window.scrollX + "px";
        popup.style.top = top + window.scrollY + "px";
        if (popupArrow) {
          popupArrow.className = "popup-arrow popup-arrow-" + arrowDirection;
          const highlightCenterX = rect.left + rect.width / 2;
          let arrowCenter = highlightCenterX - left;
          arrowCenter = Math.max(16, Math.min(arrowCenter, popupWidth - 16));
          popupArrow.style.left = arrowCenter + "px";
        }
        popup.style.visibility = "visible";
      } else {
        popup.style.display = "block";
        if (popupArrow) popupArrow.className = "popup-arrow popup-arrow-hidden";
      }
      popup.style.pointerEvents = "auto";
      return speakerBtn;
    }
    function applyCompactStyles() {
      if (!popup) return;
      popup.style.setProperty("width", "max-content", "important");
      popup.style.setProperty("min-width", "unset", "important");
      popup.style.setProperty("max-width", "320px", "important");
      const inner = popup.querySelector(".popup-inner");
      if (inner) {
        inner.style.setProperty("width", "auto", "important");
        inner.style.setProperty("min-width", "unset", "important");
        inner.style.setProperty("height", "auto", "important");
      }
      const container = popup.querySelector(".popup-container");
      if (container) {
        container.style.setProperty("width", "auto", "important");
      }
      const popupMain = popup.querySelector(".popup-main");
      if (popupMain) {
        popupMain.style.setProperty("width", "auto", "important");
        popupMain.style.setProperty("min-width", "unset", "important");
        popupMain.style.setProperty("padding", "2px 8px", "important");
      }
    }
    function removeCompactStyles() {
      if (!popup) return;
      popup.style.removeProperty("width");
      popup.style.removeProperty("min-width");
      popup.style.removeProperty("max-width");
      popup.style.removeProperty("background");
      popup.style.removeProperty("box-shadow");
      popup.style.removeProperty("filter");
      popup.style.removeProperty("border");
      popup.style.removeProperty("border-radius");
      popup.style.removeProperty("overflow");
      popup.style.removeProperty("padding");
      popup.style.removeProperty("margin");
      popup.style.removeProperty("pointer-events");
      hideRubyFadeMask();
      popup.classList.remove("popup-ruby-mode", "with-bg", "fade-bg", "tab-bg", "tab-below");
      popup.classList.remove("with-bg");
      popup.classList.remove("fade-bg");
      popup.classList.remove("dark-bg");
      const classesToRemove = [];
      popup.classList.forEach((cls) => {
        if (cls.startsWith("hl-ruby-")) {
          classesToRemove.push(cls);
        }
      });
      classesToRemove.forEach((cls) => popup.classList.remove(cls));
      const inner = popup.querySelector(".popup-inner");
      if (inner) {
        inner.style.removeProperty("width");
        inner.style.removeProperty("min-width");
        inner.style.removeProperty("height");
        inner.style.removeProperty("background");
        inner.style.removeProperty("border");
        inner.style.removeProperty("border-radius");
        inner.style.removeProperty("overflow");
        inner.style.removeProperty("box-shadow");
        inner.style.removeProperty("padding");
        inner.style.removeProperty("margin");
      }
      const container = popup.querySelector(".popup-container");
      if (container) {
        container.style.removeProperty("width");
        container.style.removeProperty("padding");
        container.style.removeProperty("margin");
        container.style.removeProperty("background");
      }
      const popupMain = popup.querySelector(".popup-main");
      if (popupMain) {
        popupMain.style.removeProperty("width");
        popupMain.style.removeProperty("min-width");
        popupMain.style.removeProperty("padding");
        popupMain.style.removeProperty("margin");
        popupMain.style.removeProperty("background");
      }
    }
    function showCompactPopup(result, entry, pronunciation, rect) {
      if (!pronunciation) {
        hidePopup();
        return;
      }
      const popupMain = popup.querySelector(".popup-main");
      const popupExamples = popup.querySelector(".popup-examples");
      const popupTranslate = popup.querySelector(".popup-translate");
      const actionsWrapper = popup.querySelector(".popup-actions-wrapper");
      const reportForm = popup.querySelector(".popup-report-form");
      if (popupSubwordsFlyout) popupSubwordsFlyout.style.display = "none";
      clearTimeout(flyoutDwellTimeout);
      flyoutDwellTimeout = null;
      cancelHideFlyout();
      popup.style.minHeight = "";
      releasePopupHeightHold();
      popupShrinkHold = null;
      popup.querySelector(".popup-qa-container")?.remove();
      popup.querySelector(".qa-upper-display")?.remove();
      popupExamples.style.display = "none";
      popupExamples.innerHTML = "";
      if (popupTranslate) {
        popupTranslate.style.display = "none";
        popupTranslate.innerHTML = "";
      }
      if (actionsWrapper) actionsWrapper.style.display = "none";
      if (reportForm) reportForm.style.display = "none";
      popup.classList.remove("expanded-mode");
      hideTranslatePopup();
      applyCompactStyles();
      popup.classList.add("compact-mode");
      popupMain.innerHTML = `
      <div class="compact-pronunciation">
        <span class="compact-text">${pronunciation}</span>
      </div>
    `;
      if (compactExpandBtn) {
        const expandBtn = document.createElement("span");
        expandBtn.className = "compact-expand-btn";
        let iconUrl = "";
        try {
          iconUrl = chrome.runtime.getURL("assets/logo-flower-badge.svg");
        } catch (e) {
          console.warn("[Content] Failed to get URL, extension might be reloaded.", e);
        }
        expandBtn.innerHTML = `<img src="${iconUrl}" alt="" draggable="false" style="width: 16px; height: 16px; max-width: none; margin: 0; padding: 0; border: 0; vertical-align: middle; display: block; pointer-events: none;" />`;
        expandBtn.title = "Show full dictionary";
        expandBtn.addEventListener("mousedown", (e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          e.preventDefault();
          popupLifecycle.beginExpandAwaitingEntry();
          showPopup(result, rect, true);
        });
        const compactPron = popupMain.querySelector(".compact-pronunciation");
        if (compactPron) compactPron.appendChild(expandBtn);
      }
      const compactText = popupMain.querySelector(".compact-text");
      if (compactText) {
        compactText.style.cursor = "pointer";
        compactText.addEventListener("pointerup", (e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          speakCantonese(entry.traditional, null, { jyutping: getEffectiveEntryJyutping(result.word, entry), preferWordshk: true });
          compactText.classList.remove("playing");
          void compactText.offsetWidth;
          compactText.classList.add("playing");
        });
      }
      if (rect) {
        popup.style.visibility = "hidden";
        popup.style.display = "block";
        const popupWidth = popup.offsetWidth || 120;
        const popupHeight = popup.offsetHeight || 36;
        const viewportWidth = window.innerWidth;
        const ARROW_HEIGHT = 8;
        const GAP = 2;
        let left = rect.left + rect.width / 2 - popupWidth / 2;
        if (left + popupWidth > viewportWidth - 5) left = viewportWidth - popupWidth - 5;
        if (left < 5) left = 5;
        let top = rect.top - popupHeight - GAP - ARROW_HEIGHT;
        let arrowDirection = "down";
        if (top < 5) {
          top = rect.bottom + GAP + ARROW_HEIGHT;
          arrowDirection = "up";
        }
        setPopupAnchor(rect, { word: result.word, mode: "compact", side: arrowDirection === "down" ? "above" : "below" });
        popup.style.position = "absolute";
        popup.style.left = left + window.scrollX + "px";
        popup.style.top = top + window.scrollY + "px";
        if (popupArrow) {
          popupArrow.className = "popup-arrow popup-arrow-" + arrowDirection;
          const highlightCenterX = rect.left + rect.width / 2;
          let arrowCenter = highlightCenterX - left;
          arrowCenter = Math.max(16, Math.min(arrowCenter, popupWidth - 16));
          popupArrow.style.left = arrowCenter + "px";
        }
        popup.style.visibility = "visible";
      } else {
        popup.style.display = "block";
        if (popupArrow) popupArrow.className = "popup-arrow popup-arrow-hidden";
      }
      popup.style.pointerEvents = "auto";
    }
    function applyRubyStyles() {
      if (!popup) return;
      popup.style.setProperty("width", "max-content", "important");
      popup.style.setProperty("min-width", "unset", "important");
      popup.style.setProperty("max-width", "320px", "important");
      popup.style.setProperty("background", "transparent", "important");
      popup.style.setProperty("box-shadow", "none", "important");
      popup.style.setProperty("filter", "none", "important");
      popup.style.setProperty("border", "none", "important");
      popup.style.setProperty("border-radius", "0", "important");
      popup.style.setProperty("overflow", "visible", "important");
      popup.style.setProperty("padding", "0", "important");
      popup.style.setProperty("margin", "0", "important");
      const inner = popup.querySelector(".popup-inner");
      if (inner) {
        inner.style.setProperty("width", "auto", "important");
        inner.style.setProperty("min-width", "unset", "important");
        inner.style.setProperty("height", "auto", "important");
        inner.style.setProperty("background", "transparent", "important");
        inner.style.setProperty("border", "none", "important");
        inner.style.setProperty("border-radius", "0", "important");
        inner.style.setProperty("overflow", "visible", "important");
        inner.style.setProperty("box-shadow", "none", "important");
        inner.style.setProperty("padding", "0", "important");
        inner.style.setProperty("margin", "0", "important");
      }
      const container = popup.querySelector(".popup-container");
      if (container) {
        container.style.setProperty("width", "auto", "important");
        container.style.setProperty("padding", "0", "important");
        container.style.setProperty("margin", "0", "important");
        container.style.setProperty("background", "transparent", "important");
      }
      const popupMain = popup.querySelector(".popup-main");
      if (popupMain) {
        popupMain.style.setProperty("width", "auto", "important");
        popupMain.style.setProperty("min-width", "unset", "important");
        popupMain.style.setProperty("padding", "0", "important");
        popupMain.style.setProperty("margin", "0", "important");
        popupMain.style.setProperty("background", "transparent", "important");
      }
    }
    function showRubyFloatingPopup(result, entry, pronunciation, rect) {
      if (!pronunciation) {
        hidePopup();
        return;
      }
      const popupMain = popup.querySelector(".popup-main");
      const popupExamples = popup.querySelector(".popup-examples");
      const popupTranslate = popup.querySelector(".popup-translate");
      const actionsWrapper = popup.querySelector(".popup-actions-wrapper");
      const reportForm = popup.querySelector(".popup-report-form");
      if (popupSubwordsFlyout) popupSubwordsFlyout.style.display = "none";
      clearTimeout(flyoutDwellTimeout);
      flyoutDwellTimeout = null;
      cancelHideFlyout();
      popup.style.minHeight = "";
      releasePopupHeightHold();
      popupShrinkHold = null;
      popup.querySelector(".popup-qa-container")?.remove();
      popup.querySelector(".qa-upper-display")?.remove();
      popupExamples.style.display = "none";
      popupExamples.innerHTML = "";
      if (popupTranslate) {
        popupTranslate.style.display = "none";
        popupTranslate.innerHTML = "";
      }
      if (actionsWrapper) actionsWrapper.style.display = "none";
      if (reportForm) reportForm.style.display = "none";
      popup.classList.remove("expanded-mode");
      popup.classList.remove("compact-mode");
      hideTranslatePopup();
      applyRubyStyles();
      popup.classList.add("popup-ruby-mode");
      popup.classList.remove("with-bg", "fade-bg", "tab-bg", "tab-below");
      if (rubyRtBackground === "tab") {
        popup.classList.add("tab-bg");
      } else if (rubyRtBackground === "solid") {
        popup.classList.add("with-bg");
      } else if (rubyRtBackground === "fade") {
        popup.classList.add("fade-bg");
      }
      let isDark = false;
      let bgColor = "rgba(255, 255, 255, 0.9)";
      if (currentRange && currentRange.startContainer) {
        const parent = currentRange.startContainer.nodeType === Node.TEXT_NODE ? currentRange.startContainer.parentElement : currentRange.startContainer;
        const detectedColor = getElementBackgroundColor(parent);
        if (detectedColor) {
          bgColor = detectedColor;
        }
        isDark = isElementOnDarkBackground(parent);
      }
      if (isDark) {
        popup.classList.add("dark-bg");
      } else {
        popup.classList.remove("dark-bg");
      }
      const hoverColorClass = "hl-ruby-" + (rubyHoverStyle || "ruby-red");
      const classesToRemove = [];
      popup.classList.forEach((cls) => {
        if (cls.startsWith("hl-ruby-")) {
          classesToRemove.push(cls);
        }
      });
      classesToRemove.forEach((cls) => popup.classList.remove(cls));
      popup.classList.add(hoverColorClass);
      const RUBY_INK_LIGHT = {
        "ruby-red": "#8A1C1C",
        "ruby-blue": "#2B4C7E",
        "ruby-green": "#2A5C48",
        "ruby-orange": "#8C4A1C",
        "ruby-purple": "#5C3566",
        "ruby-underline": "#4A4D52",
        "ruby-border": "#4A4D52"
      };
      const RUBY_INK_DARK = {
        "ruby-red": "#EA8085",
        "ruby-blue": "#8AB0E8",
        "ruby-green": "#82C9A8",
        "ruby-orange": "#E5A86E",
        "ruby-purple": "#C99CE0",
        "ruby-underline": "#D6DAE0",
        "ruby-border": "#D6DAE0"
      };
      const palette = isDark ? RUBY_INK_DARK : RUBY_INK_LIGHT;
      const hoverColorVal = palette[rubyHoverStyle] || (isDark ? "#EA8085" : "#8A1C1C");
      popup.style.setProperty("--ruby-hover-color", hoverColorVal, "important");
      if (rubyRtBackground === "tab") {
        const tabPal = resolveRubyTabPalette(rubyHoverStyle || "ruby-red", isDark);
        popup.style.setProperty("--ruby-tab-bg", tabPal.tabBg, "important");
        popup.style.setProperty("--ruby-tab-wash", tabPal.chipWash, "important");
        popup.style.setProperty("--ruby-tab-fg", tabPal.tabFg, "important");
      }
      const anchorPoint = currentMouseX !== 0 || currentMouseY !== 0 ? { x: currentMouseX, y: currentMouseY } : rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : null;
      const charRects = currentRange ? getCharRectsFromRange(currentRange) : [];
      const fallbackRects = currentRange && typeof currentRange.getClientRects === "function" ? Array.from(currentRange.getClientRects()) : rect ? [rect] : [];
      const lineChunks = buildRubyLineChunks({
        word: result.word,
        pronunciation,
        charRects,
        fallbackRects,
        anchorPoint
      });
      const effectiveChunks = lineChunks.length > 0 ? lineChunks : [{
        reading: pronunciation,
        rect: rect || { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 },
        isAnchor: true,
        openLeft: false,
        openRight: false,
        align: "center"
      }];
      popupMain.innerHTML = effectiveChunks.map((chunk, idx) => {
        const cls = ["ruby-floating-text"];
        if (rubyRtBackground === "tab") {
          if (chunk.openLeft) cls.push("tab-open-left");
          if (chunk.openRight) cls.push("tab-open-right");
        }
        return `<span class="${cls.join(" ")}" data-chunk-idx="${idx}" style="cursor: pointer;">${escapeHtml(chunk.reading)}</span>`;
      }).join("");
      const chipEls = Array.from(popupMain.querySelectorAll(".ruby-floating-text"));
      chipEls.forEach((rubyText) => {
        rubyText.addEventListener("pointerup", (e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          speakCantonese(entry.traditional, null, { jyutping: entry.jyutping || "", preferWordshk: true });
          chipEls.forEach((el) => {
            el.style.opacity = "0.5";
          });
          setTimeout(() => {
            chipEls.forEach((el) => {
              el.style.opacity = "1";
            });
          }, 200);
        });
      });
      popup.style.pointerEvents = "none";
      if (rect || lineChunks.length > 0) {
        let anchorIdx = effectiveChunks.findIndex((c) => c.isAnchor);
        if (anchorIdx < 0) anchorIdx = 0;
        chipEls.forEach((el, idx) => {
          if (idx !== anchorIdx) {
            el.style.position = "absolute";
            el.style.left = "0px";
            el.style.top = "0px";
          } else {
            el.style.position = "relative";
          }
        });
        popup.style.visibility = "hidden";
        popup.style.display = "block";
        const viewportWidth = window.innerWidth;
        const borderLift = rubyHoverStyle === "ruby-border" ? 3 : 0;
        const placements = effectiveChunks.map((chunk, idx) => {
          const chipEl = chipEls[idx];
          const chipBox = chipEl ? chipEl.getBoundingClientRect() : null;
          const w = chipBox && chipBox.width || chipEl && chipEl.offsetWidth || popup.offsetWidth || 40;
          const h = chipBox && chipBox.height || chipEl && chipEl.offsetHeight || popup.offsetHeight || 13;
          const r = chunk.rect;
          const chipLeft = computeRubyChunkHorizontalLeft({
            rect: r,
            chipWidth: w,
            align: rubyRtBackground === "tab" ? chunk.align || "center" : "center",
            viewportWidth
          });
          let chipTop;
          let isBelow = false;
          if (rubyRtBackground === "tab") {
            chipTop = r.top - h - borderLift;
            if (chipTop < 2) {
              chipTop = r.bottom + borderLift;
              isBelow = true;
            }
          } else if (rubyRtBackground === "solid") {
            chipTop = r.top - h - 4;
            if (chipTop < 2) {
              chipTop = r.bottom + 2;
              isBelow = true;
            }
          } else {
            chipTop = r.top - h - 5;
            if (chipTop < 2) {
              chipTop = r.bottom + 1;
              isBelow = true;
            }
          }
          return { left: chipLeft, top: chipTop, width: w, height: h, isBelow, rect: r };
        });
        const anchorPlace = placements[anchorIdx];
        placements.forEach((p, idx) => {
          const chipEl = chipEls[idx];
          if (!chipEl) return;
          chipEl.classList.toggle("tab-below", rubyRtBackground === "tab" && p.isBelow);
          if (idx !== anchorIdx) {
            chipEl.style.left = p.left - anchorPlace.left + "px";
            chipEl.style.top = p.top - anchorPlace.top + "px";
          }
        });
        popup.classList.toggle("tab-below", rubyRtBackground === "tab" && anchorPlace.isBelow);
        setPopupAnchor(anchorPlace.rect, {
          word: result.word,
          mode: "compact",
          side: anchorPlace.isBelow ? "below" : "above"
        });
        popup.style.position = "absolute";
        popup.style.left = anchorPlace.left + window.scrollX + "px";
        popup.style.top = anchorPlace.top + window.scrollY + "px";
        if (popupArrow) popupArrow.className = "popup-arrow popup-arrow-hidden";
        popup.style.visibility = "visible";
        if (rubyRtBackground === "fade") {
          const maskBoxes = placements.map((p) => ({
            x: p.left + window.scrollX,
            y: p.top + window.scrollY,
            w: p.width,
            h: p.height
          }));
          showRubyFadeMask(maskBoxes, bgColor);
        } else {
          hideRubyFadeMask();
        }
      } else {
        popup.style.display = "block";
        if (popupArrow) popupArrow.className = "popup-arrow popup-arrow-hidden";
      }
    }
    function showRubyFadeMask(boxesOrX, yOrBgColor, w, h, bgColorArg) {
      if (!rubyFadeMask) {
        rubyFadeMask = document.createElement("div");
        rubyFadeMask.id = "jyutping-ruby-fade-mask";
        document.body.appendChild(rubyFadeMask);
      }
      const boxes = Array.isArray(boxesOrX) ? boxesOrX : [{ x: boxesOrX, y: yOrBgColor, w, h }];
      const bgColor = Array.isArray(boxesOrX) ? yOrBgColor : bgColorArg;
      const padX = 8;
      const padTop = 0;
      const padBottom = 2;
      let solidBgColor = bgColor || "rgb(255, 255, 255)";
      if (solidBgColor.startsWith("rgba")) {
        solidBgColor = solidBgColor.replace(/rgba\((.*?),\s*[\d.]+\)/, "rgb($1)");
      }
      rubyFadeMask.style.cssText = "position: static; pointer-events: none; display: block;";
      rubyFadeMask.textContent = "";
      for (const box of boxes) {
        const maskW = box.w + padX * 2;
        const maskH = box.h + padTop + padBottom;
        const seg = document.createElement("div");
        seg.style.cssText = `
        position: absolute;
        pointer-events: none;
        z-index: 2147483644;
        background-color: ${solidBgColor};
        border: none;
        left: ${box.x - padX}px;
        top: ${box.y - padTop + 4}px;
        width: ${maskW}px;
        height: ${maskH}px;
        -webkit-mask-image:
          linear-gradient(to right, transparent, black ${padX}px, black calc(100% - ${padX}px), transparent),
          linear-gradient(to bottom, transparent, black ${padTop}px, black calc(100% - ${padBottom}px), transparent);
        -webkit-mask-composite: destination-in;
        mask-image:
          linear-gradient(to right, transparent, black ${padX}px, black calc(100% - ${padX}px), transparent),
          linear-gradient(to bottom, transparent, black ${padTop}px, black calc(100% - ${padBottom}px), transparent);
        mask-composite: intersect;
      `;
        rubyFadeMask.appendChild(seg);
      }
    }
    function hideRubyFadeMask() {
      if (rubyFadeMask) {
        rubyFadeMask.style.display = "none";
      }
    }
    async function requestYueDefTranslation(text, targetLang, engine) {
      const cleanText = (text || "").replace(/<[^>]+>/g, "").trim();
      if (!cleanText) return "";
      try {
        const bgPromise = new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error("Background timeout")), 4e3);
          chrome.runtime.sendMessage({
            action: "translateYueDef",
            text: cleanText,
            targetLang,
            engine
          }, (resp) => {
            clearTimeout(timer);
            if (chrome.runtime.lastError) {
              reject(chrome.runtime.lastError);
            } else {
              resolve(resp);
            }
          });
        });
        const bgResp = await bgPromise;
        if (bgResp && bgResp.success && bgResp.translation) {
          return bgResp.translation;
        }
      } catch (bgErr) {
        console.warn("[Popup] Background translation failed/timed out, trying direct client fetch:", bgErr);
      }
      try {
        let googleTo = "zh-CN";
        if (targetLang === "en") googleTo = "en";
        else if (targetLang === "ja") googleTo = "ja";
        else if (targetLang === "ko") googleTo = "ko";
        else if (targetLang === "zh-Hant" || targetLang === "zh-TW" || targetLang === "zh-HK") googleTo = "zh-TW";
        const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${googleTo}&dt=t&q=${encodeURIComponent(cleanText)}`;
        const resp = await fetch(url, { signal: AbortSignal.timeout(3500) });
        if (resp.ok) {
          const data = await resp.json();
          if (data && data[0] && Array.isArray(data[0])) {
            const directRes = data[0].map((item) => item[0]).filter(Boolean).join("");
            if (directRes) return directRes;
          }
        }
      } catch (directErr) {
        console.warn("[Popup] Direct Google GTX failed:", directErr);
      }
      try {
        let target = targetLang || "zh-CN";
        if (target === "zh-Hans") target = "zh-CN";
        else if (target === "zh-Hant" || target === "zh-HK") target = "zh-TW";
        const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(cleanText)}&langpair=zh-HK|${target}`;
        const resp = await fetch(url, { signal: AbortSignal.timeout(3500) });
        if (resp.ok) {
          const data = await resp.json();
          if (data && data.responseData && data.responseData.translatedText) return data.responseData.translatedText;
        }
      } catch (myMemErr) {
        console.warn("[Popup] Direct MyMemory failed:", myMemErr);
      }
      throw new Error("All translation channels failed");
    }
    function getTargetLangLabel(targetLang) {
      switch (targetLang) {
        case "zh-Hans":
        case "zh-CN":
          return "普";
        case "zh-Hant":
        case "zh-TW":
        case "zh-HK":
          return "書";
        case "en":
          return "英";
        case "ja":
          return "日";
        case "ko":
          return "韓";
        default:
          return "譯";
      }
    }
    function getYueDefTargetLangCode() {
      return resolveYueDefTargetLang({
        contrastTargetLang: contrastTargetLangSetting,
        uiLang: currentLang,
        zhScript: zhScriptSetting
      });
    }
    function bindPopupSeeAlsoLinks(rootEl) {
      if (!rootEl) return;
      rootEl.querySelectorAll(".see-also-link").forEach((link) => {
        link.onclick = (e) => {
          e.preventDefault();
          e.stopPropagation();
          const word = link.dataset.word;
          if (dictionary && dictionary[word]) {
            beginPopupShrinkHold();
            isMouseOverPopup = true;
            justNavigated = true;
            currentWord = word;
            showPopup({ word, entry: dictionary[word], length: word.length }, null, true);
            isMouseOverPopup = true;
          }
        };
      });
    }
    async function translateBadgeElement(badgeEl, defItemEl) {
      const text = badgeEl.dataset.text;
      if (!text) return;
      const targetLang = getYueDefTargetLangCode();
      const engine = autoTranslateYueDefsEngine || "google";
      const mode = yueDefDisplayMode || "expand";
      const cacheKey = `${engine}_${targetLang}_${text}`;
      const cached = yueDefTranslationCache.get(cacheKey);
      const langLabel = getTargetLangLabel(targetLang);
      const yueIconSvg = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="6.25"></circle><path d="M1.75 8h12.5"></path><ellipse cx="8" cy="8" rx="2.6" ry="6.25"></ellipse></svg>`;
      const toggleIconSvg = `<svg class="trans-toggle-icon" viewBox="0 0 24 24" width="9" height="9" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"></polyline><polyline points="23 20 23 14 17 14"></polyline><path d="M20.49 9A9 9 0 0 0 5.64 5.64L1 10m22 4l-4.64 4.36A9 9 0 0 1 3.51 15"></path></svg>`;
      if (mode === "replace") {
        const textSpan = defItemEl.querySelector(".def-content-text");
        if (!textSpan) return;
        if (defItemEl.dataset.isReplaced === "true") {
          defItemEl.dataset.isReplaced = "false";
          badgeEl.className = "badge-yue";
          badgeEl.innerHTML = `粵${yueIconSvg}`;
          badgeEl.title = pt("badgeClickToTranslate");
          const origHtml = badgeEl.dataset.origHtml || badgeEl.dataset.text || "";
          textSpan.innerHTML = origHtml;
          bindPopupSeeAlsoLinks(textSpan);
          return;
        }
        if (cached) {
          defItemEl.dataset.isReplaced = "true";
          badgeEl.className = "badge-trans-lang badge-clickable";
          badgeEl.innerHTML = `${langLabel}${toggleIconSvg}`;
          badgeEl.title = pt("badgeClickToRestore");
          textSpan.textContent = cached;
          return;
        }
        const originalBadgeHtml = badgeEl.innerHTML;
        const originalBadgeClass = badgeEl.className;
        badgeEl.classList.add("loading");
        textSpan.textContent = pt("badgeTranslating");
        try {
          const translation = await requestYueDefTranslation(text, targetLang, engine);
          badgeEl.classList.remove("loading");
          if (translation) {
            yueDefTranslationCache.set(cacheKey, translation);
            defItemEl.dataset.isReplaced = "true";
            badgeEl.className = "badge-trans-lang badge-clickable";
            badgeEl.innerHTML = `${langLabel}${toggleIconSvg}`;
            badgeEl.title = pt("badgeClickToRestore");
            textSpan.textContent = translation;
          } else {
            badgeEl.className = originalBadgeClass;
            badgeEl.innerHTML = originalBadgeHtml;
            const origHtml = badgeEl.dataset.origHtml || badgeEl.dataset.text || "";
            textSpan.innerHTML = origHtml;
            bindPopupSeeAlsoLinks(textSpan);
          }
        } catch (e) {
          badgeEl.classList.remove("loading");
          badgeEl.className = originalBadgeClass;
          badgeEl.innerHTML = originalBadgeHtml;
          const origHtml = badgeEl.dataset.origHtml || badgeEl.dataset.text || "";
          textSpan.innerHTML = origHtml;
          bindPopupSeeAlsoLinks(textSpan);
        }
      } else {
        let transEl = defItemEl.querySelector(".yue-def-translation");
        if (transEl) {
          transEl.style.display = transEl.style.display === "none" ? "flex" : "none";
          return;
        }
        const langBadgeHtml = `<span class="badge-trans-lang">${langLabel}</span>`;
        transEl = document.createElement("div");
        transEl.className = "yue-def-translation";
        transEl.addEventListener("click", (e) => e.stopPropagation());
        defItemEl.appendChild(transEl);
        const setTranslationText = (value) => {
          transEl.innerHTML = `${langBadgeHtml}<span></span>`;
          transEl.lastElementChild.textContent = value;
        };
        if (cached) {
          setTranslationText(cached);
          return;
        }
        const translatingText = pt("badgeTranslating");
        transEl.classList.add("loading");
        transEl.innerHTML = `${langBadgeHtml}<span>${translatingText}</span>`;
        try {
          const translation = await requestYueDefTranslation(text, targetLang, engine);
          transEl.classList.remove("loading");
          if (translation) {
            yueDefTranslationCache.set(cacheKey, translation);
            setTranslationText(translation);
          } else {
            transEl.innerHTML = `${langBadgeHtml}<span style="color: var(--popup-text-muted); opacity: 0.7;">${pt("badgeTranslationError")}</span>`;
          }
        } catch (e) {
          transEl.classList.remove("loading");
          transEl.innerHTML = `${langBadgeHtml}<span style="color: var(--popup-text-muted); opacity: 0.7;">${pt("badgeTranslationError")}</span>`;
        }
      }
    }
    function showPopup(result, rect, forceFull = false) {
      console.log("[Debug] showPopup called. word:", result.word, "rect:", rect, "forceFull:", forceFull);
      const wasFullPopupOpen = isFullPopupVisible();
      cancelScheduledHide();
      if (activePopupRubyElement) {
        activePopupRubyElement.classList.remove("jyutping-popup-active");
        activePopupRubyElement = null;
      }
      if (currentRange && currentRange.commonAncestorContainer) {
        const container = currentRange.commonAncestorContainer;
        const ruby = container.nodeType === Node.TEXT_NODE ? container.parentElement.closest("ruby") : container.closest ? container.closest("ruby") : null;
        if (ruby) {
          activePopupRubyElement = ruby;
          activePopupRubyElement.classList.add("jyutping-popup-active");
        }
      }
      const entry = result.entry;
      if (popup) popup.setAttribute("data-current-word", result.word);
      hideTranslatePopup();
      lastPopupResult = result;
      if (rect) {
        lastPopupRect = rect;
        if (currentMouseX !== 0 || currentMouseY !== 0) {
          anchorExitPoint = { x: currentMouseX, y: currentMouseY, word: result.word };
        }
      }
      if (!justNavigated || !currentSubwordCandidates.includes(result.word)) {
        _currentSubwordRoot = result.word;
        currentSubwordCandidates = getSubwordCandidates(result.word);
      }
      activeQAContext.word = result.word || (result.entry ? result.entry.traditional : "");
      activeQAContext.sentence = getSurroundingSentence(currentRange) || "";
      activeQAContext.originalTranslation = result.entry && result.entry.english ? exportGloss(result.entry.english) : "";
      activeQAContext.history = [];
      const effectiveJyutping = getEffectiveEntryJyutping(result.word, entry);
      const effectiveYale = effectiveJyutping ? jyutpingToYale(effectiveJyutping) : "";
      let pronunciation = displayMode === "yale" ? effectiveYale : effectiveJyutping;
      if (pronunciation && toneStyle === "superscript" && displayMode !== "yale") {
        pronunciation = convertToSuperscriptTone(pronunciation);
      }
      const renderMode = resolvePopupRenderMode({
        displayStyle: popupDisplayStyle,
        forceFull,
        inPlaceNavigation: rect == null,
        showingFull: popupShowingFull && !!popup && popup.style.display !== "none"
      });
      popupShowingFull = renderMode === "full";
      if (renderMode === "ruby") {
        showRubyFloatingPopup(result, entry, pronunciation, rect);
        return;
      }
      let parentElem = null;
      if (currentRange && currentRange.startContainer) {
        parentElem = currentRange.startContainer.nodeType === Node.TEXT_NODE ? currentRange.startContainer.parentElement : currentRange.startContainer;
      }
      applyPopupTheme(null, parentElem);
      if (renderMode === "compact") {
        showCompactPopup(result, entry, pronunciation, rect);
        return;
      }
      if (isZhDefMode()) ensureZhTranslationsLoaded();
      const isBridgeEntry = isMandarinBridgeEntry(entry);
      const rawPosEntries = entry.entries && Array.isArray(entry.entries) && entry.entries.length > 0 ? entry.entries.map((sub) => isBridgeEntry ? { ...sub, pronunciations: effectiveJyutping ? [{ jyutping: effectiveJyutping, yale: effectiveYale }] : [] } : sub) : [
        {
          id: 0,
          pos: "",
          pronunciations: effectiveJyutping ? [{ jyutping: effectiveJyutping, yale: effectiveYale }] : [],
          defs: (entry.english || []).map((e, idx) => {
            const line = splitYueMarker(e);
            return {
              yue: line.yue ? line.text : "",
              eng: line.yue ? "" : e,
              egs: entry.examples?.[idx] || []
            };
          })
        }
      ];
      const posEntries = rawPosEntries.map(localizeEntryForDisplay);
      let currentActiveEntryIndex = 0;
      let currentEntryObj = posEntries[0];
      function updateActiveContext(curEntry) {
        const activePr = curEntry.pronunciations?.[0] || { jyutping: effectiveJyutping, yale: effectiveYale };
        const activeEnglish = [];
        (curEntry.defs || []).map(normalizeDef).forEach((d) => {
          if (d.yue) activeEnglish.push(cleanGloss(d.yue));
          if (d.eng) activeEnglish.push(cleanGloss(d.eng));
        });
        currentActiveReading = {
          word: result.word,
          jyutping: activePr.jyutping || effectiveJyutping,
          yale: jyutpingToYale(activePr.jyutping || effectiveJyutping),
          english: activeEnglish
        };
        activeQAContext.originalTranslation = activeEnglish.join("; ");
      }
      updateActiveContext(currentEntryObj);
      function generatePronunciationHtml(entryObj) {
        const prs = (entryObj.pronunciations || []).slice();
        if (prs.length === 0 && effectiveJyutping) {
          prs.push({ jyutping: effectiveJyutping, yale: effectiveYale });
        }
        if (prs.length === 0) return "";
        const label = displayMode === "yale" ? "Yale" : pt("jyutpingLabel") || "粵拼";
        const buttonsHtml = prs.map((pr, idx) => {
          let p = displayMode === "yale" ? jyutpingToYale(pr.jyutping || entry.jyutping) : pr.jyutping;
          if (p && toneStyle === "superscript" && displayMode !== "yale") {
            p = convertToSuperscriptTone(p);
          }
          return `
          <button type="button" class="reading-speaker-btn" data-jyutping="${pr.jyutping}" data-pr-index="${idx}" title="${pt("speakThisPr") || "點擊朗讀此讀音"}">
            <span class="reading-pr-text">${wrapSyllablesInSpans(p)}</span>
            <svg class="tts-speaker-icon" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
              <path class="tts-wave tts-wave-1" d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>
              <path class="tts-wave tts-wave-2" d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>
            </svg>
          </button>
        `;
        }).join('<span class="reading-separator">/</span>');
        return `
        <div class="pronunciation-section">
          <span class="pronunciation-label">${label}:</span>
          <div class="reading-speaker-list">
            ${buttonsHtml}
          </div>
        </div>
      `;
      }
      const EXAMPLE_CHEVRON_HTML = `<span class="example-arrow-icon" aria-hidden="true"><svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.5 10.5 8 6 12.5"></path></svg></span>`;
      function generateDefinitionHtml(entryObj) {
        if (isDefinitionless(entryObj)) {
          return `<div class="definition-section"><div class="def-item def-none">${escapeHtml(noDefinitionText(currentLang))}</div></div>`;
        }
        const badgeTitle = escapeHtml(pt("badgeClickToTranslate") || "點擊翻譯此釋義");
        const defItems = entryObj.defs.slice(0, 8).map((raw, index) => {
          const d = normalizeDef(raw);
          let className = "def-item";
          const hasExamples = d.egs.length > 0;
          if (hasExamples) className += " has-examples";
          let innerHtml = "";
          if (d.yue) {
            className += " def-yue";
            const yueHtml = dictHtml(d.yue);
            innerHtml = `
            <div class="def-main-row">
              <span class="badge-yue" data-text="${escapeHtml(plainDictText(d.yue))}" data-orig-html="${escapeHtml(yueHtml)}"${d.zh ? ' data-offline-zh="1"' : ""} title="${badgeTitle}" role="button">粵<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="6.25"></circle><path d="M1.75 8h12.5"></path><ellipse cx="8" cy="8" rx="2.6" ry="6.25"></ellipse></svg></span>
              <span class="def-content-text">${yueHtml}</span>
              ${hasExamples ? EXAMPLE_CHEVRON_HTML : ""}
            </div>
            ${d.eng ? `<div class="def-eng-row${d.zh ? " def-zh-row" : ""}">${dictHtml(d.eng)}</div>` : ""}
          `;
          } else if (d.eng) {
            if (d.zh) className += " def-zh-only";
            innerHtml = `
            <div class="def-main-row">
              <span class="def-content-text"${d.zh ? ' lang="zh"' : ""}>${dictHtml(d.eng)}</span>
              ${hasExamples ? EXAMPLE_CHEVRON_HTML : ""}
            </div>
          `;
          } else {
            return "";
          }
          return `<div class="${className}" ${hasExamples ? `data-example-index="${index}"` : ""}>${innerHtml}</div>`;
        }).join("");
        return `<div class="definition-section">${defItems}</div>`;
      }
      function generatePosTabsHtml(entries, activeIdx) {
        if (!entries || entries.length <= 1) return "";
        const pillsHtml = entries.map((e, idx) => {
          const posLabel = `${idx + 1} ${translatePos(e.pos)}`;
          return `
          <button type="button" class="pos-tab-pill ${idx === activeIdx ? "active" : ""}" data-entry-index="${idx}">
            ${posLabel}
          </button>
        `;
        }).join("");
        return `
        <div class="pos-tabs-bar">
          ${pillsHtml}
        </div>
      `;
      }
      const hasSubwords = enableSubwordsFlyout && currentSubwordCandidates && currentSubwordCandidates.length > 1;
      let html = `
      <div class="word-section ${hasSubwords ? "has-subwords" : ""}">
        <span class="word-text"${hasSubwords ? ` title="${pt("hoverSubwords") || "懸停查看相關詞與單字"}"` : ""}>${escapeHtml(entry.traditional)}</span>
        ${entry.simplified !== entry.traditional ? `<span class="word-simplified">${escapeHtml(entry.simplified)}</span>` : ""}
      </div>
      ${generatePronunciationHtml(currentEntryObj)}
      ${generateDefinitionHtml(currentEntryObj)}
    `;
      const refLines = [];
      if (entry.sims && entry.sims.length > 0) {
        const simLinks = entry.sims.map(
          (w) => `<span class="see-also-link" data-word="${escapeHtml(w)}">${escapeHtml(w)}</span>`
        ).join("、");
        refLines.push(`<div class="ref-line"><span class="see-also-label">${pt("seeAlsoSynonym")}</span>${simLinks}</div>`);
      }
      if (entry.ants && entry.ants.length > 0) {
        const antLinks = entry.ants.map(
          (w) => `<span class="see-also-link" data-word="${escapeHtml(w)}">${escapeHtml(w)}</span>`
        ).join("、");
        refLines.push(`<div class="ref-line"><span class="see-also-label">${pt("seeAlsoAntonym")}</span>${antLinks}</div>`);
      }
      if (entry.see_also && entry.see_also.length > 0) {
        const seeLinks = entry.see_also.map(
          (w) => `<span class="see-also-link" data-word="${escapeHtml(w)}">${escapeHtml(w)}</span>`
        ).join("、");
        refLines.push(`<div class="ref-line"><span class="see-also-label">${pt("seeAlsoVariant")}</span>${seeLinks}</div>`);
      }
      if (entry.cantonese && entry.cantonese.length > 0) {
        const yueLinks = entry.cantonese.map(
          (w) => `<span class="see-also-link" data-word="${escapeHtml(w)}">${escapeHtml(w)}</span>`
        ).join("、");
        refLines.push(`<div class="ref-line"><span class="see-also-label">${pt("seeAlsoCantonese")}</span>${yueLinks}</div>`);
      }
      if (entry.mandarin && entry.mandarin.length > 0) {
        const manTexts = escapeHtml(entry.mandarin.slice(0, 8).join("、"));
        refLines.push(`<div class="ref-line"><span class="see-also-label">${pt("seeAlsoMandarin")}</span>${manTexts}</div>`);
      }
      if (refLines.length > 0) {
        html += `<div class="see-also-section">${refLines.join("")}</div>`;
      }
      html += generatePosTabsHtml(posEntries, currentActiveEntryIndex);
      const popupMain = popup.querySelector(".popup-main");
      const popupExamples = popup.querySelector(".popup-examples");
      const popupTranslate = popup.querySelector(".popup-translate");
      popupExamples.style.display = "none";
      popupExamples.innerHTML = "";
      if (popupTranslate) {
        popupTranslate.style.display = "none";
        popupTranslate.innerHTML = "";
      }
      popupMain.innerHTML = "";
      popup.classList.remove("expanded-mode");
      popup.classList.remove("compact-mode");
      removeCompactStyles();
      popup.style.width = "320px";
      const actionsWrapper = popup.querySelector(".popup-actions-wrapper");
      if (actionsWrapper) actionsWrapper.style.display = "flex";
      const reportForm = popup.querySelector(".popup-report-form");
      if (reportForm) reportForm.style.display = "none";
      popupMain.innerHTML = html;
      wrapPopupMainBody(popupMain);
      if (result.entry && result.entry._feitsuiNeedsTranslation) {
        mountFeitsuiTranslateButton(popupMain, result.word, result.entry.jyutping, rect);
      }
      function bindPronunciationEvents(container, curEntry) {
        container.querySelectorAll(".reading-speaker-btn").forEach((btn) => {
          btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const jp = btn.dataset.jyutping;
            const prEl = btn.querySelector(".reading-pr-text");
            speakCantonese(entry.traditional, btn, {
              jyutping: jp,
              preferWordshk: true,
              onSyllableChange: (sylIdx) => highlightSpeakingSyllable(prEl, sylIdx)
            });
          });
        });
      }
      function bindDefinitionEvents(container, curEntry) {
        container.querySelectorAll(".badge-yue").forEach((badge) => {
          badge.addEventListener("click", (e) => {
            e.stopPropagation();
            const defItem = badge.closest(".def-item");
            if (defItem) translateBadgeElement(badge, defItem);
          });
        });
        if (enableAutoTranslateYueDefs) {
          container.querySelectorAll(".badge-yue").forEach((badge) => {
            if (badge.dataset.offlineZh === "1") return;
            const defItem = badge.closest(".def-item");
            if (defItem) translateBadgeElement(badge, defItem);
          });
        }
        container.querySelectorAll(".has-examples").forEach((el) => {
          el.addEventListener("click", (e) => {
            e.stopPropagation();
            if (el.classList.contains("active")) {
              beginPopupShrinkHold();
              holdPopupHeight();
              el.classList.remove("active");
              popupExamples.style.display = "none";
              setExamplesExpanded(popup, false);
              adjustPopupPosition();
              return;
            }
            container.querySelectorAll(".def-item").forEach((d) => d.classList.remove("active"));
            el.classList.add("active");
            const index = parseInt(el.dataset.exampleIndex, 10);
            const examples = curEntry.defs?.[index]?.egs;
            if (examples && examples.length > 0) {
              renderExamples(examples);
              popupExamples.style.display = "block";
              setExamplesExpanded(popup, true);
              adjustPopupPosition();
            }
          });
        });
        container.querySelectorAll(".see-also-link").forEach((link) => {
          link.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            const word = link.dataset.word;
            if (dictionary[word]) {
              beginPopupShrinkHold();
              isMouseOverPopup = true;
              justNavigated = true;
              currentWord = word;
              showPopup({ word, entry: dictionary[word], length: word.length }, null, true);
              isMouseOverPopup = true;
            }
          });
        });
      }
      function bindPosTabsEvents(container) {
        container.querySelectorAll(".pos-tab-pill").forEach((pill) => {
          pill.addEventListener("click", (e) => {
            e.stopPropagation();
            const idx = parseInt(pill.dataset.entryIndex, 10);
            isMouseOverPopup = true;
            beginPopupShrinkHold();
            holdPopupHeight();
            currentActiveEntryIndex = idx;
            const targetEntry = posEntries[idx];
            updateActiveContext(targetEntry);
            if (popupExamples) {
              popupExamples.style.display = "none";
              popupExamples.innerHTML = "";
            }
            setExamplesExpanded(popup, false);
            container.querySelectorAll(".pos-tab-pill").forEach((p) => p.classList.remove("active"));
            pill.classList.add("active");
            const oldPrSec = popupMain.querySelector(".pronunciation-section");
            if (oldPrSec) {
              const tempWrapper = document.createElement("div");
              tempWrapper.innerHTML = generatePronunciationHtml(targetEntry);
              const newPrSec = tempWrapper.firstElementChild;
              if (newPrSec) {
                oldPrSec.replaceWith(newPrSec);
                bindPronunciationEvents(newPrSec, targetEntry);
              }
            }
            const oldDefSec = popupMain.querySelector(".definition-section");
            if (oldDefSec) {
              const tempWrapper = document.createElement("div");
              tempWrapper.innerHTML = generateDefinitionHtml(targetEntry);
              const newDefSec = tempWrapper.firstElementChild;
              if (newDefSec) {
                oldDefSec.replaceWith(newDefSec);
                bindDefinitionEvents(newDefSec, targetEntry);
              }
            }
            positionFullPopup();
            const firstPr = targetEntry.pronunciations?.[0];
            if (firstPr && firstPr.jyutping) {
              const firstBtn = popupMain.querySelector(".reading-speaker-btn");
              const prEl = firstBtn ? firstBtn.querySelector(".reading-pr-text") : null;
              speakCantonese(entry.traditional, firstBtn, {
                jyutping: firstPr.jyutping,
                preferWordshk: true,
                onSyllableChange: (sylIdx) => highlightSpeakingSyllable(prEl, sylIdx)
              });
            }
          });
        });
      }
      const prSection = popupMain.querySelector(".pronunciation-section");
      if (prSection) {
        bindPronunciationEvents(prSection, currentEntryObj);
      }
      const defSection = popupMain.querySelector(".definition-section");
      if (defSection) {
        bindDefinitionEvents(defSection, currentEntryObj);
      }
      const posTabsBar = popupMain.querySelector(".pos-tabs-bar");
      if (posTabsBar) {
        bindPosTabsEvents(posTabsBar);
      }
      isWordInWordbook(result.word).then((saved) => {
        updateBookmarkBtnState(saved);
      });
      const wordSection = popupMain.querySelector(".word-section");
      if (wordSection) {
        wordSection.style.cursor = "pointer";
        wordSection.addEventListener("click", (e) => {
          e.stopPropagation();
          const activePr = posEntries[currentActiveEntryIndex]?.pronunciations?.[0];
          const curJp = activePr ? activePr.jyutping : effectiveJyutping;
          const firstBtn = popupMain.querySelector(".reading-speaker-btn");
          speakCantonese(entry.traditional, firstBtn, {
            jyutping: curJp,
            preferWordshk: false
          });
        });
      }
      if (popupSubwordsFlyout) {
        if (hasSubwords) {
          popupSubwordsFlyout.innerHTML = currentSubwordCandidates.map((w) => `
          <div class="subword-item ${w === result.word ? "active" : ""}" data-word="${w}">${w}</div>
        `).join("");
          popupSubwordsFlyout.querySelectorAll(".subword-item").forEach((item) => {
            item.addEventListener("click", (e) => {
              e.stopPropagation();
              const targetWord = item.dataset.word;
              if (dictionary[targetWord] && targetWord !== currentWord) {
                beginPopupShrinkHold();
                isMouseOverPopup = true;
                justNavigated = true;
                currentWord = targetWord;
                showPopup({ word: targetWord, entry: dictionary[targetWord], length: targetWord.length }, null, true);
                isMouseOverPopup = true;
                if (popupSubwordsFlyout) {
                  popupSubwordsFlyout.querySelectorAll(".subword-item").forEach((el) => {
                    if (el.dataset.word === targetWord) {
                      el.classList.add("active");
                    } else {
                      el.classList.remove("active");
                    }
                  });
                  popupSubwordsFlyout.style.display = "block";
                }
              }
            });
          });
          if (wordSection) {
            const headwordText = wordSection.querySelector(".word-text") || wordSection;
            headwordText.addEventListener("mouseenter", () => {
              cancelHideFlyout();
              if (popupSubwordsFlyout.style.display === "block") return;
              clearTimeout(flyoutDwellTimeout);
              flyoutDwellTimeout = setTimeout(openSubwordsFlyout, FLYOUT_DWELL_MS);
            });
            const openSubwordsFlyout = () => {
              flyoutDwellTimeout = null;
              popupSubwordsFlyout.style.display = "block";
              popupSubwordsFlyout.classList.remove("flyout-right");
              const flyoutWidth = popupSubwordsFlyout.offsetWidth || 80;
              const popupRect = popup.getBoundingClientRect();
              const viewportWidth = window.innerWidth;
              const popupWidth = popup.offsetWidth;
              const requiredLeftSpace = flyoutWidth + 6 + 10;
              if (popupRect.left < requiredLeftSpace) {
                const shiftX = requiredLeftSpace - popupRect.left;
                const maxAllowedLeft = viewportWidth - popupWidth - 10;
                const newClientLeft = Math.min(popupRect.left + shiftX, maxAllowedLeft);
                if (newClientLeft >= requiredLeftSpace) {
                  popup.style.left = newClientLeft + window.scrollX + "px";
                  if (popupAnchor) {
                    popupAnchor.minLeft = newClientLeft;
                    positionFullPopup();
                  }
                } else if (newClientLeft < 60) {
                  popupSubwordsFlyout.classList.add("flyout-right");
                }
              }
            };
            headwordText.addEventListener("mouseleave", () => {
              clearTimeout(flyoutDwellTimeout);
              flyoutDwellTimeout = null;
              scheduleHideFlyout();
            });
          }
          popupSubwordsFlyout.addEventListener("mouseenter", () => {
            cancelHideFlyout();
            isMouseOverPopup = true;
          });
          popupSubwordsFlyout.addEventListener("mouseleave", () => {
            scheduleHideFlyout();
          });
        } else {
          popupSubwordsFlyout.style.display = "none";
        }
      }
      popup.querySelectorAll(".see-also-link").forEach((link) => {
        link.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          const word = link.dataset.word;
          if (dictionary[word]) {
            beginPopupShrinkHold();
            isMouseOverPopup = true;
            justNavigated = true;
            currentWord = word;
            showPopup({ word, entry: dictionary[word], length: word.length }, null, true);
            isMouseOverPopup = true;
          }
        });
      });
      let estimatedFlyoutWidth = 75;
      if (hasSubwords && currentSubwordCandidates) {
        const maxLen = Math.max(...currentSubwordCandidates.map((w) => w.length), 2);
        estimatedFlyoutWidth = Math.max(80, maxLen * 16 + 36);
      }
      const minLeftMargin = hasSubwords ? estimatedFlyoutWidth + 16 : void 0;
      ensurePopupResizeObserver();
      if (rect || !popupAnchor || popupAnchor.word !== result.word || popup.dataset.heldWord !== result.word) releasePopupHeightHold();
      popup.dataset.heldWord = result.word;
      if (rect) {
        const sameLineSide = resolveSameLineLock(lastLinePlacement, rect, window.scrollY, Date.now(), wasFullPopupOpen);
        const preferredSide = sameLineSide || "below";
        setPopupAnchor(rect, {
          word: result.word,
          mode: "full",
          side: preferredSide,
          lockSide: sameLineSide,
          showArrow: true,
          minLeft: minLeftMargin
        });
        popup.style.visibility = "hidden";
        popup.style.display = "block";
        positionFullPopup({ preferredSide, lockSide: sameLineSide });
        popup.style.visibility = "visible";
      } else if (popupAnchor) {
        popupAnchor.mode = "full";
        popupAnchor.minLeft = minLeftMargin;
        popupAnchor.showArrow = popupAnchor.word === result.word;
        popup.style.display = "block";
        positionFullPopup();
      } else {
        popup.style.display = "block";
        if (popupArrow) popupArrow.className = "popup-arrow popup-arrow-hidden";
      }
      popup.style.pointerEvents = "auto";
    }
    function renderExamples(examples) {
      const popupExamples = popup.querySelector(".popup-examples");
      let html = `<div class="example-title">${pt("examples") || "例句"}</div>`;
      examples.forEach((eg, i) => {
        const engPart = eg.eng ? `<div class="example-eng">${escapeHtml(eg.eng)}</div>` : "";
        html += `
        <div class="example-item">
          <div class="example-yue">
            <span class="example-yue-text">${escapeHtml(eg.yue)}</span>
            <button class="tts-speaker-btn example-tts-btn" data-index="${i}" title="${pt("playExample") || "播放例句"}" aria-label="${pt("playExample") || "播放例句"}">
              <svg class="tts-speaker-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
                <path class="tts-wave tts-wave-1" d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>
                <path class="tts-wave tts-wave-2" d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>
              </svg>
            </button>
          </div>
          ${engPart}
        </div>
      `;
      });
      popupExamples.innerHTML = html;
      const exampleBtns = popupExamples.querySelectorAll(".example-tts-btn");
      exampleBtns.forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const index = btn.getAttribute("data-index");
          if (examples[index] && examples[index].yue) {
            speakCantonese(examples[index].yue, btn);
          }
        });
      });
    }
    function wrapPopupMainBody(popupMain) {
      if (!popupMain || popupMain.querySelector(":scope > .popup-main-body")) return;
      const body = document.createElement("div");
      body.className = "popup-main-body";
      for (const child of Array.from(popupMain.childNodes)) {
        if (child.nodeType === 1 && child.classList.contains("word-section")) continue;
        body.appendChild(child);
      }
      popupMain.appendChild(body);
    }
    function setPopupAnchor(rect, fields) {
      popupAnchor = {
        top: rect.top + window.scrollY,
        bottom: rect.bottom + window.scrollY,
        left: rect.left + window.scrollX,
        width: rect.width,
        side: "below",
        showArrow: true,
        minLeft: void 0,
        ...fields
      };
      return popupAnchor;
    }
    function getAnchorViewportRect(anchor) {
      const top = anchor.top - window.scrollY;
      const left = anchor.left - window.scrollX;
      return { top, bottom: anchor.bottom - window.scrollY, left, right: left + anchor.width, width: anchor.width, height: anchor.bottom - anchor.top };
    }
    function isFullPopupVisible() {
      return !!popup && popupShowingFull && popup.style.display !== "none" && !popup.classList.contains("compact-mode") && !popup.classList.contains("popup-ruby-mode");
    }
    function measureFullPopupNaturalHeight() {
      const inner = popup.querySelector(".popup-inner");
      if (!inner) return popup.offsetHeight;
      const container = inner.querySelector(".popup-container");
      if (!container || getComputedStyle(container).display === "none") {
        return inner.scrollHeight + (inner.offsetHeight - inner.clientHeight);
      }
      let columns = 0;
      for (const col of container.children) {
        if (getComputedStyle(col).display === "none") continue;
        const scroller = col.querySelector(":scope > .popup-main-body");
        const natural = scroller ? col.offsetHeight - scroller.clientHeight + scroller.scrollHeight : col.scrollHeight;
        columns = Math.max(columns, natural);
      }
      return inner.offsetHeight - container.offsetHeight + columns;
    }
    function positionFullPopup(opts = {}) {
      if (!popupAnchor || !isFullPopupVisible()) return null;
      const anchorRect = getAnchorViewportRect(popupAnchor);
      let popupWidth = parseFloat(popup.style.width) || popup.offsetWidth || 320;
      const cssMaxWidth = parseFloat(getComputedStyle(popup).maxWidth);
      if (cssMaxWidth > 0) popupWidth = Math.min(popupWidth, cssMaxWidth);
      const placement = computeAnchoredPlacement({
        anchorRect,
        popupWidth,
        contentHeight: measureFullPopupNaturalHeight(),
        viewportWidth: document.documentElement.clientWidth || window.innerWidth,
        viewportHeight: window.innerHeight,
        preferredSide: opts.preferredSide || popupAnchor.side,
        lockSide: opts.lockSide || popupAnchor.lockSide,
        align: popupAlign,
        minLeft: popupAnchor.minLeft,
        showArrow: popupAnchor.showArrow
      });
      popupAnchor.side = placement.side;
      popupAnchor.lockSide = placement.side;
      lastLinePlacement = {
        docMidY: (popupAnchor.top + popupAnchor.bottom) / 2,
        lineHeight: Math.max(14, popupAnchor.bottom - popupAnchor.top),
        side: placement.side,
        ts: Date.now()
      };
      popup.style.setProperty("--jyut-popup-max-height", placement.maxHeight + "px");
      popup.style.position = "absolute";
      popup.style.left = placement.left + window.scrollX + "px";
      popup.style.top = placement.top + window.scrollY + "px";
      if (popupArrow) {
        popupArrow.className = "popup-arrow popup-arrow-" + placement.arrow;
        popupArrow.style.left = placement.arrowLeft + "px";
        const mainCol = popup.querySelector(".popup-main");
        const mainWidth = mainCol ? mainCol.offsetWidth : 320;
        popupArrow.classList.toggle("arrow-over-paper", popup.classList.contains("expanded-mode") && placement.arrowLeft > mainWidth);
      }
      updateScrollFades();
      return placement;
    }
    function updateScrollFades() {
      if (!popup) return;
      popup.querySelectorAll(".popup-main-body, .popup-examples").forEach((pane) => {
        const more = pane.scrollHeight - pane.scrollTop - pane.clientHeight > 2;
        pane.classList.toggle("jy-more-below", more);
        if (pane.classList.contains("popup-main-body") && pane.parentElement) {
          pane.parentElement.classList.toggle("jy-col-more-below", more);
        }
      });
    }
    function schedulePopupReposition() {
      if (popupRepositionRaf) return;
      popupRepositionRaf = requestAnimationFrame(() => {
        popupRepositionRaf = 0;
        positionFullPopup();
        updateScrollFades();
      });
    }
    function ensurePopupResizeObserver() {
      if (popupResizeObserver || typeof ResizeObserver === "undefined" || !popup) return;
      popupResizeObserver = new ResizeObserver(() => {
        if (isFullPopupVisible()) schedulePopupReposition();
      });
      const inner = popup.querySelector(".popup-inner");
      if (inner) popupResizeObserver.observe(inner);
      popup.querySelectorAll(".popup-main, .popup-examples").forEach((el) => popupResizeObserver.observe(el));
      popup.addEventListener("scroll", updateScrollFades, { capture: true, passive: true });
    }
    function adjustPopupPosition() {
      positionFullPopup();
    }
    function cancelScheduledHide() {
      popupLifecycle.cancelScheduledHide();
    }
    function canAutoHide() {
      return popupLifecycle.canAutoHide();
    }
    function getCurrentAnchorRect() {
      try {
        if (highlightedRubyElement && highlightedRubyElement.isConnected) return highlightedRubyElement.getBoundingClientRect();
        if (currentRange) {
          const r = getBestRectForRange(currentRange);
          if (r && (r.width > 0 || r.height > 0)) return r;
        }
      } catch (e) {
      }
      if (popupAnchor) {
        const a = getAnchorViewportRect(popupAnchor);
        return { ...a };
      }
      return null;
    }
    function requestHoverDismiss() {
      if (isReportFormOpen()) return;
      if (justNavigated) return;
      if (isMouseOverPopup) return;
      if (isShrinkHoldKeeping()) {
        cancelScheduledHide();
        return;
      }
      const hasPopup = !!popup && popup.style.display !== "none";
      const hasHighlight = highlightSpans.length > 0 || !!highlightedRubyElement || !!currentWord;
      if (!hasPopup && !hasHighlight) return;
      const decision = decideHoverDismiss({
        pointer: getPointer(),
        prevPointer: getPointerApex(),
        exitPointer: getAnchorExitPoint(),
        anchorRect: getCurrentAnchorRect(),
        popupRect: hasPopup ? popup.getBoundingClientRect() : null,
        options: {
          allowLeftHorizontalAim: popupShowingFull,
          allowRightFlowerAim: !popupShowingFull && compactExpandBtn,
          ...translatePopup && translatePopup.style.display !== "none" ? { graceMs: 300 } : {}
        }
      });
      popupLifecycle.applyDismissDecision(decision);
    }
    function maybeScheduleHide() {
      requestHoverDismiss();
    }
    function scheduleHideIfMouseOutside() {
      if (popup && popup.style.display !== "none" && !isMouseOverPopup) {
        scheduleHidePopup();
      }
    }
    function scheduleHidePopup(delay = 150) {
      popupLifecycle.scheduleHide(delay);
    }
    function hidePopup(keepHighlight = false) {
      popupLifecycle.notifyHidden();
      popupShowingFull = false;
      if (lastLinePlacement) lastLinePlacement.ts = Date.now();
      popupAnchor = null;
      isMouseOverPopup = false;
      justNavigated = false;
      currentActiveReading = null;
      if (activePopupRubyElement) {
        activePopupRubyElement.classList.remove("jyutping-popup-active");
        activePopupRubyElement = null;
      }
      if (popupSubwordsFlyout) {
        popupSubwordsFlyout.style.display = "none";
      }
      clearTimeout(flyoutDwellTimeout);
      flyoutDwellTimeout = null;
      cancelHideFlyout();
      _currentSubwordRoot = "";
      currentSubwordCandidates = [];
      if (popup) {
        popup.classList.remove("jyutping-popup-pinned");
        popup.style.display = "none";
        popup.style.minHeight = "";
        releasePopupHeightHold();
        popupShrinkHold = null;
        hideRubyFadeMask();
        removeCompactStyles();
        const qaContainer = popup.querySelector(".popup-qa-container");
        if (qaContainer) {
          qaContainer.remove();
        }
        const qaUpperDisplay = popup.querySelector(".qa-upper-display");
        if (qaUpperDisplay) {
          qaUpperDisplay.remove();
        }
        const inner = popup.querySelector(".popup-inner");
        if (inner) {
          Array.from(inner.children).forEach((child) => {
            if (child.classList.contains("popup-report-form") || child.classList.contains("popup-translate")) {
              child.style.display = "none";
            } else if (child.classList.contains("popup-actions-wrapper")) {
              child.style.display = "flex";
            } else if (child.className !== "popup-qa-container" && child.className !== "qa-upper-display") {
              child.style.display = "";
            }
          });
        }
      }
      hideTranslatePopup();
      if (!hasUserSelection && !keepHighlight) {
        currentWord = null;
        anchorExitPoint = null;
        removeHighlight();
      }
      clearQAContext();
    }
    function renderDashedBorderOverlay(range, color = "#888") {
      if (!highlightOverlay || !range) return;
      highlightOverlay.textContent = "";
      const fragments = buildDashedBorderFragments(range.getClientRects(), {
        pad: 2,
        scrollX: window.scrollX,
        scrollY: window.scrollY
      });
      if (fragments.length === 0) {
        highlightOverlay.style.display = "none";
        return;
      }
      for (const frag of fragments) {
        const box = document.createElement("div");
        box.style.cssText = [
          "position: absolute",
          "pointer-events: none",
          "box-sizing: border-box",
          `top: ${frag.top}px`,
          `left: ${frag.left}px`,
          `width: ${frag.width}px`,
          `height: ${frag.height}px`,
          `border-top: 1.5px dashed ${color}`,
          `border-bottom: 1.5px dashed ${color}`,
          `border-left: ${frag.openLeft ? "none" : `1.5px dashed ${color}`}`,
          `border-right: ${frag.openRight ? "none" : `1.5px dashed ${color}`}`,
          `border-radius: ${frag.borderRadius}`
        ].join("; ");
        highlightOverlay.appendChild(box);
      }
      highlightOverlay.style.display = "block";
    }
    function renderJyutfontHighlightOverlay(range, paint) {
      if (!jyutfontHlHost || !jyutfontHlRoot || !range) return;
      jyutfontHlRoot.textContent = "";
      const fragments = buildJyutfontHighlightFragments(range.getClientRects(), {
        scrollX: window.scrollX,
        scrollY: window.scrollY
      });
      if (fragments.length === 0) {
        jyutfontHlHost.style.display = "none";
        return;
      }
      jyutfontHlHost.style.mixBlendMode = paint.blendMode || "multiply";
      for (const frag of fragments) {
        const box = document.createElement("div");
        box.style.cssText = [
          "position: absolute",
          "pointer-events: none",
          "box-sizing: border-box",
          `top: ${frag.top}px`,
          `left: ${frag.left}px`,
          `width: ${frag.width}px`,
          `height: ${frag.height}px`,
          `background: ${paint.background || "transparent"}`,
          "border-radius: 0"
        ].join("; ");
        if (paint.underlineStyle && paint.underlineStyle !== "none" && paint.underlineColor) {
          const uline = document.createElement("div");
          const bottomPx = paint.underlineBottomPx ?? 2.5;
          const thickPx = paint.underlineHeightPx ?? 1.5;
          if (paint.underlineStyle === "solid") {
            uline.style.cssText = `position: absolute; left: 0; right: 0; bottom: ${bottomPx}px; height: ${thickPx}px; background: ${paint.underlineColor};`;
          } else {
            uline.style.cssText = `position: absolute; left: 0; right: 0; bottom: ${bottomPx}px; height: 0; border-bottom: ${thickPx}px ${paint.underlineStyle} ${paint.underlineColor};`;
          }
          box.appendChild(uline);
        }
        jyutfontHlRoot.appendChild(box);
      }
      jyutfontHlHost.style.display = "block";
    }
    let activeRubyHighlightName = null;
    function highlightText(textNode, offset, result, endTarget = null) {
      try {
        removeHighlight();
        const length = result.length;
        const endNode = endTarget && endTarget.node || textNode;
        const end = endTarget ? endTarget.offset : Math.min(offset + length, textNode.textContent.length);
        const originalText = endNode === textNode ? textNode.textContent.substring(offset, end) : result.word;
        const range = document.createRange();
        range.setStart(textNode, offset);
        range.setEnd(endNode, end);
        currentRange = range;
        const hasCustomHighlights = typeof CSS !== "undefined" && !!CSS.highlights;
        const safeToMutateCrossNode = endNode === textNode || endNode.parentNode === textNode.parentNode;
        if (!hasCustomHighlights && !safeToMutateCrossNode) {
          range.setEnd(textNode, Math.min(offset + length, textNode.textContent.length));
        }
        if (popupDisplayStyle === "ruby" && hasCustomHighlights) {
          const activeRubyStyle = rubyHoverStyle || "ruby-red";
          const shortKey = activeRubyStyle.replace(/^ruby-/, "") || "red";
          const onDarkBg = isElementOnDarkBackground(textNode.parentElement);
          if (isJyutfontActive()) {
            const tabPal = resolveRubyTabPalette(activeRubyStyle, onDarkBg);
            const blendMode = onDarkBg ? "screen" : "multiply";
            if (activeRubyStyle === "ruby-border") {
              renderDashedBorderOverlay(range, tabPal.rule);
            } else if (activeRubyStyle === "ruby-underline") {
              renderJyutfontHighlightOverlay(range, {
                blendMode,
                background: "transparent",
                underlineStyle: "dashed",
                underlineColor: tabPal.rule,
                underlineBottomPx: 2.5,
                underlineHeightPx: 1.5
              });
            } else {
              renderJyutfontHighlightOverlay(range, {
                blendMode,
                background: tabPal.wash,
                underlineStyle: rubyRtBackground === "tab" ? "double" : "solid",
                underlineColor: tabPal.rule,
                underlineBottomPx: rubyRtBackground === "tab" ? 1.5 : 2.5,
                underlineHeightPx: rubyRtBackground === "tab" ? 2.5 : 1.5
              });
            }
          } else {
            const suffix = onDarkBg ? "-dark" : "";
            const modePrefix = rubyRtBackground === "tab" ? "jyutping-ruby-tab-" : "jyutping-ruby-ink-";
            const hlName = `${modePrefix}${shortKey}${suffix}`;
            CSS.highlights.set(hlName, new Highlight(range));
            activeRubyHighlightName = hlName;
            if (activeRubyStyle === "ruby-border") {
              const borderCol = resolveRubyTabPalette(activeRubyStyle, onDarkBg).rule;
              renderDashedBorderOverlay(range, borderCol);
            }
          }
        } else if (popupDisplayStyle === "ruby") {
          const activeRubyStyle = rubyHoverStyle || "ruby-red";
          const onDarkBg = isElementOnDarkBackground(textNode.parentElement);
          const wrapper = document.createElement("ruby");
          wrapper.className = "jyutping-hover-ruby hl-" + activeRubyStyle;
          if (rubyRtBackground === "tab") {
            wrapper.classList.add("tab-bg");
            const tabPal = resolveRubyTabPalette(activeRubyStyle, onDarkBg);
            wrapper.style.setProperty("--ruby-tab-wash", tabPal.wash, "important");
            wrapper.style.setProperty("--ruby-tab-rule", tabPal.rule, "important");
          } else if (rubyRtBackground === "solid") {
            wrapper.classList.add("with-bg");
          } else if (rubyRtBackground === "fade") {
            wrapper.classList.add("fade-bg");
          }
          if (onDarkBg) {
            wrapper.classList.add("dark-bg");
          }
          wrapper.dataset.originalText = originalText;
          wrapper.dataset.word = result.word;
          wrapper.appendChild(document.createTextNode(originalText));
          range.deleteContents();
          range.insertNode(wrapper);
          highlightSpans.push(wrapper);
          currentRange = document.createRange();
          currentRange.selectNodeContents(wrapper);
          if (activeRubyStyle === "ruby-border") {
            const borderCol = resolveRubyTabPalette(activeRubyStyle, onDarkBg).rule;
            renderDashedBorderOverlay(currentRange, borderCol);
          }
        } else if (hasCustomHighlights) {
          const styleKey = highlightStyle || "yellow";
          if (styleKey === "border-dashed") {
            renderDashedBorderOverlay(range, "#888");
          } else if (isJyutfontActive()) {
            const onDark = isElementOnDarkBackground(textNode.parentElement);
            const { edition } = resolveEffectivePopupTheme(textNode.parentElement);
            const lightUnderline = paperPalette(edition, "light").highlightUnderline;
            const darkUnderline = paperPalette(edition, "dark").highlightUnderline;
            renderJyutfontHighlightOverlay(
              range,
              resolveJyutfontHighlightPaint({ styleKey, onDark, lightUnderline, darkUnderline })
            );
          } else {
            const highlight = new Highlight(range);
            const onDark = styleKey === "yellow" && isElementOnDarkBackground(textNode.parentElement);
            CSS.highlights.set(`jyutping-highlight-${styleKey}${onDark ? "-dark" : ""}`, highlight);
          }
        } else {
          const wrapper = document.createElement("span");
          wrapper.className = "jyutping-highlight hl-" + (highlightStyle || "yellow");
          range.surroundContents(wrapper);
          highlightSpans.push(wrapper);
          currentRange = document.createRange();
          currentRange.selectNodeContents(wrapper);
        }
      } catch (e) {
        console.log("Highlight failed:", e);
        try {
          const range = document.createRange();
          range.setStart(textNode, offset);
          range.setEnd(textNode, Math.min(offset + result.length, textNode.textContent.length));
          currentRange = range;
        } catch (e2) {
          console.log("Fallback range also failed:", e2);
        }
      }
    }
    function removeHighlight() {
      if (typeof CSS !== "undefined" && CSS.highlights) {
        CSS.highlights.delete("jyutping-highlight");
        CSS.highlights.delete("jyutping-highlight-yellow");
        CSS.highlights.delete("jyutping-highlight-yellow-dark");
        CSS.highlights.delete("jyutping-highlight-blue");
        CSS.highlights.delete("jyutping-highlight-red");
        CSS.highlights.delete("jyutping-highlight-green");
        CSS.highlights.delete("jyutping-highlight-gray");
        CSS.highlights.delete("jyutping-highlight-underline-dashed");
        CSS.highlights.delete("jyutping-highlight-border-dashed");
        if (activeRubyHighlightName) {
          CSS.highlights.delete(activeRubyHighlightName);
          activeRubyHighlightName = null;
        }
      }
      if (highlightOverlay) {
        highlightOverlay.textContent = "";
        highlightOverlay.style.display = "none";
      }
      if (jyutfontHlRoot && jyutfontHlHost) {
        jyutfontHlRoot.textContent = "";
        jyutfontHlHost.style.display = "none";
      }
      highlightSpans.forEach((span) => {
        if (span && span.parentNode) {
          const parent = span.parentNode;
          if (span.tagName === "RUBY") {
            const originalText = span.dataset.originalText || span.textContent.replace(/[a-zA-Z0-9\u200A]+/g, "");
            const textNode = document.createTextNode(originalText);
            parent.insertBefore(textNode, span);
          } else {
            while (span.firstChild) {
              parent.insertBefore(span.firstChild, span);
            }
          }
          parent.removeChild(span);
          parent.normalize();
        }
      });
      highlightSpans = [];
      if (highlightedRubyElement) {
        highlightedRubyElement.classList.remove("jyutping-highlight", "jyutping-clicked-hover", "jhk-feitsui-ruby-active");
        highlightedRubyElement.classList.remove("hl-yellow", "hl-blue", "hl-red", "hl-green", "hl-gray", "hl-underline-dashed", "hl-border-dashed");
        highlightedRubyElement = null;
      }
      currentRange = null;
    }
    function findTranslatableBlock(x, y) {
      let el = document.elementFromPoint(x, y);
      if (!el) return null;
      if (el.closest("#cantonese-popup-dict, #cantonese-translate-popup, .jyutping-cantonese-trans, [data-jhk-tg-ui]")) return null;
      if (isEditableElement(el)) return null;
      const BLOCK_TAGS = /* @__PURE__ */ new Set([
        "P",
        "LI",
        "BLOCKQUOTE",
        "H1",
        "H2",
        "H3",
        "H4",
        "H5",
        "H6",
        "DD",
        "DT",
        "FIGCAPTION",
        "TD",
        "TH",
        "ARTICLE",
        "SECTION",
        "DIV",
        "PRE"
      ]);
      let node = el;
      while (node && node !== document.body && node.nodeType === 1) {
        const disp = window.getComputedStyle(node).display;
        const isBlock = BLOCK_TAGS.has(node.tagName) || /block|list-item|table-cell|flow-root/.test(disp);
        if (isBlock && node.textContent.trim().length > 0) return node;
        node = node.parentElement;
      }
      return null;
    }
    function translateBlockElement(block, { toggleIfExisting = false, fromFullPage = false, onSettled } = {}) {
      if (!block || !block.isConnected) {
        if (typeof onSettled === "function") onSettled();
        return false;
      }
      const existingId = block.getAttribute("data-jyutping-trans-id");
      if (existingId) {
        if (toggleIfExisting) {
          removeBlockTranslation(block);
        }
        if (typeof onSettled === "function") onSettled();
        return false;
      }
      const container = document.createElement("div");
      const ALLOWED_INLINE_TAGS = /* @__PURE__ */ new Set(["span", "a", "b", "strong", "i", "em", "sup", "sub", "font", "ruby", "rt", "br", "label", "time", "mark", "q", "cite", "code"]);
      let hasTextContent = false;
      for (const child of block.childNodes) {
        if (child.nodeType === 3) {
          if (child.textContent.trim()) hasTextContent = true;
          container.appendChild(child.cloneNode(true));
        } else if (child.nodeType === 1) {
          const tag = child.tagName.toLowerCase();
          if (ALLOWED_INLINE_TAGS.has(tag)) {
            if (child.textContent.trim()) hasTextContent = true;
            container.appendChild(child.cloneNode(true));
          }
        }
      }
      const html = container.innerHTML;
      const tempContainer = container.cloneNode(true);
      tempContainer.querySelectorAll("br").forEach((br) => br.replaceWith("\\n"));
      const textContent = tempContainer.textContent.trim();
      if (!html || !hasTextContent) {
        if (typeof onSettled === "function") onSettled();
        return false;
      }
      const id = ++paraTransSeq;
      const hasComplexMedia = !!block.querySelector('video, iframe, [data-module-type="video"], [class*="video"]');
      const isReplaceMode = paragraphTransMode === "replace" && !hasComplexMedia;
      ensureSimplifiedCharMapLoaded().catch(() => {
      });
      const plan = resolveParagraphTranslationPlan(textContent, {
        uiLang: currentLang,
        zhScript: zhScriptSetting,
        contrastTargetLang: contrastTargetLangSetting,
        toSimplified: lyricToSimplified
      });
      const translationEl = createTranslationPlaceholder(block);
      block.setAttribute("data-jyutping-trans-id", String(id));
      pendingParaTrans.set(id, {
        block,
        translationEl,
        isReplaceMode,
        sourceText: textContent,
        plan,
        fromFullPage,
        onSettled
      });
      chrome.runtime.sendMessage({
        action: "aiTranslateParagraph",
        id,
        html,
        textContent,
        direction: plan.effectiveDirection,
        sourceLang: plan.sourceLang,
        targetLang: plan.targetLang
      });
      return true;
    }
    function translateBlockAtPoint(x, y) {
      if (x === 0 && y === 0) return;
      const block = findTranslatableBlock(x, y);
      if (!block) return;
      translateBlockElement(block, { toggleIfExisting: true });
    }
    function pumpFullPageTransQueue() {
      if (!isFullPageTransActive || !isEnabled) return;
      while (fullPageInFlight < FULL_PAGE_MAX_CONCURRENCY && fullPageQueue.length > 0) {
        const nextBlock = fullPageQueue.shift();
        if (!nextBlock || !nextBlock.isConnected || nextBlock.hasAttribute("data-jyutping-trans-id")) {
          continue;
        }
        fullPageInFlight++;
        const started = translateBlockElement(nextBlock, {
          toggleIfExisting: false,
          fromFullPage: true,
          onSettled: () => {
            fullPageInFlight = Math.max(0, fullPageInFlight - 1);
            pumpFullPageTransQueue();
          }
        });
        if (!started) {
          fullPageInFlight = Math.max(0, fullPageInFlight - 1);
        }
      }
    }
    function registerFullPageBlocks(rootEl) {
      if (!isFullPageTransActive || !rootEl) return;
      const blocks = collectFullPageTranslatableBlocks(rootEl);
      for (const block of blocks) {
        if (fullPageObservedBlocks.has(block)) continue;
        fullPageObservedBlocks.add(block);
        if (fullPageIntersectionObserver) {
          fullPageIntersectionObserver.observe(block);
        } else {
          fullPageQueue.push(block);
        }
      }
      pumpFullPageTransQueue();
    }
    function startFullPageTranslation({ silent = false } = {}) {
      if (!isEnabled) return;
      isFullPageTransActive = true;
      fullPageObservedBlocks = /* @__PURE__ */ new WeakSet();
      fullPageDwellTimers = /* @__PURE__ */ new WeakMap();
      fullPageQueue = [];
      fullPageInFlight = 0;
      if (typeof IntersectionObserver !== "undefined") {
        fullPageIntersectionObserver = new IntersectionObserver(
          (entries) => {
            if (!isFullPageTransActive) return;
            for (const entry of entries) {
              const block = entry.target;
              if (entry.isIntersecting) {
                const prev = fullPageDwellTimers.get(block);
                if (prev) clearTimeout(prev);
                const t = setTimeout(() => {
                  fullPageDwellTimers.delete(block);
                  if (!isFullPageTransActive || !block.isConnected) return;
                  if (!block.hasAttribute("data-jyutping-trans-id") && !fullPageQueue.includes(block)) {
                    fullPageQueue.push(block);
                    pumpFullPageTransQueue();
                  }
                }, 120);
                fullPageDwellTimers.set(block, t);
              } else {
                const prev = fullPageDwellTimers.get(block);
                if (prev) {
                  clearTimeout(prev);
                  fullPageDwellTimers.delete(block);
                }
              }
            }
          },
          { rootMargin: "160px 0px 160px 0px", threshold: 0.05 }
        );
      }
      registerFullPageBlocks(document.body);
      fullPageMutationObserver = new MutationObserver((mutations) => {
        if (!isFullPageTransActive) return;
        let hasNewElements = false;
        for (const m of mutations) {
          if (m.type !== "childList") continue;
          for (const n of m.addedNodes) {
            if (n.nodeType !== 1) continue;
            if (n.classList && n.classList.contains("jyutping-cantonese-trans")) continue;
            if (n.id === "jyutping-toast-container" || n.id === "jyutping-shadow-host") continue;
            hasNewElements = true;
            break;
          }
          if (hasNewElements) break;
        }
        if (hasNewElements) {
          clearTimeout(fullPageMutationTimer);
          fullPageMutationTimer = setTimeout(() => {
            if (isFullPageTransActive && document.body) {
              registerFullPageBlocks(document.body);
            }
          }, 450);
        }
      });
      if (document.body) {
        fullPageMutationObserver.observe(document.body, { childList: true, subtree: true });
      }
      if (!silent) {
        const isHans = currentLang === "zh-CN" || currentLang === "zh-Hans";
        showToast(
          isHans ? "已开启全文自动翻译（随滚动加载）" : "已開啟全文自動翻譯（隨滾動載入）",
          2e3,
          "success"
        );
      }
    }
    function stopFullPageTranslation({ silent = false } = {}) {
      isFullPageTransActive = false;
      fullPageQueue = [];
      fullPageInFlight = 0;
      if (fullPageIntersectionObserver) {
        fullPageIntersectionObserver.disconnect();
        fullPageIntersectionObserver = null;
      }
      if (fullPageMutationObserver) {
        fullPageMutationObserver.disconnect();
        fullPageMutationObserver = null;
      }
      clearTimeout(fullPageMutationTimer);
      document.querySelectorAll("[data-jyutping-trans-id]").forEach((block) => {
        removeBlockTranslation(block);
      });
      if (!silent) {
        const isHans = currentLang === "zh-CN" || currentLang === "zh-Hans";
        showToast(isHans ? "已关闭全文自动翻译" : "已關閉全文自動翻譯", 1800, "error");
      }
    }
    function refreshFullPageTranslation() {
      if (!isFullPageTransActive) return;
      stopFullPageTranslation({ silent: true });
      startFullPageTranslation({ silent: true });
    }
    function toggleFullPageTranslation(trigger = "unknown") {
      if (!isEnabled) return;
      if (isFullPageTransActive) {
        stopFullPageTranslation();
      } else {
        trackContentEvent("full_page_translate", {
          mode: paragraphTransMode || "contrast",
          trigger: trigger || "unknown"
        });
        startFullPageTranslation();
      }
    }
    function createTranslationPlaceholder(block) {
      const loadingText = paragraphTransEngine === "bing" ? "使用 Bing 翻译" : "使用 AI 翻译";
      const clone = document.createElement("span");
      clone.style.display = "inline-block";
      clone.style.marginLeft = "8px";
      clone.style.fontSize = "0.95em";
      clone.classList.add("jyutping-cantonese-trans", "notranslate", "jyutping-loading-container");
      clone.setAttribute("translate", "no");
      clone.innerHTML = `<span class="jyutping-cantonese-trans-loading"><span class="jyutping-loading-spinner"></span>${loadingText}</span>`;
      let insertBeforeNode = null;
      const childNodes = Array.from(block.childNodes);
      for (let i = childNodes.length - 1; i >= 0; i--) {
        const node = childNodes[i];
        if (node.nodeType === 3 && node.textContent.trim().length > 0) break;
        if (node.nodeType === 1) {
          const tag = node.tagName.toLowerCase();
          if (["span", "a", "sup", "sub", "strong", "em", "b", "i", "font"].includes(tag)) break;
        }
        insertBeforeNode = node;
      }
      if (insertBeforeNode) {
        block.insertBefore(clone, insertBeforeNode);
      } else {
        block.appendChild(clone);
      }
      return clone;
    }
    function removeBlockTranslation(block) {
      const id = block.getAttribute("data-jyutping-trans-id");
      block.removeAttribute("data-jyutping-trans-id");
      const origDisplay = block.getAttribute("data-jyutping-original-display");
      if (origDisplay !== null) {
        block.style.display = origDisplay;
        block.removeAttribute("data-jyutping-original-display");
      }
      if (id && pendingParaTrans.has(Number(id))) {
        const entry = pendingParaTrans.get(Number(id));
        if (entry.translationEl && entry.translationEl.parentNode) entry.translationEl.remove();
        pendingParaTrans.delete(Number(id));
        return;
      }
      const sib = block.nextElementSibling;
      if (sib && sib.classList.contains("jyutping-cantonese-trans")) sib.remove();
      const child = block.querySelector(":scope > .jyutping-cantonese-trans");
      if (child) child.remove();
    }
    function applyParagraphTranslation(id, success, payloadHtml, error, isPlainText = false) {
      const entry = pendingParaTrans.get(id);
      if (!entry) return;
      pendingParaTrans.delete(id);
      const { block, translationEl, isReplaceMode } = entry;
      const finishSettled = () => {
        if (typeof entry.onSettled === "function") entry.onSettled();
      };
      if (!translationEl || !translationEl.parentNode) {
        if (block) block.removeAttribute("data-jyutping-trans-id");
        finishSettled();
        return;
      }
      if (success && payloadHtml) {
        let finalTargetEl = translationEl;
        if (isReplaceMode) {
          const tag = block.tagName;
          let replaceClone;
          if (tag === "TD" || tag === "TH" || tag === "LI" || tag === "DT" || tag === "DD") {
            replaceClone = document.createElement("div");
          } else {
            replaceClone = block.cloneNode(false);
          }
          replaceClone.classList.add("jyutping-cantonese-trans", "notranslate", "jyutping-cantonese-trans-replace");
          replaceClone.setAttribute("translate", "no");
          replaceClone.removeAttribute("id");
          replaceClone.removeAttribute("data-jyutping-trans-id");
          block.setAttribute("data-jyutping-original-display", block.style.display || "");
          block.style.display = "none";
          if (block.nextSibling) {
            block.parentNode.insertBefore(replaceClone, block.nextSibling);
          } else {
            block.parentNode.appendChild(replaceClone);
          }
          translationEl.remove();
          finalTargetEl = replaceClone;
        } else {
          finalTargetEl.classList.remove("jyutping-loading-container");
          finalTargetEl.innerHTML = "";
          finalTargetEl.style.display = "block";
          finalTargetEl.style.marginTop = "6px";
          finalTargetEl.style.paddingTop = "6px";
          finalTargetEl.style.marginLeft = "0";
        }
        if (isPlainText) {
          finalTargetEl.textContent = payloadHtml;
          finalTargetEl.style.whiteSpace = "pre-wrap";
        } else {
          finalTargetEl.innerHTML = sanitizeTranslatedHtml(payloadHtml);
        }
        const translatedPlainText = finalTargetEl.textContent.trim();
        const speakSourceCantonese = entry.plan?.speakSide === "source";
        const speakerIcon = document.createElement("button");
        speakerIcon.type = "button";
        speakerIcon.className = "jyutping-speaker-btn";
        speakerIcon.innerHTML = `
        <svg class="tts-speaker-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
          <path class="tts-wave tts-wave-1" d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>
          <path class="tts-wave tts-wave-2" d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>
        </svg>
      `;
        speakerIcon.title = speakSourceCantonese ? "朗讀粵語原文" : "朗讀粵語譯文";
        speakerIcon.addEventListener("mousedown", (e) => {
          e.preventDefault();
          e.stopPropagation();
        });
        speakerIcon.addEventListener("click", (e) => {
          e.stopPropagation();
          e.preventDefault();
          const textToSpeak = (speakSourceCantonese ? entry.sourceText : translatedPlainText || "").trim();
          if (textToSpeak) {
            speakCantonese(textToSpeak, speakerIcon);
          }
        });
        finalTargetEl.appendChild(speakerIcon);
        finishSettled();
      } else {
        translationEl.remove();
        if (block) block.removeAttribute("data-jyutping-trans-id");
        if (!entry.fromFullPage) {
          showToast("粵語翻譯失敗：" + (error || "未知錯誤"));
        }
        finishSettled();
      }
    }
    function reEnableHover() {
      if (typeof resetHoverGuardsHook === "function") resetHoverGuardsHook();
      popupLifecycle.notifyHidden();
      loadDictionary();
    }
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
      if (request.action === "toggleEnabled") {
        isEnabled = request.enabled;
        if (isEnabled) reEnableHover();
        if (feitsuiEnhancer) feitsuiEnhancer.setEnabled(isEnabled);
        if (telegramEnhancer) telegramEnhancer.setEnabled(isEnabled);
        if (!isEnabled) {
          hidePopup();
          if (isFullPageRubyActive) deactivateAllFullPageRuby();
          if (isFullPageTransActive) stopFullPageTranslation({ silent: true });
        } else {
          if (isFullPageRubyActive) {
            activateCurrentFullPageRuby();
          }
        }
      } else if (request.action === "changeFullPageRubyEngine") {
        applyFullPageRubyEngineChange(request.engine);
      } else if (request.action === "changeToneDisplayStyle") {
        toneDisplayStyle = request.style || "normal";
        setJyutfontToneStyle(toneDisplayStyle);
      } else if (request.action === "changeHoverModifier") {
        hoverModifier = request.modifier;
        if (popupDisplayStyle === "full" && hoverModifier !== "none" && popup && !isMouseOverPopup) {
          hidePopup();
        }
      } else if (request.action === "changeCompactExpandKey") {
        compactExpandKey = request.key || "none";
      } else if (request.action === "changeDisplayMode") {
        displayMode = request.mode;
      } else if (request.action === "changeToneStyle") {
        toneStyle = request.style;
      } else if (request.action === "changePopupDisplayStyle") {
        popupDisplayStyle = request.style;
      } else if (request.action === "changePopupAlign") {
        popupAlign = request.align === "center" ? "center" : "left";
        if (isFullPopupVisible()) positionFullPopup();
      } else if (request.action === "changeCompactExpandBtn") {
        compactExpandBtn = request.enabled;
      } else if (request.action === "changeEnableSubwordsFlyout") {
        enableSubwordsFlyout = request.enabled !== false;
      } else if (request.action === "changeRubyRtBackground") {
        rubyRtBackground = normalizeRubyRtBackground(request.value);
      } else if (request.action === "changeHighlightStyle") {
        if (request.style && request.style.startsWith("ruby-")) {
          rubyHoverStyle = request.style;
        } else {
          highlightStyle = request.style;
        }
      } else if (request.action === "changePopupTheme") {
        popupTheme = normalizeThemeSettings({ popupTheme: request.theme, popupThemeVersion: 2 }).popupTheme;
        applyPopupTheme();
      } else if (request.action === "changePopupThemeMode") {
        popupThemeMode = request.mode;
        if (request.surface) popupSurface = request.surface === "dark" ? "dark" : "light";
        applyPopupTheme();
      } else if (request.action === "changePopupThemeDayStart") {
        popupThemeDayStart = request.val;
        applyPopupTheme();
      } else if (request.action === "changePopupThemeNightStart") {
        popupThemeNightStart = request.val;
        applyPopupTheme();
      } else if (request.action === "changeCustomFont") {
        if (request.customZhFont !== void 0) customZhFont = request.customZhFont;
        if (request.customEnFont !== void 0) {
          customEnFont = request.customEnFont;
          if (rubyTextStyle !== "dictionary") {
            if (customEnFont) {
              document.documentElement.style.setProperty("--jyutping-rt-font", customEnFont, "important");
            } else {
              document.documentElement.style.removeProperty("--jyutping-rt-font");
            }
          }
        }
        applyPopupTheme();
      } else if (request.action === "changeTtsEnabled") {
        ttsEnabled = request.ttsEnabled;
        if (ttsEnabled) attachAudioUnlockListeners();
        else releaseAudioContext();
      } else if (request.action === "changeTtsEngine") {
        ttsEngine = request.ttsEngine;
      } else if (request.action === "changeEdgeTtsUrl") {
        edgeTtsUrl = request.edgeTtsUrl;
      } else if (request.action === "changeEdgeTtsMode") {
        edgeTtsMode = request.edgeTtsMode;
      } else if (request.action === "changeAzureTtsKey") {
        azureTtsKey = request.azureTtsKey;
      } else if (request.action === "changeAzureTtsRegion") {
        azureTtsRegion = request.azureTtsRegion;
      } else if (request.action === "changeAzureTtsVoice") {
        azureTtsVoice = request.azureTtsVoice;
      } else if (request.action === "changeTtsRate") {
        ttsRate = request.ttsRate;
      } else if (request.action === "changeTransLangs") {
        transLangs = request.transLangs;
      } else if (request.action === "changeTransLang") {
        let tls = request.transLang;
        if (tls === "both") transLangs = ["zh-Hans", "en"];
        else if (tls === "mandarin") transLangs = ["zh-Hans"];
        else if (tls === "english") transLangs = ["en"];
      } else if (request.action === "changeTransTrigger") {
        transTrigger = request.transTrigger;
      } else if (request.action === "changeTransHoverEngine") {
        transHoverEngine = request.transHoverEngine;
      } else if (request.action === "changeEnableAutoTranslateYueDefs") {
        enableAutoTranslateYueDefs = request.enableAutoTranslateYueDefs === true;
      } else if (request.action === "changeAutoTranslateYueDefsEngine") {
        autoTranslateYueDefsEngine = request.autoTranslateYueDefsEngine;
      } else if (request.action === "changeYueDefDisplayMode") {
        yueDefDisplayMode = request.yueDefDisplayMode || "expand";
      } else if (request.action === "ttsFailed") {
        handleCloudTtsFailed(request);
      } else if (request.action === "playAudio") {
        const rawAudioData = request.audioData;
        if (!rawAudioData) {
          console.warn("[Content] playAudio received empty audioData");
          return;
        }
        const audioSrc = rawAudioData.startsWith("data:") ? createBlobUrlFromDataUri(rawAudioData) : rawAudioData;
        if (pendingTtsText) {
          if (ttsCache.size >= TTS_CACHE_MAX) {
            const firstKey = ttsCache.keys().next().value;
            const oldAudioSrc = ttsCache.get(firstKey);
            if (oldAudioSrc && oldAudioSrc.startsWith("blob:")) {
              URL.revokeObjectURL(oldAudioSrc);
            }
            ttsCache.delete(firstKey);
          }
          ttsCache.set(pendingTtsText, audioSrc);
          pendingTtsText = "";
        }
        if (request.sessionId && request.sessionId !== currentAudioSessionId) {
          return;
        }
        if (pendingTtsSessionId !== -1 && pendingTtsSessionId !== currentAudioSessionId) {
          return;
        }
        const sessionId = request.sessionId || (pendingTtsSessionId !== -1 ? pendingTtsSessionId : ++currentAudioSessionId);
        pendingTtsSessionId = -1;
        pendingTtsFallback = null;
        stopActiveAudioNodes();
        try {
          const ctx = unlockAudioContext();
          let abPromise;
          if (rawAudioData && rawAudioData.startsWith("data:")) {
            const ab = base64ToArrayBuffer(rawAudioData);
            if (ab) {
              abPromise = Promise.resolve(ab);
            } else {
              abPromise = fetch(audioSrc).then((res) => res.arrayBuffer());
            }
          } else {
            abPromise = fetch(audioSrc).then((res) => res.arrayBuffer());
          }
          abPromise.then((ab) => ctx.decodeAudioData(ab.slice(0))).then((audioBuffer) => {
            if (sessionId !== currentAudioSessionId) return;
            const source = ctx.createBufferSource();
            source.buffer = audioBuffer;
            connectNormalized(ctx, source, audioBuffer);
            source.onended = () => {
              releaseSourceChain(source);
              if (sessionId === currentAudioSessionId) {
                stopSpeakerAnimation();
                const idx = activeAudioSourceNodes.indexOf(source);
                if (idx !== -1) activeAudioSourceNodes.splice(idx, 1);
              }
            };
            activeAudioSourceNodes.push(source);
            source.start(0);
            onPlaybackActuallyStarted(audioBuffer.duration);
          }).catch((err) => {
            console.warn("[Content] Web Audio decode failed, falling back to HTML Audio:", err);
            playHtmlAudioFallback(audioSrc, sessionId);
          });
        } catch (err) {
          console.warn("[Content] Web Audio failed, falling back to HTML Audio:", err);
          playHtmlAudioFallback(audioSrc, sessionId);
        }
      } else if (request.action === "translateResult") {
        if (request.success) {
          let trans = request.translations;
          if (!trans && (request.mandarin || request.english)) {
            trans = {};
            if (request.mandarin) trans["zh-Hans"] = request.mandarin;
            if (request.english) trans["en"] = request.english;
          }
          showTranslatePopup(null, trans, false);
        } else {
          showTranslatePopup(null, { "zh-Hans": "❌ " + request.error }, false);
          showToast("翻譯失敗: " + request.error);
        }
      } else if (request.action === "aiTranslateResult") {
        if (request.success) {
          showAiResult(request.word, request.explanation, activeQAContext.targetRect);
          if (activeQAContext.word === request.word) {
            activeQAContext.originalTranslation = request.explanation;
          }
        } else {
          showAiResult(request.word, "❌ " + request.error, activeQAContext.targetRect);
          if (activeQAContext.word === request.word) {
            activeQAContext.originalTranslation = "❌ " + request.error;
          }
        }
      } else if (request.action === "changeAiEnabled") {
        aiEnabled = request.aiEnabled;
      } else if (request.action === "toggleRuby") {
        console.log("[Content] Received toggleRuby message from background");
        toggleRubyAnnotations(request.trigger || "unknown");
      } else if (request.action === "toggleFullTranslate") {
        toggleFullPageTranslation(request.trigger || "unknown");
      } else if (request.action === "addToWordbook") {
        const text = (request.text || "").trim();
        if (text) {
          const entry = dictionary && dictionary[text];
          const reading = currentActiveReading && currentActiveReading.word === text ? currentActiveReading : null;
          const fallbackJp = entry ? getEffectiveEntryJyutping(text, entry) : "";
          addWord({
            character: wordbookKeyOf(text, entry),
            simplified: entry ? entry.simplified : text,
            jyutping: reading ? reading.jyutping : fallbackJp,
            yale: reading ? reading.yale || jyutpingToYale(reading.jyutping) : jyutpingToYale(fallbackJp),
            english: reading ? reading.english || [] : entry ? localizeLegacyForDisplay(entry).english || [] : [],
            sourceUrl: window.location.href,
            sourceTitle: document.title,
            entry_id: entry && entry.entries && entry.entries[0] ? entry.entries[0].id : null
          }).then((result) => {
            if (result.isNew) {
              trackContentEvent("wordbook_action", { action: "add", source: "context_menu" });
              showToast(pt("wordbookSaved"), 1500, "success");
            } else {
              showToast(pt("wordbookExists"), 1500, "success");
            }
          }).catch(() => {
            showToast(pt("wordbookSaveFailed"), 1500, "error");
          });
        }
      } else if (request.action === "ttsEnded") {
        stopSpeakerAnimation();
      } else if (request.action === "aiTranslateParagraphResult") {
        applyParagraphTranslation(request.id, request.success, request.html, request.error, request.isPlainText);
      } else if (request.action === "changeParagraphTransKey") {
        paragraphTransKey = request.paragraphTransKey || "off";
      } else if (request.action === "changeParagraphTransMode") {
        paragraphTransMode = request.paragraphTransMode || "below";
        if (telegramEnhancer) telegramEnhancer.refreshTranslations();
        if (isFullPageTransActive) refreshFullPageTranslation();
      } else if (request.action === "updateParagraphTransEngine") {
        paragraphTransEngine = request.paragraphTransEngine || "bing";
        if (telegramEnhancer) telegramEnhancer.refreshTranslations();
        if (isFullPageTransActive) refreshFullPageTranslation();
      } else if (request.action === "aiTranslateSentenceLangResult") {
        let row = null;
        if (translatePopup && translatePopup.style.display !== "none") {
          row = translatePopup.querySelector(`.translate-row[data-key="${request.key}"]`);
        }
        if (!row && popup && popup.style.display !== "none") {
          row = popup.querySelector(`.translate-row[data-key="${request.key}"]`);
        }
        if (row) {
          const textEl = row.querySelector(".translate-text");
          const labelEl = row.querySelector(".translate-label");
          if (textEl) {
            if (request.success) {
              textEl.textContent = request.translation;
              textEl.style.opacity = "1";
              if (labelEl) {
                let labelName = "AI";
                if (request.key === "zh-Hans") labelName = pt("mandarin");
                else if (request.key === "en") labelName = pt("english");
                else if (request.key === "ja") labelName = pt("japanese");
                else if (request.key === "ko") labelName = pt("korean");
                labelEl.textContent = labelName;
                labelEl.title = "點擊使用 Bing 重新翻譯";
                labelEl.classList.add("translate-label-ai");
              }
            } else {
              textEl.textContent = "❌ " + request.error;
              textEl.style.opacity = "1";
              if (labelEl) {
                labelEl.textContent = "錯誤";
                labelEl.title = "AI 翻譯失敗，點擊使用 Bing 重新翻譯";
                labelEl.style.cursor = "pointer";
              }
            }
          }
        }
      } else if (request.action === "bingTranslateSentenceLangResult") {
        let row = null;
        if (translatePopup && translatePopup.style.display !== "none") {
          row = translatePopup.querySelector(`.translate-row[data-key="${request.key}"]`);
        }
        if (!row && popup && popup.style.display !== "none") {
          row = popup.querySelector(`.translate-row[data-key="${request.key}"]`);
        }
        if (row) {
          const textEl = row.querySelector(".translate-text");
          const labelEl = row.querySelector(".translate-label");
          if (textEl) {
            if (request.success) {
              textEl.textContent = request.result;
              textEl.style.opacity = "1";
              if (labelEl) {
                if (request.key === "zh-Hans") labelEl.textContent = pt("mandarin");
                else if (request.key === "en") labelEl.textContent = pt("english");
                else if (request.key === "ja") labelEl.textContent = pt("japanese");
                else if (request.key === "ko") labelEl.textContent = pt("korean");
                labelEl.title = "點擊使用 AI 重新翻譯";
                labelEl.classList.remove("translate-label-ai");
              }
            } else {
              textEl.textContent = "❌ " + request.error;
              textEl.style.opacity = "1";
              if (labelEl) {
                labelEl.textContent = "錯誤";
                labelEl.title = "Bing 翻譯失敗，點擊使用 AI 重新翻譯";
                labelEl.style.cursor = "pointer";
              }
            }
          }
        }
      }
    });
    let isFullPageRubyActive = sessionStorage.getItem("jyutping_full_page_ruby") === "true";
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (isFullPageRubyActive) {
          toggleRubyAnnotations();
        }
      }
      if (e.key === "s" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        if (!currentWord) return;
        if (isEditableElement(document.activeElement) || hasEditableFocus()) return;
        if (!popup || popup.style.display === "none") return;
        e.preventDefault();
        e.stopPropagation();
        saveCurrentWordToWordbook();
      }
    });
    async function toggleRubyAnnotations(trigger = "unknown") {
      console.log("[Content] toggleRubyAnnotations called. isEnabled:", isEnabled, "isFullPageRubyActive:", isFullPageRubyActive, "engine:", fullPageRubyEngine);
      if (!isEnabled) {
        console.log("[Content] Extension is disabled, aborting toggle.");
        return;
      }
      if (isFullPageRubyActive) {
        isFullPageRubyActive = false;
        sessionStorage.setItem("jyutping_full_page_ruby", "false");
        console.log("Jyutping Full Page Ruby: OFF");
        deactivateAllFullPageRuby();
        showToast(tt("toastRubyDisabled"), 2e3, "error");
        return;
      }
      if (fullPageRubyEngine === "jyutfont") {
        const loaded = await enableJyutfontAnnotations({ toneStyle: toneDisplayStyle });
        if (!loaded) {
          showToast("粵拼字體載入失敗，請重試", 2e3, "error");
          return;
        }
        isFullPageRubyActive = true;
        sessionStorage.setItem("jyutping_full_page_ruby", "true");
        trackContentEvent("full_page_ruby", { engine: "jyutfont", trigger: trigger || "unknown" });
        console.log("[Content] Jyutping Full Page Font Mode: ON");
        showToast(tt("toastRubyEnabled"), 2e3, "success");
        return;
      }
      if (!dictionary || Object.keys(dictionary).length === 0 || !lyricSentenceReadingsSettled) {
        if (!dictionary || Object.keys(dictionary).length === 0) {
          showToast("正在加載粵語詞典，請稍候...", 1500);
        }
        await Promise.all([loadDictionary(), ensureSegmenterAssetsLoaded()]);
      }
      isFullPageRubyActive = true;
      trackContentEvent("full_page_ruby", { engine: "ruby", trigger: trigger || "unknown" });
      sessionStorage.setItem("jyutping_full_page_ruby", "true");
      console.log("[Content] Jyutping Full Page Ruby: ON");
      injectRubyAnnotations(document.body);
      startRubyObserver();
      showToast(tt("toastRubyEnabled"), 2e3, "success");
    }
    let rubyMutationTimer = null;
    let rubyMutationObserver = null;
    function startRubyObserver() {
      if (rubyMutationObserver) return;
      rubyMutationObserver = new MutationObserver((mutations) => {
        if (!isFullPageRubyActive) return;
        let shouldTrigger = false;
        for (const m of mutations) {
          if (m.type === "childList") {
            for (const node of m.addedNodes) {
              if (node.nodeType === Node.ELEMENT_NODE) {
                if (shouldSkipFullPageRubyElement(node)) continue;
                if (!CJK_CHAR_RE2.test(node.textContent || "")) continue;
                shouldTrigger = true;
                break;
              } else if (node.nodeType === Node.TEXT_NODE) {
                if (CJK_CHAR_RE2.test(node.textContent || "") && !shouldSkipFullPageRubyElement(node.parentElement)) {
                  shouldTrigger = true;
                  break;
                }
              }
            }
          } else if (m.type === "characterData") {
            if (CJK_CHAR_RE2.test(m.target.textContent || "") && !shouldSkipFullPageRubyElement(m.target.parentElement)) {
              shouldTrigger = true;
              break;
            }
          }
          if (shouldTrigger) break;
        }
        if (shouldTrigger) {
          clearTimeout(rubyMutationTimer);
          rubyMutationTimer = setTimeout(() => {
            if (isFullPageRubyActive) {
              injectRubyAnnotations(document.body);
            }
          }, 500);
        }
      });
      rubyMutationObserver.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true
      });
    }
    function stopRubyObserver() {
      if (rubyMutationObserver) {
        rubyMutationObserver.disconnect();
        rubyMutationObserver = null;
      }
      clearTimeout(rubyMutationTimer);
    }
    function removeRubyAnnotations(rootElement) {
      const rubies = rootElement.querySelectorAll("ruby.jyutping-ruby-injected");
      rubies.forEach((ruby) => {
        const wordText = ruby.dataset.word || "";
        if (wordText) {
          const textNode = document.createTextNode(wordText);
          if (ruby.parentNode) {
            ruby.parentNode.replaceChild(textNode, ruby);
          }
        }
      });
      const parents = rootElement.querySelectorAll(".jyutping-ruby-parent");
      parents.forEach((p) => {
        if (!p.querySelector("ruby.jyutping-ruby-injected")) {
          p.classList.remove("jyutping-ruby-parent");
          const originalLh = p.getAttribute("data-jp-original-lh");
          if (originalLh !== null) {
            if (originalLh === "") {
              p.style.removeProperty("line-height");
            } else {
              p.style.setProperty("line-height", originalLh);
            }
            p.removeAttribute("data-jp-original-lh");
          }
        }
      });
      const expandedAncestors = rootElement.querySelectorAll(".jyutping-ruby-expanded");
      expandedAncestors.forEach((p) => {
        if (!p.querySelector("ruby.jyutping-ruby-injected")) {
          p.classList.remove("jyutping-ruby-expanded");
          const origHeight = p.getAttribute("data-jp-original-height");
          if (origHeight !== null) {
            if (origHeight === "") p.style.removeProperty("height");
            else p.style.setProperty("height", origHeight);
            p.removeAttribute("data-jp-original-height");
          }
          const origMinHeight = p.getAttribute("data-jp-original-min-height");
          if (origMinHeight !== null) {
            if (origMinHeight === "") p.style.removeProperty("min-height");
            else p.style.setProperty("min-height", origMinHeight);
            p.removeAttribute("data-jp-original-min-height");
          }
        }
      });
      setTimeout(() => {
        window.dispatchEvent(new Event("resize"));
      }, 50);
      setTimeout(() => {
        window.dispatchEvent(new Event("resize"));
      }, 500);
    }
    let currentToastTimeout = null;
    let currentToastRemoveTimeout = null;
    function showToast(message, duration = 2e3, type = "") {
      if (window !== window.top) return;
      let container = document.getElementById("jyutping-toast-container");
      if (!container) {
        container = document.createElement("div");
        container.id = "jyutping-toast-container";
        document.body.appendChild(container);
      }
      container.innerHTML = "";
      if (currentToastTimeout) clearTimeout(currentToastTimeout);
      if (currentToastRemoveTimeout) clearTimeout(currentToastRemoveTimeout);
      const toast = document.createElement("div");
      toast.className = "jyutping-toast" + (type ? " jyutping-toast-" + type : "");
      const iconSvg = type === "success" ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><polyline points="20 6 9 17 4 12"></polyline></svg>' : type === "error" ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>' : "";
      toast.innerHTML = iconSvg + "<span>" + message + "</span>";
      container.appendChild(toast);
      toast.offsetHeight;
      toast.classList.add("show");
      currentToastTimeout = setTimeout(() => {
        toast.classList.remove("show");
        currentToastRemoveTimeout = setTimeout(() => {
          if (toast.parentNode) {
            toast.parentNode.removeChild(toast);
          }
          if (container.childNodes.length === 0 && container.parentNode) {
            container.parentNode.removeChild(container);
          }
        }, 300);
      }, duration);
    }
    function formatSyllableForRuby(baseSyl) {
      if (!baseSyl) return "";
      let formatted = displayMode === "jyutping" ? baseSyl : jyutpingToYale(baseSyl);
      if (toneDisplayStyle === "superscript") {
        formatted = convertToSuperscriptTone(formatted);
      } else if (toneDisplayStyle === "hidden") {
        formatted = formatted.replace(/\d/g, "");
      }
      return formatted;
    }
    function refreshInjectedRubyFormatting() {
      if (!isFullPageRubyActive || fullPageRubyEngine !== "ruby") return;
      const rts = document.querySelectorAll("ruby.jyutping-ruby-injected > rt[data-raw-jp]");
      rts.forEach((rt) => {
        rt.dataset.rt = formatSyllableForRuby(rt.dataset.rawJp || "");
      });
    }
    function injectRubyAnnotations(rootElement) {
      console.log("[Content] injectRubyAnnotations started on element:", rootElement);
      if (!dictionary || Object.keys(dictionary).length === 0) {
        console.warn("[Content] Dictionary not loaded or empty! Cannot inject rubies.");
        return;
      }
      console.log("[Content] Dictionary seems valid, total entries:", Object.keys(dictionary).length);
      const walker = document.createTreeWalker(rootElement, NodeFilter.SHOW_TEXT, {
        acceptNode: function(node) {
          const parent = node.parentElement || node.parentNode;
          if (shouldSkipFullPageRubyElement(parent)) {
            return NodeFilter.FILTER_REJECT;
          }
          if (!CJK_CHAR_RE2.test(node.textContent)) {
            return NodeFilter.FILTER_REJECT;
          }
          return NodeFilter.FILTER_ACCEPT;
        }
      });
      const nodesToProcess = [];
      let currentNode;
      while (currentNode = walker.nextNode()) {
        nodesToProcess.push(currentNode);
      }
      console.log(`[Content] Found ${nodesToProcess.length} text nodes containing Chinese characters.`);
      let replacedWordsCount = 0;
      const BATCH_SIZE = 50;
      function processNode(node) {
        const text = node.textContent;
        const fragment = document.createDocumentFragment();
        const onDarkBg = isElementOnDarkBackground(node.parentElement || node);
        let segments;
        try {
          segments = segmentTextForFullPageRuby(text, {
            dictionary,
            getWordCost: sharedWordCostLookup || null,
            getCharReadingCounts: getSharedCharReadingCounts,
            getContextDetails: (s) => lyricToJyutping ? lyricToJyutping.getWithPhraseFlags(s) : null,
            toSimplified: (s) => lyricToSimplified ? lyricToSimplified(s) : s
          });
        } catch (err) {
          console.error("segmentTextForFullPageRuby error:", err);
          return;
        }
        for (const seg of segments) {
          if (seg.type === "ruby") {
            const formattedSyls = seg.chars.map((c) => formatSyllableForRuby(c.jyutping));
            if (formattedSyls.some(Boolean)) {
              const ruby = document.createElement("ruby");
              ruby.className = "jyutping-ruby-injected";
              if (onDarkBg) ruby.classList.add("dark-bg");
              ruby.dataset.word = seg.word;
              for (let idx = 0; idx < seg.chars.length; idx++) {
                ruby.appendChild(document.createTextNode(seg.chars[idx].char));
                const rt = document.createElement("rt");
                rt.lang = "yue-Latn";
                rt.dataset.rawJp = seg.chars[idx].jyutping || "";
                rt.dataset.rt = formattedSyls[idx];
                ruby.appendChild(rt);
              }
              fragment.appendChild(ruby);
              replacedWordsCount++;
            } else {
              fragment.appendChild(document.createTextNode(seg.word));
            }
          } else if (seg.text) {
            fragment.appendChild(document.createTextNode(seg.text));
          }
        }
        if (node.parentNode) {
          const parent = node.parentNode;
          parent.replaceChild(fragment, node);
          if (parent.tagName && parent.tagName.toLowerCase() !== "body") {
            parent.classList.add("jyutping-ruby-parent");
            if (!parent.hasAttribute("data-jp-original-lh")) {
              parent.setAttribute("data-jp-original-lh", parent.style.lineHeight || "");
              parent.style.setProperty("line-height", "2.2", "important");
            }
          }
        }
      }
      function processBatch(startIndex) {
        const endIndex = Math.min(startIndex + BATCH_SIZE, nodesToProcess.length);
        for (let i = startIndex; i < endIndex; i++) {
          processNode(nodesToProcess[i]);
        }
        if (endIndex < nodesToProcess.length) {
          setTimeout(() => processBatch(endIndex), 0);
        } else {
          console.log(`[Content] Finished injecting ruby annotations. Replacements made:`, replacedWordsCount);
          setTimeout(() => {
            window.dispatchEvent(new Event("resize"));
          }, 50);
          setTimeout(() => {
            window.dispatchEvent(new Event("resize"));
          }, 500);
        }
      }
      if (nodesToProcess.length > 0) {
        processBatch(0);
      }
    }
    function showPopupQA(activePopup) {
      const styleId = "cantonese-qa-style";
      if (!shadowRoot.getElementById(styleId)) {
        const style = document.createElement("style");
        style.id = styleId;
        style.textContent = `
        .qa-loading-dots {
          display: flex;
          align-items: center;
          justify-content: flex-start;
          gap: 6px;
          padding: 2px 0;
          height: 10px;
          box-sizing: border-box;
        }
        .qa-loading-dots span {
          width: 6px;
          height: 6px;
          background-color: var(--popup-accent, var(--popup-text-label));
          border-radius: 50%;
          display: inline-block;
          animation: qa-dot-bounce 1.2s infinite ease-in-out both;
        }
        .qa-loading-dots span:nth-child(1) {
          animation-delay: -0.32s;
        }
        .qa-loading-dots span:nth-child(2) {
          animation-delay: -0.16s;
        }
        @keyframes qa-dot-bounce {
          0%, 80%, 100% { 
            transform: translateY(0);
            opacity: 0.35;
          } 
          40% { 
            transform: translateY(-3px);
            opacity: 1;
          }
        }
      `;
        shadowRoot.appendChild(style);
      }
      try {
        window.getSelection().removeAllRanges();
      } catch (e) {
      }
      const existingQA = activePopup.querySelector(".popup-qa-container");
      if (existingQA) {
        const textarea2 = existingQA.querySelector(".qa-input-textarea");
        if (textarea2) textarea2.focus();
        return;
      }
      if (activePopup.id === "cantonese-popup-dict" && activePopup.classList.contains("compact-mode")) {
        popupLifecycle.beginExpandAwaitingEntry();
        const savedStyle = popupDisplayStyle;
        popupDisplayStyle = "full";
        showPopup(lastPopupResult, lastPopupRect);
        popupDisplayStyle = savedStyle;
      }
      const inner = activePopup.querySelector(".popup-inner");
      if (!inner) return;
      applyQaWidth(activePopup);
      const isTranslate = activePopup.id === "cantonese-translate-popup";
      const marginStyle = isTranslate ? "margin: 0 -12px -8px -12px;" : "margin: 0;";
      const upperMarginStyle = isTranslate ? "margin: -8px -12px 0 -12px;" : "margin: 0;";
      const paddingLeft = isTranslate ? "12px" : "16px";
      const qaUpperDisplay = document.createElement("div");
      qaUpperDisplay.className = "qa-upper-display";
      qaUpperDisplay.style.cssText = `max-height: 180px; overflow-y: auto; font-size: 13px; color: var(--popup-text); line-height: 1.4; white-space: pre-wrap; display: none; width: auto; box-sizing: border-box; ${upperMarginStyle}`;
      const qaContainer = document.createElement("div");
      qaContainer.className = "popup-qa-container";
      qaContainer.style.cssText = `border-top: 1px solid var(--popup-divider); padding: 0; display: flex; flex-direction: column; box-sizing: border-box; background: var(--popup-bg); ${marginStyle} width: auto;`;
      qaContainer.innerHTML = `
      <div class="qa-input-wrapper" style="display: flex; width: 100%; margin: 0;">
        <textarea class="qa-input-textarea" placeholder="${pt("aiInputPlaceholder") || "輸入追問... (Enter 發送)"}" rows="1" style="width: 100%; min-height: 38px; max-height: 100px; padding: 10px ${paddingLeft}; border: none; background: transparent; color: var(--popup-text); font-size: 13px; resize: none; outline: none; box-sizing: border-box; font-family: inherit; line-height: 1.4; margin: 0; display: block;"></textarea>
      </div>
      <div class="qa-loading-wrapper" style="display: none; width: 100%; margin: 0; padding: 14px ${paddingLeft}; box-sizing: border-box; min-height: 38px; align-items: center; justify-content: flex-start;">
        <div class="qa-loading-dots">
          <span></span>
          <span></span>
          <span></span>
        </div>
      </div>
    `;
      inner.appendChild(qaUpperDisplay);
      inner.appendChild(qaContainer);
      if (activePopup.id === "cantonese-translate-popup" && lastTranslateRect) {
        positionTranslatePopup(lastTranslateRect);
      }
      const textarea = qaContainer.querySelector(".qa-input-textarea");
      const inputWrapper = qaContainer.querySelector(".qa-input-wrapper");
      const loadingWrapper = qaContainer.querySelector(".qa-loading-wrapper");
      textarea.value = "";
      textarea.addEventListener("input", () => {
        if (textarea.value.startsWith(" ") || textarea.value.startsWith("\n")) {
          textarea.value = textarea.value.trimStart();
        }
        textarea.style.height = "auto";
        textarea.style.height = Math.min(100, textarea.scrollHeight) + "px";
        adjustPopupVerticalPosition(activePopup);
      });
      let lastShiftState = false;
      textarea.addEventListener("keydown", (e) => {
        lastShiftState = e.shiftKey;
        if (!e.isComposing && e.keyCode !== 229 && (e.code === "Enter" || e.code === "NumpadEnter") && !e.shiftKey) {
          e.preventDefault();
          setTimeout(() => sendMsg(), 10);
        }
      });
      textarea.addEventListener("input", (e) => {
        if (e.inputType === "insertLineBreak" && !lastShiftState) {
          textarea.value = textarea.value.replace(/\n$/, "");
          sendMsg();
        }
      });
      setTimeout(() => {
        textarea.focus();
      }, 50);
      adjustPopupVerticalPosition(activePopup);
      function sendMsg() {
        const text = textarea.value.trim();
        if (!text) return;
        textarea.value = "";
        textarea.style.height = "auto";
        inputWrapper.style.display = "none";
        loadingWrapper.style.display = "flex";
        adjustPopupVerticalPosition(activePopup);
        chrome.runtime.sendMessage({
          action: "aiChatQuery",
          word: activeQAContext.word,
          sentence: activeQAContext.sentence,
          originalTranslation: activeQAContext.originalTranslation,
          question: text,
          history: activeQAContext.history
        }, (response) => {
          loadingWrapper.style.display = "none";
          inputWrapper.style.display = "flex";
          Array.from(inner.children).forEach((child) => {
            if (child !== qaContainer && child !== qaUpperDisplay) {
              child.style.display = "none";
            }
          });
          qaUpperDisplay.style.display = "block";
          qaUpperDisplay.style.padding = `10px ${paddingLeft}`;
          if (chrome.runtime.lastError) {
            qaUpperDisplay.innerHTML = `<div style="color: var(--popup-text-muted); font-size: 13px; line-height: 1.4;">❌ 錯誤: ${escapeHtml(chrome.runtime.lastError.message)}</div>`;
            adjustPopupVerticalPosition(activePopup);
            setTimeout(() => {
              textarea.focus();
            }, 50);
            return;
          }
          if (response && response.success) {
            activeQAContext.history.push({ role: "user", content: text });
            activeQAContext.history.push({ role: "assistant", content: response.reply });
            qaUpperDisplay.innerHTML = `<div style="font-size: 13px; color: var(--popup-text); line-height: 1.4; white-space: pre-wrap;">${renderMarkdown(response.reply)}</div>`;
          } else {
            qaUpperDisplay.innerHTML = `<div style="color: var(--popup-text-muted); font-size: 13px; line-height: 1.4;">❌ 錯誤: ${escapeHtml(response ? response.error : "未知錯誤")}</div>`;
          }
          qaUpperDisplay.scrollTop = 0;
          adjustPopupVerticalPosition(activePopup);
          setTimeout(() => {
            textarea.focus();
          }, 50);
        });
      }
    }
    function adjustPopupVerticalPosition(activePopup) {
      if (activePopup === popup && popupAnchor && isFullPopupVisible()) {
        positionFullPopup();
        return;
      }
      const rect = activePopup.getBoundingClientRect();
      const viewportHeight = window.innerHeight;
      if (rect.bottom > viewportHeight - 10) {
        const overflow = rect.bottom - (viewportHeight - 10);
        const currentTop = parseFloat(activePopup.style.top) || rect.top;
        activePopup.style.top = Math.max(5, currentTop - overflow) + "px";
      }
    }
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", init);
    } else {
      init();
    }
  })();
})();
