// DOM traversal / hit-testing helpers used by hover detection.
// Pure: DOM reads only, no shared extension state.

import { CJK_CHAR_RE } from './cantonese-segmenter.js';

export function isEditableElement(element) {
  if (!element) return false;

  const tagName = element.tagName.toLowerCase();

  // 輸入框和文本域
  if (tagName === 'input' || tagName === 'textarea') {
    return true;
  }

  // contenteditable 元素
  if (element.isContentEditable) {
    return true;
  }

  // 檢查父元素是否可編輯（對於嵌套元素）
  let parent = element.parentElement;
  while (parent) {
    if (parent.isContentEditable) {
      return true;
    }
    parent = parent.parentElement;
  }

  return false;
}

const FOREIGN_CJK_LANG_SUBTAGS = new Set(['ja', 'ko', 'vi', 'jpn', 'kor', 'vie']);

const FULL_PAGE_RUBY_SKIP_TAGS = new Set([
  'script', 'style', 'noscript', 'textarea', 'input', 'code', 'pre',
  'ruby', 'rt', 'rp', 'option', 'optgroup', 'title', 'svg', 'math',
]);

const FULL_PAGE_RUBY_SKIP_ANCESTOR_SELECTOR =
  'svg, math, #jyutping-toast-container, #jyutping-popup, #jyutping-shadow-host, #jyutping-jyutfont-hl-host, [data-jhk-tg-ui], ruby.jyutping-ruby-injected, ruby.jyutping-hover-ruby, ruby.jhk-feitsui-ruby';

/**
 * 判斷 BCP-47 / ISO-639 語言標籤是否屬於非漢語漢字圈語言（日語 Kanji、韓語 Hanja、越南語字喃），
 * 避免全文注音在多語網頁（如 X 時間線、維基百科外語詞條）上為日韓越文本誤標粵拼。
 */
export function isForeignCjkLangTag(lang) {
  if (!lang || typeof lang !== 'string') return false;
  const primary = lang.trim().split(/[-_]/)[0].toLowerCase();
  return FOREIGN_CJK_LANG_SUBTAGS.has(primary);
}

/**
 * 判斷某個 DOM 元素是否應在全文注音（injectRubyAnnotations / MutationObserver）中被跳過：
 * - 非文本／表單／代碼／已注音標籤，以及 <svg>、<math> 子樹；
 * - 可編輯區域與擴展自身 UI 容器；
 * - 最近一層非空 [lang] 祖先為日語（ja）、韓語（ko）或越南語（vi）的子樹（若內部嵌套 lang="yue"/"zh-*" 則正常注音）。
 */
export function shouldSkipFullPageRubyElement(element) {
  if (!element || !element.tagName) return true;
  const tag = element.tagName.toLowerCase();
  if (FULL_PAGE_RUBY_SKIP_TAGS.has(tag)) return true;
  if (isEditableElement(element)) return true;
  if (typeof element.closest === 'function') {
    if (element.closest(FULL_PAGE_RUBY_SKIP_ANCESTOR_SELECTOR)) return true;
    const langEl = element.closest('[lang]:not([lang=""])');
    if (langEl && typeof langEl.getAttribute === 'function') {
      if (isForeignCjkLangTag(langEl.getAttribute('lang'))) return true;
    }
  }
  return false;
}

export function hasEditableFocus() {
  const activeEl = document.activeElement;
  if (!activeEl) return false;

  // 如果焦點在我們自己的彈窗輸入框內，不視為外部可編輯元素獲得焦點
  if (activeEl.closest && (activeEl.closest('#cantonese-popup-dict') || activeEl.closest('#cantonese-translate-popup'))) {
    return false;
  }

  return (
    activeEl.tagName === 'INPUT' ||
    activeEl.tagName === 'TEXTAREA' ||
    activeEl.isContentEditable ||
    activeEl.getAttribute('contenteditable') === 'true' ||
    (activeEl.closest && activeEl.closest('[contenteditable="true"]'))
  );
}

