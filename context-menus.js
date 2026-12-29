// 右鍵選單的定義與文案（純函式，供 background.js 使用並由 test/ 測試）。
//
// 兩組選單：
//   - 工具列圖標右鍵（contexts: ['action']）：4 個頂層項目——開關、「懸浮窗樣式 ▸」、全文粵語注音、打開生詞本。
//     三個樣式單選項放進「懸浮窗樣式」子選單：Chrome 會在頂層單選組上下自動加分隔線，放進子選單後頂層就沒有多餘的線。
//     Chrome 的 action 選單頂層最多 chrome.contextMenus.ACTION_MENU_TOP_LEVEL_LIMIT（6）項（分隔線也算），超出的會被靜默截掉；
//     「設定」不放——Chrome 會在擴展項目下方自帶「選項」。
//   - 網頁右鍵（page / selection 等，不含 action）：「粵語懸浮詞典」子選單，同樣把樣式放進「懸浮窗樣式」子選單，
//     含加入生詞本（選取文字時），只在「設定」前保留一條分隔線。
//
// 文案按擴展自己的介面語言（uiLang → extensionLang → zh-HK，與 options.js / whats-new.js 一致），
// 而不是 chrome.i18n.getMessage() 所跟隨的瀏覽器語言。

import { DEFAULT_UI_LANG, resolveUiLang, loadMergedLocaleMessages } from './lang-preferences.js';

export const ACTION_MENU_LIMIT = 6;
export const DEFAULT_LANG = DEFAULT_UI_LANG;
export { resolveUiLang };

// 網頁右鍵選單出現的位置（"all" 會包含工具列圖標，這裡刻意排除）
export const PAGE_CONTEXTS = ['page', 'frame', 'selection', 'link', 'editable', 'image', 'video', 'audio'];
export const ACTION_CONTEXTS = ['action'];

export const MENU_MESSAGE_KEYS = [
  'extName', 'ctxMenuDisable', 'ctxMenuEnable', 'optPopupStyle', 'optStyleFull', 'optStyleCompact', 'optStyleRuby',
  'ctxMenuToggleRuby', 'ctxMenuToggleFullTrans', 'ctxAddWord', 'ctxOpenWordbook', 'ctxMenuSettings',
];

// 文案載入失敗時的後備（繁體中文）
export const FALLBACK_MESSAGES = {
  extName: '粵語懸浮詞典',
  ctxMenuDisable: '暫停粵語懸浮詞典',
  ctxMenuEnable: '開啟粵語懸浮詞典',
  optPopupStyle: '懸浮窗樣式',
  optStyleFull: '完整模式',
  optStyleCompact: '精簡音標',
  optStyleRuby: '內嵌注音',
  ctxMenuToggleRuby: '全文粵語注音',
  ctxMenuToggleFullTrans: '全文自動翻譯',
  ctxAddWord: '加入生詞本',
  ctxOpenWordbook: '打開生詞本',
  ctxMenuSettings: '詞典設定...',
};

/** 由 messages.json 內容建立翻譯函式（缺的鍵用後備文案） */
export function createTranslator(messages) {
  return (key) => (messages && messages[key] && messages[key].message) || FALLBACK_MESSAGES[key] || key;
}

/** 讀取某語言的選單文案（支援 yue 粵文並自動回退 zh_TW）；失敗時回傳只含後備文案的翻譯函式 */
export async function loadMenuTranslator(lang, { fetchFn = fetch, getURL } = {}) {
  try {
    const merged = await loadMergedLocaleMessages(lang, { fetchFn, getURL });
    return createTranslator(merged);
  } catch (e) {
    return createTranslator(null);
  }
}

// 選單項目 id：工具列與網頁各一套（id 必須唯一）
export const ACTION_IDS = {
  toggle: 'action-toggle-jyutping',
  popupStyle: 'action-popup-style',
  modeFull: 'action-mode-full',
  modeCompact: 'action-mode-compact',
  modeRuby: 'action-mode-ruby',
  toggleRuby: 'action-toggle-ruby',
  toggleFullTrans: 'action-toggle-full-trans',
  openWordbook: 'action-open-wordbook',
};

export const PAGE_IDS = {
  parent: 'jyutping-parent',
  toggle: 'toggle-jyutping',
  popupStyle: 'popup-style',
  modeFull: 'mode-full',
  modeCompact: 'mode-compact',
  modeRuby: 'mode-ruby',
  toggleRuby: 'toggle-ruby-menu',
  toggleFullTrans: 'toggle-full-trans-menu',
  addToWordbook: 'add-to-wordbook',
  openWordbook: 'open-wordbook',
  openSettings: 'open-settings',
};

