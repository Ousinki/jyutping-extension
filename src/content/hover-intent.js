/**
 * 懸停意圖判斷（純函數，無 DOM 依賴，便於 node:test 單元測試）。
 *
 * 目標：像 10ten 一樣「離開即消失」，但游標正從目標詞移向彈窗時，給一個短暫寬限，
 * 讓用戶能順暢地移入彈窗點擊發音、例句或連結。
 *
 * 做法（clean-room，常見的「安全三角形」思路）：
 *   ① 走廊：詞語朝向邊與彈窗朝向邊構成的梯形。游標在走廊內且沒有往回走 → 一直保持（無計時器），
 *      所以慢速直線移向彈窗不會在半途被收起；
 *   ② 安全三角形：以「約 60ms 前的游標位置」為頂點、彈窗朝向邊（左右放寬 slack）為底。
 *      游標在走廊外但落在三角形內 → 正在斜向移向彈窗 → 一次性短暫寬限；
 *   ③ 其餘（橫向、往回、偏離）→ 立即隱藏（同時清除網頁高亮）。
 *
 * 所有座標均為視口座標。
 */

export const HOVER_INTENT_DEFAULTS = Object.freeze({
  graceMs: 300, // 明顯斜向朝彈窗移動時的寬限時間
  aimGraceMs: 180, // 完整彈窗左翼突出時，向左水平起手（移往詞頭／喇叭手腕弧線初段）的短暫瞄準緩衝；停駐期滿即自動重掃鄰字
  compactAimGraceMs: 130, // 精簡小籤右翼紫荊花突出時，向右水平起手滑入紫荊花正下方的短暫瞄準緩衝
  minDiagonalSlope: 0.15, // 斜向移往彈窗的最小斜率門檻（約 8.5°），將斜移與純水平閱讀掃詞精準分流
  allowLeftHorizontalAim: true, // 是否在彈窗左翼明顯突出於單詞左側時，為向左水平起手保留短暫手腕弧線緩衝
  allowRightFlowerAim: false, // 精簡音標小籤開啟右側紫荊花按鈕時，是否為右翼正下方的水平起手保留短暫手腕緩衝
  edgeSlack: 24, // 安全多邊形在彈窗兩側的放寬（容許斜向切入彈窗邊角與紫荊花按鈕）
  anchorSlack: 8, // 安全多邊形在詞語遠端底邊的微幅放寬
  targetDepth: 48, // 多邊形延伸進彈窗內部的目標深度（涵蓋紫荊花按鈕與詞頭標題帶）
  awayTolerance: 3, // 容許手腕橫掃起手時最多 3px 的反向微沉抖動；超過則視為明確移離
  tolerance: 2, // 命中測試容差（次像素 / 邊框）
});

/** 點是否在矩形內（含容差） */
export function pointInRect(p, r, tol = 0) {
  if (!p || !r) return false;
  return p.x >= r.left - tol && p.x <= r.right + tol && p.y >= r.top - tol && p.y <= r.bottom + tol;
}

/** 點是否在矩形列表中任一個之內（一個詞可能折行成多個矩形） */
export function pointInAnyRect(p, rects, tol = 0) {
  if (!rects) return false;
  for (const r of rects) if (pointInRect(p, r, tol)) return true;
  return false;
}

/**
 * 游標當前命中的文字插入點 (node, offset) 是否仍屬於當前已高亮詞語的半開區間 Range [start, end)。
 * CSS Custom Highlight API 不建立 DOM 包裹層，透過此檢查確保多字詞（如「共識」）作為原子整體：
 * 游標從首字「共」移向精簡小籤右上紫荊花而途經同詞次字「識」時，不會把「共識」重切碎成單字「識」。
 */
export function isCaretInsideWordRange(range, node, offset) {
  if (!range || !node || typeof offset !== 'number' || offset < 0) return false;
  if (range.collapsed) return false;
  try {
    if (!range.isPointInRange(node, offset)) return false;
    if (node === range.endContainer && offset >= range.endOffset) return false;
    return true;
  } catch (_) {
    return false;
  }
}

