// node --test test/hover-intent.test.mjs
// 懸停離開即時收起 + 移向彈窗時的安全三角形寬限；幽靈 mouseleave 以座標判斷。
import assert from 'node:assert/strict';
import { test, describe, mock } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  decideHoverDismiss, pointInTriangle, facingEdge, isGhostLeave, inCorridor, isMovingToPopupCorridor, HOVER_INTENT_DEFAULTS,
  decideShrinkHold, distanceToRect,
} from '../src/content/hover-intent.js';
import { createPopupHideLifecycle } from '../src/content/popup-hide-lifecycle.js';

const rect = (left, top, width, height) => ({ left, top, right: left + width, bottom: top + height, width, height });
// 詞語 400..440 × 300..322；彈窗在下方 260..580 × 332..632
const WORD = rect(400, 300, 40, 22);
const BELOW = rect(260, 332, 320, 300);
// 彈窗在上方（精簡標籤 / 翻到上方的完整彈窗）
const ABOVE = rect(260, 0, 320, 290);

describe('decideHoverDismiss', () => {
  test('游標仍在詞語或彈窗上 → keep', () => {
    assert.equal(decideHoverDismiss({ pointer: { x: 420, y: 310 }, anchorRect: WORD, popupRect: BELOW }).action, 'keep');
    assert.equal(decideHoverDismiss({ pointer: { x: 300, y: 500 }, anchorRect: WORD, popupRect: BELOW }).action, 'keep');
  });

  test('彈窗不可見、只剩網頁高亮 → 立即清除（不殘留黃色高亮）', () => {
    const d = decideHoverDismiss({ pointer: { x: 460, y: 310 }, prevPointer: { x: 430, y: 310 }, anchorRect: WORD, popupRect: null });
    assert.deepEqual([d.action, d.delay], ['hide', 0]);
  });

  test('橫向移離詞語（沿文字行）→ 立即隱藏', () => {
    const d = decideHoverDismiss({ pointer: { x: 470, y: 311 }, prevPointer: { x: 430, y: 311 }, anchorRect: WORD, popupRect: BELOW });
    assert.equal(d.action, 'hide');
    assert.equal(d.delay, 0);
  });

  test('向上移離（彈窗在下方）→ 立即隱藏', () => {
    const d = decideHoverDismiss({ pointer: { x: 420, y: 280 }, prevPointer: { x: 420, y: 305 }, anchorRect: WORD, popupRect: BELOW });
    assert.equal(d.action, 'hide');
  });

  test('從詞語向下移入走廊（彈窗在下方）→ 保持，不設計時器', () => {
    const d = decideHoverDismiss({ pointer: { x: 422, y: 327 }, prevPointer: { x: 420, y: 315 }, anchorRect: WORD, popupRect: BELOW });
    assert.equal(d.action, 'keep');
    assert.equal(d.reason, 'in-corridor');
  });

  test('走廊外的斜向快速移動（安全三角形）→ 一次性寬限', () => {
    // y=329 時走廊左界約 302；三角形（頂點 402,318 → 彈窗頂邊放寬 24px）左界約 272 → 點 280 在走廊外、三角形內
    const d = decideHoverDismiss({ pointer: { x: 280, y: 329 }, prevPointer: { x: 402, y: 318 }, anchorRect: WORD, popupRect: BELOW });
    assert.equal(d.action, 'grace');
    assert.equal(d.delay, HOVER_INTENT_DEFAULTS.graceMs);
  });

  test('走廊內往回（朝遠離彈窗方向）移動 → 不再保持', () => {
    const d = decideHoverDismiss({ pointer: { x: 420, y: 326 }, prevPointer: { x: 420, y: 331 }, anchorRect: WORD, popupRect: BELOW });
    assert.notEqual(d.reason, 'in-corridor');
  });

  test('斜向移向寬彈窗的遠端角落：走廊（梯形）隨高度變寬，仍保持', () => {
    // 從詞語右下角斜向左下方，指向彈窗左側
    const d = decideHoverDismiss({ pointer: { x: 380, y: 328 }, prevPointer: { x: 402, y: 318 }, anchorRect: WORD, popupRect: BELOW });
    assert.equal(d.action, 'keep');
  });

  test('移出三角形（太平、偏離彈窗）→ 隱藏', () => {
    const d = decideHoverDismiss({ pointer: { x: 200, y: 324 }, prevPointer: { x: 402, y: 318 }, anchorRect: WORD, popupRect: BELOW });
    assert.equal(d.action, 'hide');
  });

  test('彈窗在上方：向上移入走廊 → 保持；向下移離 → 隱藏', () => {
    const up = decideHoverDismiss({ pointer: { x: 420, y: 295 }, prevPointer: { x: 420, y: 306 }, anchorRect: WORD, popupRect: ABOVE });
    assert.equal(up.action, 'keep');
    const down = decideHoverDismiss({ pointer: { x: 420, y: 330 }, prevPointer: { x: 420, y: 318 }, anchorRect: WORD, popupRect: ABOVE });
    assert.equal(down.action, 'hide');
  });

  test('彈窗與詞語重疊（極端視口）→ 沒有朝向邊，離開即隱藏', () => {
    const overlapping = rect(260, 280, 320, 200);
    assert.equal(facingEdge(WORD, overlapping), null);
    const d = decideHoverDismiss({ pointer: { x: 600, y: 310 }, prevPointer: { x: 430, y: 310 }, anchorRect: WORD, popupRect: overlapping });
    assert.equal(d.action, 'hide');
  });
});

