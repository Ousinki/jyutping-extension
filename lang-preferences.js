/**
 * JHK 瀏覽器擴展 — 介面語言（含粵文 yue）與智能目標語言偏好解析（零依賴純函式模組）。
 *
 * 設計重點：
 * 1. Chrome Web Store 的 `_locales/` 目錄只接受官方白名單地區碼（不接受 `yue`），
 *    因此 `yue` 詞庫獨立存放於 `locales/yue/messages.json`，並以 `_locales/zh_TW/messages.json` 為底層後備。
 * 2. 「翻譯對照語言」（contrastTargetLang）在 `auto` 模式下，當介面為 `yue` 時自動轉為繁體書面語（`zh-Hant`），
 *    徹底杜絕「把粵語再翻譯成粵語」的無效行為；同時保留現有 `zh-HK` 預設行為向下兼容。
 * 3. 「AI 解說語言」（aiExplainLang）在 `auto` 模式下直接跟隨介面語言（`yue` 介面預設以地道香港廣東話口語講解）。
 */

export const SUPPORTED_UI_LANGS = Object.freeze(['zh-HK', 'yue', 'zh-CN', 'en', 'ja', 'ko']);
export const DEFAULT_UI_LANG = 'zh-HK';

export const CONTRAST_TARGET_LANGS = Object.freeze(['auto', 'zh-Hant', 'zh-Hans', 'en', 'ja', 'ko']);
export const EXPLICIT_CONTRAST_LANGS = Object.freeze(['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko']);

export const AI_EXPLAIN_LANGS = Object.freeze(['auto', 'yue', 'zh-HK', 'zh-CN', 'en', 'ja', 'ko']);

const LOCALE_PATHS = Object.freeze({
  'zh-HK': '_locales/zh_TW/messages.json',
  yue: 'locales/yue/messages.json',
  'zh-CN': '_locales/zh_CN/messages.json',
  en: '_locales/en/messages.json',
  ja: '_locales/ja/messages.json',
  ko: '_locales/ko/messages.json',
});

/**
 * 將任意輸入的語言標籤（如 'yue-Hant-HK', 'zh-TW', 'en-US'）正規化為擴展支援的六種介面語言代碼；
 * 若無法識別則回傳 null（供 resolveUiLang 繼續嘗試下一個候選）。
 * @param {unknown} raw
 * @returns {'zh-HK'|'yue'|'zh-CN'|'en'|'ja'|'ko'|null}
 */
export function matchSupportedUiLang(raw) {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s) return null;
  if (SUPPORTED_UI_LANGS.includes(s)) return s;
  const lower = s.toLowerCase().replace(/_/g, '-');
  if (lower === 'yue' || lower.startsWith('yue-')) return 'yue';
  if (lower === 'zh-cn' || lower === 'zh-hans' || lower.startsWith('zh-hans-') || lower === 'zh-sg') return 'zh-CN';
  if (lower === 'zh-hk' || lower === 'zh-tw' || lower === 'zh-mo' || lower === 'zh-hant' || lower.startsWith('zh-hant-')) return 'zh-HK';
  if (lower === 'en' || lower.startsWith('en-')) return 'en';
  if (lower === 'ja' || lower.startsWith('ja-')) return 'ja';
  if (lower === 'ko' || lower.startsWith('ko-')) return 'ko';
  return null;
}

/**
 * 正規化單一語言標籤，未知值回退至 DEFAULT_UI_LANG ('zh-HK')。
 * @param {unknown} raw
 * @returns {'zh-HK'|'yue'|'zh-CN'|'en'|'ja'|'ko'}
 */
export function normalizeUiLang(raw) {
  return matchSupportedUiLang(raw) || DEFAULT_UI_LANG;
}

/**
 * 按優先序解析擴展介面語言：uiLang -> extensionLang -> DEFAULT_UI_LANG ('zh-HK')。
 * @param {unknown} uiLang
 * @param {unknown} [extensionLang]
 * @returns {'zh-HK'|'yue'|'zh-CN'|'en'|'ja'|'ko'}
 */
export function resolveUiLang(uiLang, extensionLang) {
  return matchSupportedUiLang(uiLang) || matchSupportedUiLang(extensionLang) || DEFAULT_UI_LANG;
}

/**
 * 回傳指定介面語言對應的 messages.json 相對路徑。
 * `yue` 路由至 `locales/yue/messages.json`（位於 `_locales/` 之外以符合 Chrome 商店規範）。
 * @param {unknown} lang
 * @returns {string}
 */
export function localeMessagesPath(lang) {
  const canonical = normalizeUiLang(lang);
  return LOCALE_PATHS[canonical] || LOCALE_PATHS[DEFAULT_UI_LANG];
}

/**
 * 載入指定語言的 messages.json；當語言為 `yue` 時，自動先載入 `zh_TW` 作為底層後備並覆蓋 `yue` 詞條，
 * 確保任何未來新增但尚未補齊粵文的鍵都不會顯示空白或原始 key。
 * @param {unknown} lang
 * @param {{ fetchFn?: typeof fetch, getURL?: (relPath: string) => string }} [opts]
 * @returns {Promise<Record<string, { message: string }>>}
 */