export function getDeepestElementAtPoint(x, y) {
  let element = document.elementFromPoint(x, y);
  if (!element) return null;

  // 遞歸穿透 Shadow DOM
  while (element && element.shadowRoot) {
    const shadowElement = element.shadowRoot.elementFromPoint(x, y);
    if (!shadowElement || shadowElement === element) break;
    element = shadowElement;
  }

  return element;
}

export function getCaretRangeFromPointInShadow(x, y) {
  // 首先嘗試標準方法
  let range = document.caretRangeFromPoint(x, y);
  if (range && range.startContainer.nodeType === Node.TEXT_NODE) {
    return range;
  }

  // 如果標準方法失敗，嘗試穿透 Shadow DOM
  const element = getDeepestElementAtPoint(x, y);
  if (!element) return null;

  // 獲取元素所在的根（可能是 ShadowRoot 或 document）
  const root = element.getRootNode();

  // 如果是 ShadowRoot，使用它的 caretRangeFromPoint（如果支持）
  if (root && root !== document && typeof root.caretRangeFromPoint === 'function') {
    range = root.caretRangeFromPoint(x, y);
    if (range && range.startContainer.nodeType === Node.TEXT_NODE) {
      return range;
    }
  }

  // 回退方案：遍歷元素的文字節點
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

export function getTextNodesIn(element) {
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

/**
 * 找出游標「正下方」的中文字符偏移（字符級命中測試）；游標在字與字之間的空白、行尾空白、
 * 行距空隙等位置時返回 -1，避免空白處觸發或保留過期高亮。
 *
 * @param {Text} textNode
 * @param {number} clientX
 * @param {number} clientY
 * @param {number} [caretHint] caretRangeFromPoint 給出的插入點偏移；提供時只檢查其相鄰字符
 *   （O(1)，長文字節點上每幀命中測試也很便宜）。插入點是距離游標最近的字符邊界，
 *   游標下的字符必定是 hint 或 hint-1（行首/折行處再多看一格）。
 */
export function getAccurateOffset(textNode, clientX, clientY, caretHint) {
  const text = textNode.textContent;
  if (!text) return -1;

  const normalizeStart = (idx) => {
    if (idx < 0 || idx >= text.length) return -1;
    const code = text.charCodeAt(idx);
    // 若落在 UTF-16 低代理項（0xDC00..0xDFFF）且前一位是高代理項（0xD800..0xDBFF），對齊到字首高代理項
    if (code >= 0xdc00 && code <= 0xdfff && idx > 0) {
      const prev = text.charCodeAt(idx - 1);
      if (prev >= 0xd800 && prev <= 0xdbff) return idx - 1;
    }
    return idx;
  };

  const range = document.createRange();
  const checked = new Set();
  const hitAt = (rawIdx) => {
    const start = normalizeStart(rawIdx);
    if (start === -1 || checked.has(start)) return -1;
    checked.add(start);
    const cp = text.codePointAt(start);
    if (cp === undefined || !CJK_CHAR_RE.test(String.fromCodePoint(cp))) return -1;
    const step = cp > 0xffff ? 2 : 1;
    try {
      range.setStart(textNode, start);
      range.setEnd(textNode, Math.min(start + step, text.length));
      // 折行字符可能有多個矩形，逐一檢查
      const rects = range.getClientRects();
      for (const rect of rects) {
        if (rect.width === 0 || rect.height === 0) continue;
        if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) {
          return start;
        }
      }
    } catch (e) {
      // 忽略 range 操作錯誤
    }
    return -1;
  };

  if (typeof caretHint === 'number' && caretHint >= 0) {
    for (const candidate of [caretHint, caretHint - 1, caretHint + 1, caretHint - 2, caretHint + 2]) {
      const matched = hitAt(candidate);
      if (matched !== -1) return matched;
    }
    return -1;
  }

  // 無插入點提示時按完整 Unicode 碼位掃描
  for (let i = 0; i < text.length;) {
    const matched = hitAt(i);
    if (matched !== -1) return matched;
    const cp = text.codePointAt(i);
    i += cp !== undefined && cp > 0xffff ? 2 : 1;
  }

  // 光標不在任何中文字符上，不顯示
  return -1;
}

const BLOCK_OR_VOID_TAGS = new Set([
  'P', 'DIV', 'LI', 'UL', 'OL', 'DL', 'DT', 'DD',
  'TD', 'TH', 'TR', 'TABLE', 'THEAD', 'TBODY', 'TFOOT',
  'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'NAV', 'ASIDE', 'MAIN',
  'BLOCKQUOTE', 'PRE', 'FIGURE', 'FIGCAPTION', 'DETAILS', 'SUMMARY',
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'BR', 'HR', 'BUTTON', 'INPUT', 'TEXTAREA', 'SELECT', 'OPTION',
  'SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'IMG', 'VIDEO', 'AUDIO', 'CANVAS', 'IFRAME',
  'RUBY', 'RT', 'RP', 'SUP', 'SUB',
]);

const INLINE_TAGS = new Set([
  'SPAN', 'A', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'MARK', 'SMALL',
  'ABBR', 'CITE', 'Q', 'FONT', 'INS', 'DEL', 'BDI', 'BDO', 'TIME', 'DFN', 'CODE',
]);

function isTraversableInlineElement(el) {
  if (!el || el.nodeType !== 1) return false;
  const tag = (el.tagName || '').toUpperCase();
  if (BLOCK_OR_VOID_TAGS.has(tag)) return false;
  if (el.id === 'jyutping-toast-container' || el.id === 'jyutping-popup' || el.id === 'jyutping-shadow-host') {
    return false;
  }
  if (el.classList && (
    el.classList.contains('jyutping-ruby-injected') ||
    el.classList.contains('jyutping-hover-ruby') ||
    el.classList.contains('jhk-feitsui-ruby')
  )) {
    return false;
  }
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    try {
      const st = window.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden') return false;
      return st.display.startsWith('inline');
    } catch (_) {
      // 非真實瀏覽器環境退回標籤表判斷
    }
  }
  return INLINE_TAGS.has(tag);
}

