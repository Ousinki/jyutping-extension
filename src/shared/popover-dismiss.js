/**
 * 擴展頁面（設定、生詞本、新版說明……）的下拉選單 / 浮出選單統一關閉控制。
 *
 * 過去各選單只在 document 的冒泡階段監聽 click：被點擊的元素若 stopPropagation（很多按鈕都會），
 * 事件到不了 document，選單就不會關；設定頁的自訂下拉更是完全沒有「點擊外部關閉」，只能再點一次觸發鈕。
 *
 * 這裡集中處理，任何已登記的選單在以下情況都會可靠地關閉：
 *   1. 在選單（及其觸發鈕等「內部」元素）以外按下滑鼠 / 觸控：在 window 的捕獲階段監聽 pointerdown /
 *      mousedown，比頁面上任何處理器都早執行，別人 stopPropagation 也攔不住；
 *   2. 按 Escape（關閉時吃掉這次按鍵，避免同時關掉後面的對話框）；
 *   3. 打開另一個選單（同一時間只開一個）、焦點移到選單以外、視窗失焦。
 *
 * 不依賴特定 DOM 結構：每個選單以 { contains, isOpen, close } 登記。
 * 以 esbuild 打包成全域 JyutPopoverDismiss（popover-dismiss.js）供一般 <script> 頁面使用，
 * 選項頁（ES module）與 node 測試直接 import。
 */

/**
 * @param {{ win?: Window }} [opts]
 */
export function createPopoverDismiss({ win = typeof window !== 'undefined' ? window : undefined } = {}) {
  if (!win) throw new TypeError('window is required');
  /** @type {Set<{ contains: (node: any) => boolean, isOpen: () => boolean, close: (reason: string) => void }>} */
  const entries = new Set();

  function openEntries() {
    return [...entries].filter((e) => {
      try { return e.isOpen(); } catch { return false; }
    });
  }

  /** 關閉所有（或除了 keep 以外的）已打開選單；回傳關閉了幾個 */
  function closeAll(reason = 'programmatic', keep = null) {
    let n = 0;
    for (const e of openEntries()) {
      if (e === keep) continue;
      try { e.close(reason); n += 1; } catch (err) { /* 單個選單出錯不影響其他 */ }
    }
    return n;
  }

  // 事件可能來自 Shadow DOM：用 composedPath 判斷「是否在選單內」
  function isInside(entry, event) {
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    if (path.length) return path.some((node) => node && node.nodeType === 1 && entry.contains(node));
    return entry.contains(event.target);
  }

  function onPointerDown(event) {
    for (const e of openEntries()) {
      if (!isInside(e, event)) {
        try { e.close('outside'); } catch (err) { /* ignore */ }
      }
    }
  }

  function onKeyDown(event) {
    if (event.key !== 'Escape' && event.key !== 'Esc') return;
    if (closeAll('escape') > 0) {
      // 只關掉最上層的選單：不讓同一次 Escape 再關掉後面的對話框 / 彈窗
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }

  function onFocusIn(event) {
    for (const e of openEntries()) {
      if (!isInside(e, event)) {
        try { e.close('focus'); } catch (err) { /* ignore */ }
      }
    }
  }

  function onBlur(event) {
    // 只處理視窗本身失焦（切換分頁 / 應用程式 / 點進 iframe），不是元素失焦
    if (event.target === win || event.target === win.document) closeAll('blur');
  }

  win.addEventListener('pointerdown', onPointerDown, true);
  win.addEventListener('mousedown', onPointerDown, true);
  win.addEventListener('touchstart', onPointerDown, { capture: true, passive: true });
  win.addEventListener('keydown', onKeyDown, true);
  win.addEventListener('focusin', onFocusIn, true);
  win.addEventListener('blur', onBlur);

  /**
   * 登記一個選單。
   * @param {object} p
   * @param {Element|Element[]|((node: any) => boolean)} p.root 選單「內部」範圍：元素、元素陣列（例如觸發鈕 + 浮出面板）或判斷函數
   * @param {() => boolean} p.isOpen
   * @param {(reason: 'outside'|'escape'|'focus'|'blur'|'another'|'programmatic') => void} p.close
   * @returns {{ opened: () => void, unregister: () => void }}
   *   opened()：選單剛打開時呼叫，會關掉其他已打開的選單
   */
  function register({ root, isOpen, close }) {
    const roots = typeof root === 'function' ? null : (Array.isArray(root) ? root : [root]).filter(Boolean);
    const contains = typeof root === 'function'
      ? root
      : (node) => roots.some((r) => r === node || (typeof r.contains === 'function' && r.contains(node)));
    const entry = { contains, isOpen, close };
    entries.add(entry);
    return {
      opened: () => closeAll('another', entry),
      unregister: () => entries.delete(entry),
    };
  }

  function destroy() {
    win.removeEventListener('pointerdown', onPointerDown, true);
    win.removeEventListener('mousedown', onPointerDown, true);
    win.removeEventListener('touchstart', onPointerDown, { capture: true });
    win.removeEventListener('keydown', onKeyDown, true);
    win.removeEventListener('focusin', onFocusIn, true);
    win.removeEventListener('blur', onBlur);
    entries.clear();
  }

  return { register, closeAll, destroy, size: () => entries.size };
}

let shared = null;

/** 每個頁面共用一個控制器（同一時間只開一個選單） */
export function getPopoverDismiss() {
  if (!shared) shared = createPopoverDismiss();
  return shared;
}