export async function loadMergedLocaleMessages(lang, { fetchFn = fetch, getURL = (p) => p } = {}) {
  const canonical = normalizeUiLang(lang);
  if (canonical !== 'yue') {
    const res = await fetchFn(getURL(LOCALE_PATHS[canonical]));
    return res.json();
  }
  const [fallbackRes, yueRes] = await Promise.all([
    fetchFn(getURL(LOCALE_PATHS['zh-HK'])),
    fetchFn(getURL(LOCALE_PATHS.yue)),
  ]);
  const [fallbackData, yueData] = await Promise.all([
    fallbackRes.json(),
    yueRes.json(),
  ]);
  return { ...fallbackData, ...yueData };
}

/**
 * 規範化儲存的 contrastTargetLang 設定值。
 * @param {unknown} stored
 * @returns {'auto'|'zh-Hant'|'zh-Hans'|'en'|'ja'|'ko'}
 */
export function normalizeContrastTargetLang(stored) {
  return EXPLICIT_CONTRAST_LANGS.includes(stored) ? stored : 'auto';
}

/**
 * 解析段落雙向翻譯與 Telegram 氣泡內聯翻譯的「非粵語對照目標語言」（絕不回傳 `'yue'`）：
 * - 若用戶顯式指定語言（非 `'auto'`），直接回傳該值；
 * - `'auto'` 模式下：
 *   - 外語介面（`en` / `ja` / `ko`）跟隨外語介面；
 *   - `yue` 介面預設輸出繁體現代書面語 `'zh-Hant'`（若 `zhScript === 'hans'` 則 `'zh-Hans'`）；
 *   - `zh-HK` / `zh-CN` 維持既有行為（`zhScript === 'hant'` 時 `'zh-Hant'`，否則 `'zh-Hans'`）。
 */
export function resolveContrastTargetLang({
  contrastTargetLang = 'auto',
  uiLang = DEFAULT_UI_LANG,
  zhScript = 'auto',
} = {}) {
  const explicit = normalizeContrastTargetLang(contrastTargetLang);
  if (explicit !== 'auto') return explicit;

  const ui = normalizeUiLang(uiLang);
  if (ui === 'en' || ui === 'ja' || ui === 'ko') return ui;
  if (ui === 'yue') return zhScript === 'hans' ? 'zh-Hans' : 'zh-Hant';
  return zhScript === 'hant' ? 'zh-Hant' : 'zh-Hans';
}

/**
 * 解析詞典 `[粵]` 釋義機器翻譯的目標語言（絕不回傳 `'yue'`）：
 * - 若用戶顯式指定 `contrastTargetLang`（非 `'auto'`），統一以該指定語言為準；
 * - `'auto'` 模式下：
 *   - 外語介面（`en` / `ja` / `ko`）跟隨外語介面；
 *   - `zh-HK` 與 `yue` 預設輸出繁體書面語 `'zh-Hant'`（對應 `[書]` 徽章；若 `zhScript === 'hans'` 則 `'zh-Hans'`）；
 *   - `zh-CN` 預設輸出簡體中文 `'zh-Hans'`（對應 `[普]` 徽章；若 `zhScript === 'hant'` 則 `'zh-Hant'`）。
 */
export function resolveYueDefTargetLang({
  contrastTargetLang = 'auto',
  uiLang = DEFAULT_UI_LANG,
  zhScript = 'auto',
} = {}) {
  const explicit = normalizeContrastTargetLang(contrastTargetLang);
  if (explicit !== 'auto') return explicit;

  const ui = normalizeUiLang(uiLang);
  if (ui === 'en' || ui === 'ja' || ui === 'ko') return ui;
  if (ui === 'zh-CN') return zhScript === 'hant' ? 'zh-Hant' : 'zh-Hans';
  return zhScript === 'hans' ? 'zh-Hans' : 'zh-Hant';
}

/**
 * 規範化儲存的 aiExplainLang 設定值。
 * @param {unknown} stored
 * @returns {'auto'|'yue'|'zh-HK'|'zh-CN'|'en'|'ja'|'ko'}
 */
export function normalizeAiExplainLang(stored) {
  return SUPPORTED_UI_LANGS.includes(stored) ? stored : 'auto';
}

/**
 * 解析 AI 語境詞義解析與 AI 隨身問答的回覆語言：
 * - 顯式指定時按指定語言；
 * - `'auto'` 時跟隨介面語言（當 `uiLang === 'yue'` 時回傳 `'yue'`，由 AI 以地道香港粵語口語講解）。
 */
export function resolveAiExplainLang({
  aiExplainLang = 'auto',
  uiLang = DEFAULT_UI_LANG,
} = {}) {
  const explicit = normalizeAiExplainLang(aiExplainLang);
  if (explicit !== 'auto') return explicit;
  return normalizeUiLang(uiLang);
}
