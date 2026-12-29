// Whitelist HTML sanitizer and local 4-way paragraph register classifier.
//
// 1. sanitizeTranslatedHtml: parses untrusted translated HTML in an inert
//    <template> and keeps only a small inline tag/attribute whitelist.
// 2. classifyParagraphRegister & resolveParagraphTranslationPlan: < 0.1 ms
//    offline two-axis (register x script) detector separating Cantonese
//    (Traditional & Simplified), Simplified Mandarin, Traditional Written
//    Chinese, and Foreign text for automatic bidirectional translation & TTS.

import { isLikelyCantoneseMessage, resolveTelegramTargetLang } from './telegram-enhancer.js';

const CJK_CHAR_GLOBAL_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/gu;
const KANA_OR_HANGUL_GLOBAL_RE = /[\u3040-\u30ff\uac00-\ud7af]/gu;
const LATIN_LETTER_GLOBAL_RE = /[A-Za-zÀ-ÖØ-öø-ÿ]/gu;

// 嚴格一一對應的高頻繁簡異形字集合（即使在 zh-hant-to-hans.json 尚未異步載入前，首次按鍵亦能 0ms 精準判別）
const HANT_DISTINCT_SET = new Set(
  '這個們說沒會發對現時東車書長門問間開關國語學體實經進動種樣點從還讓覺認議論設記識證評詞譯試話該請讀課誰調談謝資賽贊贏達遠連遲選際陸陳險隨隱難頁預領題風飛飯館馬驗魚鳥齊龍愛備筆邊標處傳創帶單當導燈遞斷隊爾婦復蓋構購顧觀漢號護懷壞歡環擊繼價堅檢見薦漸講節潔僅驚競舊劇據懼塊虧類禮聯練療臨鄰亂麼夢滅腦盤憑啟簽權勸確熱榮軟殺傷燒紹審聲勝聖師濕詩勢釋視壽輸屬術樹數雙順絲訴雖歲損縮態嘆聽統頭圖團脫灣萬網違圍為維偉衛溫聞穩無務誤習戲細顯憲縣線鄉響項寫興須續懸尋訓訊壓嚴顏厭養藥業葉醫儀藝億憶義異陰銀飲應營擁優憂郵猶與獄譽園員圓緣願躍粵閱運雜載暫擇澤責賊贈戰張漲賬織職執紙質滯鐘終眾晝驟諸囑築專轉賺莊裝壯狀總縱組鑽'
);
const HANS_DISTINCT_SET = new Set(
  '这个们说没会发对现时东车书长门问间开关国语学体实经进动种样点从还让觉认议论设记识证评词译试话该请读课谁调谈谢资赛赞赢达远连迟选际陆陈险随隐难页预领题风飞饭馆马验鱼鸟齐龙爱备笔边标处传创带单当导灯递断队尔妇复盖构购顾观汉号护怀坏欢环击继价坚检见荐渐讲节洁仅惊竞旧剧据惧块亏类礼联练疗临邻乱么梦灭脑盘凭启签权劝确热荣软杀伤烧绍审声胜圣师湿诗势释视寿输属术树数双顺丝诉虽岁损缩态叹听统头图团脱湾万网违围为维伟卫温闻稳无务误习戏细显宪县线乡响项写兴须续悬寻训讯压严颜厌养药业叶医仪艺亿忆义异阴银饮应营拥优忧邮犹与狱誉园员圆缘愿跃粤阅运杂载暂择泽责贼赠战张涨账织职执纸质滞钟终众昼骤诸嘱筑专转赚庄装壮状总纵组钻'
);

const ALLOWED_TAGS = new Set([
  'A', 'B', 'I', 'EM', 'STRONG', 'SPAN', 'BR', 'CODE', 'SUB', 'SUP',
  'MARK', 'U', 'S', 'SMALL', 'DEL', 'INS', 'ABBR', 'WBR', 'BDI', 'BDO',
  'Q', 'CITE', 'TIME', 'RUBY', 'RT', 'RP'
]);

// Dropped together with their entire subtree.
const DROP_TAGS = new Set([
  'SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META', 'BASE',
  'FORM', 'INPUT', 'TEXTAREA', 'BUTTON', 'SELECT', 'OPTION', 'SVG', 'MATH',
  'NOSCRIPT', 'TEMPLATE', 'CANVAS', 'AUDIO', 'VIDEO', 'SOURCE', 'TRACK'
]);

const ALLOWED_ATTRS = { A: new Set(['href', 'title']) };
const EMPTY = new Set();

function isSafeHref(value) {
  const v = (value || '').trim().toLowerCase();
  // Block script-bearing / data URLs; allow normal http(s), mailto, relative, anchors.
  return !(v.startsWith('javascript:') || v.startsWith('data:') || v.startsWith('vbscript:'));
}