const toggleTitle = (t, enabled) => t(enabled ? 'ctxMenuDisable' : 'ctxMenuEnable');

/**
 * 全部選單項目的 create 參數（依建立順序）。
 * @param {(key: string) => string} t
 * @param {{ enabled: boolean, displayStyle: string }} state
 */
export function buildContextMenuItems(t, { enabled, displayStyle }) {
  const A = ACTION_CONTEXTS;
  const P = PAGE_CONTEXTS;
  const parentId = PAGE_IDS.parent;
  const styleRadios = (ids, styleParent, contexts) => [
    { id: ids.modeFull, parentId: styleParent, title: t('optStyleFull'), type: 'radio', checked: displayStyle === 'full', contexts },
    { id: ids.modeCompact, parentId: styleParent, title: t('optStyleCompact'), type: 'radio', checked: displayStyle === 'compact', contexts },
    { id: ids.modeRuby, parentId: styleParent, title: t('optStyleRuby'), type: 'radio', checked: displayStyle === 'ruby', contexts },
  ];
  return [
    // 工具列圖標右鍵：頂層 4 項（<= ACTION_MENU_LIMIT 6），單擊圖標本身即開關故不重複放開關，樣式單選放在子選單內（頂層不會出現分隔線）
    { id: ACTION_IDS.popupStyle, title: t('optPopupStyle'), contexts: A },
    ...styleRadios(ACTION_IDS, ACTION_IDS.popupStyle, A),
    { id: ACTION_IDS.toggleRuby, title: t('ctxMenuToggleRuby'), contexts: A },
    { id: ACTION_IDS.toggleFullTrans, title: t('ctxMenuToggleFullTrans'), contexts: A },
    { id: ACTION_IDS.openWordbook, title: t('ctxOpenWordbook'), contexts: A },

    // 網頁右鍵：「粵語懸浮詞典」子選單（結構與工具列一致，另加加入生詞本與設定）
    { id: parentId, title: t('extName'), contexts: P },
    { id: PAGE_IDS.toggle, parentId, title: toggleTitle(t, enabled), contexts: P },
    { id: PAGE_IDS.popupStyle, parentId, title: t('optPopupStyle'), contexts: P },
    ...styleRadios(PAGE_IDS, PAGE_IDS.popupStyle, P),
    { id: PAGE_IDS.toggleRuby, parentId, title: t('ctxMenuToggleRuby'), contexts: P },
    { id: PAGE_IDS.toggleFullTrans, parentId, title: t('ctxMenuToggleFullTrans'), contexts: P },
    { id: PAGE_IDS.addToWordbook, parentId, title: t('ctxAddWord'), contexts: ['selection'] },
    { id: PAGE_IDS.openWordbook, parentId, title: t('ctxOpenWordbook'), contexts: P },
    { id: 'sep-settings', parentId, type: 'separator', contexts: P },
    { id: PAGE_IDS.openSettings, parentId, title: t('ctxMenuSettings'), contexts: P },
  ];
}

/**
 * 語言或狀態改變時要套用的 update 參數：[id, { title?, checked? }]（不含分隔線）。
 */
export function contextMenuUpdates(t, state) {
  return buildContextMenuItems(t, state)
    .filter((item) => item.type !== 'separator')
    .map((item) => {
      const props = { title: item.title };
      if (item.type === 'radio') props.checked = item.checked;
      return [item.id, props];
    });
}

const COMMANDS = {
  [ACTION_IDS.toggle]: 'toggle',
  [PAGE_IDS.toggle]: 'toggle',
  [ACTION_IDS.modeFull]: 'mode-full',
  [PAGE_IDS.modeFull]: 'mode-full',
  [ACTION_IDS.modeCompact]: 'mode-compact',
  [PAGE_IDS.modeCompact]: 'mode-compact',
  [ACTION_IDS.modeRuby]: 'mode-ruby',
  [PAGE_IDS.modeRuby]: 'mode-ruby',
  [ACTION_IDS.toggleRuby]: 'toggle-ruby',
  [PAGE_IDS.toggleRuby]: 'toggle-ruby',
  [ACTION_IDS.toggleFullTrans]: 'toggle-full-translate',
  [PAGE_IDS.toggleFullTrans]: 'toggle-full-translate',
  [ACTION_IDS.openWordbook]: 'open-wordbook',
  [PAGE_IDS.openWordbook]: 'open-wordbook',
  [PAGE_IDS.addToWordbook]: 'add-to-wordbook',
  [PAGE_IDS.openSettings]: 'open-settings',
};

/** 把工具列 / 網頁選單的項目 id 對應到同一個指令 */
export function menuCommand(menuItemId) {
  return COMMANDS[menuItemId] || null;
}
