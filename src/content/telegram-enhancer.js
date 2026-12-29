/**
 * Telegram Web（Web K 與 Web A）粵語對話內聯雙語增強模組
 *
 * 設計要點：
 * 1. 同時支援 Telegram Web K（.bubble[data-mid]）與 Web A（.Message[data-message-id]）。
 * 2. 原文 DOM 零包裹、零破壞，完整保留 JHK 懸停查詞、粵拼發音與生詞收藏體驗。
 * 3. 譯文以行內容器 + 區塊分隔線插入於時間戳（.time / .MessageMeta）與表情回應之前，
 *    完美融入 Telegram 原生氣泡排版，不重疊時間戳、亦不產生多餘空白行。
 * 4. 本地零成本粵語特徵檢測 + IntersectionObserver 視口駐留節流 + 批量請求合併 + LRU 緩存。
 */

import { isMandarinBridgeEntry } from './feitsui-enhancer.js';
import { resolveContrastTargetLang } from '../../lang-preferences.js';
import { trackContentEvent } from './analytics-client.js';

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/u;

// 單字即可高置信度判定為粵語口語的專屬用字（含廣州簡體粵語常見字如「佢」「啰」「谂」，已排除「晒」「咪」「嘛」「估」「揀」等易誤判字）
const TIER1_CANTONESE_CHAR_RE =
  /[嘅嗰啲咗冇唔喺嚟佢畀俾搵揾睇諗谂噏呃氹唞瞓攞扐擳捽撳嘢乜喎囉啰㗎咋嘥嚿埞噃啩𠵱𡃁𥄫𨋢撚屌閪]/u;

// 繁體書面語中含有「係」(U+4FC2) 但並非粵語繫詞的固定雙字詞，檢測「係」前先剔除
const NON_CANTONESE_HAI_COMPOUNDS_RE =
  /關係|體係|係統|維係|干係|直係|旁係|派係|世係|係數|係列|聯繫/gu;

// 雙字及以上的地道粵語語法詞與高頻口語詞（同時兼容繁體粵語與廣州簡體粵語）
const TIER2_CANTONESE_PHRASE_RE =
  /幾時|几时|邊個|边个|邊度|边度|邊處|边处|點解|点解|點樣|点样|點算|点算|做咩|咩事|係咪|系咪|係咩|咪住|咪搞|好冇|得唔得|有冇|知唔知|可唔可以|使唔使|洗唔洗|唔該|唔该|多謝晒|多谢晒|唔該晒|唔该晒|食晒|睇晒|做晒|講晒|讲晒|用晒|完晒|我哋|你哋|佢哋|呢個|呢个|呢度|嗰個|嗰个|嗰度|一齊|一齐|幫手|帮手|去馬|去马|執字|执字|得閒|得闲|早幾日|早几日|琴日|尋日|寻日|聽日|听日|而家|依家|宜家|陣間|阵间|傾偈|倾偈|傾計|倾计|搞掂|無謂|无谓|求其|是但|犀利|巴閉|巴闭|孤寒|肉酸|核突|老細|老细|拍拖|吹水|食晏|返工|收工|返學|返学|屋企|後生|细路|細路|師兄|巴打|絲打|丝打|無咗|无咗|冇咗/u;

const EXCLUDED_BUBBLE_ANCESTORS_SELECTOR =
  '.pinned-container, .HeaderPinnedMessageWrapper, .chatlist, .LeftColumn, .chat-list, .popup, .Modal';

const IGNORED_MUTATION_SUBTREE_SELECTOR = [
  '[data-jhk-tg-ui]',
  '[data-jhk-tg-orig]',
  '.jhk-tg-trans',
  '.jhk-tg-orig-content',
  '[contenteditable="true"]',
  'input',
  'textarea',
  '.Composer',
  '.message-input-wrapper',
  '.input-message-container',
  '.chat-input',
  '#column-left',
  '.LeftColumn',
  '.chatlist',
  '.chat-list',
  '.pinned-container',
  '.HeaderPinnedMessageWrapper',
].join(', ');

const BUBBLE_SELECTOR = '.bubble[data-mid], .Message[data-message-id]';

function isOutgoingBubbleFast(bubbleEl) {
  return Boolean(
    bubbleEl &&
      bubbleEl.classList &&
      (bubbleEl.classList.contains('own') || bubbleEl.classList.contains('is-out'))
  );
}

const EXCLUDED_MESSAGE_SUBTREE_SELECTOR = [
  '.time',
  '.time-inner',
  'reactions-element',
  '.reactions',
  '.Reactions',
  '.MessageMeta',
  '.message-time',
  '.reply',
  '.EmbeddedMessage',
  '.webpage',
  '.WebPage',
  '.bubble-name',
  '.name',
  '.message-title',
  '.message-subheader',
  '[data-jhk-tg-ui]',
  '.jhk-tg-trans',
].join(', ');

const INSERT_BEFORE_META_SELECTOR = [
  'reactions-element',
  '.reactions',
  '.Reactions',
  '.time',
  '.MessageMeta',
  '.message-time',
  '.webpage',
  '.WebPage',
].join(', ');

const STORAGE_CHAT_MODES_KEY = 'jhk_tg_chat_modes_v1';
const STORAGE_HOVER_DICT_KEY = 'jhk_tg_hover_dict_v1';
const STYLE_ID = 'jhk-telegram-enhancer-style';

const SVG_NS = 'http://www.w3.org/2000/svg';

