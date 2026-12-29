/**
 * 主彈窗的「自動隱藏」生命週期（單一數據源）。
 *
 * 管理兩件事：
 *   1. 延遲隱藏計時器（滑鼠移出彈窗後稍候再隱藏，給用戶時間移回來）。
 *   2. 「展開後等待進入」粘滯狀態（awaiting-entry）：
 *      用戶點擊精簡彈窗的展開按鈕（或從精簡模式打開問答）屬於明確操作。
 *      完整彈窗通常比精簡彈窗高得多，經常翻轉到詞語下方、遠離游標，
 *      游標穿過文字行移過去的途中不能被自動隱藏或被新的懸停查詞覆蓋。
 *      因此展開後進入粘滯狀態，直到：
 *        - 游標真正進入彈窗（mouseenter / 彈窗內 mousemove）→ 恢復正常懸停行為；
 *        - 或用戶明確關閉（點擊外部、Escape、手動查詞快捷鍵）→ 立即隱藏/替換。
 *      不再使用固定時長的寬限期（過去 400ms 太短，彈窗翻轉時根本來不及移過去）。
 *
 * 3. 懸停離開的即時決策（applyDismissDecision，配合 hover-intent.js 的 decideHoverDismiss）：
 *      - 'keep'  游標仍在詞語 / 彈窗上 → 取消待執行的隱藏；
 *      - 'grace' 游標正移向彈窗 → 僅安排一次短暫寬限（不會因持續移動而無限延長）；
 *      - 'hide'  游標移向別處 → 立即隱藏（同時清除網頁高亮），不再固定等待 150ms。
 *
 * 純邏輯，不直接操作 DOM，方便以 node:test 測試。
 */
export function createPopupHideLifecycle({
  hide,
  isMouseOverPopup,
  isAutoHideBlocked = () => false,
  getHideDelay = (delay) => delay,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
} = {}) {
  if (typeof hide !== 'function') throw new TypeError('hide is required');
  if (typeof isMouseOverPopup !== 'function') throw new TypeError('isMouseOverPopup is required');

  let hideTimer = null;
  let awaitingExpandEntry = false;

  function cancelScheduledHide() {
    if (hideTimer !== null) {
      clearTimer(hideTimer);
      hideTimer = null;
    }
  }

  // 展開完整彈窗後調用：進入粘滯狀態，取消任何待執行的隱藏
  function beginExpandAwaitingEntry() {
    awaitingExpandEntry = true;
    cancelScheduledHide();
  }

  function endExpandAwaitingEntry() {
    awaitingExpandEntry = false;
  }

  function isAwaitingExpandEntry() {
    return awaitingExpandEntry;
  }

  // 是否允許自動隱藏（粘滯狀態、問答開啟、AI 翻譯中等情況不隱藏）
  function canAutoHide() {
    if (awaitingExpandEntry) return false;
    return !isAutoHideBlocked();
  }

  // 延遲隱藏（滑鼠離開彈窗或斜向寬限期）
  function scheduleHide(delay = 150, meta = undefined) {
    cancelScheduledHide();
    if (!canAutoHide()) return false;
    hideTimer = setTimer(() => {
      hideTimer = null;
      // 計時期間可能又進入了粘滯狀態或滑鼠移回彈窗
      if (!isMouseOverPopup() && canAutoHide()) hide(meta);
    }, getHideDelay(delay));
    return true;
  }

  // 立即隱藏（仍受粘滯 / 問答 / 報告表單等釘選狀態保護）
  function hideNow() {
    cancelScheduledHide();
    if (!canAutoHide() || isMouseOverPopup()) return false;
    hide();
    return true;
  }

  /**
   * 套用 decideHoverDismiss 的結果。
   * @param {{action:'keep'|'grace'|'hide', delay?:number, approaching?:boolean}} decision
   * @returns {'keep'|'grace'|'hidden'|'blocked'}
   */
  function applyDismissDecision(decision) {
    if (!decision || decision.action === 'keep') {
      cancelScheduledHide();
      return 'keep';
    }
    if (decision.action === 'grace') {
      if (!canAutoHide()) return 'blocked';
      // 一般寬限只排一次計時器；若游標正持續拉近與彈窗的距離（approaching），則隨進度刷新看門狗，
      // 讓長距離慢速斜移不會半途斷掉，而一旦游標中途停在鄰字上仍會按時觸發重掃
      if (hideTimer === null || decision.approaching) {
        scheduleHide(decision.delay, { fromGraceTimer: true });
      }
      return 'grace';
    }
    return hideNow() ? 'hidden' : 'blocked';
  }

  // 頁面懸停查詞前調用：粘滯狀態下忽略懸停（空白處、高亮詞本身、相鄰文字都不覆蓋/收起彈窗）。
  // 手動查詞快捷鍵屬於明確操作：解除粘滯並允許替換。
  function shouldIgnoreHover(event) {
    if (!awaitingExpandEntry) return false;
    if (event && event.isTriggerKey) {
      endExpandAwaitingEntry();
      return false;
    }
    return true;
  }

  // 游標確實位於彈窗內（mouseenter 或彈窗內 mousemove）：解除粘滯，恢復正常懸停行為
  function notePointerInsidePopup() {
    endExpandAwaitingEntry();
    cancelScheduledHide();
  }

  /**
   * 對照現實自我修復：彈窗其實已不可見（例如被直接設成 display:none、沒經過 hide()），
   * 卻仍處於「等待進入」粘滯或有待執行的隱藏 → 清除，否則之後的懸停會被永遠忽略。
   * @returns {boolean} 是否修正了狀態
   */
  function reconcile({ popupVisible }) {
    if (popupVisible) return false;
    const stale = awaitingExpandEntry || hideTimer !== null;
    if (stale) {
      endExpandAwaitingEntry();
      cancelScheduledHide();
    }
    return stale;
  }

  // 彈窗已被隱藏（任何原因，包括點擊外部、Escape、滾動等明確關閉）：清理全部狀態
  function notifyHidden() {
    endExpandAwaitingEntry();
    cancelScheduledHide();
  }

  return {
    cancelScheduledHide,
    beginExpandAwaitingEntry,
    endExpandAwaitingEntry,
    isAwaitingExpandEntry,
    canAutoHide,
    scheduleHide,
    hideNow,
    applyDismissDecision,
    shouldIgnoreHover,
    notePointerInsidePopup,
    notifyHidden,
    reconcile,
    hasPendingHide: () => hideTimer !== null,
  };
}