/**
 * 從 (startTextNode, startOffset) 向後掃描最多 maxUnits 個 UTF-16 單元的視覺連續行內文本
 * （借鑒 Yomitan DOMTextScanner / 10ten：跨過流式 AI 網頁的相鄰碎片 Text 節點與行內 <span>，遇到塊級邊界或 <br> 立即停止），
 * 並提供 resolveEnd(utf16Length) 將匹配詞長還原為跨節點 DOM Range 的終點 { node, offset }。
 */
export function scanInlineText(startTextNode, startOffset, maxUnits = 24) {
  const firstFull = (startTextNode && startTextNode.textContent) || '';
  const firstTake = Math.min(maxUnits, Math.max(0, firstFull.length - startOffset));
  const firstSlice = firstFull.substring(startOffset, startOffset + firstTake);

  if (firstTake >= maxUnits || !startTextNode) {
    return {
      text: firstSlice,
      resolveEnd(len) {
        return {
          node: startTextNode,
          offset: Math.min(startOffset + Math.max(0, len), firstFull.length),
        };
      },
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
      const t = cur.textContent || '';
      if (t.length > 0) {
        const take = Math.min(remaining, t.length);
        pieces.push({ node: cur, start: 0, len: take, fullLen: t.length });
        combined += t.substring(0, take);
        remaining -= take;
      }
      step = advanceFrom(cur);
    } else if (cur.nodeType === 1) {
      if (!isTraversableInlineElement(cur)) {
        // 遇到 <br>、塊級標籤或角標（如 <sup>[W]</sup>）：立即停止拼接，防止跨段黏連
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
    },
  };
}