describe('慢速穿越走廊（游標從詞語慢慢往下移入彈窗）', () => {
  // 用與 content 腳本相同的方式：每次 mousemove 計算決策並交給生命週期；以假計時器推進時間
  function simulate(path, { popupRect = BELOW, msPerStep = 120 } = {}) {
    let now = 0;
    const timers = [];
    const hide = mock.fn();
    const lc = createPopupHideLifecycle({
      hide,
      isMouseOverPopup: () => false,
      setTimer: (fn, ms) => { timers.push({ fn, at: now + ms, cleared: false }); return timers.length - 1; },
      clearTimer: (id) => { if (timers[id]) timers[id].cleared = true; },
    });
    const advance = (ms) => {
      now += ms;
      for (const t of timers) if (!t.cleared && t.at <= now) { t.cleared = true; t.fn(); }
    };
    let prev = null;
    for (const p of path) {
      advance(msPerStep);
      if (hide.mock.callCount() > 0) break;
      lc.applyDismissDecision(decideHoverDismiss({ pointer: p, prevPointer: prev, anchorRect: WORD, popupRect }));
      prev = p;
    }
    advance(1000);
    return hide.mock.callCount();
  }

  test('每步 120ms、總共超過 1 秒地慢慢直線往下：彈窗不會在半途被收起', () => {
    const path = [];
    for (let y = 323; y <= 331; y += 1) path.push({ x: 420, y });
    assert.ok(path.length * 120 > HOVER_INTENT_DEFAULTS.graceMs * 3);
    assert.equal(simulate(path), 0);
  });

  test('慢慢斜向移向彈窗角落（仍在梯形走廊內）也不會被收起', () => {
    const path = [];
    for (let i = 0; i <= 9; i++) path.push({ x: 420 - i * 12, y: 323 + i });
    assert.equal(simulate(path), 0);
  });

  test('在走廊中改為橫向移出 → 立即收起', () => {
    const path = [{ x: 420, y: 324 }, { x: 420, y: 326 }, { x: 600, y: 326 }];
    assert.equal(simulate(path), 1);
  });

  test('彈窗在上方時慢慢往上穿越同樣保持', () => {
    const path = [];
    for (let y = 299; y >= 291; y -= 1) path.push({ x: 420, y });
    assert.equal(simulate(path, { popupRect: ABOVE }), 0);
  });
});

