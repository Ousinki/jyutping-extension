// node --test test/popup-placement.test.mjs
// 長詞條（如「可以」五條釋義 + 普通話）展開後：彈窗必須貼住目標詞上方或下方、以 max-height 內部滾動，
// 箭頭方向正確；不可再被頂到視口頂部、蓋住目標詞並以向上箭頭指向空白處。
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import { computeAnchoredPlacement, resolveSameLineLock, PLACEMENT_DEFAULTS } from '../src/content/popup-placement.js';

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

  test('maxHeight 不超過所選一側的可用空間：下方仍夠舒適閱讀高度（≥240px）時留在下方折疊，不再跳到上方', () => {
    const anchor = word(VH - 300); // top=500, bottom=522 → 下方 260px（≥ 240px），上方 482px
    const p = place({ anchorRect: anchor, contentHeight: 1000, preferredSide: 'below' });
    assert.equal(p.side, 'below', '下方有 260px 舒適空間 → 留在下方並以底部漸隱折疊');
    assert.equal(p.maxHeight, VH - anchor.bottom - OFFSET - PLACEMENT_DEFAULTS.edge);
    assert.equal(p.height, p.maxHeight);
    assertAnchored(p, anchor);
  });

  test('當詞語真正靠近視口底部（下方 < 舒適高度 240px）時，無論短詞長詞統一翻到上方', () => {
    const anchor = word(VH - 210); // top=590, bottom=612 → 下方 170px（< 240px），上方 572px
    const pShort = place({ anchorRect: anchor, contentHeight: 150, preferredSide: 'below' });
    const pLong = place({ anchorRect: anchor, contentHeight: 1000, preferredSide: 'below' });
    assert.equal(pShort.side, 'above', '底部行的短詞也統一在上方，避免同行長短詞上下跳動');
    assert.equal(pLong.side, 'above', '底部行的長詞同樣在上方');
    assertAnchored(pShort, anchor);
    assertAnchored(pLong, anchor);
  });
});