function createHeaderTranslateIcon(doc) {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '13.5');
  svg.setAttribute('height', '13.5');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.45');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('data-jhk-tg-ui', '1');

  const paths = [
    'M2.2 4.1h5.4',
    'M4.9 2.4v1.7',
    'M6.5 4.1c-.35 2.05-1.6 3.7-3.8 4.7',
    'M3.5 5.6c.85 1.15 2 2.1 3.4 2.8',
    'M8.7 13.5l2.15-5.5 2.15 5.5',
    'M9.4 11.8h2.9',
  ];
  for (const d of paths) {
    const p = doc.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    p.setAttribute('data-jhk-tg-ui', '1');
    svg.appendChild(p);
  }

  const slash = doc.createElementNS(SVG_NS, 'line');
  slash.setAttribute('class', 'jhk-tg-icon-slash');
  slash.setAttribute('x1', '2.1');
  slash.setAttribute('y1', '13.9');
  slash.setAttribute('x2', '13.9');
  slash.setAttribute('y2', '2.1');
  slash.setAttribute('data-jhk-tg-ui', '1');
  svg.appendChild(slash);

  return svg;
}

function createHeaderDictIcon(doc) {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '13.5');
  svg.setAttribute('height', '13.5');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.45');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('data-jhk-tg-ui', '1');

  const leftPage = doc.createElementNS(SVG_NS, 'path');
  leftPage.setAttribute('d', 'M2.2 3.6c1.8-.45 3.8-.45 5.8.45v8.7c-2-.9-4-.9-5.8-.45V3.6z');
  leftPage.setAttribute('data-jhk-tg-ui', '1');

  const rightPage = doc.createElementNS(SVG_NS, 'path');
  rightPage.setAttribute('d', 'M13.8 3.6c-1.8-.45-3.8-.45-5.8.45v8.7c2-.9 4-.9 5.8-.45V3.6z');
  rightPage.setAttribute('data-jhk-tg-ui', '1');

  const slash = doc.createElementNS(SVG_NS, 'line');
  slash.setAttribute('class', 'jhk-tg-icon-slash');
  slash.setAttribute('x1', '2.1');
  slash.setAttribute('y1', '13.9');
  slash.setAttribute('x2', '13.9');
  slash.setAttribute('y2', '2.1');
  slash.setAttribute('data-jhk-tg-ui', '1');

  svg.appendChild(leftPage);
  svg.appendChild(rightPage);
  svg.appendChild(slash);
  return svg;
}

/**
 * 構建 Telegram 頂欄兩個完全獨立的單色極簡圓角方塊開關（無共用外框滑塊感、無彩色圓點、無藍色聚焦框）
 * - 獨立開關 1：本對話粵語內聯翻譯（「自動翻譯」↔「手動」）
 * - 獨立開關 2：本頁詞典懸浮窗開關（「懸浮查詞」開 ↔ 關）
 */
export function buildTelegramHeaderToolbar(
  doc,
  { onCycleMode, onToggleHoverDict } = {}
) {
  const wrap = doc.createElement('div');
  wrap.className = 'jhk-tg-toolbar notranslate';
  wrap.setAttribute('translate', 'no');
  wrap.setAttribute('data-jhk-tg-ui', '1');

  function makeSwitchButton(extraClass) {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = `jhk-tg-switch-btn ${extraClass} notranslate`;
    btn.setAttribute('translate', 'no');
    btn.setAttribute('data-jhk-tg-ui', '1');
    // 阻止滑鼠點擊時獲取焦點：既消除 Chromium 預設藍色聚焦框，亦避免打斷底部聊天輸入框游標
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    return btn;
  }

  const transBtn = makeSwitchButton('jhk-tg-btn-trans');
  const transIcon = createHeaderTranslateIcon(doc);
  const transLabel = doc.createElement('span');
  transLabel.className = 'jhk-tg-btn-label';
  transLabel.setAttribute('data-jhk-tg-ui', '1');
  transLabel.textContent = '自動翻譯';
  transBtn.appendChild(transIcon);
  transBtn.appendChild(transLabel);

  transBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (typeof onCycleMode === 'function') onCycleMode();
  });

  const dictBtn = makeSwitchButton('jhk-tg-btn-dict');
  const dictIcon = createHeaderDictIcon(doc);
  const dictLabel = doc.createElement('span');
  dictLabel.className = 'jhk-tg-btn-label';
  dictLabel.setAttribute('data-jhk-tg-ui', '1');
  dictLabel.textContent = '懸浮查詞';
  dictBtn.appendChild(dictIcon);
  dictBtn.appendChild(dictLabel);

  dictBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (typeof onToggleHoverDict === 'function') onToggleHoverDict();
  });

  wrap.appendChild(transBtn);
  wrap.appendChild(dictBtn);

  function update({ mode = 'manual', hoverDictEnabled = true, uiLang = 'zh-HK' } = {}) {
    const lower = String(uiLang || '').toLowerCase();
    const isHans = lower === 'zh-cn' || lower === 'zh-hans';
    const isYue = lower === 'yue' || lower.startsWith('yue-');
    const normalizedMode = resolveTelegramChatMode(mode);

    transBtn.setAttribute('data-mode', normalizedMode);
    if (normalizedMode === 'auto') {
      const nextLabel = isHans ? '自动翻译' : '自動翻譯';
      const nextTitle = isHans
        ? '本群粤语内联翻译：自动翻译（点击切换为手动）'
        : isYue
          ? '呢個群嘅粵語內聯翻譯：自動翻譯（撳一下轉做手動）'
          : '本群粵語內聯翻譯：自動翻譯（點擊切換為手動）';
      if (transLabel.textContent !== nextLabel) transLabel.textContent = nextLabel;
      if (transBtn.title !== nextTitle) transBtn.title = nextTitle;
    } else {
      const nextLabel = isHans ? '手动' : '手動';
      const nextTitle = isHans
        ? '本群粤语内联翻译：手动模式（悬停气泡点击右上角「译」，点击切换回自动翻译）'
        : isYue
          ? '呢個群嘅粵語內聯翻譯：手動模式（指住氣泡撳右上角「譯」，再撳轉返自動翻譯）'
          : '本群粵語內聯翻譯：手動模式（懸停氣泡點擊右上角「譯」，點擊切換回自動翻譯）';
      if (transLabel.textContent !== nextLabel) transLabel.textContent = nextLabel;
      if (transBtn.title !== nextTitle) transBtn.title = nextTitle;
    }

    const nextDictLabel = isHans ? '悬浮查词' : '懸浮查詞';
    const nextDictActive = hoverDictEnabled ? 'true' : 'false';
    const nextDictTitle = hoverDictEnabled
      ? (isHans
          ? '本页词典悬浮窗：已开启（点击关闭本页悬浮查词）'
          : isYue
            ? '呢頁詞典懸浮窗：開緊（撳一下閂咗呢頁懸浮查詞）'
            : '本頁詞典懸浮窗：已開啟（點擊關閉本頁懸浮查詞）')
      : (isHans
          ? '本页词典悬浮窗：已关闭（点击恢复悬浮查词）'
          : isYue
            ? '呢頁詞典懸浮窗：熄咗（撳一下開返懸浮查詞）'
            : '本頁詞典懸浮窗：已關閉（點擊恢復懸浮查詞）');
    if (dictLabel.textContent !== nextDictLabel) dictLabel.textContent = nextDictLabel;
    if (dictBtn.getAttribute('data-active') !== nextDictActive) {
      dictBtn.setAttribute('data-active', nextDictActive);
    }
    if (dictBtn.title !== nextDictTitle) dictBtn.title = nextDictTitle;
  }

  update({ mode: 'manual', hoverDictEnabled: true, uiLang: 'zh-HK' });

  return {
    el: wrap,
    transBtn,
    dictBtn,
    update,
  };
}

