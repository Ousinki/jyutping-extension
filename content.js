(() => {
  // src/content/markdown.js
  function renderMarkdown(md) {
    if (!md) return "";
    let escaped = md.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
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
      html = html.replace(/\[(.*?)\]\((.*?)\)/g, '<a href="$2" target="_blank" style="color: var(--popup-accent, var(--popup-text-label)); text-decoration: underline; cursor: pointer;">$1</a>');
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
  function parseRgba(str) {
    if (!str) return null;
    const match = str.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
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
  function convertToSuperscriptTone(str) {
    if (!str) return str;
    return str.replace(/\d/g, (match) => SUPERSCRIPT_MAP[match] || match);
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
    const range = document.createRange();
    const hit = (i) => {
      if (i < 0 || i >= text.length) return false;
      if (!/[一-鿿]/.test(text[i])) return false;
      try {
        range.setStart(textNode, i);
        range.setEnd(textNode, i + 1);
        const rects = range.getClientRects();
        for (const rect of rects) {
          if (rect.width === 0 || rect.height === 0) continue;
          if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) return true;
        }
      } catch (e) {
      }
      return false;
    };
    if (typeof caretHint === "number" && caretHint >= 0) {
      for (const i of [caretHint, caretHint - 1, caretHint + 1, caretHint - 2]) {
        if (hit(i)) return i;
      }
      return -1;
    }
    for (let i = 0; i < text.length; i++) {
      if (hit(i)) return i;
    }
    return -1;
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

  // src/content/paragraph-translate.js
  var ALLOWED_TAGS = /* @__PURE__ */ new Set([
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
      if (!ALLOWED_TAGS.has(tag)) {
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
    "zh-CN": "暂无释义，可查读音",
    en: "No definition yet. Pronunciation only.",
    ja: "語釈はまだありません。発音のみ。",
    ko: "아직 뜻풀이가 없습니다. 발음만 제공됩니다."
  };
  function noDefinitionText(uiLang) {
    return NO_DEFINITION[uiLang] || NO_DEFINITION["zh-HK"];
  }

  // src/content/wordbook-storage.js
  var WORDBOOK_KEY = "wordbook";
  var WORDBOOK_DEFAULT_FOLDER_KEY = "wordbook_default_folder_id";
  var TRASH_AUTO_PURGE_MS = 30 * 24 * 60 * 60 * 1e3;
  function generateId() {
    return "w_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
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
        delete existing.deletedAt;
        existing.timestamp = Date.now();
        if (wordData.jyutping) existing.jyutping = wordData.jyutping;
        if (wordData.yale) existing.yale = wordData.yale;
        if (wordData.english && wordData.english.length > 0) existing.english = wordData.english;
        if (!existing.folderId) existing.folderId = wordData.folderId || defaultFolderId || "default";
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
      folderId: wordData.folderId || defaultFolderId || "default",
      notes: "",
      entry_id: wordData.entry_id || null
      // APP-compatible dictionary entry ID
    };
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
    function scheduleHide(delay = 150) {
      cancelScheduledHide();
      if (!canAutoHide()) return false;
      hideTimer = setTimer(() => {
        hideTimer = null;
        if (!isMouseOverPopup() && canAutoHide()) hide();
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
        if (hideTimer === null) scheduleHide(decision.delay);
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

  // src/content/popup-qa-layout.js
  var POPUP_WIDTH = 320;
  var POPUP_EXPANDED_WIDTH = 640;
  var QA_DBLCLICK_EXCLUDE = [
    "textarea",
    "input",
    "button",
    ".see-also-link",
    ".has-examples",
    ".pos-tab-pill"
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
    minUsableHeight: 120,
    // 單側空間低於此值視為「放不下」，進入覆蓋模式
    arrowInset: 16
    // 箭頭距離彈窗左右邊緣的最小距離（避開圓角）
  });
  function computeAnchoredPlacement({
    anchorRect,
    popupWidth,
    contentHeight,
    viewportWidth,
    viewportHeight,
    preferredSide = "below",
    minLeft,
    showArrow = true,
    options = {}
  }) {
    const o = { ...PLACEMENT_DEFAULTS, ...options };
    const offset = o.arrowHeight + o.gap;
    const edge = o.edge;
    const ceiling = Math.max(o.minCeiling, Math.min(o.maxCeiling, Math.round(viewportHeight * o.ceilingRatio)));
    const wanted = Math.max(0, Math.min(contentHeight, ceiling));
    const spaceBelow = Math.max(0, viewportHeight - anchorRect.bottom - offset - edge);
    const spaceAbove = Math.max(0, anchorRect.top - offset - edge);
    const spaceOf = (side2) => side2 === "above" ? spaceAbove : spaceBelow;
    const other = (side2) => side2 === "above" ? "below" : "above";
    const preferred = preferredSide === "above" ? "above" : "below";
    let side;
    if (spaceOf(preferred) >= wanted) side = preferred;
    else if (spaceOf(other(preferred)) >= wanted) side = other(preferred);
    else side = spaceAbove > spaceBelow ? "above" : "below";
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
    let left = centerX - popupWidth / 2;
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

  // src/content/hover-intent.js
  var HOVER_INTENT_DEFAULTS = Object.freeze({
    graceMs: 300,
    // 移向彈窗時的寬限時間
    edgeSlack: 24,
    // 三角形底邊左右放寬（容許輕微斜向移動）
    tolerance: 2
    // 命中測試容差（次像素 / 邊框）
  });
  function pointInRect(p, r, tol = 0) {
    if (!p || !r) return false;
    return p.x >= r.left - tol && p.x <= r.right + tol && p.y >= r.top - tol && p.y <= r.bottom + tol;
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
  function decideHoverDismiss({ pointer, prevPointer = null, anchorRect, popupRect, options = {} }) {
    const o = { ...HOVER_INTENT_DEFAULTS, ...options };
    if (!pointer) return { action: "hide", delay: 0, reason: "no-pointer" };
    if (anchorRect && pointInRect(pointer, anchorRect, o.tolerance)) return { action: "keep", delay: 0, reason: "on-anchor" };
    if (popupRect && pointInRect(pointer, popupRect, o.tolerance)) return { action: "keep", delay: 0, reason: "on-popup" };
    if (!popupRect || !anchorRect) return { action: "hide", delay: 0, reason: "no-popup" };
    const edge = facingEdge(anchorRect, popupRect);
    if (!edge) return { action: "hide", delay: 0, reason: "no-facing-edge" };
    const edgeY = edge === "top" ? popupRect.top : popupRect.bottom;
    const left = popupRect.left - o.edgeSlack;
    const right = popupRect.right + o.edgeSlack;
    const apex = prevPointer || pointer;
    const dy = pointer.y - apex.y;
    const towardDy = edge === "top" ? dy : -dy;
    const movingAway = towardDy < -o.tolerance;
    if (!movingAway && inCorridor(pointer, anchorRect, popupRect, edge, o.tolerance)) {
      return { action: "keep", delay: 0, reason: "in-corridor" };
    }
    if (towardDy >= 0 && prevPointer) {
      const a = { x: left, y: edgeY };
      const b = { x: right, y: edgeY };
      if (pointInTriangle(pointer, apex, a, b)) return { action: "grace", delay: o.graceMs, reason: "toward-popup" };
    }
    return { action: "hide", delay: 0, reason: "away" };
  }
  function isMovingToPopupCorridor({ pointer, prevPointer = null, anchorRect, popupRect, options = {} }) {
    if (!pointer || !popupRect) return false;
    const d = decideHoverDismiss({ pointer, prevPointer, anchorRect, popupRect, options });
    return d.reason === "on-popup" || d.reason === "in-corridor";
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
      names: { "zh-HK": "酒紅", "zh-CN": "酒红", en: "Wine", ja: "ワイン", ko: "와인" },
      light: tone("#8A333E", "#6E2831", "#541D23", "#2A0A10", "#F0B8BC", GLOW_ALPHA_LIGHT),
      dark: tone("#7C2D38", "#61222B", "#46171D", "#1C0509", "#F0B8BC", GLOW_ALPHA_DARK),
      hub: { x: 0.62, y: 0.3 },
      turn: 0,
      mirrored: false
    }),
    Object.freeze({
      id: "harbour",
      names: { "zh-HK": "維港靛", "zh-CN": "维港靛", en: "Harbour", ja: "ハーバー", ko: "하버" },
      light: tone("#394C70", "#2C3C5C", "#1E2A44", "#0B1224", "#B9C8EA", GLOW_ALPHA_LIGHT),
      dark: tone("#314263", "#263450", "#19233A", "#070C1A", "#B9C8EA", GLOW_ALPHA_DARK),
      hub: { x: 0.7, y: 0.55 },
      turn: 0.08,
      mirrored: false
    }),
    Object.freeze({
      id: "pine",
      names: { "zh-HK": "松綠", "zh-CN": "松绿", en: "Pine", ja: "パイン", ko: "파인" },
      light: tone("#2F4F44", "#2A463C", "#1C322A", "#0A1C15", "#BFE0D0", GLOW_ALPHA_LIGHT),
      dark: tone("#2E4C41", "#233B32", "#172A23", "#06140F", "#BFE0D0", GLOW_ALPHA_DARK),
      hub: { x: 0.56, y: 0.1 },
      turn: 0.31,
      mirrored: true
    }),
    Object.freeze({
      id: "puerh",
      names: { "zh-HK": "普洱", "zh-CN": "普洱", en: "Pu-erh", ja: "プーアル", ko: "보이차" },
      light: tone("#684128", "#5A3823", "#402616", "#200F06", "#ECCFA8", GLOW_ALPHA_LIGHT),
      dark: tone("#664028", "#4E301E", "#372012", "#170A04", "#ECCFA8", GLOW_ALPHA_DARK),
      hub: { x: 0.74, y: 0.02 },
      turn: 0.55,
      mirrored: false
    }),
    Object.freeze({
      id: "aubergine",
      names: { "zh-HK": "茄紫", "zh-CN": "茄紫", en: "Aubergine", ja: "オーベルジーヌ", ko: "가지색" },
      light: tone("#5E3A5C", "#482B48", "#331C34", "#180A1A", "#E2C2E0", GLOW_ALPHA_LIGHT),
      dark: tone("#53324F", "#3F253D", "#2B172B", "#110613", "#E2C2E0", GLOW_ALPHA_DARK),
      hub: { x: 0.52, y: 0.62 },
      turn: 0.72,
      mirrored: true
    }),
    Object.freeze({
      id: "ink",
      names: { "zh-HK": "墨", "zh-CN": "墨", en: "Ink", ja: "墨", ko: "먹" },
      light: tone("#4C4245", "#3A3134", "#282023", "#0E090B", "#E6D6D8", GLOW_ALPHA_LIGHT),
      dark: tone("#453B3E", "#342B2E", "#231B1E", "#080405", "#E6D6D8", GLOW_ALPHA_DARK),
      hub: { x: 0.8, y: 0.4 },
      turn: 0.9,
      mirrored: false
    }),
    // 素麻：未漂白的檔案亞麻布面。唯一的淺色布面——前景改用暖深炭墨（onCloth），花瓣是極淡的暖褐「素壓」，
    // 白色花瓣像布面受光；細紙紋加上一層橫向的麻紗紋理。點綴色用克制的 JHK 深紅。
    // app 的 bookcloth.dart 沒有這一款：只在擴展提供，且不加入每日輪換（見 DAILY_EDITION_IDS）。
    Object.freeze({
      id: "linen",
      names: { "zh-HK": "素麻", "zh-CN": "素麻", en: "Linen", ja: "リネン", ko: "리넨" },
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
    let highlightedRubyElement = null;
    let activePopupRubyElement = null;
    let highlightStyle = "yellow";
    let rubyHoverStyle = "ruby-red";
    let rubyRtBackground = "none";
    let currentWord = null;
    let currentActiveReading = null;
    let currentContextSentence = "";
    let hoverModifier = "none";
    let isMouseOverPopup = false;
    let popupShowingFull = false;
    const popupLifecycle = createPopupHideLifecycle({
      hide: () => hidePopup(),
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
      let active = document.activeElement;
      while (active && active.shadowRoot && active.shadowRoot.activeElement) active = active.shadowRoot.activeElement;
      if (!active) return false;
      return active === targetElement || active.contains(targetElement) || targetElement.contains && targetElement.contains(active);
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
      pointerHistory.push({ x, y, t: now });
      while (pointerHistory.length > 8 || pointerHistory.length > 2 && now - pointerHistory[0].t > 200) pointerHistory.shift();
    }
    function getPointer() {
      const last = pointerHistory[pointerHistory.length - 1];
      return last ? { x: last.x, y: last.y } : { x: currentMouseX, y: currentMouseY };
    }
    function getPointerApex() {
      if (pointerHistory.length < 2) return null;
      const last = pointerHistory[pointerHistory.length - 1];
      for (let i = pointerHistory.length - 2; i >= 0; i--) {
        if (last.t - pointerHistory[i].t >= 60) return { x: pointerHistory[i].x, y: pointerHistory[i].y };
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
    let popupResizeObserver = null;
    let popupRepositionRaf = 0;
    let lastTranslateRect = null;
    let currentMouseX = 0;
    let currentMouseY = 0;
    let paragraphTransKey = "shift";
    let paragraphTransMode = "below";
    let paragraphTransEngine = "bing";
    let paragraphTransDirection = "yue_to_target";
    let paraTransSeq = 0;
    const pendingParaTrans = /* @__PURE__ */ new Map();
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
        dictReportSend: "發送報告",
        reportSending: "發送中...",
        reportSent: "✓ 報告已送出",
        reportFailed: "❌ 發送失敗",
        reportNetworkError: "❌ 網絡錯誤",
        badgeClickToRestore: "點擊切換回粵語原文",
        badgeTranslationError: "翻譯失敗",
        badgeTranslating: "翻譯中..."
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
        dictReportSend: "发送反馈",
        reportSending: "发送中...",
        reportSent: "✓ 反馈已送出",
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
        dictReportSend: "Send Report",
        reportSending: "Sending...",
        reportSent: "✓ Report Sent",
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
    function normalizeUiLang(lang) {
      if (!lang) return "zh-HK";
      if (lang === "zh-CN" || lang === "zh_CN" || lang === "zh-Hans") return "zh-CN";
      if (lang === "zh-TW" || lang === "zh_TW" || lang === "zh-HK" || lang === "zh-Hant") return "zh-HK";
      if (String(lang).startsWith("en")) return "en";
      if (String(lang).startsWith("ja")) return "ja";
      if (String(lang).startsWith("ko")) return "ko";
      return "zh-HK";
    }
    function translatePos(posStr) {
      if (!posStr) return pt("sense") || "釋義";
      const trimmed = String(posStr).trim();
      if (POS_TRANSLATIONS[trimmed] && POS_TRANSLATIONS[trimmed][currentLang]) {
        return POS_TRANSLATIONS[trimmed][currentLang];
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
      const cancelBtn = popup.querySelector(".report-cancel-btn");
      if (cancelBtn) cancelBtn.textContent = pt("wordbookNoteCancel");
      const sendBtn = popup.querySelector(".report-send-btn");
      if (sendBtn) sendBtn.textContent = pt("dictReportSend");
    }
    chrome.storage.local.get(["extensionLang", "uiLang"], (res) => {
      const raw = res.extensionLang || res.uiLang;
      if (raw) {
        currentLang = normalizeUiLang(raw);
        updatePopupActionButtons();
        onDefTranslationPrefChanged();
      }
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && (changes.extensionLang || changes.uiLang)) {
        const nextRaw = (changes.extensionLang || changes.uiLang).newValue;
        if (nextRaw) {
          currentLang = normalizeUiLang(nextRaw);
          updatePopupActionButtons();
          onDefTranslationPrefChanged();
        }
      }
    });
    const toastI18n = {
      "zh-HK": {
        toastRubyEnabled: "全文粵語注音已開啟。<br>如遇排版重疊，請刷新網頁 (F5) 以適應高度。",
        toastRubyDisabled: "全文粵語注音已關閉。<br>如遇排版異常，請刷新網頁 (F5)。"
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
        if (translatePopup) translatePopup.style.setProperty("--popup-font-zh", customZhFont);
      } else {
        popup.style.removeProperty("--popup-font-zh");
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
    let shadowRoot = null;
    async function createShadowHost() {
      const oldHost = document.getElementById("jyutping-shadow-host");
      if (oldHost) oldHost.remove();
      const oldHostStyles = document.getElementById("jyutping-host-styles");
      if (oldHostStyles) oldHostStyles.remove();
      const host = document.createElement("div");
      host.id = "jyutping-shadow-host";
      host.style.cssText = "position: absolute; top: 0; left: 0; width: 0; height: 0; overflow: visible; z-index: 2147483647; pointer-events: none;";
      shadowRoot = host.attachShadow({ mode: "closed" });
      try {
        const cssUrl = chrome.runtime.getURL("popup.css");
        const resp = await fetch(cssUrl);
        const cssText = await resp.text();
        const style = document.createElement("style");
        style.textContent = cssText;
        shadowRoot.appendChild(style);
      } catch (e) {
        console.error("[Jyutping] Failed to load popup.css into Shadow DOM:", e);
      }
      highlightOverlay = document.createElement("div");
      highlightOverlay.id = "jyutping-highlight-overlay";
      highlightOverlay.style.cssText = "position: fixed; pointer-events: none; border: 1.5px dashed #888; border-radius: 3px; z-index: 2147483640; display: none; box-sizing: border-box;";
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

      /* ========== 懸停注音 (Ruby) 樣式 ========== */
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
      ruby.jyutping-hover-ruby.hl-ruby-blue { --ruby-hover-color: #1565C0; }
      ruby.jyutping-hover-ruby.hl-ruby-green { --ruby-hover-color: #2E7D32; }
      ruby.jyutping-hover-ruby.hl-ruby-orange { --ruby-hover-color: #E65100; }
      ruby.jyutping-hover-ruby.hl-ruby-purple { --ruby-hover-color: #6A1B9A; }
      /* 暗色背景自適應：覆寫為亮色 */
      ruby.jyutping-hover-ruby.dark-bg { --ruby-hover-color: #FFD54F; }
      ruby.jyutping-hover-ruby.hl-ruby-underline:hover,
      ruby.jyutping-hover-ruby.hl-ruby-underline.jyutping-popup-active {
        text-decoration: underline dashed var(--ruby-hover-color, #8A1C1C) !important;
        text-underline-offset: 3px !important; text-decoration-thickness: 1.5px !important;
      }
      ruby.jyutping-hover-ruby.hl-ruby-border:hover,
      ruby.jyutping-hover-ruby.hl-ruby-border.jyutping-popup-active {
        outline: 1.5px dashed var(--ruby-hover-color, #8A1C1C) !important;
        outline-offset: 1px !important; border-radius: 3px !important;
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
        background: transparent; border: none; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; padding: 2px; margin-left: 6px; color: inherit; opacity: 0.6; transition: opacity 0.2s, color 0.2s; vertical-align: middle;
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
      document.body.appendChild(host);
    }
    async function init() {
      await createShadowHost();
      createPopup();
      createTranslatePopup();
      loadSettings();
      setupEventListeners();
      if (isFullPageRubyActive && isEnabled) {
        await loadDictionary();
        console.log("[Content] Auto-restoring Jyutping Full Page Ruby from sessionStorage");
        injectRubyAnnotations(document.body);
        startRubyObserver();
      }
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
      if (!range) {
        console.log("[Debug] getBestRectForRange: range is null");
        return null;
      }
      const rects = Array.from(range.getClientRects());
      console.log("[Debug] getBestRectForRange: rects count =", rects.length);
      if (rects.length > 1) {
        console.log("[Debug] getBestRectForRange: multiple rects detected", rects);
      }
      if (rects.length === 0) return null;
      if (rects.length === 1) return rects[0];
      if (currentMouseX === 0 && currentMouseY === 0) {
        console.log("[Debug] getBestRectForRange: mouse position is 0, returning bounding box", range.getBoundingClientRect());
        return range.getBoundingClientRect();
      }
      let bestRect = rects[0];
      let minDistance = Infinity;
      for (let i = 0; i < rects.length; i++) {
        const rect = rects[i];
        const dx = Math.max(rect.left - currentMouseX, 0, currentMouseX - rect.right);
        const dy = Math.max(rect.top - currentMouseY, 0, currentMouseY - rect.bottom);
        const dist = dx * dx + dy * dy;
        if (dist < minDistance) {
          minDistance = dist;
          bestRect = rect;
        }
      }
      let minX = bestRect.left;
      let maxX = bestRect.right;
      let minY = bestRect.top;
      let maxY = bestRect.bottom;
      for (let i = 0; i < rects.length; i++) {
        const rect = rects[i];
        if (rect.bottom > bestRect.top && rect.top < bestRect.bottom) {
          minX = Math.min(minX, rect.left);
          maxX = Math.max(maxX, rect.right);
          minY = Math.min(minY, rect.top);
          maxY = Math.max(maxY, rect.bottom);
        }
      }
      const finalRect = {
        left: minX,
        right: maxX,
        top: minY,
        bottom: maxY,
        width: maxX - minX,
        height: maxY - minY
      };
      console.log("[Debug] getBestRectForRange: returning merged finalRect", finalRect);
      return finalRect;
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
    async function saveCurrentWordToWordbook(overrideEntry) {
      const word = currentWord;
      if (!word) return;
      const entry = overrideEntry || dictionary && dictionary[word];
      try {
        const reading = !overrideEntry && currentActiveReading && currentActiveReading.word === word ? currentActiveReading : null;
        const result = await addWord({
          character: word,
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
        
        <!-- 內聯報告表單 (預設隱藏) -->
        <div class="popup-report-form" style="display:none; padding: 12px; flex-direction: column; gap: 8px;">
          <div style="font-weight: bold; color: var(--popup-text); margin-bottom: 4px; display: flex; justify-content: space-between; align-items: center;">
            <span class="report-form-title">${pt("dictReportTitle")}</span>
            <span class="report-cancel-icon" style="cursor: pointer; opacity: 0.6;">✕</span>
          </div>
          <div style="font-size: 13px; color: var(--popup-text-muted); background: var(--popup-bg); padding: 6px; border-radius: 4px; border: 1px solid var(--popup-divider);">
            <div><strong class="report-word-label">${pt("dictReportWord")}</strong><span class="report-word-preview"></span></div>
            <div style="margin-top: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;"><strong class="report-sentence-label">${pt("optSentenceLabel")}</strong><span class="report-sentence-preview"></span></div>
          </div>
          <textarea class="report-textarea" placeholder="${pt("dictReportPlaceholder")}" style="width: 100%; height: 60px; padding: 6px; border: 1px solid var(--popup-border); border-radius: 4px; background: var(--popup-bg); color: var(--popup-text); font-size: 13px; resize: none; outline: none !important; box-shadow: none !important; -webkit-appearance: none; box-sizing: border-box;"></textarea>
          <div style="display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px;">
            <button class="report-cancel-btn" style="padding: 4px 10px; border: 1px solid var(--popup-border); background: transparent; color: var(--popup-text); border-radius: 4px; cursor: pointer; font-size: 12px;">${pt("wordbookNoteCancel")}</button>
            <button class="report-send-btn" style="padding: 4px 10px; border: none; background: var(--popup-accent); color: white; border-radius: 4px; cursor: pointer; font-size: 12px;">${pt("dictReportSend")}</button>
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
        const saved = await isWordSaved(currentWord);
        if (saved) {
          await removeWordByCharacter(currentWord);
          updateBookmarkBtnState(false);
          showToast(pt("wordbookRemoved"), 1500, "success");
        } else {
          await saveCurrentWordToWordbook();
        }
      });
      reportBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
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
        if (textarea) textarea.placeholder = pt("dictReportPlaceholder");
        const cancelBtn = popup.querySelector(".report-cancel-btn");
        if (cancelBtn) cancelBtn.textContent = pt("wordbookNoteCancel");
        const sendBtn = popup.querySelector(".report-send-btn");
        if (sendBtn) sendBtn.textContent = pt("dictReportSend");
        popup.querySelector(".report-word-preview").textContent = currentWord || "未知";
        popup.querySelector(".report-sentence-preview").textContent = currentContextSentence || "未知";
        if (textarea) textarea.value = "";
      });
      const closeReportForm = (e) => {
        if (e) {
          e.preventDefault();
          e.stopPropagation();
        }
        reportForm.style.display = "none";
        popupContainer.style.display = "";
        actionsWrapper.style.display = "flex";
      };
      popup.querySelector(".report-cancel-btn").addEventListener("click", closeReportForm);
      popup.querySelector(".report-cancel-icon").addEventListener("click", closeReportForm);
      popup.querySelector(".report-send-btn").addEventListener("click", async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const btn = e.currentTarget;
        const originalText = pt("dictReportSend");
        const originalBg = btn.style.backgroundColor;
        btn.textContent = pt("reportSending");
        btn.style.opacity = "0.8";
        btn.style.pointerEvents = "none";
        const userDesc = popup.querySelector(".report-textarea").value;
        const subject = `[Jyutping Extension] 錯誤報告: ${currentWord || "未知"}`;
        const message = `【單詞】：${currentWord || "未知"}
【上下文】：${currentContextSentence || "未知"}

【錯誤描述】：
${userDesc || "未提供具體描述"}`;
        try {
          const response = await chrome.runtime.sendMessage({
            action: "submitFeedback",
            payload: {
              subject,
              source: "Jyutping Extension 劃詞報錯",
              message
            }
          });
          if (!response) throw new Error("no response from background");
          const result = response.result || {};
          if (response.ok && result.success) {
            btn.textContent = pt("reportSent");
            btn.style.backgroundColor = "#4caf50";
          } else {
            btn.textContent = pt("reportFailed");
            btn.style.backgroundColor = "#f44336";
            console.error("Email API Error:", result);
          }
        } catch (error) {
          btn.textContent = pt("reportNetworkError");
          btn.style.backgroundColor = "#f44336";
          console.error("Network Error:", error);
        }
        setTimeout(() => {
          btn.textContent = originalText;
          btn.style.backgroundColor = originalBg;
          btn.style.opacity = "1";
          btn.style.pointerEvents = "auto";
          closeReportForm();
        }, 1500);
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
        if (isGhostLeave(pointer, popup.getBoundingClientRect())) return;
        isMouseOverPopup = false;
        recordPointer(e.clientX, e.clientY);
        if (isShrinkHoldKeeping()) return;
        if (justNavigated) return;
        requestHoverDismiss();
      });
      popup.addEventListener("mousedown", (e) => {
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
      if (!dictionaryLoadPromise && Date.now() >= dictionaryRetryAfter) {
        dictionaryLoadPromise = (async () => {
          try {
            const manifest = chrome.runtime.getManifest();
            const url = chrome.runtime.getURL("dictionary.json") + "?v=" + manifest.version;
            const response = await fetch(url, { cache: "no-cache" });
            if (!response.ok) throw new Error("HTTP " + response.status);
            dictionary = await response.json();
            console.log("粵語詞典已載入，詞條數：", Object.keys(dictionary).length);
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
    let toneDisplayStyle = "normal";
    let rubyTextOpacity = "0.85";
    let rubyTextStyle = "default";
    let rubyDictionaryColor = "#999999";
    let enableAutoTranslateYueDefs = false;
    let autoTranslateYueDefsEngine = "google";
    let yueDefDisplayMode = "expand";
    const yueDefTranslationCache = /* @__PURE__ */ new Map();
    function loadSettings() {
      chrome.storage.sync.get([
        "enabled",
        "displayMode",
        "toneStyle",
        "rubyRtBackground",
        "hoverModifier",
        "popupDisplayStyle",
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
        "azureTtsKey",
        "azureTtsRegion",
        "azureTtsVoice",
        "ttsRate",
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
        "paragraphTransDirection",
        "enableAutoTranslateYueDefs",
        "autoTranslateYueDefsTargetLang",
        "autoTranslateYueDefsEngine",
        "yueDefDisplayMode",
        "defTranslationLang",
        "zhScript"
      ], (result) => {
        defTranslationLangSetting = result.defTranslationLang;
        zhScriptSetting = normalizeZhScript(result.zhScript);
        onDefTranslationPrefChanged();
        if (result.enabled !== void 0) isEnabled = result.enabled !== false;
        enableSubwordsFlyout = result.enableSubwordsFlyout !== false;
        yueDefDisplayMode = result.yueDefDisplayMode || "expand";
        displayMode = result.displayMode || "jyutping";
        toneStyle = result.toneStyle || "superscript";
        if (result.rubyRtBackground === true) rubyRtBackground = "solid";
        else if (result.rubyRtBackground === false || !result.rubyRtBackground) rubyRtBackground = "none";
        else rubyRtBackground = result.rubyRtBackground;
        hoverModifier = result.hoverModifier || "none";
        paragraphTransKey = result.paragraphTransKey || "shift";
        paragraphTransMode = result.paragraphTransMode || "below";
        paragraphTransEngine = result.paragraphTransEngine || "bing";
        paragraphTransDirection = result.paragraphTransDirection || "yue_to_target";
        popupDisplayStyle = result.popupDisplayStyle || "full";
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
        azureTtsKey = result.azureTtsKey || "";
        azureTtsRegion = result.azureTtsRegion || "";
        azureTtsVoice = result.azureTtsVoice || "zh-HK-HiuMaanNeural";
        ttsRate = result.ttsRate || 0.9;
        toneDisplayStyle = result.toneDisplayStyle || "normal";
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
          }
        }
        if (changes.enabled !== void 0) {
          isEnabled = changes.enabled.newValue !== false;
          if (isEnabled) reEnableHover();
        }
        if (changes.popupDisplayStyle) {
          popupDisplayStyle = changes.popupDisplayStyle.newValue || "full";
        }
        if (changes.displayMode) {
          displayMode = changes.displayMode.newValue || "jyutping";
        }
        if (changes.toneStyle) {
          toneStyle = changes.toneStyle.newValue || "superscript";
        }
        if (changes.rubyRtBackground) {
          const val = changes.rubyRtBackground.newValue;
          if (val === true) rubyRtBackground = "solid";
          else if (val === false || !val) rubyRtBackground = "none";
          else rubyRtBackground = val;
        }
        if (changes.hoverModifier) {
          hoverModifier = changes.hoverModifier.newValue || "none";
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
        if (changes.azureTtsKey) {
          azureTtsKey = changes.azureTtsKey.newValue || "";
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
        }
        if (changes.paragraphTransEngine) {
          paragraphTransEngine = changes.paragraphTransEngine.newValue || "bing";
        }
        if (changes.uiTheme) {
          applyPopupTheme();
        }
        if (changes.toneDisplayStyle) {
          toneDisplayStyle = changes.toneDisplayStyle.newValue;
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
        } else if (changes.paragraphTransDirection) {
          paragraphTransDirection = changes.paragraphTransDirection.newValue || "yue_to_target";
        } else if (changes.enableAutoTranslateYueDefs) {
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
          if (sessionId === currentAudioSessionId) stopSpeakerAnimation();
          if (!window.hasShownTtsFallbackToast) {
            showToast("🔊 語音服務連線異常，已自動降級為系統本機發音。<br>請檢查網絡或刷新網頁。", 4e3);
            window.hasShownTtsFallbackToast = true;
          }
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
    function speakWithWebSpeech(text) {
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
          const rect = currentRange.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0 && e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom) {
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
            hidePopup();
          } else {
            hasUserSelection = false;
          }
        }, 50);
      }, true);
      document.addEventListener("scroll", () => {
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
      function isEditableElement2(target) {
        if (!target) return false;
        const tagName = target.tagName;
        if (tagName === "INPUT" || tagName === "TEXTAREA" || tagName === "SELECT") return true;
        if (target.isContentEditable) return true;
        const active = document.activeElement;
        if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.isContentEditable)) {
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
          hidePopup();
          hideTranslatePopup();
          hasUserSelection = false;
        }
        const keyMap = { "alt": "Alt", "ctrl": "Control", "shift": "Shift", "meta": "Meta" };
        if (!isEditableElement2(e.target) && e.key === keyMap[hoverModifier] && currentMouseX !== 0 && currentMouseY !== 0) {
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
        if (!isEnabled || paragraphTransKey === "off" || paragraphTransKey === "longpress") return;
        if (isEditableElement2(e.target)) return;
        if (hadNonModifierKeyPressed) return;
        const now = Date.now();
        const key = e.key;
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
      const targetNode = e.target;
      if (targetNode && (targetNode.id === "jyutping-shadow-host" || targetNode.closest && (targetNode.closest("#cantonese-popup-dict") || targetNode.closest("#cantonese-translate-popup")))) {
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
      const modifierPressed = popupDisplayStyle === "compact" || hoverModifier === "none" || hoverModifier === "alt" && e.altKey || hoverModifier === "ctrl" && e.ctrlKey || hoverModifier === "shift" && e.shiftKey || hoverModifier === "meta" && e.metaKey;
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
      if (!e.isTriggerKey && targetElement && (targetElement.id === "jyutping-shadow-host" || targetElement.closest("#cantonese-popup-dict") || targetElement.closest("#cantonese-translate-popup"))) {
        return;
      }
      if (!e.isTriggerKey && isElementShown(popup) && isMovingToPopupCorridor({
        pointer: { x: clientX, y: clientY },
        prevPointer: getPointerApex(),
        anchorRect: getCurrentAnchorRect(),
        popupRect: popup.getBoundingClientRect()
      })) {
        cancelScheduledHide();
        return;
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
      const text = textNode.textContent;
      currentContextSentence = text.trim();
      const searchText = text.substring(offset, offset + 15);
      const result = lookupWord(searchText);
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
        highlightText(freshTextNode, freshOffset, result);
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
      if (!text) return null;
      if (!/[\u4e00-\u9fff]/.test(text)) {
        return null;
      }
      for (let len = Math.min(text.length, 8); len > 0; len--) {
        const word = text.substring(0, len);
        if (dictionary[word]) {
          return {
            word,
            entry: dictionary[word],
            length: len
          };
        }
      }
      return null;
    }
    function getSubwordCandidates(word) {
      if (!word || typeof word !== "string" || word.length <= 1 || !dictionary) return [];
      const candidates = [word];
      const seen = /* @__PURE__ */ new Set([word]);
      for (let len = word.length - 1; len >= 2; len--) {
        for (let i = 0; i <= word.length - len; i++) {
          const sub = word.substr(i, len);
          if (!seen.has(sub) && dictionary[sub]) {
            seen.add(sub);
            candidates.push(sub);
          }
        }
      }
      for (let i = 0; i < word.length; i++) {
        const char = word[i];
        if (!seen.has(char) && dictionary[char]) {
          seen.add(char);
          candidates.push(char);
        }
      }
      return candidates;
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
      popup.style.removeProperty("border");
      popup.style.removeProperty("padding");
      popup.style.removeProperty("margin");
      popup.style.removeProperty("pointer-events");
      popup.classList.remove("popup-ruby-mode");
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
          speakCantonese(entry.traditional, null, { jyutping: entry.jyutping || "", preferWordshk: true });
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
      popup.style.setProperty("border", "none", "important");
      popup.style.setProperty("padding", "0", "important");
      popup.style.setProperty("margin", "0", "important");
      const inner = popup.querySelector(".popup-inner");
      if (inner) {
        inner.style.setProperty("width", "auto", "important");
        inner.style.setProperty("min-width", "unset", "important");
        inner.style.setProperty("height", "auto", "important");
        inner.style.setProperty("background", "transparent", "important");
        inner.style.setProperty("border", "none", "important");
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
      popup.classList.remove("with-bg", "fade-bg");
      if (rubyRtBackground === "solid") {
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
      let hoverColorVal = "#8A1C1C";
      if (isDark) {
        hoverColorVal = "#FFD54F";
      } else {
        switch (rubyHoverStyle) {
          case "ruby-red":
            hoverColorVal = "#8A1C1C";
            break;
          case "ruby-blue":
            hoverColorVal = "#1565C0";
            break;
          case "ruby-green":
            hoverColorVal = "#2E7D32";
            break;
          case "ruby-orange":
            hoverColorVal = "#E65100";
            break;
          case "ruby-purple":
            hoverColorVal = "#6A1B9A";
            break;
        }
      }
      popup.style.setProperty("--ruby-hover-color", hoverColorVal, "important");
      popupMain.innerHTML = `
      <span class="ruby-floating-text" style="cursor: pointer;">${pronunciation}</span>
    `;
      const rubyText = popupMain.querySelector(".ruby-floating-text");
      if (rubyText) {
        rubyText.addEventListener("pointerup", (e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          speakCantonese(entry.traditional, null, { jyutping: entry.jyutping || "", preferWordshk: true });
          rubyText.style.opacity = "0.5";
          setTimeout(() => rubyText.style.opacity = "1", 200);
        });
      }
      popup.style.pointerEvents = "auto";
      if (rect) {
        popup.style.visibility = "hidden";
        popup.style.display = "block";
        const popupWidth = popup.offsetWidth || 60;
        const popupHeight = popup.offsetHeight || 16;
        const viewportWidth = window.innerWidth;
        let left = rect.left + rect.width / 2 - popupWidth / 2;
        left = Math.max(5, Math.min(left, viewportWidth - popupWidth - 5));
        const floatingText = popupMain.querySelector(".ruby-floating-text");
        const textHeight = floatingText ? floatingText.offsetHeight : popupHeight;
        let top;
        if (rubyRtBackground === "solid") {
          top = rect.top - textHeight - 4;
        } else {
          top = rect.top - textHeight - 5;
        }
        if (top < 2) {
          top = rect.bottom + (rubyRtBackground === "solid" ? 2 : 1);
        }
        popup.style.position = "absolute";
        popup.style.left = left + window.scrollX + "px";
        popup.style.top = top + window.scrollY + "px";
        if (popupArrow) popupArrow.className = "popup-arrow popup-arrow-hidden";
        popup.style.visibility = "visible";
        if (rubyRtBackground === "fade") {
          showRubyFadeMask(left + window.scrollX, top + window.scrollY, popupWidth, textHeight, bgColor);
        } else {
          hideRubyFadeMask();
        }
      } else {
        popup.style.display = "block";
        if (popupArrow) popupArrow.className = "popup-arrow popup-arrow-hidden";
      }
    }
    function showRubyFadeMask(x, y, w, h, bgColor) {
      if (!rubyFadeMask) {
        rubyFadeMask = document.createElement("div");
        rubyFadeMask.id = "jyutping-ruby-fade-mask";
        document.body.appendChild(rubyFadeMask);
      }
      const padX = 8;
      const padTop = 0;
      const padBottom = 2;
      const maskW = w + padX * 2;
      const maskH = h + padTop + padBottom;
      let solidBgColor = bgColor;
      if (bgColor.startsWith("rgba")) {
        solidBgColor = bgColor.replace(/rgba\((.*?),\s*[\d.]+\)/, "rgb($1)");
      }
      rubyFadeMask.style.cssText = `
      position: absolute;
      pointer-events: none;
      z-index: 2147483644;
      background-color: ${solidBgColor};
      border: none;
      left: ${x - padX}px;
      top: ${y - padTop + 4}px;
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
      display: block;
    `;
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
      switch (currentLang) {
        case "zh-CN":
          return "zh-Hans";
        case "zh-TW":
        case "zh-HK":
          return "zh-Hant";
        case "en":
          return "en";
        case "ja":
          return "ja";
        case "ko":
          return "ko";
        default:
          return "zh-Hant";
      }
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
        if (cached) {
          transEl.innerHTML = `${langBadgeHtml}<span>${cached}</span>`;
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
            transEl.innerHTML = `${langBadgeHtml}<span>${translation}</span>`;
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
      if (rect) lastPopupRect = rect;
      if (!justNavigated || !currentSubwordCandidates.includes(result.word)) {
        _currentSubwordRoot = result.word;
        currentSubwordCandidates = getSubwordCandidates(result.word);
      }
      activeQAContext.word = result.word || (result.entry ? result.entry.traditional : "");
      activeQAContext.sentence = getSurroundingSentence(currentRange) || "";
      activeQAContext.originalTranslation = result.entry && result.entry.english ? exportGloss(result.entry.english) : "";
      activeQAContext.history = [];
      let pronunciation = displayMode === "yale" ? jyutpingToYale(entry.jyutping) : entry.jyutping;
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
      if (renderMode === "compact") {
        showCompactPopup(result, entry, pronunciation, rect);
        return;
      }
      let parentElem = null;
      if (currentRange && currentRange.startContainer) {
        parentElem = currentRange.startContainer.nodeType === Node.TEXT_NODE ? currentRange.startContainer.parentElement : currentRange.startContainer;
      }
      applyPopupTheme(null, parentElem);
      if (isZhDefMode()) ensureZhTranslationsLoaded();
      const rawPosEntries = entry.entries && Array.isArray(entry.entries) && entry.entries.length > 0 ? entry.entries : [
        {
          id: 0,
          pos: "",
          pronunciations: [
            {
              jyutping: entry.jyutping || "",
              yale: entry.yale || ""
            }
          ],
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
        const activePr = curEntry.pronunciations?.[0] || { jyutping: entry.jyutping || "", yale: entry.yale || "" };
        const activeEnglish = [];
        (curEntry.defs || []).map(normalizeDef).forEach((d) => {
          if (d.yue) activeEnglish.push(cleanGloss(d.yue));
          if (d.eng) activeEnglish.push(cleanGloss(d.eng));
        });
        currentActiveReading = {
          word: result.word,
          jyutping: activePr.jyutping || entry.jyutping || "",
          yale: jyutpingToYale(activePr.jyutping || entry.jyutping || ""),
          english: activeEnglish
        };
        activeQAContext.originalTranslation = activeEnglish.join("; ");
      }
      updateActiveContext(currentEntryObj);
      function generatePronunciationHtml(entryObj) {
        const prs = entryObj.pronunciations || [];
        if (prs.length === 0 && entry.jyutping) {
          prs.push({ jyutping: entry.jyutping, yale: entry.yale || "" });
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
      isWordSaved(result.word).then((saved) => {
        updateBookmarkBtnState(saved);
      });
      const wordSection = popupMain.querySelector(".word-section");
      if (wordSection) {
        wordSection.style.cursor = "pointer";
        wordSection.addEventListener("click", (e) => {
          e.stopPropagation();
          const activePr = posEntries[currentActiveEntryIndex]?.pronunciations?.[0];
          const curJp = activePr ? activePr.jyutping : entry.jyutping || "";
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
        const expandingFromCompact = !!popupAnchor && popupAnchor.mode === "compact" && popupAnchor.word === result.word;
        const preferredSide = expandingFromCompact ? popupAnchor.side : "below";
        setPopupAnchor(rect, { word: result.word, mode: "full", side: preferredSide, showArrow: true, minLeft: minLeftMargin });
        popup.style.visibility = "hidden";
        popup.style.display = "block";
        positionFullPopup({ preferredSide });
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
        minLeft: popupAnchor.minLeft,
        showArrow: popupAnchor.showArrow
      });
      popupAnchor.side = placement.side;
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
          const r = currentRange.getBoundingClientRect();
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
        anchorRect: getCurrentAnchorRect(),
        popupRect: hasPopup ? popup.getBoundingClientRect() : null,
        options: translatePopup && translatePopup.style.display !== "none" ? { graceMs: 300 } : void 0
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
            if (child.className !== "popup-qa-container" && child.className !== "qa-upper-display") {
              child.style.display = "";
            }
          });
        }
      }
      hideTranslatePopup();
      if (!hasUserSelection && !keepHighlight) {
        currentWord = null;
        removeHighlight();
      }
      clearQAContext();
    }
    function highlightText(textNode, offset, result) {
      try {
        removeHighlight();
        const length = result.length;
        const end = Math.min(offset + length, textNode.textContent.length);
        const originalText = textNode.textContent.substring(offset, end);
        const range = document.createRange();
        range.setStart(textNode, offset);
        range.setEnd(textNode, end);
        currentRange = range;
        if (popupDisplayStyle === "ruby") {
          const wrapper = document.createElement("ruby");
          wrapper.className = "jyutping-hover-ruby hl-" + (rubyHoverStyle || "ruby-red");
          if (rubyRtBackground === "solid") {
            wrapper.classList.add("with-bg");
          } else if (rubyRtBackground === "fade") {
            wrapper.classList.add("fade-bg");
          }
          if (isElementOnDarkBackground(textNode.parentElement)) {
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
        } else if (typeof CSS !== "undefined" && CSS.highlights) {
          const styleKey = highlightStyle || "yellow";
          if (styleKey === "border-dashed") {
            if (highlightOverlay) {
              const rect = range.getBoundingClientRect();
              if (rect.width > 0 && rect.height > 0) {
                highlightOverlay.style.top = `${rect.top - 2}px`;
                highlightOverlay.style.left = `${rect.left - 2}px`;
                highlightOverlay.style.width = `${rect.width + 4}px`;
                highlightOverlay.style.height = `${rect.height + 4}px`;
                highlightOverlay.style.display = "block";
              }
            }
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
      }
      if (highlightOverlay) {
        highlightOverlay.style.display = "none";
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
        highlightedRubyElement.classList.remove("jyutping-highlight", "jyutping-clicked-hover");
        highlightedRubyElement.classList.remove("hl-yellow", "hl-blue", "hl-red", "hl-green", "hl-gray", "hl-underline-dashed", "hl-border-dashed");
        highlightedRubyElement = null;
      }
      currentRange = null;
    }
    function findTranslatableBlock(x, y) {
      let el = document.elementFromPoint(x, y);
      if (!el) return null;
      if (el.closest("#cantonese-popup-dict, #cantonese-translate-popup, .jyutping-cantonese-trans")) return null;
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
    function translateBlockAtPoint(x, y) {
      if (x === 0 && y === 0) return;
      const block = findTranslatableBlock(x, y);
      if (!block) return;
      const existingId = block.getAttribute("data-jyutping-trans-id");
      if (existingId) {
        removeBlockTranslation(block);
        return;
      }
      const id = ++paraTransSeq;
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
      if (!html || !hasTextContent) return;
      const hasComplexMedia = !!block.querySelector('video, iframe, [data-module-type="video"], [class*="video"]');
      const isReplaceMode = paragraphTransMode === "replace" && !hasComplexMedia;
      const translationEl = createTranslationPlaceholder(block);
      block.setAttribute("data-jyutping-trans-id", String(id));
      pendingParaTrans.set(id, { block, translationEl, isReplaceMode });
      chrome.runtime.sendMessage({ action: "aiTranslateParagraph", id, html, textContent, direction: paragraphTransDirection });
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
      if (!translationEl || !translationEl.parentNode) {
        if (block) block.removeAttribute("data-jyutping-trans-id");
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
        const speakerIcon = document.createElement("button");
        speakerIcon.className = "jyutping-speaker-btn";
        speakerIcon.innerHTML = `
        <svg class="tts-speaker-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
          <path class="tts-wave tts-wave-1" d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>
          <path class="tts-wave tts-wave-2" d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>
        </svg>
      `;
        speakerIcon.title = paragraphTransDirection === "target_to_yue" ? "朗讀粵語翻譯" : "朗讀翻譯";
        speakerIcon.addEventListener("click", (e) => {
          e.stopPropagation();
          e.preventDefault();
          const textToSpeak = finalTargetEl.textContent.trim();
          speakCantonese(textToSpeak, speakerIcon);
        });
        finalTargetEl.appendChild(speakerIcon);
      } else {
        translationEl.remove();
        if (block) block.removeAttribute("data-jyutping-trans-id");
        showToast("粵語翻譯失敗：" + (error || "未知錯誤"));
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
        if (!isEnabled) {
          hidePopup();
          if (isFullPageRubyActive) removeRubyAnnotations(document.body);
        } else {
          if (isFullPageRubyActive) injectRubyAnnotations(document.body);
        }
      } else if (request.action === "changeHoverModifier") {
        hoverModifier = request.modifier;
        if (hoverModifier !== "none" && popup && !isMouseOverPopup) {
          hidePopup();
        }
      } else if (request.action === "changeDisplayMode") {
        displayMode = request.mode;
      } else if (request.action === "changeToneStyle") {
        toneStyle = request.style;
      } else if (request.action === "changePopupDisplayStyle") {
        popupDisplayStyle = request.style;
      } else if (request.action === "changeCompactExpandBtn") {
        compactExpandBtn = request.enabled;
      } else if (request.action === "changeEnableSubwordsFlyout") {
        enableSubwordsFlyout = request.enabled !== false;
      } else if (request.action === "changeRubyRtBackground") {
        rubyRtBackground = request.value;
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
        toggleRubyAnnotations();
      } else if (request.action === "addToWordbook") {
        const text = (request.text || "").trim();
        if (text) {
          const entry = dictionary && dictionary[text];
          const reading = currentActiveReading && currentActiveReading.word === text ? currentActiveReading : null;
          addWord({
            character: text,
            simplified: entry ? entry.simplified : text,
            jyutping: reading ? reading.jyutping : entry ? entry.jyutping : "",
            yale: reading ? reading.yale || jyutpingToYale(reading.jyutping) : entry ? jyutpingToYale(entry.jyutping) : "",
            english: reading ? reading.english || [] : entry ? localizeLegacyForDisplay(entry).english || [] : [],
            sourceUrl: window.location.href,
            sourceTitle: document.title,
            entry_id: entry && entry.entries && entry.entries[0] ? entry.entries[0].id : null
          }).then((result) => {
            if (result.isNew) {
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
      } else if (request.action === "updateParagraphTransEngine") {
        paragraphTransEngine = request.paragraphTransEngine || "bing";
      } else if (request.action === "changeParagraphTransDirection") {
        paragraphTransDirection = request.value || "yue_to_target";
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
    async function toggleRubyAnnotations() {
      console.log("[Content] toggleRubyAnnotations called. isEnabled:", isEnabled, "isFullPageRubyActive:", isFullPageRubyActive);
      if (!isEnabled) {
        console.log("[Content] Extension is disabled, aborting toggle.");
        return;
      }
      if (!dictionary || Object.keys(dictionary).length === 0) {
        showToast("正在加載粵語詞典，請稍候...", 1500);
        await loadDictionary();
      }
      isFullPageRubyActive = !isFullPageRubyActive;
      sessionStorage.setItem("jyutping_full_page_ruby", isFullPageRubyActive ? "true" : "false");
      if (isFullPageRubyActive) {
        console.log("[Content] Jyutping Full Page Ruby: ON");
        injectRubyAnnotations(document.body);
        startRubyObserver();
        showToast(tt("toastRubyEnabled"), 2e3, "success");
      } else {
        console.log("Jyutping Full Page Ruby: OFF");
        stopRubyObserver();
        removeRubyAnnotations(document.body);
        showToast(tt("toastRubyDisabled"), 2e3, "error");
      }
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
                if (node.tagName === "RUBY" && node.classList.contains("jyutping-ruby-injected")) continue;
                if (node.tagName === "RT") continue;
                if (node.id === "jyutping-toast-container" || node.id === "jyutping-popup") continue;
                if (["script", "style", "noscript"].includes(node.tagName.toLowerCase())) continue;
                shouldTrigger = true;
                break;
              } else if (node.nodeType === Node.TEXT_NODE) {
                if (/[\\u4e00-\\u9fff]/.test(node.textContent)) {
                  if (node.parentElement && node.parentElement.closest("ruby.jyutping-ruby-injected")) continue;
                  shouldTrigger = true;
                  break;
                }
              }
            }
          } else if (m.type === "characterData") {
            if (/[\\u4e00-\\u9fff]/.test(m.target.textContent)) {
              if (m.target.parentElement && m.target.parentElement.closest("ruby.jyutping-ruby-injected")) continue;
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
    function injectRubyAnnotations(rootElement) {
      console.log("[Content] injectRubyAnnotations started on element:", rootElement);
      if (!dictionary || Object.keys(dictionary).length === 0) {
        console.warn("[Content] Dictionary not loaded or empty! Cannot inject rubies.");
        return;
      }
      console.log("[Content] Dictionary seems valid, total entries:", Object.keys(dictionary).length);
      const walker = document.createTreeWalker(rootElement, NodeFilter.SHOW_TEXT, {
        acceptNode: function(node) {
          const parent = node.parentNode;
          if (!parent || !parent.tagName) return NodeFilter.FILTER_REJECT;
          const tagName = parent.tagName.toLowerCase();
          if (["script", "style", "noscript", "textarea", "input", "code", "pre", "ruby", "rt", "rp", "option", "optgroup", "title"].includes(tagName)) {
            return NodeFilter.FILTER_REJECT;
          }
          if (parent.closest("#jyutping-toast-container, #jyutping-popup")) {
            return NodeFilter.FILTER_REJECT;
          }
          if (parent.isContentEditable) {
            return NodeFilter.FILTER_REJECT;
          }
          if (!/[\u4e00-\u9fff]/.test(node.textContent)) {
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
        let currentIndex = 0;
        let nonChineseBuffer = "";
        while (currentIndex < text.length) {
          const char = text[currentIndex];
          if (/[\u4e00-\u9fff]/.test(char)) {
            if (nonChineseBuffer) {
              fragment.appendChild(document.createTextNode(nonChineseBuffer));
              nonChineseBuffer = "";
            }
            const remainingText = text.substring(currentIndex);
            try {
              const match = lookupWord(remainingText);
              if (match && match.length > 0) {
                const wordText = match.word;
                const entry = match.entry;
                let jpString = "";
                if (displayMode === "jyutping") {
                  jpString = entry.jyutping ? Array.isArray(entry.jyutping) ? entry.jyutping[0] : entry.jyutping : "";
                } else {
                  const baseJp = entry.jyutping ? Array.isArray(entry.jyutping) ? entry.jyutping[0] : entry.jyutping : "";
                  jpString = jyutpingToYale(baseJp);
                }
                if (jpString) {
                  if (toneDisplayStyle === "superscript") {
                    jpString = convertToSuperscriptTone(jpString);
                  } else if (toneDisplayStyle === "hidden") {
                    jpString = jpString.replace(/\d/g, "");
                  }
                  jpString = jpString.replace(/ /g, " ");
                  const ruby = document.createElement("ruby");
                  ruby.className = "jyutping-ruby-injected";
                  if (isElementOnDarkBackground(node.parentElement || node)) ruby.classList.add("dark-bg");
                  ruby.dataset.word = wordText;
                  const chars = wordText.split("");
                  const pinyins = jpString.split(" ");
                  if (chars.length === pinyins.length) {
                    for (let i = 0; i < chars.length; i++) {
                      ruby.appendChild(document.createTextNode(chars[i]));
                      const rt = document.createElement("rt");
                      rt.textContent = pinyins[i];
                      ruby.appendChild(rt);
                    }
                  } else {
                    ruby.appendChild(document.createTextNode(wordText));
                    const rt = document.createElement("rt");
                    rt.textContent = jpString;
                    ruby.appendChild(rt);
                  }
                  fragment.appendChild(ruby);
                  replacedWordsCount++;
                } else {
                  fragment.appendChild(document.createTextNode(wordText));
                }
                currentIndex += match.length;
              } else {
                nonChineseBuffer += char;
                currentIndex++;
              }
            } catch (err) {
              console.error("lookupWord error:", err);
              nonChineseBuffer += char;
              currentIndex++;
            }
          } else {
            nonChineseBuffer += char;
            currentIndex++;
          }
        }
        if (nonChineseBuffer) {
          fragment.appendChild(document.createTextNode(nonChineseBuffer));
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
            qaUpperDisplay.innerHTML = `<div style="color: var(--popup-text-muted); font-size: 13px; line-height: 1.4;">❌ 錯誤: ${chrome.runtime.lastError.message}</div>`;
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
            qaUpperDisplay.innerHTML = `<div style="color: var(--popup-text-muted); font-size: 13px; line-height: 1.4;">❌ 錯誤: ${response ? response.error : "未知錯誤"}</div>`;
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
