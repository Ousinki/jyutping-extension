// node --test test/popup-hide-lifecycle.test.mjs
// 精簡彈窗「展開完整詞典」後的粘滯（等待進入）生命週期：
// 完整彈窗常翻轉到詞語下方、遠離游標，移過去的途中不能被自動隱藏或被懸停查詞覆蓋；
// 游標進入彈窗後恢復正常（移出即隱藏）；點擊外部 / Escape / 查詞快捷鍵可隨時明確關閉。
import assert from 'node:assert/strict';
import { test, describe, beforeEach, afterEach, mock } from 'node:test';
import { JSDOM } from 'jsdom';
import { createPopupHideLifecycle } from '../src/content/popup-hide-lifecycle.js';

// 以與 src/content/index.js 相同的方式接線：彈窗 mouseenter / mousemove / mouseleave、
// 頁面懸停查詞、點擊外部與 Escape 關閉。
function mountHarness({ qaOpen = false } = {}) {
  const dom = new JSDOM(`<!doctype html><body>
    <p id="text">天氣好好</p>
    <div id="cantonese-popup-dict" style="display:none"><div class="popup-inner">full entry</div></div>
  </body>`);
  const { window } = dom;
  const { document } = window;
  const popup = document.getElementById('cantonese-popup-dict');
  const word = document.getElementById('text');

  const state = { isMouseOverPopup: false, hideCalls: 0, renders: [] };

  const hidePopup = () => {
    lifecycle.notifyHidden();
    state.hideCalls += 1;
    popup.style.display = 'none';
  };
  const lifecycle = createPopupHideLifecycle({
    hide: hidePopup,
    isMouseOverPopup: () => state.isMouseOverPopup,
    isAutoHideBlocked: () => qaOpen,
  });

  popup.addEventListener('mouseenter', () => {
    state.isMouseOverPopup = true;
    lifecycle.notePointerInsidePopup();
  });
  popup.addEventListener('mousemove', () => {
    if (!lifecycle.isAwaitingExpandEntry()) return;
    state.isMouseOverPopup = true;
    lifecycle.notePointerInsidePopup();
  });
  popup.addEventListener('mouseleave', () => {
    state.isMouseOverPopup = false;
    lifecycle.scheduleHide();
  });

  // 頁面懸停查詞（簡化版 handleMouseOver）：會重繪 / 收起彈窗
  const hoverPage = (opts = {}) => {
    if (!opts.isTriggerKey && state.isMouseOverPopup) return 'ignored';
    if (lifecycle.shouldIgnoreHover(opts)) return 'ignored';
    if (opts.hitWord) {
      state.renders.push(opts.isTriggerKey ? 'trigger' : 'compact');
      popup.style.display = 'block';
      popup.className = opts.isTriggerKey ? '' : 'compact-mode';
      return 'rendered';
    }
    if (lifecycle.canAutoHide()) hidePopup();
    return 'hidden';
  };

  // 點擊外部：與 index.js 的 document mousedown 一致（彈窗內點擊不關閉）
  document.addEventListener('mousedown', (e) => {
    if (e.composedPath().some((el) => el.id === 'cantonese-popup-dict')) return;
    lifecycle.endExpandAwaitingEntry();
    hidePopup();
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hidePopup();
  });

  // 模擬點擊精簡彈窗的展開按鈕：游標在彈窗內，展開後完整彈窗翻轉到詞語下方
  const clickExpand = () => {
    state.isMouseOverPopup = true;
    popup.style.display = 'block';
    popup.className = 'compact-mode';
    lifecycle.beginExpandAwaitingEntry();
    popup.className = 'expanded-mode'; // showPopup(result, rect, true)
    // 翻轉後游標不在彈窗上 → 瀏覽器補發 mouseleave
    popup.dispatchEvent(new window.MouseEvent('mouseleave'));
  };

  const fire = (el, type, init = {}) =>
    el.dispatchEvent(new window.MouseEvent(type, { bubbles: true, ...init }));

  return { window, document, popup, word, state, lifecycle, clickExpand, hoverPage, fire };
}