/**
 * 判斷是否為 Telegram Web 網域（支援 web.telegram.org 及 k/a/z 子網域）
 */
export function isTelegramWebHost(hostname) {
  if (!hostname || typeof hostname !== 'string') return false;
  const h = hostname.trim().toLowerCase();
  return h === 'web.telegram.org' || /^[a-z0-9-]+\.web\.telegram\.org$/.test(h);
}

/**
 * 解析 Telegram 氣泡內聯譯文的目標語言：
 * - 非中文介面（en / ja / ko）直接翻譯為對應介面語言；
 * - 中文介面預設輸出簡體現代標準漢語（zh-Hans），與繁體粵語原文形成清晰視覺區隔；
 *   若用戶在擴展設定中明確選擇繁體字形（zhScript === 'hant'），則輸出 zh-Hant。
 */
export function resolveTelegramTargetLang({
  uiLang = 'zh-HK',
  zhScript = 'auto',
  contrastTargetLang = 'auto',
} = {}) {
  return resolveContrastTargetLang({ contrastTargetLang, uiLang, zhScript });
}

/**
 * 輕量字串雜湊（FNV-1a 32-bit），用於緩存鍵與 DOM 變更比對
 */
export function hashTelegramText(text) {
  const s = String(text || '');
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/**
 * 本地零成本判斷訊息是否包含明確粵語特徵，避免對普通話問候、英文連結或系統通知發起無效翻譯
 */
export function isLikelyCantoneseMessage(text, { hasCantoneseDictWord } = {}) {
  if (!text || typeof text !== 'string') return false;

  const cleaned = text
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/@[a-zA-Z0-9_]+/g, ' ')
    .trim();

  if (!cleaned || !CJK_RE.test(cleaned)) return false;

  if (TIER1_CANTONESE_CHAR_RE.test(cleaned)) return true;
  if (TIER2_CANTONESE_PHRASE_RE.test(cleaned)) return true;

  const withoutMandarinHai = cleaned.replace(NON_CANTONESE_HAI_COMPOUNDS_RE, '');
  if (withoutMandarinHai.includes('係')) return true;

  // 句末語氣詞「吖 / 喇」（排除「喇叭」「喇嘛」「吖啶」）
  if (!/喇叭|喇嘛|吖啶/u.test(cleaned) && /[吖喇](?:[！!？?。，,~～）)\]\s]|$)/u.test(cleaned)) {
    return true;
  }

  if (typeof hasCantoneseDictWord === 'function' && hasCantoneseDictWord(cleaned)) {
    return true;
  }

  return false;
}

/**
 * 從訊息容器中提取純淨正文（保留 <br> 換行與 emoji alt，過濾時間戳、表情回應、引用塊與插件自身節點）
 */
