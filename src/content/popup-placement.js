/**
 * 完整詞典彈窗的錨定定位（純函數，無 DOM 依賴，便於單元測試）。
 *
 * 目標：長詞條展開後，彈窗依然緊貼目標詞的上方或下方、箭頭準確指向詞語，
 * 並以 max-height + 內部滾動代替「把彈窗頂到視口最上方、蓋住目標詞」的舊後備方案。
 *
 * 規則：
 *   1. 可用高度上限 ceiling = clamp(minCeiling, viewportHeight × ratio, maxCeiling)，避免彈窗霸佔整頁。
 *   2. 選邊（與單詞內容長度解耦，確保同一行查詞方向統一）：
 *      - 若傳入同行方向鎖 lockSide 且該側仍有至少 lockMinHeight 可用空間，優先維持 lockSide；
 *      - 否則只要 preferredSide（預設下方）可用空間 ≥ comfortableHeight（標題帶 + 粵拼 + 約 3 條釋義），
 *        一律留在該側，超長詞條以 maxHeight + 底部柔和漸隱折疊呈現；
 *      - 當該行靠近視口底緣（下方 < comfortableHeight 且上方 ≥ comfortableHeight）時，無論短詞長詞統一翻到上方；
 *      - 兩側都不足 comfortableHeight 時選空間較大的一側。
 *   3. maxHeight = min(ceiling, 該側可用空間)；內容更高時由彈窗內部滾動。
 *   4. 極端視口（兩側都小於 minUsableHeight）：允許覆蓋詞語，彈窗夾在視口內，並隱藏箭頭，
 *      絕不顯示指向空白處的箭頭。
 *   5. 箭頭水平位置指向詞語中心並夾在彈窗圓角內；詞語中心不在彈窗水平範圍內時同樣隱藏箭頭。
 *
 * 所有座標均為視口座標（client coordinates）。
 */

export const PLACEMENT_DEFAULTS = Object.freeze({
  arrowHeight: 8, // 箭頭高度
  gap: 2, // 箭頭與文字的間距
  edge: 8, // 與視口邊緣保持的安全距離
  ceilingRatio: 0.5, // 最高佔視口高度比例
  maxCeiling: 440, // 絕對上限
  minCeiling: 220, // 上限的下限（矮視口時仍保證可讀）
  comfortableHeight: 240, // 單側舒適折疊閱讀門檻（標題帶 + 粵拼 + 約 3 條釋義），選邊不依賴個別詞條長度
  lockMinHeight: 180, // 同一視覺行鎖定方向的最低維持高度（180..240 遲滯帶，避免臨界行抖動）
  minUsableHeight: 120, // 單側空間低於此值視為「放不下」，進入覆蓋模式
  arrowInset: 16, // 箭頭距離彈窗左右邊緣的最小距離（避開圓角）
});

/**
 * 判斷新懸停詞是否與上一次完整彈窗位於「同一視覺行」，若是則返回鎖定的一側（'above' | 'below'）。
 * 即使游標橫向跨過空格或標點導致彈窗短暫收起（graceMs 內），仍視為同一行連續查詞。
 *
 * @param {{ docMidY:number, lineHeight:number, side:'above'|'below', ts:number }|null} lastLine
 * @param {{ top:number, bottom:number, height?:number }} rect 目標詞的視口矩形
 * @param {number} scrollY 當前 window.scrollY
 * @param {number} now 當前時間戳（ms）
 * @param {boolean} isPopupOpen 當前完整彈窗是否仍處於顯示狀態
 * @param {{ graceMs?:number }} [opts]
 * @returns {'above'|'below'|undefined}
 */
export function resolveSameLineLock(lastLine, rect, scrollY, now, isPopupOpen, opts = {}) {
  if (!lastLine || (lastLine.side !== 'above' && lastLine.side !== 'below')) return undefined;
  const graceMs = opts.graceMs ?? 2200;
  if (!isPopupOpen && now - lastLine.ts > graceMs) return undefined;
  const h = Math.max(14, rect.height ?? (rect.bottom - rect.top) ?? 22);
  const docMidY = (rect.top + rect.bottom) / 2 + scrollY;
  const tolerance = Math.max(16, Math.max(h, lastLine.lineHeight || h) * 0.65);
  if (Math.abs(docMidY - lastLine.docMidY) <= tolerance) {
    return lastLine.side;
  }
  return undefined;
}