describe('幾何工具', () => {
  test('inCorridor：梯形走廊從詞寬漸變到彈窗寬', () => {
    // 頂端（詞語底邊 y=322）只有詞寬
    assert.equal(inCorridor({ x: 420, y: 322 }, WORD, BELOW, 'top'), true);
    assert.equal(inCorridor({ x: 300, y: 323 }, WORD, BELOW, 'top'), false);
    // 底端（彈窗頂邊 y=332）達到彈窗寬
    assert.equal(inCorridor({ x: 270, y: 332 }, WORD, BELOW, 'top'), true);
    assert.equal(inCorridor({ x: 600, y: 332 }, WORD, BELOW, 'top'), false);
    // 走廊上下以外
    assert.equal(inCorridor({ x: 420, y: 340 }, WORD, BELOW, 'top'), false);
  });

  test('pointInTriangle', () => {
    const a = { x: 0, y: 0 }, b = { x: 10, y: 0 }, c = { x: 0, y: 10 };
    assert.equal(pointInTriangle({ x: 2, y: 2 }, a, b, c), true);
    assert.equal(pointInTriangle({ x: 9, y: 9 }, a, b, c), false);
  });

  test('isGhostLeave：游標仍在彈窗內的 mouseleave 為幽靈事件；真正離開不是', () => {
    assert.equal(isGhostLeave({ x: 300, y: 400 }, BELOW), true);
    assert.equal(isGhostLeave({ x: 250, y: 400 }, BELOW), false);
  });
});

describe('popup-hide-lifecycle：applyDismissDecision / hideNow', () => {
  function makeLifecycle({ blocked = false, overPopup = false } = {}) {
    const timers = [];
    const hide = mock.fn();
    const lc = createPopupHideLifecycle({
      hide,
      isMouseOverPopup: () => overPopup,
      isAutoHideBlocked: () => blocked,
      setTimer: (fn, ms) => { timers.push({ fn, ms, cleared: false }); return timers.length - 1; },
      clearTimer: (id) => { if (timers[id]) timers[id].cleared = true; },
    });
    const flush = () => timers.filter(t => !t.cleared).forEach(t => { t.cleared = true; t.fn(); });
    return { lc, hide, timers, flush };
  }

  test("'hide' → 同步隱藏，不等待計時器", () => {
    const { lc, hide, timers } = makeLifecycle();
    assert.equal(lc.applyDismissDecision({ action: 'hide', delay: 0 }), 'hidden');
    assert.equal(hide.mock.callCount(), 1);
    assert.equal(timers.length, 0);
  });

  test("'grace' → 只排一次計時器，持續移動不會無限延長", () => {
    const { lc, hide, timers, flush } = makeLifecycle();
    assert.equal(lc.applyDismissDecision({ action: 'grace', delay: 300 }), 'grace');
    lc.applyDismissDecision({ action: 'grace', delay: 300 });
    lc.applyDismissDecision({ action: 'grace', delay: 300 });
    assert.equal(timers.filter(t => !t.cleared).length, 1);
    assert.equal(timers[0].ms, 300);
    flush();
    assert.equal(hide.mock.callCount(), 1);
  });

  test("寬限中游標回到詞語（'keep'）→ 取消隱藏", () => {
    const { lc, hide, flush } = makeLifecycle();
    lc.applyDismissDecision({ action: 'grace', delay: 300 });
    lc.applyDismissDecision({ action: 'keep' });
    flush();
    assert.equal(hide.mock.callCount(), 0);
    assert.equal(lc.hasPendingHide(), false);
  });

  test("寬限中改為移離（'hide'）→ 立即隱藏並清除計時器", () => {
    const { lc, hide } = makeLifecycle();
    lc.applyDismissDecision({ action: 'grace', delay: 300 });
    lc.applyDismissDecision({ action: 'hide' });
    assert.equal(hide.mock.callCount(), 1);
    assert.equal(lc.hasPendingHide(), false);
  });

  test('問答 / 報告表單 / AI 翻譯釘選時不自動隱藏', () => {
    const { lc, hide, timers } = makeLifecycle({ blocked: true });
    assert.equal(lc.applyDismissDecision({ action: 'hide' }), 'blocked');
    assert.equal(lc.applyDismissDecision({ action: 'grace', delay: 300 }), 'blocked');
    assert.equal(hide.mock.callCount(), 0);
    assert.equal(timers.length, 0);
  });

  test('展開後「等待進入」粘滯期間不自動隱藏', () => {
    const { lc, hide } = makeLifecycle();
    lc.beginExpandAwaitingEntry();
    assert.equal(lc.applyDismissDecision({ action: 'hide' }), 'blocked');
    assert.equal(hide.mock.callCount(), 0);
  });

  test('游標在彈窗上時 hideNow 不隱藏', () => {
    const { lc, hide } = makeLifecycle({ overPopup: true });
    assert.equal(lc.hideNow(), false);
    assert.equal(hide.mock.callCount(), 0);
  });
});

