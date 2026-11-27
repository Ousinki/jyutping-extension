// node --test test/popup-placement.test.mjs
// 長詞條（如「可以」五條釋義 + 普通話）展開後：彈窗必須貼住目標詞上方或下方、以 max-height 內部滾動，
// 箭頭方向正確；不可再被頂到視口頂部、蓋住目標詞並以向上箭頭指向空白處。
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import { computeAnchoredPlacement, PLACEMENT_DEFAULTS } from '../src/content/popup-placement.js';

const VW = 1280;
const VH = 800;
const OFFSET = PLACEMENT_DEFAULTS.arrowHeight + PLACEMENT_DEFAULTS.gap;
const word = (top, left = 600, width = 40, height = 22) => ({ top, bottom: top + height, left, right: left + width, width, height });

function place(over) {
  return computeAnchoredPlacement({ popupWidth: 320, viewportWidth: VW, viewportHeight: VH, ...over });
}

function assertAnchored(p, anchor) {
  if (p.side === 'below') {
    assert.equal(p.top, anchor.bottom + OFFSET, 'below: top 緊貼詞語底部 + 箭頭');
    assert.equal(p.arrow, 'up');
  } else {
    assert.equal(p.top + p.height, anchor.top - OFFSET, 'above: 底邊緊貼詞語頂部 - 箭頭');
    assert.equal(p.arrow, 'down');
  }
  assert.equal(p.overlapsAnchor, false);
  assert.ok(p.top >= 0 && p.top + p.height <= VH, '彈窗完全在視口內');
}

describe('computeAnchoredPlacement：長詞條高度上限', () => {
  test('螢幕截圖情境：詞語在視口中段、內容 1100px → 不再頂到 top=5，而是貼住詞語並收窄高度', () => {
    const anchor = word(330);
    const p = place({ anchorRect: anchor, contentHeight: 1100, preferredSide: 'above' });
    assertAnchored(p, anchor);
    assert.ok(p.maxHeight <= PLACEMENT_DEFAULTS.maxCeiling, '不超過絕對上限');
    assert.ok(p.maxHeight <= Math.round(VH * PLACEMENT_DEFAULTS.ceilingRatio), '不超過視口一半');
    assert.equal(p.height, p.maxHeight, '內容更高 → 填滿上限並內部滾動');
  });

  test('高視口下上限封頂在 maxCeiling（約 440px），不會霸佔整頁', () => {
    const anchor = word(100);
    const p = place({ anchorRect: anchor, contentHeight: 3000, viewportHeight: 1600 });
    assert.equal(p.side, 'below');
    assert.equal(p.maxHeight, PLACEMENT_DEFAULTS.maxCeiling);
    assertAnchored(p, anchor);
  });

  test('短內容不被拉高：height = 內容高度', () => {
    const anchor = word(100);
    const p = place({ anchorRect: anchor, contentHeight: 180 });
    assert.equal(p.height, 180);
    assertAnchored(p, anchor);
  });

  test('maxHeight 不超過所選一側的可用空間', () => {
    const anchor = word(VH - 300); // 下方約 270px，上方約 490px
    const p = place({ anchorRect: anchor, contentHeight: 1000, preferredSide: 'below' });
    assert.equal(p.side, 'above', '下方放不下上限高度 → 翻到空間較多的上方');
    assert.ok(p.maxHeight <= anchor.top - OFFSET - PLACEMENT_DEFAULTS.edge);
    assertAnchored(p, anchor);
  });
});