function extractCleanNodeText(rootEl) {
  if (!rootEl) return '';
  const chunks = [];

  function walk(node) {
    if (!node) return;
    if (node.nodeType === 3) {
      chunks.push(node.nodeValue || '');
      return;
    }
    if (node.nodeType !== 1) return;
    const el = /** @type {Element} */ (node);
    if (el.matches && el.matches(EXCLUDED_MESSAGE_SUBTREE_SELECTOR)) return;

    const tag = el.tagName.toLowerCase();
    if (tag === 'br') {
      chunks.push('\n');
      return;
    }
    if (tag === 'img') {
      const alt = el.getAttribute('alt');
      if (alt) chunks.push(alt);
      return;
    }

    const isBlock = tag === 'p' || tag === 'div';
    if (isBlock && chunks.length > 0 && !chunks[chunks.length - 1].endsWith('\n')) {
      chunks.push('\n');
    }
    for (let child = el.firstChild; child; child = child.nextSibling) {
      walk(child);
    }
    if (isBlock && chunks.length > 0 && !chunks[chunks.length - 1].endsWith('\n')) {
      chunks.push('\n');
    }
  }

  for (let child = rootEl.firstChild; child; child = child.nextSibling) {
    walk(child);
  }

  return chunks
    .join('')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t\u00a0]+$/g, '').replace(/^[ \t\u00a0]+/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * 解析單個 Telegram 訊息氣泡（兼容 Web K .bubble[data-mid] 與 Web A .Message[data-message-id]）
 */
export function extractTelegramMessagePayload(bubbleEl) {
  if (!bubbleEl || bubbleEl.nodeType !== 1) return null;
  if (bubbleEl.closest && bubbleEl.closest(EXCLUDED_BUBBLE_ANCESTORS_SELECTOR)) {
    return null;
  }
  if (
    bubbleEl.classList.contains('service') ||
    bubbleEl.classList.contains('is-service') ||
    bubbleEl.classList.contains('action-message')
  ) {
    return null;
  }

  // Telegram Web K (.bubble[data-mid])
  if (bubbleEl.classList.contains('bubble') && bubbleEl.hasAttribute('data-mid')) {
    const messageId = bubbleEl.getAttribute('data-mid') || '';
    const msgContainer = bubbleEl.querySelector('.bubble-content .message, .message');
    if (!msgContainer) return null;

    const text = extractCleanNodeText(msgContainer);
    if (!text) return null;

    const replyNode = bubbleEl.querySelector('.reply .reply-subtitle, .reply');
    const replyText = replyNode ? (replyNode.textContent || '').replace(/\s+/g, ' ').trim() : '';
    const hoverHost = bubbleEl.querySelector('.bubble-content') || bubbleEl;

    return {
      variant: 'k',
      messageId,
      isOutgoing: bubbleEl.classList.contains('is-out'),
      text,
      replyText,
      msgContainer,
      hoverHost,
    };
  }

  // Telegram Web A (.Message[data-message-id])
  if (bubbleEl.classList.contains('Message') && bubbleEl.hasAttribute('data-message-id')) {
    const messageId = bubbleEl.getAttribute('data-message-id') || '';
    const msgContainer = bubbleEl.querySelector('.content-inner .text-content, .text-content');
    if (!msgContainer) return null;

    const text = extractCleanNodeText(msgContainer);
    if (!text) return null;

    const replyNode = bubbleEl.querySelector('.EmbeddedMessage .message-text, .EmbeddedMessage');
    const replyText = replyNode ? (replyNode.textContent || '').replace(/\s+/g, ' ').trim() : '';
    const hoverHost = bubbleEl.querySelector('.content-inner, .message-content') || bubbleEl;

    return {
      variant: 'a',
      messageId,
      isOutgoing: bubbleEl.classList.contains('own'),
      text,
      replyText,
      msgContainer,
      hoverHost,
    };
  }

  return null;
}

function unwrapTelegramOriginalNodes(containerEl) {
  if (!containerEl || !containerEl.querySelectorAll) return;
  containerEl.querySelectorAll('.jhk-tg-orig-content').forEach((wrap) => {
    const parent = wrap.parentNode;
    if (!parent) return;
    while (wrap.firstChild) {
      parent.insertBefore(wrap.firstChild, wrap);
    }
    parent.removeChild(wrap);
    if (typeof parent.normalize === 'function') parent.normalize();
  });
}

function wrapTelegramOriginalNodes(msgContainer, transEl) {
  if (!msgContainer || msgContainer.querySelector(':scope > .jhk-tg-orig-content')) return;
  const doc = msgContainer.ownerDocument;
  const origWrap = doc.createElement('span');
  origWrap.className = 'jhk-tg-orig-content';
  origWrap.setAttribute('data-jhk-tg-orig', '1');

  const toWrap = [];
  for (let node = msgContainer.firstChild; node && node !== transEl; node = node.nextSibling) {
    if (node.nodeType === 1) {
      const el = /** @type {Element} */ (node);
      if (el.matches && el.matches(INSERT_BEFORE_META_SELECTOR)) break;
      if (el.hasAttribute && el.hasAttribute('data-jhk-tg-ui')) continue;
    }
    toWrap.push(node);
  }

  if (toWrap.length === 0) return;
  msgContainer.insertBefore(origWrap, toWrap[0]);
  for (const n of toWrap) {
    origWrap.appendChild(n);
  }
}

/**
 * 在氣泡正文下方或原位替換渲染內聯譯文（時間戳與表情回應始終保留原位；replace 模式無損包裹原文以便隨時還原）
 */
export function renderTelegramTranslation(
  bubbleEl,
  payload,
  { status = 'done', translation = '', textHash = '', displayMode = 'below' } = {}
) {
  const resolvedPayload = payload || extractTelegramMessagePayload(bubbleEl);
  if (!resolvedPayload || !resolvedPayload.msgContainer) return null;

  const isReplace = displayMode === 'replace';
  const { msgContainer } = resolvedPayload;
  const doc = msgContainer.ownerDocument;
  let transEl = msgContainer.querySelector(':scope > .jhk-tg-trans');

  if (!transEl) {
    transEl = doc.createElement('span');
    transEl.className = 'jhk-tg-trans notranslate';
    transEl.setAttribute('translate', 'no');
    transEl.setAttribute('data-jhk-tg-ui', '1');

    const dividerEl = doc.createElement('span');
    dividerEl.className = 'jhk-tg-trans-divider';
    dividerEl.setAttribute('data-jhk-tg-ui', '1');

    const textEl = doc.createElement('span');
    textEl.className = 'jhk-tg-trans-text';
    textEl.setAttribute('data-jhk-tg-ui', '1');

    transEl.appendChild(dividerEl);
    transEl.appendChild(textEl);

    // 插入在第一個尾部元數據節點（reactions-element / .time / .MessageMeta）之前，維持原生行內時間戳排版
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

  transEl.setAttribute('data-status', status);
  if (textHash) {
    transEl.setAttribute('data-jhk-tg-hash', textHash);
  }

  const textSpan = transEl.querySelector('.jhk-tg-trans-text');
  if (textSpan) {
    textSpan.textContent = status === 'loading' ? '粵譯中…' : String(translation || '');
  }

  if (isReplace) {
    if (status === 'loading') {
      // 載入期間保留粵語原文可見，不提前隱藏導致氣泡閃白塌陷
      if (bubbleEl) bubbleEl.setAttribute('data-jhk-tg-display', 'loading-replace');
    } else {
      wrapTelegramOriginalNodes(msgContainer, transEl);
      if (bubbleEl) bubbleEl.setAttribute('data-jhk-tg-display', 'replace');
    }
  } else {
    unwrapTelegramOriginalNodes(msgContainer);
    if (bubbleEl) bubbleEl.setAttribute('data-jhk-tg-display', 'below');
  }

  if (bubbleEl) {
    bubbleEl.setAttribute('data-jhk-tg-translated', status === 'done' ? '1' : 'loading');
  }
  return transEl;
}

/**
 * 移除指定氣泡內的譯文節點並無損還原被包裹的粵語原文節點
 */
export function removeTelegramTranslation(bubbleEl) {
  if (!bubbleEl || !bubbleEl.querySelectorAll) return;
  unwrapTelegramOriginalNodes(bubbleEl);
  bubbleEl.querySelectorAll('.jhk-tg-trans').forEach((el) => el.remove());
  bubbleEl.removeAttribute('data-jhk-tg-translated');
  bubbleEl.removeAttribute('data-jhk-tg-display');
}

/**
 * 建立容量受限的 LRU 翻譯緩存，供 Telegram 虛擬滾動 DOM 回收重掛載時 0ms 同步還原
 */
export function createTelegramTranslationCache(maxEntries = 600) {
  const limit = Math.max(1, Number(maxEntries) || 600);
  const map = new Map();

  return {
    get(key) {
      if (!map.has(key)) return null;
      const val = map.get(key);
      map.delete(key);
      map.set(key, val);
      return val;
    },
    set(key, value) {
      if (!key || typeof value !== 'string' || !value) return;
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
    },
  };
}

/**
 * 建立帶時間窗合併與同鍵去重的批量翻譯調度器
 */
export function createTelegramBatchScheduler({
  batchWindowMs = 120,
  maxBatchSize = 6,
  translateBatch,
} = {}) {
  const queueMap = new Map(); // key -> { item, resolvers, rejecters }
  const inFlightMap = new Map(); // key -> Promise<string>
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
        replyContext: record.item.replyContext || '',
        glossaryHints: record.item.glossaryHints || [],
      }));

      const batchPromise = (async () => {
        const resultMap = await translateBatch(batchItems);
        return resultMap || {};
      })();

      for (const [key, record] of slice) {
        const itemPromise = batchPromise
          .then((resMap) => {
            const val = resMap && typeof resMap[key] === 'string' ? resMap[key].trim() : '';
            record.resolvers.forEach((r) => r(val));
            return val;
          })
          .catch((err) => {
            record.rejecters.forEach((rej) => rej(err));
            throw err;
          })
          .finally(() => {
            inFlightMap.delete(key);
          });
        inFlightMap.set(key, itemPromise);
      }
    }
  }

  return {
    enqueue(item) {
      const key = item && item.key;
      if (!key) return Promise.resolve('');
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
            rejecters: [reject],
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
        record.resolvers.forEach((r) => r(''));
      }
      queueMap.clear();
    },
  };
}

