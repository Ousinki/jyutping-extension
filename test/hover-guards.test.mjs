// node --test test/hover-guards.test.mjs
// 懸停查詞「靜默停止、要重新整理才恢復」：守衛旗標在結束事件遺失時卡住。
// 這裡驗證自我修復不變量，以及 content 腳本在 hide / blur / visibilitychange / 重新開啟時的重置接線。
import assert from 'node:assert/strict';
import { test, describe, mock } from 'node:test';
import { readFileSync } from 'node:fs';
import { healHoverGuards, resetHoverGuards, isStaleFrame } from '../src/content/hover-guards.js';
import { createPopupHideLifecycle } from '../src/content/popup-hide-lifecycle.js';

const STUCK = { isMouseOverPopup: true, isSelecting: true, hasUserSelection: true, justNavigated: true };

describe('healHoverGuards', () => {
  test('彈窗被隱藏（mouseleave 不會再觸發）→ isMouseOverPopup 歸零', () => {
    const { flags, healed } = healHoverGuards({ ...STUCK, isSelecting: false }, { buttons: 0, popupVisible: false });
    assert.equal(flags.isMouseOverPopup, false);
    assert.ok(healed.includes('isMouseOverPopup:hidden'));
  });

  test('彈窗仍可見但游標確實在外面（mouseleave 遺失）→ 歸零；在裡面則保留', () => {
    assert.equal(healHoverGuards(STUCK, { popupVisible: true, pointerInPopup: false }).flags.isMouseOverPopup, false);
    assert.equal(healHoverGuards(STUCK, { popupVisible: true, pointerInPopup: true }).flags.isMouseOverPopup, true);
    // 位置未知時不亂改
    assert.equal(healHoverGuards(STUCK, { popupVisible: true, pointerInPopup: null }).flags.isMouseOverPopup, true);
  });

  test('只有選區翻譯浮窗可見時，游標在其上仍算在彈窗上', () => {
    const r = healHoverGuards(STUCK, { popupVisible: false, translateVisible: true, pointerInPopup: true });
    assert.equal(r.flags.isMouseOverPopup, true);
  });

  test('在視窗外 / DevTools / iframe 上放開滑鼠（mouseup 遺失）：buttons === 0 → isSelecting 歸零', () => {
    const r = healHoverGuards(STUCK, { buttons: 0, popupVisible: true, pointerInPopup: true });
    assert.equal(r.flags.isSelecting, false);
    assert.ok(r.healed.includes('isSelecting:no-button'));
  });

  test('仍按著左鍵拖拽 / 合成事件沒有 buttons → 不改 isSelecting', () => {
    assert.equal(healHoverGuards(STUCK, { buttons: 1, popupVisible: true }).flags.isSelecting, true);
    assert.equal(healHoverGuards(STUCK, { buttons: undefined, popupVisible: true }).flags.isSelecting, true);
  });

  test('瀏覽器選區已清空 / 摺疊 → hasUserSelection 歸零；選區仍在則保留', () => {
    assert.equal(healHoverGuards(STUCK, { popupVisible: true, selectionEmpty: true }).flags.hasUserSelection, false);
    assert.equal(healHoverGuards(STUCK, { popupVisible: true, selectionEmpty: false }).flags.hasUserSelection, true);
  });

  test('彈窗不可見 → justNavigated 歸零（不會永遠跳過頁面掃描）', () => {
    assert.equal(healHoverGuards(STUCK, { popupVisible: false }).flags.justNavigated, false);
    assert.equal(healHoverGuards(STUCK, { popupVisible: true }).flags.justNavigated, true);
  });

  test('一切正常時不做任何修正、不修改傳入物件', () => {
    const ok = { isMouseOverPopup: false, isSelecting: false, hasUserSelection: false, justNavigated: false };
    const r = healHoverGuards(ok, { buttons: 0, popupVisible: false, selectionEmpty: true });
    assert.deepEqual(r.healed, []);
    assert.deepEqual(r.flags, ok);
    const input = { ...STUCK };
    healHoverGuards(input, { buttons: 0, popupVisible: false, selectionEmpty: true });
    assert.deepEqual(input, STUCK);
  });

  test('resetHoverGuards：失焦 / 分頁隱藏時全部歸零', () => {
    assert.deepEqual(resetHoverGuards(), { isMouseOverPopup: false, isSelecting: false, hasUserSelection: false, justNavigated: false });
  });

  test('isStaleFrame：rAF 超過 250ms 未執行視為卡住', () => {
    assert.equal(isStaleFrame(0, 1000), false);
    assert.equal(isStaleFrame(900, 1000), false);
    assert.equal(isStaleFrame(700, 1000), true);
  });
});