describe('computeAnchoredPlacement：選邊與箭頭方向', () => {
  test('首次顯示預設下方（箭頭朝上）', () => {
    const anchor = word(200);
    const p = place({ anchorRect: anchor, contentHeight: 300 });
    assert.equal(p.side, 'below');
    assert.equal(p.arrow, 'up');
  });

  test('精簡標籤在上方 → 展開後若上方放得下，沿用上方（箭頭朝下）', () => {
    const anchor = word(600);
    const p = place({ anchorRect: anchor, contentHeight: 300, preferredSide: 'above' });
    assert.equal(p.side, 'above');
    assert.equal(p.arrow, 'down');
    assertAnchored(p, anchor);
  });

  test('偏好一側放不下、另一側放得下 → 翻轉', () => {
    const anchor = word(60); // 上方只有 ~40px
    const p = place({ anchorRect: anchor, contentHeight: 300, preferredSide: 'above' });
    assert.equal(p.side, 'below');
    assert.equal(p.arrow, 'up');
    assertAnchored(p, anchor);
  });

  test('兩側都放不下上限高度 → 選空間較大的一側並收窄', () => {
    const vh = 500; // ceiling = 250
    const anchorTop = word(200); // 上方 182 / 下方 260 → 下方
    const pBelow = place({ anchorRect: anchorTop, contentHeight: 900, viewportHeight: vh, preferredSide: 'above' });
    assert.equal(pBelow.side, 'below');

    const anchorLow = word(320); // 上方 302 / 下方 140 → 上方（ceiling 250 放得下）
    const pAbove = place({ anchorRect: anchorLow, contentHeight: 900, viewportHeight: vh, preferredSide: 'below' });
    assert.equal(pAbove.side, 'above');
    assert.equal(pAbove.arrow, 'down');
  });

  test('重繪時沿用當前一側（只要放得下），不會上下跳動', () => {
    const anchor = word(400);
    const first = place({ anchorRect: anchor, contentHeight: 200, preferredSide: 'above' });
    const redraw = place({ anchorRect: anchor, contentHeight: 260, preferredSide: first.side });
    assert.equal(redraw.side, 'above');
    assert.equal(redraw.top + redraw.height, anchor.top - OFFSET, '高度改變後底邊仍貼住詞語');
  });
});

describe('computeAnchoredPlacement：極端視口與箭頭隱藏', () => {
  test('矮視口兩側都放不下可讀高度 → 允許覆蓋詞語，但隱藏箭頭', () => {
    const vh = 260;
    const anchor = word(110); // 上方 ~92 / 下方 ~110
    const p = place({ anchorRect: anchor, contentHeight: 600, viewportHeight: vh });
    assert.equal(p.overlapsAnchor, true);
    assert.equal(p.arrow, 'hidden');
    assert.ok(p.top >= PLACEMENT_DEFAULTS.edge);
    assert.ok(p.top + p.height <= vh - PLACEMENT_DEFAULTS.edge);
  });

  test('從不輸出「彈窗在詞語上方卻箭頭朝上」或「與詞語重疊仍顯示箭頭」', () => {
    for (let vh = 200; vh <= 1200; vh += 50) {
      for (let top = 0; top < vh - 22; top += 17) {
        for (const contentHeight of [60, 240, 480, 1500]) {
          for (const preferredSide of ['above', 'below']) {
            const anchor = word(top);
            const p = place({ anchorRect: anchor, contentHeight, viewportHeight: vh, preferredSide });
            const bottom = p.top + p.height;
            if (p.arrow === 'up') assert.ok(p.top >= anchor.bottom, `up arrow but popup not below (vh=${vh} top=${top})`);
            if (p.arrow === 'down') assert.ok(bottom <= anchor.top, `down arrow but popup not above (vh=${vh} top=${top})`);
            if (p.overlapsAnchor) assert.equal(p.arrow, 'hidden');
            assert.ok(p.maxHeight >= 0);
          }
        }
      }
    }
  });

  test('showArrow=false（彈窗內導航到其他詞）→ 箭頭隱藏但仍錨定', () => {
    const anchor = word(300);
    const p = place({ anchorRect: anchor, contentHeight: 300, showArrow: false });
    assert.equal(p.arrow, 'hidden');
    assert.equal(p.top, anchor.bottom + OFFSET);
  });
});

describe('computeAnchoredPlacement：水平位置與箭頭對齊', () => {
  test('箭頭指向詞語中心', () => {
    const anchor = word(300, 600, 40);
    const p = place({ anchorRect: anchor, contentHeight: 200 });
    assert.equal(p.left + p.arrowLeft, 620);
  });

  test('靠近右邊緣：彈窗夾在視口內，箭頭仍對準詞語', () => {
    const anchor = word(300, VW - 60, 20);
    const p = place({ anchorRect: anchor, contentHeight: 200 });
    assert.equal(p.left + 320, VW - PLACEMENT_DEFAULTS.edge);
    assert.equal(p.left + p.arrowLeft, VW - 50);
    assert.notEqual(p.arrow, 'hidden');
  });

  test('例句展開（640px）時同樣夾在視口內', () => {
    const anchor = word(300, VW - 200, 40);
    const p = place({ anchorRect: anchor, popupWidth: 640, contentHeight: 200 });
    assert.ok(p.left + 640 <= VW - PLACEMENT_DEFAULTS.edge);
    assert.equal(p.left + p.arrowLeft, VW - 180);
  });

  test('子詞面板左側留白（minLeft）被尊重；詞語中心落在彈窗外時隱藏箭頭', () => {
    const anchor = word(300, 10, 20);
    const p = place({ anchorRect: anchor, contentHeight: 200, minLeft: 120 });
    assert.equal(p.left, 120);
    assert.equal(p.arrow, 'hidden');
    assert.equal(p.arrowLeft, PLACEMENT_DEFAULTS.arrowInset);
  });
});

