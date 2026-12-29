/**
 * 跨行詞語分段幾何計算：
 * 1. buildDashedBorderFragments：虛線方框高亮（border-dashed / ruby-border）按視覺行拆為開口框；
 * 2. buildRubyLineChunks：內嵌注音（popupDisplayStyle === 'ruby'）對齊 Rubi Chinese / Japanese，
 *    在詞語跨行折行時按各行所含字數拆分對應粵拼／耶魯音節，讓每行字頂各顯示自己的音標籤。
 */

const NON_SPOKEN_CP_RE = /^[\p{P}\p{S}\s]+$/u;

export function sameVisualLine(a, b) {
  const hA = a.bottom - a.top;
  const hB = b.bottom - b.top;
  if (!(hA > 0) || !(hB > 0)) return false;
  const overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return overlap > 0 && overlap >= Math.min(hA, hB) * 0.5;
}

function unionLineRect(a, b) {
  const left = Math.min(a.left, b.left);
  const right = Math.max(a.right, b.right);
  const top = Math.min(a.top, b.top);
  const bottom = Math.max(a.bottom, b.bottom);
  return { left, right, top, bottom, width: right - left, height: bottom - top };
}

function normalizeRect(r) {
  const left = r.left;
  const right = r.right !== undefined ? r.right : r.left + (r.width || 0);
  const top = r.top;
  const bottom = r.bottom !== undefined ? r.bottom : r.top + (r.height || 0);
  return { left, right, top, bottom, width: right - left, height: bottom - top };
}

/**
 * 將一個 Range 的 clientRects 按視覺行合併（同一行跨多個行內標籤的碎片合併為一個矩形）。
 */
export function groupRectsIntoLines(rects) {
  if (!rects) return [];
  const lines = [];
  for (let i = 0; i < rects.length; i++) {
    const raw = rects[i];
    if (!raw) continue;
    const r = normalizeRect(raw);
    if (!(r.width > 0) || !(r.height > 0)) continue;
    const existing = lines.find((line) => sameVisualLine(line, r));
    if (existing) {
      Object.assign(existing, unionLineRect(existing, r));
    } else {
      lines.push(r);
    }
  }
  return lines;
}

/**
 * 找出距離游標點最近的視覺行索引（單行或無有效座標時回傳 0）。
 */
export function pickNearestLineIndex(lines, point, padding = 6) {
  if (!lines || lines.length <= 1 || !point) return 0;
  if (point.x === 0 && point.y === 0) return 0;
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < lines.length; i++) {
    const r = lines[i];
    const dx = Math.max(r.left - padding - point.x, 0, point.x - (r.right + padding));
    const dy = Math.max(r.top - padding - point.y, 0, point.y - (r.bottom + padding));
    const dist = Math.hypot(dx, dy);
    if (dist < bestDist) {
      bestDist = dist;
      best = i;
    }
  }
  return best;
}

/**
 * 將詞條讀音拆分為與 Array.from(word) 逐碼點對齊的音節陣列；
 * 若無法逐字對齊（例如英文外來詞 "hello" -> "haa¹ lou²"），回傳 null。
 *
 * @param {string} word
 * @param {string} pronunciation
 * @returns {string[] | null}
 */
export function splitPronunciationSyllables(word, pronunciation) {
  const trimmed = String(pronunciation || '').trim();
  if (!word || !trimmed) return null;
  const chars = Array.from(String(word));
  const syllables = trimmed.split(/\s+/).filter(Boolean);
  if (syllables.length === 0) return null;

  if (chars.length === syllables.length) {
    return syllables;
  }

  // 若詞頭內含不發音的標點／連字號（如「一、二」），將音節精確分配給發音字元
  const spokenIndices = [];
  for (let i = 0; i < chars.length; i++) {
    if (!NON_SPOKEN_CP_RE.test(chars[i])) spokenIndices.push(i);
  }
  if (spokenIndices.length === syllables.length) {
    const mapped = new Array(chars.length).fill('');
    for (let j = 0; j < spokenIndices.length; j++) {
      mapped[spokenIndices[j]] = syllables[j];
    }
    return mapped;
  }

  return null;
}

/**
 * 按視覺行生成內嵌注音色籤片段（1:1 對齊 Rubi Chinese / Japanese placeSplitChunk）：
 * - 單行詞語輸出 1 枚連體色籤；
 * - 跨行詞語（如行尾「定」+ 下一行首「義」）按各行所含字元拆為「ding⁶」與「ji⁶」多枚色籤；
 * - 字音數無法逐字對齊的外來詞（如 "hello"）保持整組讀音貼於游標所在行，不飄去段落中央。
 *
 * @param {{
 *   word: string,
 *   pronunciation: string,
 *   charRects?: ArrayLike<{left:number,right?:number,top:number,bottom?:number,width?:number,height?:number}>,
 *   fallbackRects?: ArrayLike<{left:number,right?:number,top:number,bottom?:number,width?:number,height?:number}>,
 *   anchorPoint?: { x: number, y: number } | null,
 * }} params
 * @returns {Array<{ reading: string, rect: {left:number,right:number,top:number,bottom:number,width:number,height:number}, isAnchor: boolean }>}
 */