export function sanitizeTranslatedHtml(html) {
  if (!html) return '';
  const template = document.createElement('template');
  template.innerHTML = html;
  const root = template.content;

  // Snapshot all elements up front; we mutate the tree as we go.
  const elements = Array.from(root.querySelectorAll('*'));
  for (const el of elements) {
    // Skip nodes already detached by a dropped/unwrapped ancestor.
    if (!root.contains(el)) continue;

    const tag = el.tagName;

    if (DROP_TAGS.has(tag)) {
      el.remove();
      continue;
    }

    if (!ALLOWED_TAGS.has(tag)) {
      // Unwrap: keep children/text, discard the tag itself.
      const parent = el.parentNode;
      if (parent) {
        while (el.firstChild) parent.insertBefore(el.firstChild, el);
        parent.removeChild(el);
      }
      continue;
    }

    // Allowed tag: strip every attribute outside its whitelist.
    const allowed = ALLOWED_ATTRS[tag] || EMPTY;
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (!allowed.has(name) || (name === 'href' && !isSafeHref(attr.value))) {
        el.removeAttribute(attr.name);
      }
    }
    if (tag === 'A' && el.hasAttribute('href')) {
      el.setAttribute('target', '_blank');
      el.setAttribute('rel', 'noopener noreferrer');
    }
  }

  return template.innerHTML;
}

/**
 * 本地 < 0.1 ms 識別段落的語種與文體：
 * - 'cantonese': 粵語文本（涵蓋香港繁體粵語、廣州簡體粵語及中英夾雜粵語帖）
 * - 'mandarin_hans': 簡體普通話文本
 * - 'written_hant': 繁體標準書面語文本（如港台新聞、維基百科、書面歌詞）
 * - 'foreign': 外語文本（英 / 日 / 韓等）
 */
export function classifyParagraphRegister(text, { toSimplified, hasCantoneseDictWord } = {}) {
  const cleaned = String(text || '')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/@[a-zA-Z0-9_]+/g, ' ')
    .trim();

  if (!cleaned) return 'foreign';

  const cjkMatches = cleaned.match(CJK_CHAR_GLOBAL_RE) || [];
  const kanaHangulMatches = cleaned.match(KANA_OR_HANGUL_GLOBAL_RE) || [];
  const latinMatches = cleaned.match(LATIN_LETTER_GLOBAL_RE) || [];

  // 日文假名或韓文諺文佔優 -> 外語（注意排除少量日文暱稱但正文為中文的情況）
  if (kanaHangulMatches.length >= 2 && kanaHangulMatches.length >= cjkMatches.length * 0.4) {
    return 'foreign';
  }
  // 完全不含漢字，或拉丁字母遠多於零星漢字且無粵語特徵 -> 外語
  if (cjkMatches.length === 0) {
    return 'foreign';
  }

  // 第一維：優先檢測粵語語法與口語詞彙（即使夾雜 vibe writing / AI 等英文或使用廣州簡體字也能精準命中）
  if (isLikelyCantoneseMessage(cleaned, { hasCantoneseDictWord })) {
    return 'cantonese';
  }

  if (cjkMatches.length < 2 && latinMatches.length > 4) {
    return 'foreign';
  }

  // 第二維：無粵語口語特徵時，按繁簡異形字統計區分「簡體普通話」與「繁體書面語」
  let hantCount = 0;
  let hansCount = 0;
  for (const ch of cjkMatches) {
    if (HANS_DISTINCT_SET.has(ch)) {
      hansCount++;
    } else if (HANT_DISTINCT_SET.has(ch)) {
      hantCount++;
    } else if (typeof toSimplified === 'function') {
      const simp = toSimplified(ch);
      if (simp && simp !== ch) {
        hantCount++;
      }
    }
  }

  if (hansCount > hantCount) {
    return 'mandarin_hans';
  }
  return 'written_hant';
}

/**
 * 根據本地識別結果與用戶設定，決定本次段落翻譯的實際方向、源/目標語種代碼及小喇叭發音側：
 * - speakSide === 'source'：朗讀上方粵語原文（粵 -> 普/外）
 * - speakSide === 'translation'：朗讀下方生成的粵語譯文（普/繁體書面語/外 -> 粵）
 */