describe('展開完整詞典後的粘滯生命週期', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
  afterEach(() => mock.timers.reset());

  test('展開後超過 400ms（舊寬限期）仍保持顯示，懸停空白、高亮詞與相鄰文字都不收起或覆蓋', () => {
    const h = mountHarness();
    h.clickExpand();
    assert.equal(h.lifecycle.isAwaitingExpandEntry(), true);

    mock.timers.tick(400);
    mock.timers.tick(5000);
    assert.equal(h.state.hideCalls, 0);
    assert.equal(h.popup.style.display, 'block');

    assert.equal(h.hoverPage({}), 'ignored'); // 空白處
    assert.equal(h.hoverPage({ hitWord: true }), 'ignored'); // 高亮詞本身 / 相鄰文字
    h.fire(h.document, 'mouseleave'); // 游標經過頁面邊緣等
    mock.timers.tick(1000);
    assert.deepEqual(h.state.renders, []);
    assert.equal(h.state.hideCalls, 0);
    assert.equal(h.popup.className, 'expanded-mode');
    assert.equal(h.lifecycle.hasPendingHide(), false);
  });

  test('游標進入彈窗（mouseenter）後解除粘滯；移出後正常延遲隱藏', () => {
    const h = mountHarness();
    h.clickExpand();
    mock.timers.tick(2000);

    h.popup.dispatchEvent(new h.window.MouseEvent('mouseenter'));
    assert.equal(h.lifecycle.isAwaitingExpandEntry(), false);
    assert.equal(h.state.hideCalls, 0);

    h.popup.dispatchEvent(new h.window.MouseEvent('mouseleave'));
    assert.equal(h.lifecycle.hasPendingHide(), true);
    mock.timers.tick(149);
    assert.equal(h.state.hideCalls, 0);
    mock.timers.tick(1);
    assert.equal(h.state.hideCalls, 1);
    assert.equal(h.popup.style.display, 'none');
  });

  test('移出後在延遲內移回彈窗，不會隱藏', () => {
    const h = mountHarness();
    h.clickExpand();
    h.popup.dispatchEvent(new h.window.MouseEvent('mouseenter'));
    h.popup.dispatchEvent(new h.window.MouseEvent('mouseleave'));
    mock.timers.tick(100);
    h.popup.dispatchEvent(new h.window.MouseEvent('mouseenter'));
    mock.timers.tick(1000);
    assert.equal(h.state.hideCalls, 0);
  });

  test('彈窗直接長在游標下（無 mouseenter）時，彈窗內移動即視為已進入', () => {
    const h = mountHarness();
    h.clickExpand();
    h.fire(h.popup, 'mousemove');
    assert.equal(h.lifecycle.isAwaitingExpandEntry(), false);
    h.popup.dispatchEvent(new h.window.MouseEvent('mouseleave'));
    mock.timers.tick(150);
    assert.equal(h.state.hideCalls, 1);
  });

  test('粘滯期間點擊彈窗外部：立即關閉並清除狀態', () => {
    const h = mountHarness();
    h.clickExpand();
    mock.timers.tick(1000);
    h.fire(h.word, 'mousedown');
    assert.equal(h.state.hideCalls, 1);
    assert.equal(h.popup.style.display, 'none');
    assert.equal(h.lifecycle.isAwaitingExpandEntry(), false);
    // 之後懸停恢復正常查詞
    assert.equal(h.hoverPage({ hitWord: true }), 'rendered');
  });

  test('粘滯期間點擊彈窗內部不關閉', () => {
    const h = mountHarness();
    h.clickExpand();
    h.fire(h.popup.querySelector('.popup-inner'), 'mousedown');
    assert.equal(h.state.hideCalls, 0);
    assert.equal(h.lifecycle.isAwaitingExpandEntry(), true);
  });

  test('粘滯期間按 Escape：立即關閉並清除狀態', () => {
    const h = mountHarness();
    h.clickExpand();
    h.document.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(h.state.hideCalls, 1);
    assert.equal(h.popup.style.display, 'none');
    assert.equal(h.lifecycle.isAwaitingExpandEntry(), false);
    assert.equal(h.lifecycle.hasPendingHide(), false);
  });

  test('粘滯期間按手動查詞快捷鍵：解除粘滯並替換彈窗', () => {
    const h = mountHarness();
    h.clickExpand();
    assert.equal(h.hoverPage({ hitWord: true, isTriggerKey: true }), 'rendered');
    assert.deepEqual(h.state.renders, ['trigger']);
    assert.equal(h.lifecycle.isAwaitingExpandEntry(), false);
    // 解除後普通懸停也恢復
    assert.equal(h.hoverPage({}), 'hidden');
  });

  test('從精簡模式打開問答：問答開啟時不自動隱藏，粘滯在進入彈窗後解除', () => {
    const h = mountHarness({ qaOpen: true });
    h.clickExpand();
    h.popup.dispatchEvent(new h.window.MouseEvent('mouseenter'));
    assert.equal(h.lifecycle.isAwaitingExpandEntry(), false);
    h.popup.dispatchEvent(new h.window.MouseEvent('mouseleave'));
    mock.timers.tick(5000);
    assert.equal(h.state.hideCalls, 0); // 問答開啟仍由問答規則保持
  });

  test('計時中途重新展開：待執行的隱藏被取消', () => {
    const h = mountHarness();
    h.state.isMouseOverPopup = false;
    h.lifecycle.scheduleHide();
    assert.equal(h.lifecycle.hasPendingHide(), true);
    h.lifecycle.beginExpandAwaitingEntry();
    assert.equal(h.lifecycle.hasPendingHide(), false);
    mock.timers.tick(1000);
    assert.equal(h.state.hideCalls, 0);
  });
});

describe('createPopupHideLifecycle 參數與延遲', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
  afterEach(() => mock.timers.reset());

  test('缺少必需回呼時拋錯', () => {
    assert.throws(() => createPopupHideLifecycle({ isMouseOverPopup: () => false }), TypeError);
    assert.throws(() => createPopupHideLifecycle({ hide: () => {} }), TypeError);
  });

  test('getHideDelay 可延長延遲（例如翻譯浮窗顯示時）', () => {
    let hidden = 0;
    const lc = createPopupHideLifecycle({
      hide: () => { hidden += 1; },
      isMouseOverPopup: () => false,
      getHideDelay: (d) => Math.max(d, 300),
    });
    lc.scheduleHide();
    mock.timers.tick(299);
    assert.equal(hidden, 0);
    mock.timers.tick(1);
    assert.equal(hidden, 1);
  });
});