export function buildRubyLineChunks({
  word,
  pronunciation,
  charRects = [],
  fallbackRects = [],
  anchorPoint = null,
}) {
  const trimmed = String(pronunciation || '').trim();
  if (!trimmed) return [];

  const perChar = splitPronunciationSyllables(word, trimmed);
  const normChars = Array.from(charRects || []).map((r) => (r ? normalizeRect(r) : null));

  if (
    perChar &&
    normChars.length === perChar.length &&
    normChars.every((r) => r && r.width > 0 && r.height > 0)
  ) {
    const rawParts = [];
    for (let i = 0; i < normChars.length; i++) {
      const rect = normChars[i];
      const seg = perChar[i];
      const last = rawParts[rawParts.length - 1];
      if (last && sameVisualLine(last.rect, rect)) {
        if (seg) last.syllables.push(seg);
        last.rect = unionLineRect(last.rect, rect);
      } else {
        rawParts.push({
          syllables: seg ? [seg] : [],
          rect: { ...rect },
        });
      }
    }

    const parts = rawParts
      .map((p) => ({ reading: p.syllables.join(' '), rect: p.rect, isAnchor: false }))
      .filter((p) => p.reading.length > 0)
      .map((p, idx, arr) => {
        const openLeft = idx > 0;
        const openRight = idx < arr.length - 1;
        let align = 'center';
        if (!openLeft && openRight) align = 'right';
        else if (openLeft && !openRight) align = 'left';
        return { ...p, openLeft, openRight, align };
      });

    if (parts.length > 0) {
      const anchorIdx = pickNearestLineIndex(parts.map((p) => p.rect), anchorPoint);
      parts[anchorIdx].isAnchor = true;
      return parts;
    }
  }

  const lines = groupRectsIntoLines(normChars.length > 0 ? normChars : fallbackRects);
  if (lines.length === 0) return [];
  const anchorIdx = pickNearestLineIndex(lines, anchorPoint);
  return [{
    reading: trimmed,
    rect: lines[anchorIdx],
    isAnchor: true,
    openLeft: false,
    openRight: false,
    align: 'center',
  }];
}

/**
 * 計算內嵌注音色籤片段的視口水平 left 座標：
 * - 'center'（單行或三行中段）：水平置中於片段字元並保留視口安全邊距；
 * - 'right'（跨行首段行尾切口）：色籤右切口與字元右緣（rect.right）嚴格齊邊；
 * - 'left'（跨行末段行首切口）：色籤左切口與字元左緣（rect.left）嚴格齊邊。
 *
 * @param {{
 *   rect: { left: number, right?: number, width: number },
 *   chipWidth: number,
 *   align?: 'center' | 'left' | 'right',
 *   viewportWidth?: number,
 *   margin?: number,
 * }} params
 * @returns {number}
 */
export function computeRubyChunkHorizontalLeft({
  rect,
  chipWidth,
  align = 'center',
  viewportWidth = 1024,
  margin = 5,
}) {
  const right = rect.right !== undefined ? rect.right : rect.left + rect.width;
  let rawLeft;
  if (align === 'right') {
    rawLeft = right - chipWidth;
  } else if (align === 'left') {
    rawLeft = rect.left;
  } else {
    rawLeft = rect.left + rect.width / 2 - chipWidth / 2;
  }
  const edgePad = (align === 'left' || align === 'right') ? 0 : margin;
  const maxLeft = Math.max(edgePad, viewportWidth - chipWidth - edgePad);
  return Math.max(edgePad, Math.min(rawLeft, maxLeft));
}

/**
 * 虛線方框高亮（border-dashed / ruby-border）的分段幾何計算。
 *
 * 當詞語恰好跨行換行時（如行尾「定」+ 下一行行首「義」），range.getBoundingClientRect()
 * 會回傳涵蓋整兩行寬度的聯集大矩形；此處改依 range.getClientRects() 按視覺行合併，
 * 單行輸出完整四邊圓角虛線框，跨行則拆為行尾右開口（[定）與行首左開口（義]）分段框。
 *
 * @param {ArrayLike<{left:number,right:number,top:number,bottom:number,width:number,height:number}>} clientRects
 * @param {{ pad?: number, scrollX?: number, scrollY?: number }} [opts]
 * @returns {Array<{top:number,left:number,width:number,height:number,openLeft:boolean,openRight:boolean,borderRadius:string}>}
 */