export function resolveParagraphTranslationPlan(
  text,
  {
    configuredDirection = 'auto',
    uiLang = 'zh-HK',
    zhScript = 'auto',
    contrastTargetLang = 'auto',
    toSimplified,
    hasCantoneseDictWord,
  } = {}
) {
  const register = classifyParagraphRegister(text, { toSimplified, hasCantoneseDictWord });
  const targetForYueSource = resolveTelegramTargetLang({ uiLang, zhScript, contrastTargetLang });

  if (configuredDirection === 'yue_to_target') {
    return {
      register,
      effectiveDirection: 'yue_to_target',
      sourceLang: 'yue',
      targetLang: targetForYueSource,
      speakSide: 'source',
    };
  }

  if (configuredDirection === 'target_to_yue') {
    const sourceLang =
      register === 'mandarin_hans'
        ? 'zh-Hans'
        : register === 'written_hant'
          ? 'zh-Hant'
          : 'auto';
    return {
      register,
      effectiveDirection: 'target_to_yue',
      sourceLang,
      targetLang: 'yue',
      speakSide: 'translation',
    };
  }

  // configuredDirection === 'auto'（智能雙向互譯）
  if (register === 'cantonese') {
    return {
      register,
      effectiveDirection: 'yue_to_target',
      sourceLang: 'yue',
      targetLang: targetForYueSource,
      speakSide: 'source',
    };
  }

  const sourceLang =
    register === 'mandarin_hans'
      ? 'zh-Hans'
      : register === 'written_hant'
        ? 'zh-Hant'
        : 'auto';

  return {
    register,
    effectiveDirection: 'target_to_yue',
    sourceLang,
    targetLang: 'yue',
    speakSide: 'translation',
  };
}

// ==================== 全文自動翻譯：正文段落提取 ====================

const FULL_PAGE_EXCLUDED_ANCESTOR_SELECTOR = [
  'nav',
  'footer',
  'header',
  'aside',
  'pre',
  'code',
  'script',
  'style',
  'noscript',
  'svg',
  'button',
  'select',
  'textarea',
  'input',
  '[role="navigation"]',
  '[role="menubar"]',
  '[role="toolbar"]',
  '[contenteditable="true"]',
  '#jyutping-shadow-host',
  '#cantonese-popup-dict',
  '#cantonese-translate-popup',
  '#jyutping-toast-container',
  '.jyutping-cantonese-trans',
  '[data-jhk-tg-ui]',
  '.bubble[data-mid]',
  '.Message[data-message-id]',
].join(', ');

const SEMANTIC_BLOCK_TAGS = new Set([
  'P',
  'LI',
  'BLOCKQUOTE',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'DD',
  'DT',
  'FIGCAPTION',
  'TD',
  'TH',
]);

const NESTED_BLOCK_QUERY =
  'p, li, blockquote, h1, h2, h3, h4, h5, h6, dd, dt, figcaption, td, th, pre, table, ul, ol';

function hasDirectMeaningfulText(divEl) {
  for (let child = divEl.firstChild; child; child = child.nextSibling) {
    if (child.nodeType === 3 && child.nodeValue && child.nodeValue.trim().length > 0) {
      return true;
    }
  }
  return false;
}

/**
 * 提取頁面上適合進行「全文自動翻譯」的葉級正文塊（自動跳過導航欄、頁尾、代碼塊、短按鈕及外層包裹容器）
 */
export function collectFullPageTranslatableBlocks(rootEl) {
  if (!rootEl || !rootEl.querySelectorAll) return [];

  const candidates = Array.from(
    rootEl.querySelectorAll(
      'p, li, blockquote, h1, h2, h3, h4, h5, h6, dd, dt, figcaption, td, th, div'
    )
  );

  const selected = [];
  for (const el of candidates) {
    if (!el || el.nodeType !== 1) continue;
    if (el.isContentEditable) continue;
    if (el.closest && el.closest(FULL_PAGE_EXCLUDED_ANCESTOR_SELECTOR)) continue;

    const tag = el.tagName;
    if (tag === 'DIV') {
      if (!hasDirectMeaningfulText(el)) continue;
      if (el.querySelector(NESTED_BLOCK_QUERY)) continue;
      // 若子 DIV 自身也有直接正文，讓更內層的葉級 DIV 負責，不重複翻外層 DIV
      const childDivs = Array.from(el.querySelectorAll('div'));
      if (childDivs.some((d) => hasDirectMeaningfulText(d))) continue;
    } else if (SEMANTIC_BLOCK_TAGS.has(tag)) {
      if (el.querySelector('p, li, blockquote, h1, h2, h3, h4, h5, h6, td, th')) continue;
    } else {
      continue;
    }

    const rawText = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!rawText) continue;

    const cjkCount = (rawText.match(CJK_CHAR_GLOBAL_RE) || []).length;
    const latinCount = (rawText.match(LATIN_LETTER_GLOBAL_RE) || []).length;
    const minCjk = tag === 'DIV' ? 4 : 3;

    if (cjkCount < minCjk && !(latinCount >= 12 && /\s/.test(rawText))) {
      continue;
    }

    selected.push(el);
  }

  return selected;
}
