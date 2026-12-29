/**
 * 決定 showPopup 要以哪種模式渲染：'full'（完整詞典）、'compact'（精簡音標）或 'ruby'（內嵌 Ruby 浮動標籤）。
 *
 * 規則：
 *   1. 明確要求完整模式（forceFull，例如點擊精簡彈窗的展開按鈕）→ full
 *   2. 在已展開的完整詞典彈窗內原地導航（子詞面板、see also、粵語說法等連結，rect 為 null）→ 保持 full，
 *      不會因為設定是精簡 / Ruby 模式而縮回小標籤
 *   3. 否則依用戶設定的懸浮窗樣式
 *
 * @param {{ displayStyle: string, forceFull?: boolean, inPlaceNavigation?: boolean, showingFull?: boolean }} opts
 * @returns {'full' | 'compact' | 'ruby'}
 */
export function resolvePopupRenderMode({ displayStyle, forceFull = false, inPlaceNavigation = false, showingFull = false }) {
  if (forceFull) return 'full';
  if (inPlaceNavigation && showingFull) return 'full';
  if (displayStyle === 'ruby') return 'ruby';
  if (displayStyle === 'compact') return 'compact';
  return 'full';
}

const EXPAND_KEY_MAP = Object.freeze({
  alt: 'Alt',
  ctrl: 'Control',
  shift: 'Shift',
  meta: 'Meta',
});

/**
 * 精簡音標 / 內嵌注音模式下，單獨敲擊設定的修飾鍵展開或收起完整詞典。
 *
 * @param {{
 *   displayStyle: string,
 *   expandKey: string,
 *   key: string,
 *   popupVisible: boolean,
 *   showingFull: boolean,
 *   isEditable?: boolean,
 *   hadNonModifierKeyPressed?: boolean,
 *   otherModifiersHeld?: boolean,
 * }} opts
 * @returns {'expand' | 'collapse' | 'ignore'}
 */
export function resolveCompactExpandKeyAction({
  displayStyle,
  expandKey,
  key,
  popupVisible,
  showingFull,
  isEditable = false,
  hadNonModifierKeyPressed = false,
  otherModifiersHeld = false,
}) {
  if (displayStyle !== 'compact' && displayStyle !== 'ruby') return 'ignore';
  const expectedKey = EXPAND_KEY_MAP[expandKey];
  if (!expectedKey || key !== expectedKey) return 'ignore';
  if (isEditable || hadNonModifierKeyPressed || otherModifiersHeld) return 'ignore';
  if (!popupVisible) return 'ignore';
  return showingFull ? 'collapse' : 'expand';
}