describe('content 腳本接線', () => {
  const src = readFileSync(new URL('../src/content/index.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../popup.css', import.meta.url), 'utf8');

  test('完整彈窗不再使用「頂到 top=5 + 向上箭頭」的舊後備方案', () => {
    const start = src.indexOf('  function showPopup(');
    const end = src.indexOf('  // 渲染例句到右側面板', start);
    assert.ok(start > 0 && end > start);
    const showPopupSrc = src.slice(start, end);
    assert.ok(!/top = 5;\s*\n\s*arrowDirection = 'up';/.test(showPopupSrc), 'showPopup 仍含舊後備方案');
    assert.ok(showPopupSrc.includes('positionFullPopup('));
  });

  test('首次顯示、例句展開、POS 切換、問答與尺寸變化都經由 positionFullPopup', () => {
    assert.match(src, /function positionFullPopup\(/);
    assert.match(src, /function adjustPopupPosition\(\) \{\s*positionFullPopup\(\);/);
    assert.match(src, /new ResizeObserver\(/);
    const calls = src.match(/positionFullPopup\(/g) || [];
    assert.ok(calls.length >= 6, `positionFullPopup 呼叫次數 ${calls.length}`);
  });

  test('CSS：完整模式有動態 max-height、內部滾動、overscroll contain；精簡 / Ruby 模式不受影響', () => {
    assert.match(css, /:not\(\.compact-mode\):not\(\.popup-ruby-mode\) > \.popup-inner \{\s*max-height: var\(--jyut-popup-max-height/);
    assert.match(css, /overflow-y: auto;[\s\S]*?overscroll-behavior: contain;/);
    // 極細半透明捲軸：只用 ::-webkit-scrollbar（設了標準 scrollbar-width / scrollbar-color 會讓 Chrome 忽略它）
    assert.doesNotMatch(css, /scrollbar-width:|scrollbar-color:/);
    assert.match(css, /\.popup-main-body::-webkit-scrollbar,[\s\S]*?width: 8px;/);
    assert.match(css, /::-webkit-scrollbar-thumb[\s\S]*?border: 2\.5px solid transparent;[\s\S]*?background-clip: padding-box;/);
  });

  test('標題帶固定、只有正文滾動：捲軸不會在標題帶旁留出紙色縫（所有主題）', () => {
    assert.match(src, /function wrapPopupMainBody\(popupMain\)/);
    assert.match(src, /popupMain\.innerHTML = html;\n[\s\S]{0,200}wrapPopupMainBody\(popupMain\);/);
    // 自然高度要計入滾動正文的完整內容，否則長詞條的高度上限會算錯
    assert.match(src, /col\.offsetHeight - scroller\.clientHeight \+ scroller\.scrollHeight/);
    const tail = css.slice(css.indexOf('標題帶固定 + 只滾動正文'));
    assert.match(tail, /\.popup-main \{[^}]*overflow: hidden;/);
    assert.match(tail, /\.popup-main > \.word-section \{[^}]*position: relative;[^}]*margin: 0;/);
    assert.match(tail, /\.popup-main-body \{[^}]*overflow-y: auto;[^}]*overscroll-behavior: contain;/);
  });

  test('書布：例句欄展開時保持紙面，齒輪改用墨色；不再把布面帶延伸到例句欄', () => {
    assert.match(css, /\.popup-theme-bookcloth\.expanded-mode \.popup-settings-btn svg \{\s*stroke: var\(--popup-text-muted\)/);
    assert.doesNotMatch(css, /\.popup-theme-bookcloth[^{]*\.popup-examples > \.example-title \{[^}]*--jy-cloth/);
    assert.match(src, /classList\.toggle\('arrow-over-paper'/);
  });
});