/**
 * @param {object} p
 * @param {{top:number,bottom:number,left:number,right?:number,width:number,height?:number}} p.anchorRect 目標詞的視口矩形
 * @param {number} p.popupWidth 彈窗寬度（目標寬度，而非過渡中的寬度）
 * @param {number} p.contentHeight 彈窗內容不受限時的自然高度
 * @param {number} p.viewportWidth
 * @param {number} p.viewportHeight
 * @param {'above'|'below'} [p.preferredSide='below']
 * @param {'above'|'below'} [p.lockSide] 同一視覺行橫向掃詞時鎖定的一側
 * @param {'left'|'center'} [p.align='center'] 水平對齊方式：'left' 左對齊單詞（詞頭直接落在游標正下方）| 'center' 居中對齊
 * @param {number} [p.minLeft] 左側最小留白（例如子詞面板需要的空間）
 * @param {boolean} [p.showArrow=true] 原地導航到其他詞時不顯示箭頭
 * @param {Partial<typeof PLACEMENT_DEFAULTS>} [p.options]
 * @returns {{ left:number, top:number, side:'above'|'below', maxHeight:number, height:number,
 *            arrow:'up'|'down'|'hidden', arrowLeft:number, overlapsAnchor:boolean }}
 */
export function computeAnchoredPlacement({
  anchorRect,
  popupWidth,
  contentHeight,
  viewportWidth,
  viewportHeight,
  preferredSide = 'below',
  lockSide,
  align = 'center',
  minLeft,
  showArrow = true,
  options = {},
}) {
  const o = { ...PLACEMENT_DEFAULTS, ...options };
  const offset = o.arrowHeight + o.gap;
  const edge = o.edge;

  // ── 上限 ──
  const ceiling = Math.max(o.minCeiling, Math.min(o.maxCeiling, Math.round(viewportHeight * o.ceilingRatio)));
  const wanted = Math.max(0, Math.min(contentHeight, ceiling));
  const comfortable = Math.min(o.comfortableHeight, ceiling);
  const lockFloor = Math.min(o.lockMinHeight, comfortable);

  // ── 兩側可用空間 ──
  const spaceBelow = Math.max(0, viewportHeight - anchorRect.bottom - offset - edge);
  const spaceAbove = Math.max(0, anchorRect.top - offset - edge);
  const spaceOf = (side) => (side === 'above' ? spaceAbove : spaceBelow);
  const other = (side) => (side === 'above' ? 'below' : 'above');

  // ── 選邊（與個別詞條 contentHeight 解耦，同一行的短詞與長詞永遠落在同一側）──
  const preferred = preferredSide === 'above' ? 'above' : 'below';
  let side;
  if ((lockSide === 'above' || lockSide === 'below') && spaceOf(lockSide) >= lockFloor) {
    side = lockSide;
  } else if (spaceOf(preferred) >= comfortable) {
    side = preferred;
  } else if (spaceOf(other(preferred)) >= comfortable) {
    side = other(preferred);
  } else {
    side = spaceAbove > spaceBelow ? 'above' : 'below';
  }

  let maxHeight;
  let top;
  let overlapsAnchor = false;
  const sideSpace = spaceOf(side);

  if (sideSpace >= Math.min(wanted, o.minUsableHeight)) {
    // 正常錨定：彈窗完全位於詞語的一側
    maxHeight = Math.floor(Math.min(ceiling, sideSpace));
    const height = Math.min(contentHeight, maxHeight);
    top = side === 'below' ? anchorRect.bottom + offset : anchorRect.top - offset - height;
  } else {
    // 極端視口：兩側都放不下可讀高度，夾在視口內並允許覆蓋詞語
    maxHeight = Math.floor(Math.max(0, Math.min(ceiling, viewportHeight - edge * 2)));
    const height = Math.min(contentHeight, maxHeight);
    top = side === 'below' ? anchorRect.bottom + offset : anchorRect.top - offset - height;
    top = Math.max(edge, Math.min(top, viewportHeight - edge - height));
  }
  const height = Math.min(contentHeight, maxHeight);

  // 是否與詞語垂直重疊（重疊時箭頭必然指錯方向，需隱藏）
  if (top < anchorRect.bottom && top + height > anchorRect.top) overlapsAnchor = true;

  // ── 水平位置 ──
  const centerX = anchorRect.left + anchorRect.width / 2;
  const minArrowOffset = Math.max(o.arrowInset + 8, 24);
  let left = align === 'left'
    ? Math.min(anchorRect.left, centerX - minArrowOffset)
    : centerX - popupWidth / 2;
  const leftFloor = typeof minLeft === 'number' ? minLeft : edge;
  if (left < leftFloor) left = leftFloor;
  if (left + popupWidth > viewportWidth - edge) left = viewportWidth - popupWidth - edge;
  if (left < edge) left = Math.min(edge, Math.max(0, viewportWidth - popupWidth) / 2);

  const relCenter = centerX - left;
  const arrowLeft = Math.max(o.arrowInset, Math.min(relCenter, popupWidth - o.arrowInset));
  const centerInside = relCenter >= 0 && relCenter <= popupWidth;

  let arrow;
  if (!showArrow || overlapsAnchor || !centerInside) arrow = 'hidden';
  else arrow = side === 'below' ? 'up' : 'down';

  return { left, top, side, maxHeight, height, arrow, arrowLeft, overlapsAnchor };
}