describe('popup-hide-lifecycle.reconcile', () => {
  test('彈窗被直接隱藏（沒經過 hide()）卻仍在「等待進入」粘滯 → 清除，懸停恢復', () => {
    const lc = createPopupHideLifecycle({ hide: mock.fn(), isMouseOverPopup: () => false });
    lc.beginExpandAwaitingEntry();
    assert.equal(lc.shouldIgnoreHover({}), true);
    assert.equal(lc.reconcile({ popupVisible: false }), true);
    assert.equal(lc.shouldIgnoreHover({}), false);
  });

  test('彈窗仍可見時不動粘滯狀態', () => {
    const lc = createPopupHideLifecycle({ hide: mock.fn(), isMouseOverPopup: () => false });
    lc.beginExpandAwaitingEntry();
    assert.equal(lc.reconcile({ popupVisible: true }), false);
    assert.equal(lc.isAwaitingExpandEntry(), true);
  });

  test('彈窗已不可見時清掉殘留的隱藏計時器', () => {
    const cleared = [];
    const lc = createPopupHideLifecycle({
      hide: mock.fn(), isMouseOverPopup: () => false,
      setTimer: () => 42, clearTimer: (id) => cleared.push(id),
    });
    lc.scheduleHide(150);
    assert.equal(lc.hasPendingHide(), true);
    lc.reconcile({ popupVisible: false });
    assert.equal(lc.hasPendingHide(), false);
    assert.deepEqual(cleared, [42]);
  });
});

describe('content 腳本接線', () => {
  const src = readFileSync(new URL('../src/content/index.js', import.meta.url), 'utf8');

  test('mousemove 每次都先對照現實修復旗標，並修復卡住的 rAF 與粘滯狀態', () => {
    const i = src.indexOf("document.addEventListener('mousemove', (e) => {");
    const j = src.indexOf('if (!isEnabled || isSelecting) return;', i);
    assert.ok(i > 0 && j > i);
    const head = src.slice(i, j);
    assert.match(head, /healHoverGuards\(/);
    assert.match(head, /popupLifecycle\.reconcile\(/);
    assert.match(head, /isStaleFrame\(hoverMoveRafAt/);
  });

  test('hidePopup 清除 isMouseOverPopup 與 justNavigated', () => {
    const i = src.indexOf('  function hidePopup(keepHighlight = false) {');
    const body = src.slice(i, i + 800);
    assert.match(body, /isMouseOverPopup = false;/);
    assert.match(body, /justNavigated = false;/);
  });

  test('window blur 與 visibilitychange 重置旗標', () => {
    assert.match(src, /window\.addEventListener\('blur', resetHoverOnFocusLoss\)/);
    assert.match(src, /document\.addEventListener\('visibilitychange', resetHoverOnFocusLoss\)/);
  });

  test('拖拽監聽在按鍵已放開時自行結束（不再把普通移動誤判為選字）', () => {
    assert.match(src, /moveEvt\.buttons === 0\) \{\s*document\.removeEventListener\('mousemove', onDragMove\);/);
  });

  test('直接 display:none 的隱藏路徑也通知生命週期', () => {
    const direct = src.match(/if \(popup\) popup\.style\.display = 'none';\n\s*popupLifecycle\.notifyHidden\(\);/g) || [];
    assert.ok(direct.length >= 2);
  });

  test('詞典載入失敗不永久快取（可重試），且檢查 HTTP 狀態', () => {
    assert.match(src, /dictionaryLoadPromise = null;/);
    assert.match(src, /if \(!response\.ok\) throw/);
  });

  test('重新開啟擴展（消息或同步設定）都會重置懸停狀態', () => {
    assert.match(src, /isEnabled = request\.enabled;\s*if \(isEnabled\) reEnableHover\(\);/);
    assert.match(src, /isEnabled = changes\.enabled\.newValue !== false;\s*if \(isEnabled\) reEnableHover\(\);/);
  });

  test('只有游標位於已聚焦的可編輯元素上才跳過查詞（頁面有自動聚焦的搜尋框時，正文仍可懸停）', () => {
    const i = src.indexOf("document.addEventListener('mousemove', (e) => {");
    const j = src.indexOf('handleMouseOver(ev)', i);
    const body = src.slice(i, j);
    assert.doesNotMatch(body, /if \(hasEditableFocus\(\)\) \{\s*return;/);
    assert.match(body, /isPointerInFocusedEditable\(targetElement\)/);
  });
});