describe('content 腳本接線', () => {
  const src = readFileSync(new URL('../src/content/index.js', import.meta.url), 'utf8');

  test('不再以「顯示後 400ms」時間窗吞掉 mouseleave', () => {
    assert.doesNotMatch(src, /lastPopupShowTime\s*<\s*400/);
    assert.match(src, /isGhostLeave\(/);
  });

  test('mousemove 以 requestAnimationFrame 合併並處理最後位置（無 50ms 節流 / 5px 閾值丟事件）', () => {
    assert.doesNotMatch(src, /isThrottled/);
    assert.match(src, /hoverMoveRaf = requestAnimationFrame\(/);
  });

  test('游標不在詞上的分支統一走 decideHoverDismiss；報告表單開啟時釘選', () => {
    assert.match(src, /function maybeScheduleHide\(\) \{\s*requestHoverDismiss\(\);/);
    assert.match(src, /popupLifecycle\.applyDismissDecision\(decision\)/);
    assert.match(src, /isReportFormOpen\(\) \|\|/);
  });

  test('子詞面板只由詞頭文字觸發，且需停留約 200ms；移除 ◂ 提示', () => {
    assert.match(src, /const FLYOUT_DWELL_MS = 200;/);
    assert.match(src, /headwordText\.addEventListener\('mouseenter'/);
    assert.doesNotMatch(src, /wordSection\.addEventListener\('mouseenter'/);
    assert.doesNotMatch(src, /word-subwords-hint/);
  });

  test('滾動區底部淡出：依剩餘內容切換 jy-more-below', () => {
    assert.match(src, /function updateScrollFades\(\)/);
    assert.match(src, /classList\.toggle\('jy-more-below', more\)/);
    const css = readFileSync(new URL('../popup.css', import.meta.url), 'utf8');
    assert.match(css, /\.popup-main-body\.jy-more-below[\s\S]*?mask-image: linear-gradient\(to bottom/);
  });

  test('字符級命中測試使用插入點提示', () => {
    assert.match(src, /getAccurateOffset\(textNode, clientX, clientY, range\.startOffset\)/);
  });
});

describe('縮小保持：切換詞性分頁 / 收起例句 / 彈窗內導航後彈窗縮小，游標落在外面', () => {
  // 「1 動詞」很長：彈窗在詞語下方 332..632；游標停在底部分頁列（y=620）上點「2 動詞」
  const TALL = rect(260, 332, 320, 300);
  // 「2 動詞」很短：彈窗縮成 332..452，游標原地不動卻已在彈窗外
  const SHORT = rect(260, 332, 320, 120);
  const TAB = { x: 330, y: 620 };

  test('decideShrinkHold：原地停住、往回移向彈窗都保持；離開範圍或遠離彈窗則交回一般規則', () => {
    assert.equal(decideShrinkHold({ pointer: TAB, prevPointer: TAB, holdRect: TALL, popupRect: SHORT }).action, 'keep');
    assert.equal(decideShrinkHold({ pointer: { x: 330, y: 560 }, prevPointer: TAB, holdRect: TALL, popupRect: SHORT }).action, 'keep');
    assert.equal(decideShrinkHold({ pointer: { x: 330, y: 660 }, prevPointer: TAB, holdRect: TALL, popupRect: SHORT }).reason, 'left-hold-area');
    assert.equal(decideShrinkHold({ pointer: { x: 330, y: 630 }, prevPointer: { x: 330, y: 600 }, holdRect: TALL, popupRect: SHORT }).reason, 'moving-away');
    assert.equal(decideShrinkHold({ pointer: TAB, holdRect: null, popupRect: SHORT }).action, 'release');
  });

  test('distanceToRect', () => {
    assert.equal(distanceToRect({ x: 300, y: 400 }, SHORT), 0);
    assert.equal(distanceToRect({ x: 300, y: 500 }, SHORT), 48);
  });

  // 與 content 腳本相同的接線：每次移動先看縮小保持，保持中就取消隱藏；否則交給一般的懸停收起規則
  function run(path, { hold = TALL, popupAfter = SHORT } = {}) {
    let now = 0;
    const timers = [];
    const hide = mock.fn();
    let holdRect = hold;
    let overPopup = false;
    const lc = createPopupHideLifecycle({
      hide,
      isMouseOverPopup: () => overPopup,
      setTimer: (fn, ms) => { timers.push({ fn, at: now + ms, cleared: false }); return timers.length - 1; },
      clearTimer: (id) => { if (timers[id]) timers[id].cleared = true; },
    });
    let prev = TAB;
    for (const p of path) {
      now += 120;
      for (const t of timers) if (!t.cleared && t.at <= now) { t.cleared = true; t.fn(); }
      if (hide.mock.callCount()) break;
      overPopup = p.x >= popupAfter.left && p.x <= popupAfter.right && p.y >= popupAfter.top && p.y <= popupAfter.bottom;
      if (overPopup) { holdRect = null; lc.applyDismissDecision({ action: 'keep' }); prev = p; continue; }
      if (holdRect && decideShrinkHold({ pointer: p, prevPointer: prev, holdRect, popupRect: popupAfter }).action === 'keep') {
        lc.cancelScheduledHide();
      } else {
        holdRect = null;
        lc.applyDismissDecision(decideHoverDismiss({ pointer: p, prevPointer: prev, anchorRect: WORD, popupRect: popupAfter }));
      }
      prev = p;
    }
    now += 2000;
    for (const t of timers) if (!t.cleared && t.at <= now) { t.cleared = true; t.fn(); }
    return hide.mock.callCount();
  }

  test('長詞條切到短詞條：游標停住一會兒、再慢慢往上移回縮小後的彈窗 → 一直不收起', () => {
    const path = [TAB, TAB, TAB, { x: 331, y: 600 }, { x: 331, y: 560 }, { x: 332, y: 520 }, { x: 332, y: 480 }, { x: 333, y: 460 }, { x: 333, y: 440 }];
    assert.equal(run(path), 0);
  });

  test('往回移時帶一點斜向也保持', () => {
    const path = [TAB, { x: 350, y: 590 }, { x: 380, y: 540 }, { x: 400, y: 470 }, { x: 420, y: 440 }];
    assert.equal(run(path), 0);
  });

  test('切換後游標往下 / 往外移走（離開彈窗）→ 收起', () => {
    assert.equal(run([TAB, { x: 330, y: 660 }, { x: 330, y: 700 }]), 1);
    assert.equal(run([TAB, { x: 640, y: 620 }]), 1);
  });

  test('進入縮小後的彈窗之後再離開 → 回到一般規則（離開即收起）', () => {
    assert.equal(run([TAB, { x: 330, y: 500 }, { x: 330, y: 440 }, { x: 700, y: 440 }]), 1);
  });
});

describe('詞性分頁切換接線', () => {
  const src = readFileSync(new URL('../src/content/index.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../popup.css', import.meta.url), 'utf8');

  test('點擊分頁：先記下外框並鎖住高度，再重繪；不再清除 min-height', () => {
    const i = src.indexOf('function bindPosTabsEvents(container)');
    const body = src.slice(i, src.indexOf('// 刷新發音區域', i));
    const hold = body.indexOf('beginPopupShrinkHold();');
    const lock = body.indexOf('holdPopupHeight();');
    assert.ok(hold > 0 && lock > hold);
    assert.doesNotMatch(body, /popup\.style\.minHeight = ''/);
  });

  test('分頁列以 margin-top:auto 貼在底部，容器撐滿鎖住的高度', () => {
    assert.match(css, /\.popup-main-body > \.pos-tabs-bar \{\s*margin-top: auto !important;/);
    assert.match(css, /\.popup-container \{\s*flex: 1 1 auto;/);
  });

  test('收起例句與彈窗內導航都啟動縮小保持；mouseleave / 懸停收起 / 頁面掃描都先檢查', () => {
    assert.ok((src.match(/beginPopupShrinkHold\(\); \/\/ 彈窗內導航/g) || []).length >= 4);
    assert.match(src, /收起例句[^\n]*\n\s*beginPopupShrinkHold\(\);\n\s*holdPopupHeight\(\);/);
    assert.match(src, /if \(isShrinkHoldKeeping\(\)\) return;/);
    assert.match(src, /if \(isShrinkHoldKeeping\(\)\) \{ cancelScheduledHide\(\); return; \}/);
    assert.match(src, /if \(!e\.isTriggerKey && isShrinkHoldKeeping\(\)\)/);
    assert.doesNotMatch(src, /lastTabSwitchTime/);
  });

  test('新的懸停或換了詞條時解除高度鎖；隱藏時清除兩種保持', () => {
    assert.match(src, /releasePopupHeightHold\(\);\n\s*popup\.dataset\.heldWord = result\.word;/);
    const i = src.indexOf('  function hidePopup(keepHighlight = false) {');
    const body = src.slice(i, i + 2500);
    assert.match(body, /releasePopupHeightHold\(\);\s*popupShrinkHold = null;/);
  });
});

describe('穿越走廊時不掃描縫隙下露出的相鄰行文字', () => {
  test('isMovingToPopupCorridor：向上/向下移入走廊或在彈窗上時攔截掃描；在詞上、往回退、橫向移走、彈窗隱藏時放行', () => {
    // 彈窗在上方：從詞語往上跨過 10px 縫隙（縫隙裡露出上一行文字下半截）→ 攔截掃描
    assert.equal(
      isMovingToPopupCorridor({ pointer: { x: 420, y: 295 }, prevPointer: { x: 420, y: 306 }, anchorRect: WORD, popupRect: ABOVE }),
      true,
    );
    // 彈窗在下方：從詞語往下跨過 10px 縫隙 → 攔截掃描
    assert.equal(
      isMovingToPopupCorridor({ pointer: { x: 420, y: 327 }, prevPointer: { x: 420, y: 315 }, anchorRect: WORD, popupRect: BELOW }),
      true,
    );
    // 游標已經落在彈窗內（mouseenter 尚未觸發的瞬間）→ 攔截掃描
    assert.equal(
      isMovingToPopupCorridor({ pointer: { x: 420, y: 200 }, prevPointer: { x: 420, y: 295 }, anchorRect: WORD, popupRect: ABOVE }),
      true,
    );
    // 游標仍在詞語上 → 不攔截（允許詞內與同行正常查詞）
    assert.equal(
      isMovingToPopupCorridor({ pointer: { x: 420, y: 310 }, prevPointer: { x: 418, y: 310 }, anchorRect: WORD, popupRect: ABOVE }),
      false,
    );
    // 走廊內往回退（遠離彈窗）→ 不攔截
    assert.equal(
      isMovingToPopupCorridor({ pointer: { x: 420, y: 298 }, prevPointer: { x: 420, y: 292 }, anchorRect: WORD, popupRect: ABOVE }),
      false,
    );
    // 橫向移向同行下一個詞 / 往下移向遠離彈窗的行 → 不攔截
    assert.equal(
      isMovingToPopupCorridor({ pointer: { x: 470, y: 310 }, prevPointer: { x: 430, y: 310 }, anchorRect: WORD, popupRect: ABOVE }),
      false,
    );
    assert.equal(
      isMovingToPopupCorridor({ pointer: { x: 420, y: 330 }, prevPointer: { x: 420, y: 318 }, anchorRect: WORD, popupRect: ABOVE }),
      false,
    );
    // 彈窗不可見 → 不攔截
    assert.equal(
      isMovingToPopupCorridor({ pointer: { x: 420, y: 295 }, prevPointer: { x: 420, y: 306 }, anchorRect: WORD, popupRect: null }),
      false,
    );
  });

  test('content 腳本：handleMouseOver 在掃描頁面文字前先做走廊保護，並識別 closed Shadow DOM 宿主', () => {
    const src = readFileSync(new URL('../src/content/index.js', import.meta.url), 'utf8');
    const fnStart = src.indexOf('  function handleMouseOver(e) {');
    const fnBody = src.slice(fnStart, src.indexOf('  // 查詞函數', fnStart));
    const corridorGuardIdx = fnBody.indexOf('isMovingToPopupCorridor(');
    const caretScanIdx = fnBody.indexOf('getCaretRangeFromPointInShadow(');
    assert.ok(corridorGuardIdx > 0, 'handleMouseOver 應呼叫 isMovingToPopupCorridor');
    assert.ok(corridorGuardIdx < caretScanIdx, '走廊保護必須在頁面文字掃描之前執行');
    assert.match(fnBody, /targetNode\.id === 'jyutping-shadow-host'/);
    assert.match(fnBody, /targetElement\.id === 'jyutping-shadow-host'/);
  });
});

