/**
 * JHK 粵拼上標字體注入器（全文注音「粵拼字體模式」）
 *
 * 對標 Rubi Japanese furifont-injector.ts：
 * - 以 fetch -> ArrayBuffer -> FontFace API 載入 JHKJyutpingSans.woff2，繞過嚴格網頁 CSP font-src 限制；
 * - 透過 unicodeRange 僅接管漢字與中文標點，保留英文、數字、Emoji 與圖標字體原貌；
 * - 零文本節點改動、零 <ruby> DOM 拆字，滑鼠拖選複製 100% 為純漢字原文；
 * - 自動跳過代碼塊／等寬字體與擴展自身 UI，放寬過緊行高至 2.05，並對已有可見原生 <rt> 的 <ruby> 啟用 OpenType `ss01` 避免雙重注音。
 */

export const JYUTFONT_FAMILY = 'JHKJyutpingSans';
export const JYUTFONT_SMALL_FAMILY = 'JHKJyutpingSansSmall';
export const JYUTFONT_TINY_FAMILY = 'JHKJyutpingSansTiny';
export const JYUTFONT_ASSET_PATH = 'fonts/jyutfont/JHKJyutpingSans.woff2';
export const JYUTFONT_UNICODE_RANGE =
  'U+2E80-2FDF,U+3000-303F,U+3400-4DBF,U+4E00-9FFF,U+F900-FAFF,U+FE30-FE4F,U+FF00-FFEF,U+20000-323AF';

const STYLE_ID = 'jyutping-jyutfont-styles';
const ATTR_STACK = 'data-jhk-jyutfont';
const ATTR_TIGHT = 'data-jhk-jyutfont-tight';
const ATTR_SMALL = 'data-jhk-jyutfont-small';
const ATTR_TINY = 'data-jhk-jyutfont-tiny';
const ATTR_NATIVE_RUBY = 'data-jhk-jyutfont-native-ruby';
const HAN_RE = /\p{Script=Han}/u;
const MONOSPACED_RE = /mono|courier|consol|menlo|monaco|等寬|等幅/i;
const SKIP_SELECTOR =
  'script,style,noscript,textarea,input,option,optgroup,title,code,pre,kbd,samp,svg,rt,rp,#jyutping-popup,#jyutping-toast-container,#jyutping-longpress-ring,#jyutping-jyutfont-hl-host,[data-jhk-tg-ui]';
const COMPACT_CONTROL_SELECTOR = 'button,[role="button"],summary,select';
const ALL_JYUTFONT_FAMILIES = new Set([
  JYUTFONT_FAMILY,
  JYUTFONT_SMALL_FAMILY,
  JYUTFONT_TINY_FAMILY,
]);
const MARK_DELAY = 100;

let active = false;
let currentToneStyle = 'superscript';
let runId = 0;
let fontLoadPromise = null;
let loadedDocumentRef = null;
let stacks = [];
let seen = new WeakSet();
let observer = null;
let pendingRoots = new Set();
let markTimer = null;

export function normalizeFullPageRubyEngine(raw) {
  return raw === 'jyutfont' ? 'jyutfont' : 'ruby';
}

/**
 * 將音調顯示方式映射為 OpenType font-feature-settings：
 * - 'superscript'（右上角標 jyut⁶）：預設 calt（'normal'）
 * - 'hidden'（隱藏音調放大版 jyut）：'"ss02"'
 * - 'normal'（後方平排數字 jyut6）：'"ss03"'
 */
export function resolveJyutfontFeatureSettings(toneDisplayStyle) {
  if (toneDisplayStyle === 'hidden') return '"ss02"';
  if (toneDisplayStyle === 'normal') return '"ss03"';
  return 'normal';
}

export function setJyutfontToneStyle(toneDisplayStyle) {
  currentToneStyle =
    toneDisplayStyle === 'hidden' || toneDisplayStyle === 'normal'
      ? toneDisplayStyle
      : 'superscript';
  if (active) syncStylesheet();
}

/** 將 CSS font-family 字串拆分為獨立字體名稱（保留引號）。 */
export function parseFontStack(value) {
  return (String(value || '').match(/\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^,]+)/g) || [])
    .map((f) => f.trim())
    .filter(Boolean);
}