/**
 * 從本地 JHK 詞典提取句中地道粵語詞彙提示（排除普通話橋接詞條），供 AI 模式精準消歧
 */
export function extractCantoneseGlossaryHints(text, dictionary, maxHints = 5) {
  if (!text || !dictionary || typeof dictionary !== 'object') return [];
  const chars = Array.from(text);
  const seen = new Set();
  const hints = [];

  for (let i = 0; i < chars.length && hints.length < maxHints; ) {
    if (!CJK_RE.test(chars[i])) {
      i++;
      continue;
    }
    let matchedLen = 0;
    for (let len = Math.min(5, chars.length - i); len >= 2; len--) {
      const word = chars.slice(i, i + len).join('');
      const entry = dictionary[word];
      if (!entry || isMandarinBridgeEntry(entry)) continue;
      matchedLen = len;
      if (seen.has(word)) break;

      const firstDef = entry.entries?.[0]?.defs?.[0];
      const yueGloss = firstDef?.yue ? String(firstDef.yue).replace(/\s+/g, ' ').trim() : '';
      const engGloss = firstDef?.eng
        ? String(firstDef.eng).replace(/\s+/g, ' ').trim()
        : Array.isArray(entry.english) && entry.english[0]
          ? String(entry.english[0]).trim()
          : '';

      if (/^\[(?:國|国|普通話|普通话|Mandarin)\]/i.test(yueGloss) || /^\[(?:Mandarin)\]/i.test(engGloss)) {
        continue;
      }

      if (yueGloss || engGloss) {
        seen.add(word);
        const summary = [yueGloss, engGloss].filter(Boolean).join(' / ').slice(0, 80);
        hints.push(`${word}: ${summary}`);
      }
      break;
    }
    i += matchedLen || 1;
  }

  return hints;
}

