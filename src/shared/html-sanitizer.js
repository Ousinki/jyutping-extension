/**
 * 嚴格白名單 HTML 淨化器：AI 回覆經 marked 轉成 HTML 之後、放進頁面之前必經這一關。
 *
 * AI 回覆與第三方翻譯都是不可信輸入：模型可以被網頁內容或詞條誘導輸出 <script>、
 * <img onerror>、追蹤像素、javascript: 連結。marked 不做淨化（原樣保留內嵌 HTML），
 * 所以不能把 marked.parse() 的結果直接交給 innerHTML。
 *
 * 做法：用 DOMParser 解析成不會執行腳本、不會載入資源的惰性文件，再逐個節點「重建」到
 * 目標文件：只有白名單內的標籤會用 createElement 重新建立，屬性一律不複製（少數白名單
 * 屬性經過值檢查後才設定）。因此事件處理器、style、class、id、data-* 全部不會帶過去。
 *
 *   - 白名單標籤：重建，並遞歸處理子節點；
 *   - 危險容器（script / style / iframe / svg / 表單……）：連同內容整個丟棄；
 *   - 其餘未知標籤（div、font、img……）：只保留其文字 / 白名單子節點（img 沒有子節點，等同丟棄）；
 *   - 連結只接受絕對 https: 網址，其餘（javascript:、data:、http:、相對路徑）去掉 href，
 *     保留文字；保留下來的連結一律 target="_blank" rel="noopener noreferrer nofollow"。
 *
 * 以 esbuild 打包成全域 JyutHtmlSanitizer（html-sanitizer.js）供一般 <script> 頁面使用，
 * node 測試直接 import。
 */

/** 允許的格式標籤（小寫）。 */
export const ALLOWED_TAGS = Object.freeze([
  'p', 'br', 'strong', 'b', 'em', 'i', 'del', 's', 'code', 'pre',
  'ul', 'ol', 'li', 'blockquote',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'span', 'a',
  'table', 'thead', 'tbody', 'tr', 'th', 'td',
]);

/** 連同內容整個丟棄的標籤：內容不是給人看的文字，或本身會執行 / 載入 / 提交。 */
export const DROPPED_TAGS = Object.freeze([
  'script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet',
  'template', 'noscript', 'noembed', 'noframes', 'xmp', 'plaintext',
  'svg', 'math', 'link', 'meta', 'base', 'title', 'head',
  'form', 'input', 'button', 'select', 'option', 'textarea',
  'audio', 'video', 'source', 'track', 'picture', 'img', 'canvas', 'map', 'area',
  'dialog', 'slot', 'portal',
]);

const ALLOWED = new Set(ALLOWED_TAGS);
const DROPPED = new Set(DROPPED_TAGS);
const HTML_NS = 'http://www.w3.org/1999/xhtml';
const MAX_DEPTH = 64;
const ELEMENT_NODE = 1;
const TEXT_NODE = 3;

/**
 * 只放行絕對 https: 網址；回傳正規化後的網址，否則回傳 null。
 * @param {unknown} href
 * @returns {string | null}
 */
export function safeHttpsUrl(href) {
  if (typeof href !== 'string') return null;
  const raw = href.trim();
  if (!/^https:\/\//i.test(raw)) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || !url.hostname) return null;
    // 不接受帶帳密的網址（https://jyut.hk@evil.example/ 這類混淆寫法）
    if (url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}

function copySafeAttributes(src, out, tag) {
  if (tag === 'a') {
    const href = safeHttpsUrl(src.getAttribute('href'));
    if (href) {
      out.setAttribute('href', href);
      out.setAttribute('target', '_blank');
      out.setAttribute('rel', 'noopener noreferrer nofollow');
    }
  } else if (tag === 'th' || tag === 'td') {
    const align = (src.getAttribute('align') || '').toLowerCase();
    if (align === 'left' || align === 'right' || align === 'center') out.setAttribute('align', align);
  } else if (tag === 'ol') {
    const start = src.getAttribute('start') || '';
    if (/^-?\d{1,9}$/.test(start)) out.setAttribute('start', start);
  }
}

function rebuild(srcParent, outParent, doc, depth) {
  for (const node of Array.from(srcParent.childNodes)) {
    if (node.nodeType === TEXT_NODE) {
      outParent.appendChild(doc.createTextNode(node.nodeValue || ''));
      continue;
    }
    // 註解、處理指令、CDATA 等一律丟棄
    if (node.nodeType !== ELEMENT_NODE) continue;

    const tag = String(node.localName || '').toLowerCase();
    // 非 HTML 命名空間（SVG / MathML）整個丟棄
    if (node.namespaceURI !== HTML_NS || DROPPED.has(tag)) continue;
    // 過深的巢狀：不再深入（丟棄而非攤平，避免被用來製造超大輸出）
    if (depth >= MAX_DEPTH) continue;

    if (ALLOWED.has(tag)) {
      const out = doc.createElement(tag);
      copySafeAttributes(node, out, tag);
      rebuild(node, out, doc, depth + 1);
      outParent.appendChild(out);
    } else {
      // 未知標籤：拆掉外殼，只保留安全的子節點
      rebuild(node, outParent, doc, depth + 1);
    }
  }
}

function resolveDoc(doc) {
  const d = doc || (typeof document !== 'undefined' ? document : null);
  if (!d || !d.defaultView || typeof d.defaultView.DOMParser !== 'function') {
    throw new TypeError('sanitizeHtml needs a document with a DOMParser');
  }
  return d;
}

/**
 * 把不可信 HTML 淨化成 DocumentFragment（屬於 doc，可直接 appendChild / replaceChildren）。
 * 優先用這個：不經過第二次 HTML 解析。
 * @param {unknown} html
 * @param {Document} [doc]
 * @returns {DocumentFragment}
 */
export function sanitizeHtmlToFragment(html, doc) {
  const d = resolveDoc(doc);
  const fragment = d.createDocumentFragment();
  const parsed = new d.defaultView.DOMParser().parseFromString(String(html ?? ''), 'text/html');
  if (parsed && parsed.body) rebuild(parsed.body, fragment, d, 0);
  return fragment;
}

/**
 * 把不可信 HTML 淨化成 HTML 字串（只含白名單標籤與屬性）。
 * @param {unknown} html
 * @param {Document} [doc]
 * @returns {string}
 */
export function sanitizeHtml(html, doc) {
  const d = resolveDoc(doc);
  const holder = d.createElement('div');
  holder.appendChild(sanitizeHtmlToFragment(html, d));
  return holder.innerHTML;
}