describe('computeAnchoredPlacement：同一行查詞方向一致性（不隨詞條長度跳邊）', () => {
  test('翡翠歌詞情境：同一行依序懸停「纏綿」(240px) →「要」(460px) →「推開」(300px)，全部統一顯示在下方', () => {
    const vh = 900;
    // 行位於螢幕中下段：下方可用約 340px（小於 maxCeiling 440，但大於舒適高度 240），上方可用約 504px
    const lineTop = 522;
    const w1 = place({ anchorRect: word(lineTop, 380, 64, 38), contentHeight: 240, viewportHeight: vh });
    const w2 = place({ anchorRect: word(lineTop, 460, 32, 38), contentHeight: 460, viewportHeight: vh });
    const w3 = place({ anchorRect: word(lineTop, 510, 64, 38), contentHeight: 300, viewportHeight: vh });

    assert.equal(w1.side, 'below');
    assert.equal(w2.side, 'below', '長詞「要」不得因內容較長而獨自跳到上方');
    assert.equal(w3.side, 'below');
    assert.ok(w2.height < 460 && w2.height === w2.maxHeight, '「要」以 maxHeight 收摺並啟用底部漸隱滾動');
  });

  test('任意行位置上，同一行的所有詞條（100px 至 1500px）選邊結果完全一致', () => {
    for (const vh of [600, 800, 1000]) {
      for (let top = 20; top <= vh - 40; top += 35) {
        const anchor = word(top);
        const sides = new Set(
          [100, 180, 240, 320, 440, 800, 1500].map(
            (contentHeight) => place({ anchorRect: anchor, contentHeight, viewportHeight: vh, preferredSide: 'below' }).side
          )
        );
        assert.equal(sides.size, 1, `vh=${vh}, top=${top} 同一行出現不同方向: ${[...sides]}`);
      }
    }
  });

  test('lockSide 遲滯鎖定：在臨界行（下方約 235..245px）橫向掃詞時，即使字框高度微差幾像素也不翻邊', () => {
    // 第一個詞下方 242px → 選 below；同行第二個詞帶音標字框略低 5px（下方 237px < 240，但 ≥ lockMinHeight 180）
    const w1 = place({ anchorRect: word(520, 400, 40, 20), contentHeight: 260 }); // spaceBelow = 800-540-18 = 242
    assert.equal(w1.side, 'below');
    const w2 = place({ anchorRect: word(520, 460, 40, 25), contentHeight: 450, lockSide: w1.side }); // spaceBelow = 237
    assert.equal(w2.side, 'below', '同行鎖定在 below，不因 5px 字框差翻到 above');

    // 反之若該行首詞已判定為 above（下方 236px），同行第二個詞字框略高（下方 242px）也保持 above
    const a1 = place({ anchorRect: word(524, 400, 40, 22), contentHeight: 200 }); // spaceBelow = 236 -> above
    assert.equal(a1.side, 'above');
    const a2 = place({ anchorRect: word(524, 460, 40, 16), contentHeight: 200, lockSide: a1.side }); // spaceBelow = 242
    assert.equal(a2.side, 'above', '同行鎖定在 above，不因字框微差翻回 below');
  });

  test('resolveSameLineLock：同行跨空格保留方向，換到上一行／下一行或超時後自動解除', () => {
    const lastLine = { docMidY: 1530, lineHeight: 24, side: 'below', ts: 1000 };
    // 同一行下一個詞（跨過空格短暫收起 200ms 後打開）
    assert.equal(
      resolveSameLineLock(lastLine, { top: 519, bottom: 543, height: 24 }, 1000, 1200, false),
      'below'
    );
    // 移到下一行（docMidY = 1562，相差 32px）
    assert.equal(
      resolveSameLineLock(lastLine, { top: 550, bottom: 574, height: 24 }, 1000, 1250, true),
      undefined
    );
    // 關閉彈窗超過寬限時間（例如 5 秒後重新懸停）
    assert.equal(
      resolveSameLineLock(lastLine, { top: 519, bottom: 543, height: 24 }, 1000, 7000, false),
      undefined
    );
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

  test('align="left"（左對齊單詞）：詞頭直接落在游標正下方，箭頭位於左上角並對準詞語中心；近右緣自動左收', () => {
    const anchor = word(300, 600, 40); // center = 620
    const pLeft = place({ anchorRect: anchor, contentHeight: 200, align: 'left' });
    assert.ok(pLeft.left >= 590 && pLeft.left <= 600, `expected left-aligned near 596, got ${pLeft.left}`);
    assert.equal(pLeft.left + pLeft.arrowLeft, 620, '箭頭仍精準指向詞語中心');
    assert.ok(pLeft.arrowLeft >= PLACEMENT_DEFAULTS.arrowInset + 4, '箭頭避開左上圓角');

    // 單字（寬 18px）：同樣保證箭頭距左緣 ≥ 20px 不切圓角，且對準單字中心
    const singleChar = word(300, 600, 18); // center = 609
    const pSingle = place({ anchorRect: singleChar, contentHeight: 200, align: 'left' });
    assert.equal(pSingle.left + pSingle.arrowLeft, 609);
    assert.ok(pSingle.arrowLeft >= 20);

    // 靠近右視口邊緣：自動往左推入視口內，箭頭仍對準詞語
    const nearRight = word(300, VW - 80, 40); // center = VW - 60
    const pRight = place({ anchorRect: nearRight, contentHeight: 200, align: 'left' });
    assert.equal(pRight.left + 320, VW - PLACEMENT_DEFAULTS.edge);
    assert.equal(pRight.left + pRight.arrowLeft, VW - 60);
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

  test('同行方向鎖定與底部漸隱折疊提示已接線（resolveSameLineLock + jy-col-more-below）', () => {
    assert.match(src, /resolveSameLineLock\(/);
    assert.match(src, /classList\.toggle\('jy-col-more-below', more\)/);
    assert.match(css, /\.popup-main\.jy-col-more-below::after/);
  });

  test('從精簡音標或內嵌注音展開完整詞典時，統一依當前行位置優先顯示在下方（不再硬套精簡小籤的 above）', () => {
    assert.doesNotMatch(src, /expandingFromCompact\s*\?\s*popupAnchor\.side/);
  });

  test('完整彈窗水平對齊選項（popupAlign：預設 left 左對齊單詞，可切換 center 居中）完整接線', () => {
    const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
    const optHtml = read('options.html');
    const optJs = read('options.js');
    assert.match(optHtml, /<select id="popupAlign"/);
    assert.match(optHtml, /<option value="left"[^>]*data-i18n="optPopupAlignLeft"/);
    assert.match(optHtml, /<option value="center"[^>]*data-i18n="optPopupAlignCenter"/);
    assert.match(optJs, /result\.popupAlign\s*\|\|\s*'left'/);
    assert.match(src, /let popupAlign = 'left'/);
    assert.match(src, /align:\s*popupAlign/);
    for (const loc of ['zh_TW', 'zh_CN', 'en', 'ja', 'ko']) {
      const msgs = JSON.parse(read(`_locales/${loc}/messages.json`));
      for (const k of ['optPopupAlign', 'optPopupAlignLeft', 'optPopupAlignCenter']) {
        assert.ok(msgs[k] && msgs[k].message, `${loc}.${k}`);
      }
    }
    // 點擊原生 .theme-flat-select 選擇後不殘留紅色聚焦框（僅鍵盤 Tab 導航顯示 :focus-visible）
    assert.match(optHtml, /:root\[data-kbd-nav="1"\]\s*\.theme-flat-select:focus-visible/);
    assert.match(optJs, /theme-flat-select/);
  });

  test('設定頁預覽彈窗（不動真實 popup.css）：左右分欄嚴格等寬（消除 flex-basis:0% 的 33px 右欄膨脹）、向右流暢滑開無下跳閃爍、居中時小三角箭頭對準兩欄之間', async () => {
    const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
    const optHtml = read('options.html');
    const optJs = read('options.js');

    // 1. 真實網頁彈窗樣式 popup.css 保持原樣：不覆蓋 .expanded-mode 為 flex: 1 1 0% / width: 50%
    assert.doesNotMatch(
      css,
      /#cantonese-popup-dict\.expanded-mode:not\(\.compact-mode\):not\(\.popup-ruby-mode\)\s+\.popup-main/
    );
    assert.doesNotMatch(
      css,
      /#cantonese-popup-dict\.popup-theme-bookcloth:not\(\.compact-mode\):not\(\.popup-ruby-mode\)\s+\.popup-examples\s*>\s*\.example-title/
    );

    // 2. 設定頁 options.html：
    //    - #previewSentenceRow 不得殘留內聯 width: 100%（否則在 margin-left: 68px 下實際寬度變成 min(586, 572)=572px 而非 518px，使居中點右偏 27px！）
    //    - 以靜態容器 #fullPopupPreviewGroup (container-type: inline-size) 計算固定欄寬 --preview-pane-w，
    //      兩欄皆用 flex: 0 0 var(--preview-pane-w)，既消除 padding 不對稱造成的 33px 右欄偏寬，也在 width 過渡期間鎖定欄寬零重排下跳
    assert.doesNotMatch(optHtml, /id="previewSentenceRow"[^>]*style="[^"]*\bwidth:\s*100%/);
    assert.match(optHtml, /#fullPopupPreviewGroup\s+#previewSentenceRow\s*\{[^}]*width:\s*min\([^;]*\)\s*!important/);
    assert.match(optHtml, /#fullPopupPreviewGroup\s*\{[^}]*container-type:\s*inline-size/);
    assert.match(
      optHtml,
      /#cantonese-popup-dict\.popup-preview-box:not\(\.compact-mode\):not\(\.popup-ruby-mode\)\s+\.popup-main,\s*#cantonese-popup-dict\.popup-preview-box:not\(\.compact-mode\):not\(\.popup-ruby-mode\)\s+\.popup-examples\s*\{[^}]*flex:\s*0 0 var\(--preview-pane-w\)\s*!important[^}]*width:\s*var\(--preview-pane-w\)\s*!important[^}]*min-width:\s*var\(--preview-pane-w\)\s*!important[^}]*max-width:\s*var\(--preview-pane-w\)\s*!important/
    );
    assert.doesNotMatch(
      optHtml,
      /\.popup-preview-box\.expanded-mode[^{]*\{[^}]*flex:\s*1 1 0%/
    );
    assert.match(
      optHtml,
      /#cantonese-popup-dict\.popup-preview-box\s+\.popup-examples\s*>\s*\.example-title\s*\{[^}]*background:\s*transparent\s*!important/
    );

    // 3. JSDOM 實測 options.js 預覽行為：
    //    (a) data-align="center" 時將目標詞「你好」中心對齊雙欄正中（259px），小三角箭頭精準落在左右兩欄之間；
    //    (b) 點擊釋義收起時保持右側例句 display:block 直至 width transitionend 結束才隱藏，避免收起瞬間白閃。
    const { JSDOM } = await import('jsdom');
    const dom = new JSDOM(optHtml.replace(/<script[\s\S]*?<\/script>/g, ''), {
      url: 'https://ext.local/options.html',
      runScripts: 'outside-only',
      pretendToBeVisual: true,
    });
    const { window } = dom;
    const { document } = window;

    const previewBox = document.getElementById('cantonese-popup-dict');
    const mainCol = previewBox.querySelector('.popup-main');
    const origGetBCR = window.HTMLElement.prototype.getBoundingClientRect;
    window.HTMLElement.prototype.getBoundingClientRect = function () {
      if (this.id === 'fullPopupPreviewGroup') {
        return { left: 0, top: 0, width: 586, height: 260, right: 586, bottom: 260 };
      }
      if (this.id === 'previewSentenceRow') {
        // 真實模擬瀏覽器：若內聯殘留 width: 100%，在 586px 父容器 + max-width: 572px 下寬度會變成 572px（右偏 27px 根因）
        const inlineW = (this.getAttribute('style') || '');
        const hasFullInlineW = /\bwidth:\s*100%/.test(inlineW) && !/calc\(100%\s*-\s*68px\)/.test(this.style.width || '');
        const w = hasFullInlineW ? 572 : 518;
        return { left: 68, top: 0, width: w, height: 24, right: 68 + w, bottom: 24 };
      }
      if (this.classList && this.classList.contains('preview-target-demo')) {
        const ml = parseFloat(this.style.marginLeft || '0') || 0;
        return { left: 68 + ml, top: 0, width: 170, height: 24, right: 68 + ml + 170, bottom: 24 };
      }
      if (this.classList && this.classList.contains('preview-hl-word')) {
        const demo = document.querySelector('.preview-target-demo');
        const ml = demo ? parseFloat(demo.style.marginLeft || '0') || 0 : 0;
        return { left: 68 + ml, top: 0, width: 30, height: 22, right: 68 + ml + 30, bottom: 22 };
      }
      if (this.id === 'cantonese-popup-dict') {
        const expanded = this.classList.contains('expanded-mode');
        const left =
          !expanded && document.getElementById('fullPopupPreviewGroup').getAttribute('data-align') === 'center'
            ? 68 + 129
            : 68;
        const width = expanded ? 518 : 260;
        return { left, top: 34, width, height: 210, right: left + width, bottom: 244 };
      }
      return origGetBCR.call(this);
    };
    Object.defineProperty(mainCol, 'offsetWidth', { configurable: true, get: () => 258 });

    window.chrome = {
      runtime: {
        getManifest: () => ({ version: '1.6.0' }),
        getURL: (p) => `chrome-extension://abc/${p}`,
        sendMessage: (_msg, cb) => cb && cb({ ok: true }),
        onMessage: { addListener: () => {} },
        lastError: null,
      },
      storage: {
        local: {
          get: (_keys, cb) => {
            const res = { uiLang: 'zh-HK', wordbook: [] };
            if (cb) queueMicrotask(() => cb(res));
            return Promise.resolve(res);
          },
          set: (_obj, cb) => {
            if (cb) queueMicrotask(() => cb());
            return Promise.resolve();
          },
          remove: (_keys, cb) => {
            if (cb) queueMicrotask(() => cb());
            return Promise.resolve();
          },
        },
        sync: {
          get: (_keys, cb) => {
            const res = { popupAlign: 'center', enableSubwordsFlyout: true };
            if (cb) queueMicrotask(() => cb(res));
            return Promise.resolve(res);
          },
          set: (_obj, cb) => {
            if (cb) queueMicrotask(() => cb());
            return Promise.resolve();
          },
        },
        onChanged: { addListener: () => {} },
      },
      i18n: { getUILanguage: () => 'zh-HK', getMessage: () => '' },
      tabs: { query: (_q, cb) => cb && cb([]), sendMessage: () => {}, create: () => {} },
      commands: { getAll: (cb) => queueMicrotask(() => cb && cb([])) },
      fontSettings: { getFontList: (cb) => queueMicrotask(() => cb && cb([])) },
    };
    window.fetch = async (url) => {
      const rel = String(url).replace(/^chrome-extension:\/\/[^/]+\//, '').replace(/^https:\/\/example\.org\//, '');
      return { ok: true, json: async () => JSON.parse(read(rel)) };
    };
    window.matchMedia = () => ({ matches: false, addEventListener: () => {}, addListener: () => {} });
    window.ResizeObserver = class { observe() {} disconnect() {} };

    window.eval(read('theme-init.js'));
    window.eval(read('edge-tts-client.js'));
    window.eval(read('popover-dismiss.js'));
    window.eval(read('otp-input.js'));
    window.eval(read('oauth-login.js'));

    window.__testBookcloth = await import('../bookcloth-editions.js');
    window.__testLangPrefs = await import('../lang-preferences.js');
    window.__testFontCatalog = await import('../font-catalog.js');
    window.__testLocalServerPermission = await import('../local-server-permission.js');
    window.GoogleAnalytics = { trackPageView() {}, firePageViewEvent() {}, fireEvent() {} };

    const runnableJs = optJs
      .replace(/^import\s+GoogleAnalytics\s+from\s+'\.\/scripts\/google-analytics\.js';/m, '')
      .replace(/^import\s+'\.\/edge-tts-client\.js';/m, '')
      .replace(/^import\s+\{([^}]+)\}\s+from\s+'\.\/bookcloth-editions\.js';/m, (_, names) => `const {${names.replace(/\bas\b/g, ':')}} = window.__testBookcloth;`)
      .replace(/^import\s+\{([^}]+)\}\s+from\s+'\.\/lang-preferences\.js';/m, (_, names) => `const {${names.replace(/\bas\b/g, ':')}} = window.__testLangPrefs;`)
      .replace(/^import\s+\{([^}]+)\}\s+from\s+'\.\/font-catalog\.js';/m, (_, names) => `const {${names.replace(/\bas\b/g, ':')}} = window.__testFontCatalog;`)
      .replace(/^import\s+\{([^}]+)\}\s+from\s+'\.\/local-server-permission\.js';/m, (_, names) => `const {${names.replace(/\bas\b/g, ':')}} = window.__testLocalServerPermission;`);

    window.eval(runnableJs);
    document.dispatchEvent(new window.Event('DOMContentLoaded'));
    await new Promise((r) => setTimeout(r, 40));

    // (a) 居中模式下，「你好」(30px 寬) 中心應移至 518/2 = 259px -> demoEl.marginLeft = 244px，小三角箭頭 left = 259px（兩欄正中分隔線）
    const demoEl = document.querySelector('.preview-target-demo');
    const arrow = previewBox.querySelector(':scope > .popup-arrow');
    assert.equal(demoEl.style.marginLeft, '244px');
    assert.equal(arrow.style.left, '259px');
    assert.equal(arrow.classList.contains('arrow-over-paper'), false);

    // (b) 點擊釋義收起時：過渡期間右側例句仍為 display:block（由 overflow:hidden 向左平滑裁切收攏），transitionend 後才設為 none
    const defItem = document.getElementById('previewDefItem');
    const previewExamples = document.getElementById('previewPopupExamples');
    defItem.click();
    assert.equal(previewBox.classList.contains('expanded-mode'), false);
    assert.equal(previewExamples.style.display, 'block');

    const te = new window.Event('transitionend');
    Object.defineProperty(te, 'propertyName', { value: 'width' });
    previewBox.dispatchEvent(te);
    assert.equal(previewExamples.style.display, 'none');
  });
});

