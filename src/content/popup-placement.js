/**
 * 完整詞典彈窗的錨定定位（純函數，無 DOM 依賴，便於單元測試）。
 *
 * 目標：長詞條展開後，彈窗依然緊貼目標詞的上方或下方、箭頭準確指向詞語，
 * 並以 max-height + 內部滾動代替「把彈窗頂到視口最上方、蓋住目標詞」的舊後備方案。
 *
 * 規則：
 *   1. 可用高度上限 ceiling = clamp(minCeiling, viewportHeight × ratio, maxCeiling)，避免彈窗霸佔整頁。
 *   2. 選邊：優先沿用 preferredSide（首次顯示預設在下方；重繪時沿用上次的邊，避免跳動）；
 *      若該側放不下 min(內容高度, ceiling)，改用另一側；兩側都放不下時選空間較大的一側。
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
  minUsableHeight: 120, // 單側空間低於此值視為「放不下」，進入覆蓋模式
  arrowInset: 16, // 箭頭距離彈窗左右邊緣的最小距離（避開圓角）
});

/**
 * @param {object} p
 * @param {{top:number,bottom:number,left:number,right?:number,width:number,height?:number}} p.anchorRect 目標詞的視口矩形
 * @param {number} p.popupWidth 彈窗寬度（目標寬度，而非過渡中的寬度）
 * @param {number} p.contentHeight 彈窗內容不受限時的自然高度
 * @param {number} p.viewportWidth
 * @param {number} p.viewportHeight
 * @param {'above'|'below'} [p.preferredSide='below']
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

  // ── 兩側可用空間 ──
  const spaceBelow = Math.max(0, viewportHeight - anchorRect.bottom - offset - edge);
  const spaceAbove = Math.max(0, anchorRect.top - offset - edge);
  const spaceOf = (side) => (side === 'above' ? spaceAbove : spaceBelow);
  const other = (side) => (side === 'above' ? 'below' : 'above');

  // ── 選邊 ──
  const preferred = preferredSide === 'above' ? 'above' : 'below';
  let side;
  if (spaceOf(preferred) >= wanted) side = preferred;
  else if (spaceOf(other(preferred)) >= wanted) side = other(preferred);
  else side = spaceAbove > spaceBelow ? 'above' : 'below';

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
  let left = centerX - popupWidth / 2;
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
