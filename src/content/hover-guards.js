/**
 * 懸停查詞的「守衛旗標」自我修復（純函數，便於 node:test 單元測試）。
 *
 * content 腳本用幾個旗標暫停懸停掃描：isMouseOverPopup、isSelecting、hasUserSelection、justNavigated。
 * 它們都靠某個「結束事件」清除（mouseleave、mouseup、選區清空、游標回到彈窗）。
 * 結束事件一旦遺失（彈窗被直接隱藏所以 mouseleave 不會觸發；在視窗外 / DevTools / iframe 上放開滑鼠；
 * 選區被鍵盤或網頁腳本清空……），旗標就卡住，懸停查詞一直沒反應，直到重新整理頁面。
 *
 * 這裡把「旗標必須與現實一致」寫成不變量，每次 mousemove（以及 blur / visibilitychange）都對照現實修正：
 *   - 彈窗都不可見 → isMouseOverPopup 必為 false；可見但游標確實不在彈窗（及子詞面板）範圍內 → 也是 false
 *   - 滑鼠沒有按鍵按下（buttons === 0）→ isSelecting 必為 false（不可能還在拖拽選字）
 *   - 瀏覽器選區已空 / 已摺疊 → hasUserSelection 必為 false
 *   - 彈窗不可見 → justNavigated 必為 false（「剛在彈窗內導航」只在彈窗開著時有意義）
 */

/**
 * @param {{ isMouseOverPopup: boolean, isSelecting: boolean, hasUserSelection: boolean, justNavigated: boolean }} flags
 * @param {object} env 現實狀態
 * @param {number|undefined} env.buttons MouseEvent.buttons（合成事件可能沒有，此時不判斷 isSelecting）
 * @param {boolean} env.popupVisible 主彈窗是否可見
 * @param {boolean} [env.translateVisible] 選區翻譯浮窗是否可見
 * @param {boolean|null} [env.pointerInPopup] 游標是否在任一彈窗（含子詞面板）範圍內；null = 未知，不判斷
 * @param {boolean|null} [env.selectionEmpty] 瀏覽器選區是否為空 / 摺疊；null = 未知，不判斷
 * @returns {{ flags: object, healed: string[] }} 修正後的旗標與被修正的項目（供日誌 / 測試）
 */
export function healHoverGuards(flags, env) {
  const next = { ...flags };
  const healed = [];
  const anyPopupVisible = !!env.popupVisible || !!env.translateVisible;

  if (next.isMouseOverPopup) {
    if (!anyPopupVisible) {
      next.isMouseOverPopup = false;
      healed.push('isMouseOverPopup:hidden');
    } else if (env.pointerInPopup === false) {
      next.isMouseOverPopup = false;
      healed.push('isMouseOverPopup:pointer-outside');
    }
  }

  if (next.isSelecting && typeof env.buttons === 'number' && env.buttons === 0) {
    next.isSelecting = false;
    healed.push('isSelecting:no-button');
  }

  if (next.hasUserSelection && env.selectionEmpty === true) {
    next.hasUserSelection = false;
    healed.push('hasUserSelection:empty');
  }

  if (next.justNavigated && !env.popupVisible) {
    next.justNavigated = false;
    healed.push('justNavigated:hidden');
  }

  return { flags: next, healed };
}

/** 視窗失焦 / 分頁隱藏：結束事件極可能遺失，所有暫停型旗標一律歸零 */
export function resetHoverGuards() {
  return { isMouseOverPopup: false, isSelecting: false, hasUserSelection: false, justNavigated: false };
}

/**
 * 待處理的 requestAnimationFrame 是否已「卡住」：分頁在背景時 rAF 會暫停，
 * 某些情況（frame 被隱藏、回調被丟棄）永遠不會執行，導致之後的 mousemove 都以為已有排程而不再排。
 */
export function isStaleFrame(scheduledAt, now, maxAgeMs = 250) {
  return scheduledAt > 0 && now - scheduledAt > maxAgeMs;
}