export function buildDashedBorderFragments(clientRects, opts = {}) {
  if (!clientRects) return [];
  const pad = opts.pad ?? 2;
  const scrollX = opts.scrollX ?? 0;
  const scrollY = opts.scrollY ?? 0;

  const lines = [];
  for (let i = 0; i < clientRects.length; i++) {
    const r = clientRects[i];
    if (!r || !(r.width > 0) || !(r.height > 0)) continue;
    const prev = lines[lines.length - 1];
    if (prev) {
      const overlapY = Math.min(r.bottom, prev.bottom) - Math.max(r.top, prev.top);
      const minH = Math.min(r.height, prev.bottom - prev.top);
      if (overlapY > minH * 0.35) {
        prev.left = Math.min(prev.left, r.left);
        prev.right = Math.max(prev.right, r.right);
        prev.top = Math.min(prev.top, r.top);
        prev.bottom = Math.max(prev.bottom, r.bottom);
        continue;
      }
    }
    lines.push({
      left: r.left,
      right: r.right,
      top: r.top,
      bottom: r.bottom,
    });
  }

  return lines.map((line, idx) => {
    const openLeft = idx > 0;
    const openRight = idx < lines.length - 1;
    let borderRadius = '3px';
    if (openLeft && openRight) borderRadius = '0';
    else if (openRight) borderRadius = '3px 0 0 3px';
    else if (openLeft) borderRadius = '0 3px 3px 0';

    return {
      top: line.top + scrollY - pad,
      left: line.left + scrollX - pad,
      width: (line.right - line.left) + pad * 2,
      height: (line.bottom - line.top) + pad * 2,
      openLeft,
      openRight,
      borderRadius,
    };
  });
}

/**
 * 生成粵拼字體模式專用的 1:1 原樣高亮片段：
 * 100% 採用原生 range.getClientRects() 按行合併後的 top / left / width / height 與 0px 直角，
 * 不對原版 CSS.highlights 的高亮範圍做任何裁切或圓角改動。
 */
export function buildJyutfontHighlightFragments(clientRects, opts = {}) {
  const scrollX = opts.scrollX ?? 0;
  const scrollY = opts.scrollY ?? 0;
  const lines = groupRectsIntoLines(clientRects);

  return lines.map((line) => ({
    top: line.top + scrollY,
    left: line.left + scrollX,
    width: line.width,
    height: line.height,
    borderRadius: '0',
  }));
}

/**
 * 將用戶設定的高亮樣式 1:1 映射為與頁面背景正片疊底（multiply）/ 濾色（screen）的混合層參數，
 * 確保淺色網頁黑字 100% 純黑不被白霧遮罩、深色網頁白字 100% 純白，且底線位置與原生 text-underline-offset: 3px 一致。
 */
export function resolveJyutfontHighlightPaint({
  styleKey = 'yellow',
  onDark = false,
  lightUnderline = 'rgba(138, 28, 28, 0.55)',
  darkUnderline = 'rgba(255, 180, 150, 0.75)',
} = {}) {
  const blendMode = onDark ? 'screen' : 'multiply';
  switch (styleKey) {
    case 'blue':
      return {
        blendMode,
        background: 'rgba(96, 165, 250, 0.35)',
        underlineStyle: 'none',
        underlineColor: '',
        underlineBottomPx: 0,
        underlineHeightPx: 0,
      };
    case 'red':
      return {
        blendMode,
        background: 'rgba(248, 113, 113, 0.35)',
        underlineStyle: 'none',
        underlineColor: '',
        underlineBottomPx: 0,
        underlineHeightPx: 0,
      };
    case 'green':
      return {
        blendMode,
        background: 'rgba(74, 222, 128, 0.35)',
        underlineStyle: 'none',
        underlineColor: '',
        underlineBottomPx: 0,
        underlineHeightPx: 0,
      };
    case 'gray':
      return {
        blendMode,
        background: 'rgba(156, 163, 175, 0.30)',
        underlineStyle: 'none',
        underlineColor: '',
        underlineBottomPx: 0,
        underlineHeightPx: 0,
      };
    case 'underline-dashed':
      return {
        blendMode,
        background: 'transparent',
        underlineStyle: 'dashed',
        underlineColor: '#888',
        underlineBottomPx: 2.5,
        underlineHeightPx: 1.5,
      };
    case 'yellow':
    default:
      return onDark
        ? {
            blendMode: 'screen',
            background: 'rgba(255, 205, 140, 0.16)',
            underlineStyle: 'solid',
            underlineColor: darkUnderline,
            underlineBottomPx: 2.5,
            underlineHeightPx: 1.5,
          }
        : {
            blendMode: 'multiply',
            background: 'rgba(222, 170, 80, 0.20)',
            underlineStyle: 'solid',
            underlineColor: lightUnderline,
            underlineBottomPx: 2.5,
            underlineHeightPx: 1.5,
          };
  }
}
