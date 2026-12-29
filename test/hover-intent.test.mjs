// node --test test/hover-intent.test.mjs
// 懸停離開即時收起 + 移向彈窗時的安全三角形寬限；幽靈 mouseleave 以座標判斷。
import assert from 'node:assert/strict';
import { test, describe, mock } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  decideHoverDismiss, pointInTriangle, facingEdge, isGhostLeave, inCorridor, isMovingToPopupCorridor, HOVER_INTENT_DEFAULTS,
  decideShrinkHold, distanceToRect, isCaretInsideWordRange,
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

  test('非對稱水平分流：向右正常閱讀掃詞永遠 0ms 零延遲；完整彈窗左翼突出時僅對向左移往詞頭方向提供手腕緩衝；左對齊彈窗左右皆 0ms', () => {
    // 1. 向右水平掃詞（dx > 0，順向閱讀）：即使仍在居中大彈窗翼展內也一律 0ms 立即放行！
    const moveRight = decideHoverDismiss({ pointer: { x: 470, y: 311 }, prevPointer: { x: 430, y: 311 }, anchorRect: WORD, popupRect: BELOW });
    assert.equal(moveRight.action, 'hide');
    assert.equal(moveRight.delay, 0);

    // 2. 向左水平起手（dx < 0）：當完整彈窗居中或近右緣左推、左翼突出於單詞左側時，給予短暫 aimGraceMs 保護移往左側詞頭/喇叭的手腕弧線
    const moveLeftCentered = decideHoverDismiss({ pointer: { x: 380, y: 311 }, prevPointer: { x: 408, y: 311 }, anchorRect: WORD, popupRect: BELOW });
    assert.equal(moveLeftCentered.action, 'grace');
    assert.equal(moveLeftCentered.reason, 'toward-popup');
    assert.equal(moveLeftCentered.delay, HOVER_INTENT_DEFAULTS.aimGraceMs);

    // 3. 左對齊完整彈窗（詞頭就在單詞正下方，左翼未突出）：向左與向右水平掃詞皆 0ms 零延遲！
    const leftAlignedBelow = rect(396, 332, 320, 300);
    const moveLeftOnLeftAligned = decideHoverDismiss({ pointer: { x: 375, y: 311 }, prevPointer: { x: 408, y: 311 }, anchorRect: WORD, popupRect: leftAlignedBelow });
    assert.equal(moveLeftOnLeftAligned.action, 'hide');
    assert.equal(moveLeftOnLeftAligned.delay, 0);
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
    // 橫向大幅移出彈窗翼展之外 / 往下移向遠離彈窗的行 → 不攔截（0ms 放行）
    assert.equal(
      isMovingToPopupCorridor({ pointer: { x: 620, y: 310 }, prevPointer: { x: 430, y: 310 }, anchorRect: WORD, popupRect: ABOVE }),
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
    const corridorGuardIdx = fnBody.indexOf('decideHoverDismiss(');
    const caretScanIdx = fnBody.indexOf('getCaretRangeFromPointInShadow(');
    assert.ok(corridorGuardIdx > 0, 'handleMouseOver 應以 decideHoverDismiss 攔截走廊與斜向安全多邊形');
    assert.ok(corridorGuardIdx < caretScanIdx, '走廊與安全多邊形保護必須在頁面文字掃描之前執行');
    assert.match(fnBody, /targetNode\.id === 'jyutping-shadow-host'/);
    assert.match(fnBody, /targetElement\.id === 'jyutping-shadow-host'/);
  });

  test('圖一真實場景（精簡音標）：游標從「適應」直線斜右上移向紫荊花按鈕、途經同行鄰字「環境」時，全程凍結掃描且不消失', () => {
    // 「適應」400..440 × 300..322；右側緊鄰「環境」440..480 × 300..322
    // 上方精簡小籤 350..490 × 260..290，紫荊花位於右上 (474, 275)
    const compactSlip = rect(350, 260, 140, 30);
    const exitPt = { x: 436, y: 306 };
    // 直線路徑在 y=301 時已從右側穿出「適應」落在同行鄰字「環境」(x=445, y=301) 上
    const overNeighborWord = { x: 445, y: 301 };
    const inGapRight = { x: 458, y: 292 };

    assert.equal(
      isMovingToPopupCorridor({
        pointer: overNeighborWord,
        prevPointer: exitPt,
        exitPointer: exitPt,
        anchorRect: WORD,
        popupRect: compactSlip,
      }),
      true,
      '斜移掠過同行鄰字「環境」時必須攔截掃描，避免精簡小籤被鄰字頂掉',
    );
    assert.equal(
      isMovingToPopupCorridor({
        pointer: inGapRight,
        prevPointer: overNeighborWord,
        exitPointer: exitPt,
        anchorRect: WORD,
        popupRect: compactSlip,
      }),
      true,
    );

    // 對照：在精簡音標模式下，沿文字行向右水平橫移查「環境」(dy=0)，保持 0ms 即時切換新詞！
    assert.equal(
      isMovingToPopupCorridor({
        pointer: { x: 448, y: 311 },
        prevPointer: { x: 428, y: 311 },
        exitPointer: { x: 438, y: 311 },
        anchorRect: WORD,
        popupRect: compactSlip,
        options: { allowLeftHorizontalAim: false },
      }),
      false,
      '向右純水平橫移查下一個詞必須 0ms 放行',
    );

    // 斜右上移向紫荊花（帶明確上揚角度 ≥ 10°）全程保護不跳詞
    const diagonalToFlower = [
      { x: 442.0, y: 309.5 }, // 剛出詞右緣（Δx=+4, Δy=-1.5，斜率 0.375 ≈ 20°）
      { x: 452.0, y: 302.0 }, // 斜越「環境」上半部
      { x: 465.0, y: 293.0 }, // 切入小籤右翼底緣
    ];
    let prevPt = { x: 438, y: 311 };
    for (const pt of diagonalToFlower) {
      assert.equal(
        isMovingToPopupCorridor({
          pointer: pt,
          prevPointer: prevPt,
          exitPointer: { x: 438, y: 311 },
          anchorRect: WORD,
          popupRect: compactSlip,
          options: { allowLeftHorizontalAim: false },
        }),
        true,
        `斜向紫荊花路徑點 (${pt.x}, ${pt.y}) 必須攔截鄰字「環境」搶焦點`,
      );
      prevPt = pt;
    }
  });

  test('圖二真實場景（完整詞典）：游標從「生命」慢速斜左下跨越 280px 移向左上角詞頭（耗時 > 800ms），全程不收起且不誤掃同行「對於」；中途停下則按時收起並通知重掃', () => {
    const wordLife = rect(470, 150, 40, 22);
    const fullPopup = rect(130, 182, 695, 338);
    const exitPt = { x: 470, y: 164 };
    const targetHeadword = { x: 210, y: 215 };

    let now = 0;
    const timers = [];
    const hideReasons = [];
    const lc = createPopupHideLifecycle({
      hide: (info) => hideReasons.push(info),
      isMouseOverPopup: () => false,
      setTimer: (fn, ms) => { timers.push({ fn, at: now + ms, cleared: false }); return timers.length - 1; },
      clearTimer: (id) => { if (timers[id]) timers[id].cleared = true; },
    });
    const advance = (ms) => {
      now += ms;
      for (const t of timers) if (!t.cleared && t.at <= now) { t.cleared = true; t.fn(); }
    };

    // 12 步慢速直線斜移（每步 80ms，離開詞語後耗時 > 700ms > 300ms graceMs）
    let prev = exitPt;
    for (let i = 1; i <= 12; i++) {
      advance(80);
      const s = i / 12;
      const pt = {
        x: exitPt.x + (targetHeadword.x - exitPt.x) * s,
        y: exitPt.y + (targetHeadword.y - exitPt.y) * s,
      };
      const d = decideHoverDismiss({
        pointer: pt,
        prevPointer: prev,
        exitPointer: exitPt,
        anchorRect: wordLife,
        popupRect: fullPopup,
      });
      assert.ok(
        d.reason === 'toward-popup' || d.reason === 'in-corridor' || d.reason === 'on-popup',
        `step ${i} (${pt.x.toFixed(1)}, ${pt.y.toFixed(1)}) unexpected reason: ${d.reason}`,
      );
      assert.equal(
        isMovingToPopupCorridor({ pointer: pt, prevPointer: prev, exitPointer: exitPt, anchorRect: wordLife, popupRect: fullPopup }),
        true,
        `step ${i} 應凍結底部文字掃描`,
      );
      lc.applyDismissDecision(d);
      if (d.reason === 'on-popup') {
        lc.notePointerInsidePopup();
        break;
      }
      prev = pt;
    }
    assert.equal(hideReasons.length, 0, '持續靠近彈窗的慢速斜移途中絕不可超時關閉');

    // 第二段驗證：若游標斜移到同行鄰字「對」(x=434, y=171) 後停住不動，寬限期滿應觸發 hide({ fromGraceTimer: true })
    const dStop = decideHoverDismiss({
      pointer: { x: 434, y: 171 },
      prevPointer: exitPt,
      exitPointer: exitPt,
      anchorRect: wordLife,
      popupRect: fullPopup,
    });
    assert.equal(dStop.reason, 'toward-popup');
    lc.applyDismissDecision(dStop);
    advance(HOVER_INTENT_DEFAULTS.graceMs + 20);
    assert.equal(hideReasons.length, 1);
    assert.equal(hideReasons[0]?.fromGraceTimer, true, '寬限超時關閉應標記 fromGraceTimer 以便重掃停留處新詞');
  });

  test('圖二、圖三真實場景（精簡音標點擊紫荊花）：游標從「共識」首字「共」移向右上紫荊花、途經同詞次字「識」與右翼下方時，絕不退化成單字「識」且支援手腕水平起手', () => {
    // 1. 詞內原子保護：模拟 DOM Range [5, 7) 覆蓋「學術界還無共識，較流行」中的「共識」
    const textNode = { id: 'n1', textContent: '學術界還無共識，較流行' };
    const makeSingleNodeRange = (start, end) => ({
      collapsed: start === end,
      startContainer: textNode,
      startOffset: start,
      endContainer: textNode,
      endOffset: end,
      isPointInRange(node, offset) {
        return node === textNode && offset >= start && offset <= end;
      },
    });
    const consensusRange = makeSingleNodeRange(5, 7); // [5='共', 6='識')
    assert.equal(isCaretInsideWordRange(consensusRange, textNode, 4), false, '前字「無」不在詞內');
    assert.equal(isCaretInsideWordRange(consensusRange, textNode, 5), true, '首字「共」在詞內');
    assert.equal(isCaretInsideWordRange(consensusRange, textNode, 6), true, '次字「識」仍在同一已高亮詞「共識」內，不得重切為單字「識」');
    assert.equal(isCaretInsideWordRange(consensusRange, textNode, 7), false, '半開區間右端點「，」(endOffset=7) 不屬於「共識」');
    assert.equal(isCaretInsideWordRange(makeSingleNodeRange(5, 5), textNode, 5), false, 'collapsed range 不攔截');

    // 跨兩個行內碎片節點（<span>共</span><span>識</span>）
    const nA = { id: 'a' }, nB = { id: 'b' };
    const crossNodeRange = {
      collapsed: false,
      startContainer: nA,
      startOffset: 0,
      endContainer: nB,
      endOffset: 1,
      isPointInRange(node, offset) {
        if (node === nA) return offset >= 0 && offset <= 1;
        if (node === nB) return offset >= 0 && offset <= 1;
        return false;
      },
    };
    assert.equal(isCaretInsideWordRange(crossNodeRange, nA, 0), true);
    assert.equal(isCaretInsideWordRange(crossNodeRange, nB, 0), true);
    assert.equal(isCaretInsideWordRange(crossNodeRange, nB, 1), false, '跨節點 endOffset 邊界外放行');

    // 2. 精簡小籤右翼紫荊花瞄準（allowRightFlowerAim: true）：手腕先水平向右滑出「識」進入紫荊花正下方時給予短暫緩衝，向左或超出右翼則 0ms
    const compactSlip = rect(350, 260, 140, 30); // WORD 為 400..440，小籤右翼 440..490 承載 🌺
    const wristRightUnderFlower = decideHoverDismiss({
      pointer: { x: 452, y: 311 },
      prevPointer: { x: 432, y: 311 },
      exitPointer: { x: 438, y: 311 },
      anchorRect: WORD,
      popupRect: compactSlip,
      options: { allowLeftHorizontalAim: false, allowRightFlowerAim: true },
    });
    assert.equal(wristRightUnderFlower.action, 'grace');
    assert.equal(wristRightUnderFlower.reason, 'toward-popup');
    assert.equal(wristRightUnderFlower.delay, HOVER_INTENT_DEFAULTS.compactAimGraceMs);

    // 精簡小籤向左水平移動（左側無按鈕）：0ms 立即切換
    const moveLeftCompact = decideHoverDismiss({
      pointer: { x: 385, y: 311 },
      prevPointer: { x: 408, y: 311 },
      anchorRect: WORD,
      popupRect: compactSlip,
      options: { allowLeftHorizontalAim: false, allowRightFlowerAim: true },
    });
    assert.equal(moveLeftCompact.action, 'hide');
    assert.equal(moveLeftCompact.delay, 0);

    // 3. content 腳本接線：lookupWord 之前先以 isCaretInsideWordRange 保護當前高亮多字詞，並傳入 allowRightFlowerAim
    const src = readFileSync(new URL('../src/content/index.js', import.meta.url), 'utf8');
    const fnStart = src.indexOf('  function handleMouseOver(e) {');
    const fnBody = src.slice(fnStart, src.indexOf('  // 查詞函數', fnStart));
    const intraWordIdx = fnBody.indexOf('isCaretInsideWordRange(');
    const lookupIdx = fnBody.indexOf('lookupWord(');
    assert.ok(intraWordIdx > 0 && intraWordIdx < lookupIdx, '必須在 lookupWord 重切詞之前攔截同詞內部字符移動');
    assert.match(src, /allowRightFlowerAim:\s*!popupShowingFull\s*&&\s*compactExpandBtn/);
  });
});