function unquoteFamily(family) {
  return String(family || '').replace(/^(["'])(.*)\1$/, '$2');
}

export function isMonospaceStack(stack) {
  const names = stack.map(unquoteFamily);
  return (
    names.some((n) => n === 'monospace' || n === 'ui-monospace') ||
    MONOSPACED_RE.test(names[0] || '')
  );
}

/**
 * 針對網頁小字號輔助文本（如維基 12-14px 頂部提示、圖說、側欄、註腳）自動匹配 size-adjust 托底放大字族，
 * 僅放大漢字與粵拼上標，不影響英文、數字及緊湊型按鈕控件。
 */
export function resolveJyutfontFamilyForElement(el, fontSize) {
  if (!Number.isFinite(fontSize) || fontSize <= 0 || fontSize >= 15.5) {
    return JYUTFONT_FAMILY;
  }
  if (el && typeof el.closest === 'function' && el.closest(COMPACT_CONTROL_SELECTOR)) {
    return JYUTFONT_FAMILY;
  }
  if (fontSize <= 12.5) {
    return JYUTFONT_TINY_FAMILY;
  }
  return JYUTFONT_SMALL_FAMILY;
}

/** 以單份 ArrayBuffer 同時註冊標準字族與小字 size-adjust 托底放大字族（零額外網絡請求、繞過網頁 CSP font-src）。 */
export async function loadJyutfontFace() {
  if (typeof FontFace === 'undefined' || typeof document === 'undefined' || !document.fonts) {
    return true;
  }
  if (fontLoadPromise && loadedDocumentRef === document) {
    return fontLoadPromise;
  }

  loadedDocumentRef = document;
  fontLoadPromise = (async () => {
    try {
      const runtime =
        typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.getURL === 'function'
          ? chrome.runtime
          : null;
      const url = runtime ? runtime.getURL(JYUTFONT_ASSET_PATH) : `/${JYUTFONT_ASSET_PATH}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buffer = await res.arrayBuffer();
      const baseDesc = {
        weight: '100 900',
        style: 'normal',
        unicodeRange: JYUTFONT_UNICODE_RANGE,
      };
      const faces = [
        new FontFace(JYUTFONT_FAMILY, buffer, baseDesc),
        new FontFace(JYUTFONT_SMALL_FAMILY, buffer, { ...baseDesc, sizeAdjust: '122%' }),
        new FontFace(JYUTFONT_TINY_FAMILY, buffer, { ...baseDesc, sizeAdjust: '134%' }),
      ];
      await Promise.all(faces.map((f) => f.load()));
      for (const f of faces) document.fonts.add(f);
      return true;
    } catch (err) {
      console.warn('[JHK Jyutfont] Failed to load JHKJyutpingSans.woff2:', err);
      fontLoadPromise = null;
      loadedDocumentRef = null;
      return false;
    }
  })();

  return fontLoadPromise;
}

function getOrCreateStyleEl() {
  let el = document.getElementById(STYLE_ID);
  if (!el) {
    el = document.createElement('style');
    el.id = STYLE_ID;
    (document.head || document.documentElement).appendChild(el);
  }
  return el;
}

function syncStylesheet() {
  if (!active) return;
  const el = getOrCreateStyleEl();
  const fontRules = stacks
    .map((entry, i) => `[${ATTR_STACK}="${i}"]{font-family:"${entry.family}",${entry.stack}!important}`)
    .join('\n');
  const feat = resolveJyutfontFeatureSettings(currentToneStyle);
  const featRule = feat !== 'normal' ? `\n[${ATTR_STACK}]{font-feature-settings:${feat}!important}` : '';
  el.textContent = `${fontRules}${featRule}\n[${ATTR_TIGHT}]{line-height:2.15!important}\n[${ATTR_SMALL}]{line-height:2.45!important}\n[${ATTR_TINY}]{line-height:2.65!important}\n[${ATTR_NATIVE_RUBY}],[${ATTR_NATIVE_RUBY}] *{font-feature-settings:"ss01"!important}`;
}

function hasVisibleNativeRt(ruby) {
  const rts = ruby.querySelectorAll('rt');
  if (!rts.length) return false;
  for (const rt of rts) {
    if (!rt.textContent || !rt.textContent.trim()) continue;
    const cs = getComputedStyle(rt);
    if (cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0') {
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
  const holders = new Set();
  for (const root of roots) {
    if (!root || !root.isConnected) continue;
    if (root.nodeType === Node.TEXT_NODE) {
      const parent = root.parentElement;
      if (!shouldSkipParent(parent) && HAN_RE.test(root.nodeValue || '')) {
        const ruby = parent.closest('ruby');
        if (ruby && hasVisibleNativeRt(ruby)) {
          ruby.setAttribute(ATTR_NATIVE_RUBY, '');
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
        return HAN_RE.test(node.nodeValue || '')
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_SKIP;
      },
    });
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const parent = n.parentElement;
      if (!parent) continue;
      const ruby = parent.closest('ruby');
      if (ruby && hasVisibleNativeRt(ruby)) {
        ruby.setAttribute(ATTR_NATIVE_RUBY, '');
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
  // 先批量讀取計算樣式，再統一寫入屬性以避免強制同步佈局抖動
  const candidates = [...holders]
    .filter((el) => !seen.has(el) && !el.hasAttribute(ATTR_STACK))
    .map((el) => {
      seen.add(el);
      const cs = getComputedStyle(el);
      const stack = parseFontStack(cs.fontFamily || 'sans-serif');
      while (stack.length > 0 && ALL_JYUTFONT_FAMILIES.has(unquoteFamily(stack[0] || ''))) {
        stack.shift();
      }
      const fontSize = Number.parseFloat(cs.fontSize);
      const lineHeight = Number.parseFloat(cs.lineHeight);
      const family = resolveJyutfontFamilyForElement(el, fontSize);
      let sizeTier = 'normal';
      if (family === JYUTFONT_TINY_FAMILY) sizeTier = 'tiny';
      else if (family === JYUTFONT_SMALL_FAMILY) sizeTier = 'small';

      const minLhRatio = sizeTier === 'tiny' ? 2.55 : sizeTier === 'small' ? 2.35 : 2.05;
      const tight =
        cs.lineHeight === 'normal' ||
        (Number.isFinite(fontSize) && Number.isFinite(lineHeight) && lineHeight < minLhRatio * fontSize);
      return { el, family, stack, tight, sizeTier };
    })
    .filter(({ stack }) => stack.length > 0 && !isMonospaceStack(stack));

  const prevCount = stacks.length;
  for (const { el, family, stack, tight, sizeTier } of candidates) {
    const stackStr = stack.join(',');
    const key = `${family}::${stackStr}`;
    let index = stacks.findIndex((s) => s.key === key);
    if (index === -1) {
      index = stacks.push({ key, family, stack: stackStr }) - 1;
    }
    el.setAttribute(ATTR_STACK, String(index));
    if (sizeTier === 'tiny') {
      if (tight) el.setAttribute(ATTR_TINY, '');
    } else if (sizeTier === 'small') {
      if (tight) el.setAttribute(ATTR_SMALL, '');
    } else if (tight) {
      el.setAttribute(ATTR_TIGHT, '');
    }
  }
  if (stacks.length > prevCount || !document.getElementById(STYLE_ID)) {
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

export async function enableJyutfontAnnotations(options = {}) {
  if (options && options.toneStyle !== undefined) {
    currentToneStyle =
      options.toneStyle === 'hidden' || options.toneStyle === 'normal'
        ? options.toneStyle
        : 'superscript';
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
          if (record.type === 'characterData') {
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

export function disableJyutfontAnnotations() {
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
  if (typeof document !== 'undefined') {
    const styleEl = document.getElementById(STYLE_ID);
    if (styleEl) styleEl.remove();
    document
      .querySelectorAll(
        `[${ATTR_STACK}],[${ATTR_TIGHT}],[${ATTR_SMALL}],[${ATTR_TINY}],[${ATTR_NATIVE_RUBY}]`,
      )
      .forEach((el) => {
        el.removeAttribute(ATTR_STACK);
        el.removeAttribute(ATTR_TIGHT);
        el.removeAttribute(ATTR_SMALL);
        el.removeAttribute(ATTR_TINY);
        el.removeAttribute(ATTR_NATIVE_RUBY);
      });
  }
  stacks = [];
  seen = new WeakSet();
}

export function isJyutfontActive() {
  return active;
}
