/**
 * AI 問答框與例句欄的寬度協調。
 *
 * 詞典彈窗（#cantonese-popup-dict）的寬度只由例句欄決定：收起 320px、展開 640px。
 * 打開問答框不再把彈窗鎖成 `width / max-width: 320px !important`（舊做法會讓之後點釋義展開例句時
 * 被 max-width 卡在 320px，若例句已展開則被硬壓回 320px）；問答條是 .popup-inner 的直接子元素，
 * 會自然橫跨整個彈窗寬度。
 *
 * 翻譯浮窗（#cantonese-translate-popup）沒有例句欄，寬度是自適應的 max-content，
 * 問答載入時內容會變短，所以仍固定在 320px 以免收縮跳動。
 */

export const POPUP_WIDTH = 320;
export const POPUP_EXPANDED_WIDTH = 640;

/** 雙擊這些元素不打開問答：輸入框、按鈕、連結，以及可切換的釋義（例句）和詞性分頁 */
export const QA_DBLCLICK_EXCLUDE = [
  'textarea',
  'input',
  'button',
  '.see-also-link',
  '.has-examples',
  '.pos-tab-pill',
  '.popup-report-form',
].join(', ');

/**
 * 雙擊目標是否應該打開問答框。
 * 快速點兩下釋義（展開再收起例句）或詞性分頁時不應誤觸問答；標題、空白處等仍可雙擊打開。
 * @param {EventTarget|null} target
 */
export function shouldOpenQaOnDblclick(target) {
  const el = target && target.nodeType === 1 ? target : target?.parentElement;
  if (!el || typeof el.closest !== 'function') return false;
  return !el.closest(QA_DBLCLICK_EXCLUDE);
}

/**
 * 打開問答框時套用的寬度規則。
 * @param {HTMLElement} activePopup
 */
export function applyQaWidth(activePopup) {
  const inner = activePopup.querySelector('.popup-inner');
  if (activePopup.id === 'cantonese-translate-popup') {
    const w = `${POPUP_WIDTH}px`;
    activePopup.style.setProperty('width', w, 'important');
    activePopup.style.setProperty('min-width', w, 'important');
    activePopup.style.setProperty('max-width', w, 'important');
    if (inner) {
      inner.style.setProperty('width', '100%', 'important');
      inner.style.setProperty('max-width', '100%', 'important');
      inner.style.setProperty('min-width', '100%', 'important');
      inner.style.setProperty('box-sizing', 'border-box', 'important');
    }
    return;
  }
  // 詞典彈窗：保留例句欄目前的寬度，只清掉可能殘留的上下限
  activePopup.style.removeProperty('min-width');
  activePopup.style.removeProperty('max-width');
  setExamplesExpanded(activePopup, activePopup.classList.contains('expanded-mode'));
}

/**
 * 展開 / 收起例句欄：320px ⇄ 640px。問答框開着時也一樣（不依賴 !important 寬度）。
 * @param {HTMLElement} popup
 * @param {boolean} expanded
 */
export function setExamplesExpanded(popup, expanded) {
  popup.classList.toggle('expanded-mode', expanded);
  popup.style.removeProperty('max-width');
  popup.style.removeProperty('min-width');
  popup.style.setProperty('width', `${expanded ? POPUP_EXPANDED_WIDTH : POPUP_WIDTH}px`);
}