function cross(o, a, b) {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

/** 點是否在三角形內（含邊界） */
export function pointInTriangle(p, a, b, c) {
  const d1 = cross(p, a, b);
  const d2 = cross(p, b, c);
  const d3 = cross(p, c, a);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

/**
 * 彈窗朝向詞語的邊：'top'（彈窗在下方）、'bottom'（彈窗在上方）或 null（重疊 / 並排）。
 */
export function facingEdge(anchorRect, popupRect, tol = 2) {
  if (!anchorRect || !popupRect) return null;
  if (popupRect.top >= anchorRect.bottom - tol) return 'top';
  if (popupRect.bottom <= anchorRect.top + tol) return 'bottom';
  return null;
}

/**
 * 游標是否位於詞語與彈窗之間的「走廊」：以詞語朝向邊與彈窗朝向邊為上下底的梯形。
 * 例如彈窗在下方時，走廊頂邊是詞語底邊（詞寬），底邊是彈窗頂邊（彈窗寬），
 * 中間按高度線性插值左右邊界——斜向移向彈窗任一角也在走廊內。
 */
export function inCorridor(pointer, anchorRect, popupRect, edge, tol = 2) {
  if (!pointer || !anchorRect || !popupRect || !edge) return false;
  const nearY = edge === 'top' ? anchorRect.bottom : anchorRect.top; // 詞語一側
  const farY = edge === 'top' ? popupRect.top : popupRect.bottom; // 彈窗一側
  const yMin = Math.min(nearY, farY) - tol;
  const yMax = Math.max(nearY, farY) + tol;
  if (pointer.y < yMin || pointer.y > yMax) return false;
  const span = farY - nearY;
  const t = span === 0 ? 1 : Math.max(0, Math.min(1, (pointer.y - nearY) / span));
  const l = anchorRect.left + (popupRect.left - anchorRect.left) * t;
  const r = anchorRect.right + (popupRect.right - anchorRect.right) * t;
  return pointer.x >= l - tol && pointer.x <= r + tol;
}

/**
 * 游標是否位於連接「詞語遠端邊」與「彈窗目標帶」的四頂點安全凸包（Safe Convex Hull）內。
 * 涵蓋從詞語任意位置出發、以直線或自然手腕弧線（先水平掠過同行鄰字再轉入彈窗角落／紫荊花／詞頭）的所有路徑，
 * 同時將超出彈窗翼展外的橫向移動排除在外以保持 0ms 即時查詞。
 */
export function inSafeHull(pointer, anchorRect, popupRect, edge, opts = {}) {
  if (!pointer || !anchorRect || !popupRect || !edge) return false;
  const o = { ...HOVER_INTENT_DEFAULTS, ...opts };
  const farAnchorY = edge === 'top' ? anchorRect.top : anchorRect.bottom;
  const edgeY = edge === 'top' ? popupRect.top : popupRect.bottom;
  const popupHeight = Math.max(0, popupRect.bottom - popupRect.top);
  const deepY = edge === 'top'
    ? popupRect.top + Math.min(o.targetDepth, popupHeight)
    : popupRect.bottom - Math.min(o.targetDepth, popupHeight);

  const yMin = Math.min(farAnchorY, deepY) - o.tolerance;
  const yMax = Math.max(farAnchorY, deepY) + o.tolerance;
  if (pointer.y < yMin || pointer.y > yMax) return false;

  const anchorL = anchorRect.left - o.anchorSlack;
  const anchorR = anchorRect.right + o.anchorSlack;
  const popupL = Math.min(anchorL, popupRect.left - o.edgeSlack);
  const popupR = Math.max(anchorR, popupRect.right + o.edgeSlack);

  const span = edgeY - farAnchorY;
  const t = span === 0 ? 1 : Math.max(0, Math.min(1, (pointer.y - farAnchorY) / span));
  const l = anchorL + (popupL - anchorL) * t;
  const r = anchorR + (popupR - anchorR) * t;
  return pointer.x >= l - o.tolerance && pointer.x <= r + o.tolerance;
}

/**
 * 游標離開目標詞（且不在彈窗內）時的處理決策。
 *
 * @param {object} p
 * @param {{x:number,y:number}} p.pointer 當前游標
 * @param {{x:number,y:number}|null} [p.prevPointer] 上一個游標位置（即時速度向量起點）
 * @param {{x:number,y:number}|null} [p.exitPointer] 離開目標詞瞬間的錨點
 * @param {{top:number,bottom:number,left:number,right:number}|null} p.anchorRect 目標詞外框
 * @param {{top:number,bottom:number,left:number,right:number}|null} p.popupRect 彈窗外框（不可見時為 null）
 * @param {Partial<typeof HOVER_INTENT_DEFAULTS>} [p.options]
 * @returns {{ action: 'keep'|'grace'|'hide', delay: number, reason: string, approaching?: boolean }}
 */
export function decideHoverDismiss({ pointer, prevPointer = null, exitPointer = null, anchorRect, popupRect, options = {} }) {
  const o = { ...HOVER_INTENT_DEFAULTS, ...options };
  if (!pointer) return { action: 'hide', delay: 0, reason: 'no-pointer' };

  // 仍在詞語或彈窗之上：保持（詞語本身不加外擴容差，避免左右緊鄰的漢字在 0..2px 交界帶繞過安全凸包搶焦點）
  if (anchorRect && pointInRect(pointer, anchorRect, 0)) return { action: 'keep', delay: 0, reason: 'on-anchor' };
  if (popupRect && pointInRect(pointer, popupRect, o.tolerance)) return { action: 'keep', delay: 0, reason: 'on-popup' };

  // 彈窗不可見（只有網頁高亮）：直接清除
  if (!popupRect || !anchorRect) return { action: 'hide', delay: 0, reason: 'no-popup' };

  const edge = facingEdge(anchorRect, popupRect);
  if (!edge) return { action: 'hide', delay: 0, reason: 'no-facing-edge' };

  const stepApex = prevPointer || exitPointer || pointer;
  const stepDx = pointer.x - stepApex.x;
  const stepDy = pointer.y - stepApex.y;
  const stepTowardDy = edge === 'top' ? stepDy : -stepDy;
  const absStepDx = Math.abs(stepDx);
  const exitDx = exitPointer ? pointer.x - exitPointer.x : stepDx;
  const exitDy = exitPointer ? pointer.y - exitPointer.y : stepDy;
  const exitTowardDy = edge === 'top' ? exitDy : -exitDy;
  const absExitDx = Math.abs(exitDx);
  const distNow = distanceToRect(pointer, popupRect);
  const distPrev = prevPointer ? distanceToRect(prevPointer, popupRect) : distNow;

  // ① 走廊（詞語朝向邊 ↔ 彈窗朝向邊構成的梯形）：只要游標仍在走廊內且沒有往回退，
  //    就一直保持（不設計時器）——慢速直線移向彈窗也不會在半途被收起。
  const backingOutOfCorridor = stepTowardDy < -o.tolerance;
  if (!backingOutOfCorridor && inCorridor(pointer, anchorRect, popupRect, edge, o.tolerance)) {
    return { action: 'keep', delay: 0, reason: 'in-corridor' };
  }

  // ② 四頂點安全凸包（Safe Convex Hull）+ 速度三角形聯集（非對稱水平分流）：
  //    - 斜向移往彈窗（斜率 ≥ minDiagonalSlope，例如移往右上紫荊花按鈕或左下詞頭）：左右兩側皆全程保護；
  //    - 純水平閱讀掃詞：向右（順向閱讀 dx ≥ 0）永遠 0ms 零延遲立即切換；
  //      向左（dx < 0）僅當完整彈窗左翼明顯突出於單詞左側（居中對齊或近右緣左推）時給予短暫手腕弧線緩衝，
  //      左對齊彈窗與精簡小籤左右雙向水平掃詞皆 0ms 零延遲。
  const movingVerticallyAway = stepTowardDy < -o.awayTolerance;
  if (!movingVerticallyAway) {
    const stepDiagonal = stepTowardDy >= 0.6 && stepTowardDy >= absStepDx * o.minDiagonalSlope;
    const exitDiagonal = exitPointer !== null && stepTowardDy >= 0 && exitTowardDy >= 1.2 && exitTowardDy >= absExitDx * o.minDiagonalSlope;
    const hasDiagonalAngle = stepDiagonal || exitDiagonal;
    const leftWingProtrudes = popupRect.left < anchorRect.left - 20;
    const isLeftHorizontalAim = o.allowLeftHorizontalAim !== false && leftWingProtrudes && stepDx < -0.5;
    const rightWingProtrudes = popupRect.right > anchorRect.right + 10;
    const isRightFlowerAim = (
      o.allowRightFlowerAim === true &&
      rightWingProtrudes &&
      stepDx > 0.5 &&
      pointer.x <= popupRect.right + 12
    );

    if (hasDiagonalAngle || isLeftHorizontalAim || isRightFlowerAim) {
      const edgeY = edge === 'top' ? popupRect.top : popupRect.bottom;
      const left = popupRect.left - o.edgeSlack;
      const right = popupRect.right + o.edgeSlack;
      const triApex = exitPointer || prevPointer;
      const inHull = inSafeHull(pointer, anchorRect, popupRect, edge, o);
      const inVelocityTri = !!(
        triApex &&
        stepTowardDy >= 0 &&
        pointInTriangle(pointer, triApex, { x: left, y: edgeY }, { x: right, y: edgeY })
      );

      if (inHull || inVelocityTri) {
        const approaching = prevPointer !== null && distNow + 0.5 < distPrev;
        const delay = (approaching || hasDiagonalAngle)
          ? o.graceMs
          : (isRightFlowerAim ? o.compactAimGraceMs : o.aimGraceMs);
        return { action: 'grace', delay, reason: 'toward-popup', approaching };
      }
    }
  }

  return { action: 'hide', delay: 0, reason: 'away' };
}

/**
 * 彈窗可見時，游標是否正位於彈窗內、梯形走廊內或斜向安全多邊形（toward-popup）內。
 * 此時應暫停掃描途經的同行鄰字與相鄰行文字，避免斜向移往紫荊花按鈕或左上角詞頭時，
 * 被途經的鄰字搶走焦點導致原彈窗消失或跳詞。
 */
export function isMovingToPopupCorridor({ pointer, prevPointer = null, exitPointer = null, anchorRect, popupRect, options = {} }) {
  if (!pointer || !popupRect) return false;
  const d = decideHoverDismiss({ pointer, prevPointer, exitPointer, anchorRect, popupRect, options });
  return d.reason === 'on-popup' || d.reason === 'in-corridor' || d.reason === 'toward-popup';
}

/**
 * 彈窗 mouseleave 是否為「幽靈事件」：DOM 重繪 / 尺寸變化時瀏覽器可能派發 mouseleave，
 * 但游標其實仍在彈窗範圍內。以實際座標判斷，取代過去「顯示後 400ms 內一律忽略」的時間窗。
 */
export function isGhostLeave(pointer, popupRect, tol = 1) {
  return pointInRect(pointer, popupRect, tol);
}

/**
 * 「縮小保持」：彈窗內的點擊（切換詞性分頁、收起例句、彈窗內導航）令彈窗即時縮小，
 * 游標沒動卻已在新彈窗外。此時不能按一般規則立即收起，否則用戶往回移向彈窗時它就消失。
 *
 * 規則：以縮小前的彈窗外框（與新外框的聯集，略放寬 pad）為保持範圍——
 *   - 游標仍在範圍內，且沒有遠離新彈窗（與新彈窗的距離沒有增加超過 tolerance）→ 'keep'（停住或往回移都保持）；
 *   - 游標離開範圍，或在範圍內明顯遠離彈窗 → 'release'（交回一般的懸停收起規則）。
 * 游標進入彈窗、彈窗隱藏時由呼叫方清除保持。
 *
 * @param {object} p
 * @param {{x:number,y:number}} p.pointer
 * @param {{x:number,y:number}|null} [p.prevPointer]
 * @param {{top:number,bottom:number,left:number,right:number}} p.holdRect 縮小前的彈窗外框
 * @param {{top:number,bottom:number,left:number,right:number}|null} p.popupRect 縮小後的彈窗外框
 * @returns {{ action: 'keep'|'release', reason: string }}
 */
export function decideShrinkHold({ pointer, prevPointer = null, holdRect, popupRect, pad = 8, tolerance = 2 }) {
  if (!pointer || !holdRect) return { action: 'release', reason: 'no-hold' };
  const area = popupRect
    ? { left: Math.min(holdRect.left, popupRect.left), top: Math.min(holdRect.top, popupRect.top), right: Math.max(holdRect.right, popupRect.right), bottom: Math.max(holdRect.bottom, popupRect.bottom) }
    : holdRect;
  if (!pointInRect(pointer, area, pad)) return { action: 'release', reason: 'left-hold-area' };
  if (popupRect && prevPointer) {
    const now = distanceToRect(pointer, popupRect);
    const before = distanceToRect(prevPointer, popupRect);
    if (now > before + tolerance) return { action: 'release', reason: 'moving-away' };
  }
  return { action: 'keep', reason: 'within-hold' };
}

/** 點到矩形的距離（在矩形內為 0） */
export function distanceToRect(p, r) {
  const dx = Math.max(r.left - p.x, 0, p.x - r.right);
  const dy = Math.max(r.top - p.y, 0, p.y - r.bottom);
  return Math.hypot(dx, dy);
}