/**
 * 識別當前 Telegram Web 活躍對話 ID，用於按群組/對話獨立記憶開關模式
 */
function detectActiveChatId(doc, loc) {
  const activeChatK = doc.querySelector('.chat.active[data-peer-id], .chat[data-peer-id]');
  if (activeChatK) {
    const peerId = activeChatK.getAttribute('data-peer-id');
    if (peerId) return `peer:${peerId}`;
  }
  const peerTitleK = doc.querySelector('.chat.active .topbar .peer-title, .topbar .peer-title');
  const hash = (loc && loc.hash ? String(loc.hash).trim() : '').replace(/^#/, '');
  if (hash) return `hash:${hash}`;
  if (peerTitleK && peerTitleK.textContent) {
    return `title:${peerTitleK.textContent.trim().slice(0, 48)}`;
  }
  const titleA = doc.querySelector('.MiddleHeader .fullName, .MiddleHeader h3');
  if (titleA && titleA.textContent) {
    return `title:${titleA.textContent.trim().slice(0, 48)}`;
  }
  return 'default';
}

/**
 * 一個對話的翻譯模式。自動翻譯會把收到的訊息送到翻譯服務，所以必須由使用者在該對話
 * 親自開啟（儲存值是 'auto'）；沒有儲存過、或任何其他值，一律是手動（不會自動送出任何訊息）。
 */
export function resolveTelegramChatMode(saved) {
  return saved === 'auto' ? 'auto' : 'manual';
}

function loadChatModesMap() {
  try {
    const raw = window.localStorage.getItem(STORAGE_CHAT_MODES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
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
  } catch (e) {}
}

function loadHoverDictPref() {
  try {
    return window.localStorage.getItem(STORAGE_HOVER_DICT_KEY) !== '0';
  } catch (e) {
    return true;
  }
}

function saveHoverDictPref(active) {
  try {
    window.localStorage.setItem(STORAGE_HOVER_DICT_KEY, active ? '1' : '0');
  } catch (e) {}
}

export function injectTelegramStyles(doc) {
  if (doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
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

/**
 * 初始化 Telegram Web 內聯粵語翻譯增強器（非 Telegram 網域立即返回 null，零開銷）
 */
export function initTelegramEnhancer({
  isExtensionEnabled = () => true,
  getUiLang = () => 'zh-HK',
  getZhScript = () => 'auto',
  getContrastTargetLang = () => 'auto',
  getParagraphTransEngine = () => 'bing',
  getParagraphTransMode = () => 'below',
  getDictionary = () => null,
  hasCantoneseDictWord,
  onHoverPopupChange,
} = {}) {
  if (typeof window === 'undefined' || !isTelegramWebHost(window.location.hostname)) {
    return null;
  }

  let enabled = Boolean(isExtensionEnabled());
  let hoverDictEnabled = loadHoverDictPref();
  const cache = createTelegramTranslationCache(600);
  const skipCache = new Map(); // cacheKey -> expireAtMs (negative / no-op cache prevents retry loops)
  const observedBubbles = new WeakSet();
  const dwellTimers = new WeakMap();
  let visibleBubbles = new Set();
  let mutationScanTimer = null;
  let pendingFullScan = false;
  let pendingHeaderCheck = false;
  const dirtyBubbles = new Set();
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
        contrastTargetLang: getContrastTargetLang(),
      });
      const engine = getParagraphTransEngine() === 'ai' ? 'ai' : 'bing';
      return new Promise((resolve) => {
        try {
          chrome.runtime.sendMessage(
            {
              action: 'translateTelegramBatch',
              items,
              targetLang,
              engine,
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
    },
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
    const nextVal = enabled ? mode : 'off';
    if (document.documentElement.getAttribute('data-jhk-tg-mode') !== nextVal) {
      withInternalDomWrite(() => {
        document.documentElement.setAttribute('data-jhk-tg-mode', nextVal);
      });
    }
  }

  function updateHeaderButtonUI() {
    const mode = getCurrentChatMode();
    syncModeAttribute(mode);
    if (!headerToolbar) return;
    const nextDisplay = enabled ? 'inline-flex' : 'none';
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
          headerToolbar.el.style.display = 'none';
        });
      }
      return;
    }
    const hostBar =
      document.querySelector('.chat.active .topbar .chat-info-container .chat-utils') ||
      document.querySelector('.topbar .chat-info-container .chat-utils') ||
      document.querySelector('.MiddleHeader .HeaderActions') ||
      document.querySelector('.MiddleHeader .header-tools');

    if (!hostBar) return;

    if (!headerToolbar || !headerToolbar.el.isConnected || headerToolbar.el.parentElement !== hostBar) {
      withInternalDomWrite(() => {
        if (headerToolbar && headerToolbar.el.parentElement) headerToolbar.el.remove();
        headerToolbar = buildTelegramHeaderToolbar(document, {
          onCycleMode: () => {
            const chatId = detectActiveChatId(document, window.location);
            const cur = computeCurrentChatMode();
            const next = cur === 'auto' ? 'manual' : 'auto';
            cachedChatMode = next;
            saveChatMode(chatId, next);
            updateHeaderButtonUI();

            if (next === 'manual') {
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
            if (typeof onHoverPopupChange === 'function') {
              onHoverPopupChange(hoverDictEnabled);
            }
          },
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
      contrastTargetLang: getContrastTargetLang(),
    });
    const engine = getParagraphTransEngine() === 'ai' ? 'ai' : 'bing';
    return `${targetLang}|${engine}|${hashTelegramText(text)}`;
  }

  function ensureBubbleHoverButton(bubbleEl, payload) {
    if (!payload || !payload.hoverHost || !CJK_RE.test(payload.text)) return;
    const host = payload.hoverHost;
    if (host.querySelector(':scope > .jhk-tg-hover-btn')) {
      syncBubbleHoverButtonLabel(bubbleEl);
      return;
    }

    withInternalDomWrite(() => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'jhk-tg-hover-btn notranslate';
      btn.setAttribute('translate', 'no');
      btn.setAttribute('data-jhk-tg-ui', '1');
      btn.textContent = bubbleEl.getAttribute('data-jhk-tg-translated') === '1' ? '收起' : '譯';
      btn.title = 'JHK 粵語翻譯此訊息';

      // 阻止滑鼠按下時讓按鈕獲取焦點：徹底消除點擊後的瀏覽器藍色聚焦框，亦不搶走輸入框焦點
      btn.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
      });

      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        if (bubbleEl.getAttribute('data-jhk-tg-translated') === '1') {
          withInternalDomWrite(() => {
            removeTelegramTranslation(bubbleEl);
            bubbleEl.removeAttribute('data-jhk-tg-manual');
            bubbleEl.setAttribute('data-jhk-tg-dismissed', '1');
          });
          syncBubbleHoverButtonLabel(bubbleEl);
        } else {
          withInternalDomWrite(() => {
            bubbleEl.removeAttribute('data-jhk-tg-dismissed');
            bubbleEl.setAttribute('data-jhk-tg-manual', '1');
          });
          translateBubble(bubbleEl, { forceManual: true });
        }
      });

      host.appendChild(btn);
    });
  }

  function resolveDisplayMode() {
    return getParagraphTransMode() === 'replace' ? 'replace' : 'below';
  }

  function syncBubbleHoverButtonLabel(bubbleEl) {
    if (!bubbleEl) return;
    const btn = bubbleEl.querySelector('.jhk-tg-hover-btn');
    if (!btn) return;
    const isDone = bubbleEl.getAttribute('data-jhk-tg-translated') === '1';
    const isReplaced = bubbleEl.getAttribute('data-jhk-tg-display') === 'replace';
    const isHans =
      String(getUiLang() || '').toLowerCase() === 'zh-cn' ||
      String(getUiLang() || '').toLowerCase() === 'zh-hans';
    const nextText = isDone ? (isReplaced ? '原文' : '收起') : (isHans ? '译' : '譯');
    const nextTitle = isDone
      ? isReplaced
        ? (isHans ? '点击切换回粤语原文' : '點擊切換回粵語原文')
        : (isHans ? '收起译文' : '收起譯文')
      : (isHans ? 'JHK 粤语翻译此消息' : 'JHK 粵語翻譯此訊息');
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
    if (mode === 'off') return;
    if (!forceManual && mode !== 'auto') return;
    if (!forceManual && bubbleEl.getAttribute('data-jhk-tg-dismissed') === '1') return;
    // 自動模式下快速跳過自己發出的訊息，避免無謂的 DOM 文字樹遍歷
    if (!forceManual && isOutgoingBubbleFast(bubbleEl)) return;

    const payload = extractTelegramMessagePayload(bubbleEl);
    if (!payload) return;

    if (!forceManual && payload.isOutgoing) return;

    const textHash = hashTelegramText(payload.text);
    const displayMode = resolveDisplayMode();
    const existing = payload.msgContainer.querySelector(':scope > .jhk-tg-trans');
    if (existing && existing.getAttribute('data-jhk-tg-hash') === textHash) {
      const existingStatus = existing.getAttribute('data-status');
      if (existingStatus === 'loading') return;
      if (existingStatus === 'done' && bubbleEl.getAttribute('data-jhk-tg-display') === displayMode) {
        return;
      }
    }

    const cacheKey = makeCacheKey(payload.text);
    if (!forceManual) {
      const skipUntil = skipCache.get(cacheKey);
      if (skipUntil && Date.now() < skipUntil) return;
    }

    if (
      !forceManual &&
      !isLikelyCantoneseMessage(payload.text, { hasCantoneseDictWord })
    ) {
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
          status: 'done',
          translation: cached,
          textHash,
          displayMode,
        });
      });
      syncBubbleHoverButtonLabel(bubbleEl);
      return;
    }

    withInternalDomWrite(() => {
      renderTelegramTranslation(bubbleEl, payload, {
        status: 'loading',
        translation: '',
        textHash,
        displayMode,
      });
    });

    const dict = getDictionary();
    const engine = getParagraphTransEngine() === 'ai' ? 'ai' : 'bing';
    const glossaryHints =
      engine === 'ai' && dict ? extractCantoneseGlossaryHints(payload.text, dict, 5) : [];

    try {
      const translated = await scheduler.enqueue({
        key: cacheKey,
        text: payload.text,
        replyContext: payload.replyText,
        glossaryHints,
      });

      if (!bubbleEl.isConnected || !enabled || getCurrentChatMode() === 'off') {
        withInternalDomWrite(() => removeTelegramTranslation(bubbleEl));
        return;
      }

      if (!translated) {
        setSkipCache(cacheKey, Date.now() + 30000);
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
            status: 'done',
            translation: translated,
            textHash,
            displayMode: resolveDisplayMode(),
          });
        });
        syncBubbleHoverButtonLabel(bubbleEl);
      }
    } catch (e) {
      setSkipCache(cacheKey, Date.now() + 30000);
      withInternalDomWrite(() => removeTelegramTranslation(bubbleEl));
      syncBubbleHoverButtonLabel(bubbleEl);
    }
  }

  const intersectionObserver =
    typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              const bubbleEl = entry.target;
              if (entry.isIntersecting) {
                visibleBubbles.add(bubbleEl);
                if (!enabled || getCurrentChatMode() !== 'auto' || isOutgoingBubbleFast(bubbleEl)) {
                  continue;
                }
                const payload = extractTelegramMessagePayload(bubbleEl);
                if (payload && !payload.isOutgoing) {
                  // 緩存命中則 0ms 同步渲染（解決虛擬滾動閃爍）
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
          { rootMargin: '80px 0px 80px 0px', threshold: 0.05 }
        )
      : null;

  function registerBubble(bubbleEl) {
    if (!bubbleEl || bubbleEl.nodeType !== 1) return;
    if (bubbleEl.closest && bubbleEl.closest(EXCLUDED_BUBBLE_ANCESTORS_SELECTOR)) return;

    // 自動模式下快速跳過自己發出的氣泡（零 DOM 文字樹遍歷，亦不向 Teact 氣泡注入懸停按鈕）
    if (getCurrentChatMode() === 'auto' && isOutgoingBubbleFast(bubbleEl) && !bubbleEl.querySelector('.jhk-tg-trans')) {
      if (!observedBubbles.has(bubbleEl)) {
        observedBubbles.add(bubbleEl);
        if (intersectionObserver) intersectionObserver.observe(bubbleEl);
      }
      return;
    }

    const payload = extractTelegramMessagePayload(bubbleEl);
    if (!payload) return;

    // 若虛擬滾動就地改寫了文字但保留了同一個 DOM 元素，檢查雜湊是否仍一致
    const existing = payload.msgContainer.querySelector(':scope > .jhk-tg-trans');
    if (existing) {
      const currentHash = hashTelegramText(payload.text);
      if (existing.getAttribute('data-jhk-tg-hash') !== currentHash) {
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
      // 沒有 IntersectionObserver 時無從得知可見與否：一律視為可見，否則切換到自動後已登記的氣泡不會翻譯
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
      trackContentEvent('site_enhancer', { site: 'telegram', action: 'activate' });
    }
    bubbles.forEach((b) => registerBubble(b));
  }

  function clearAllRenderedTranslations() {
    withInternalDomWrite(() => {
      unwrapTelegramOriginalNodes(document);
      document.querySelectorAll('.jhk-tg-trans').forEach((el) => el.remove());
      document.querySelectorAll('[data-jhk-tg-translated], [data-jhk-tg-display]').forEach((el) => {
        el.removeAttribute('data-jhk-tg-translated');
        el.removeAttribute('data-jhk-tg-display');
        el.removeAttribute('data-jhk-tg-manual');
        syncBubbleHoverButtonLabel(el);
      });
    });
  }

  function clearAutoRenderedTranslations() {
    withInternalDomWrite(() => {
      document.querySelectorAll('[data-jhk-tg-translated]').forEach((el) => {
        if (el.getAttribute('data-jhk-tg-manual') === '1') return;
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

  // 滑鼠懸停氣泡時才延遲掛載「譯 / 收起」按鈕：徹底避免對 Teact 正在動畫/分組的氣泡主動插入節點
  document.addEventListener(
    'mouseover',
    (e) => {
      if (!enabled || getCurrentChatMode() === 'off') return;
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
      if (m.type === 'characterData') {
        const parent = m.target && m.target.parentElement;
        if (!parent || (parent.closest && parent.closest(IGNORED_MUTATION_SUBTREE_SELECTOR))) continue;
        const bubble = parent.closest ? parent.closest(BUBBLE_SELECTOR) : null;
        if (bubble) {
          dirtyBubbles.add(bubble);
          queued = true;
        }
        continue;
      }
      if (m.type !== 'childList') continue;
      const targetEl = m.target && m.target.nodeType === 1 ? m.target : m.target && m.target.parentElement;
      if (targetEl && targetEl.closest && targetEl.closest(IGNORED_MUTATION_SUBTREE_SELECTOR)) continue;
      for (const node of m.addedNodes) {
        if (node.nodeType !== 1) continue;
        const el = /** @type {Element} */ (node);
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
        if (
          (el.matches && el.matches('.MiddleHeader, .topbar, .chat-info-container, #MiddleColumn')) ||
          (el.querySelector && el.querySelector('.MiddleHeader, .topbar'))
        ) {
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
      characterData: true,
    });
  }

  window.addEventListener('hashchange', () => {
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
            headerToolbar.el.style.display = 'none';
          });
        }
        syncModeAttribute('off');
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
    },
  };
}
