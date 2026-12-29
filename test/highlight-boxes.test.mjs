// node --test test/highlight-boxes.test.mjs
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  buildDashedBorderFragments,
  buildJyutfontHighlightFragments,
  resolveJyutfontHighlightPaint,
  splitPronunciationSyllables,
  buildRubyLineChunks,
  computeRubyChunkHorizontalLeft,
} from '../src/content/highlight-boxes.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

describe('buildDashedBorderFragments（跨行詞語虛線方框分段繪製）', () => {
  test('單行詞語（含同行跨多個行內節點）合併為單一完整四邊虛線框', () => {
    const single = buildDashedBorderFragments([
      { left: 200, right: 218, top: 100, bottom: 122, width: 18, height: 22 },
      { left: 218, right: 236, top: 100, bottom: 122, width: 18, height: 22 },
    ], { pad: 2, scrollX: 0, scrollY: 50 });

    assert.equal(single.length, 1);
    assert.deepEqual(single[0], {
      top: 148,
      left: 198,
      width: 40,
      height: 26,
      openLeft: false,
      openRight: false,
      borderRadius: '3px',
    });
  });

  test('跨兩行換行的詞語（如行尾「定」+ 下一行首「義」）拆為兩段開口虛線框，絕不框住整兩行', () => {
    const wrapped = buildDashedBorderFragments([
      // 第 1 行行尾「定」
      { left: 790, right: 808, top: 210, bottom: 232, width: 18, height: 22 },
      // 換行空白空矩形（應自動過濾）
      { left: 808, right: 808, top: 210, bottom: 232, width: 0, height: 22 },
      // 第 2 行行首「義」
      { left: 100, right: 118, top: 242, bottom: 264, width: 18, height: 22 },
    ], { pad: 2, scrollX: 0, scrollY: 0 });

    assert.equal(wrapped.length, 2, '應拆成行尾與行首兩個獨立片段');
    // 行尾「[定」：右側開口
    assert.equal(wrapped[0].left, 788);
    assert.equal(wrapped[0].width, 22);
    assert.equal(wrapped[0].openLeft, false);
    assert.equal(wrapped[0].openRight, true);
    assert.equal(wrapped[0].borderRadius, '3px 0 0 3px');

    // 下一行行首「義]」：左側開口
    assert.equal(wrapped[1].left, 98);
    assert.equal(wrapped[1].width, 22);
    assert.equal(wrapped[1].openLeft, true);
    assert.equal(wrapped[1].openRight, false);
    assert.equal(wrapped[1].borderRadius, '0 3px 3px 0');
  });

  test('跨三行長詞組：首段右開口、中段左右皆開口、末段左開口', () => {
    const threeLines = buildDashedBorderFragments([
      { left: 760, right: 800, top: 100, bottom: 120, width: 40, height: 20 },
      { left: 100, right: 800, top: 130, bottom: 150, width: 700, height: 20 },
      { left: 100, right: 160, top: 160, bottom: 180, width: 60, height: 20 },
    ], { pad: 2 });

    assert.equal(threeLines.length, 3);
    assert.deepEqual(
      threeLines.map((f) => [f.openLeft, f.openRight, f.borderRadius]),
      [
        [false, true, '3px 0 0 3px'],
        [true, true, '0'],
        [true, false, '0 3px 3px 0'],
      ]
    );
  });

  test('content script 不再用 range.getBoundingClientRect() 繪製單一巨型虛線框', () => {
    const indexSrc = read('src/content/index.js');
    assert.match(indexSrc, /buildDashedBorderFragments\(/);
    assert.doesNotMatch(indexSrc, /styleKey === 'border-dashed'[\s\S]{0,240}range\.getBoundingClientRect\(\)/);
  });
});

describe('buildRubyLineChunks（跨行詞語內嵌注音按行拆分音節，對齊 Rubi Chinese / Japanese）', () => {
  test('單行詞語（如「學術界」hok⁶ seot⁶ gaai³）合併為單一置中音標籤', () => {
    const chunks = buildRubyLineChunks({
      word: '學術界',
      pronunciation: 'hok⁶ seot⁶ gaai³',
      charRects: [
        { left: 300, right: 316, top: 100, bottom: 122, width: 16, height: 22 },
        { left: 316, right: 332, top: 100, bottom: 122, width: 16, height: 22 },
        { left: 332, right: 348, top: 100, bottom: 122, width: 16, height: 22 },
      ],
      anchorPoint: { x: 310, y: 110 },
    });

    assert.equal(chunks.length, 1);
    assert.equal(chunks[0].reading, 'hok⁶ seot⁶ gaai³');
    assert.equal(chunks[0].rect.left, 300);
    assert.equal(chunks[0].rect.right, 348);
    assert.equal(chunks[0].rect.width, 48);
    assert.equal(chunks[0].isAnchor, true);
    assert.equal(chunks[0].openLeft, false);
    assert.equal(chunks[0].openRight, false);
    assert.equal(chunks[0].align, 'center');
  });

  test('跨行雙字詞（如行尾「定」+ 下一行首「義」）拆為「ding⁶」與「ji⁶」兩枚獨立頂籤，首段右切口右齊邊、末段左切口左齊邊', () => {
    const charRects = [
      { left: 790, right: 806, top: 210, bottom: 232, width: 16, height: 22 }, // 行尾「定」
      { left: 64, right: 80, top: 242, bottom: 264, width: 16, height: 22 },   // 下一行首「義」
    ];

    const onLine1 = buildRubyLineChunks({
      word: '定義',
      pronunciation: 'ding⁶ ji⁶',
      charRects,
      anchorPoint: { x: 798, y: 220 },
    });
    assert.equal(onLine1.length, 2);
    assert.equal(onLine1[0].reading, 'ding⁶');
    assert.equal(onLine1[0].rect.left, 790);
    assert.equal(onLine1[0].isAnchor, true);
    assert.equal(onLine1[0].openLeft, false);
    assert.equal(onLine1[0].openRight, true);
    assert.equal(onLine1[0].align, 'right');

    assert.equal(onLine1[1].reading, 'ji⁶');
    assert.equal(onLine1[1].rect.left, 64);
    assert.equal(onLine1[1].isAnchor, false);
    assert.equal(onLine1[1].openLeft, true);
    assert.equal(onLine1[1].openRight, false);
    assert.equal(onLine1[1].align, 'left');

    // 切口側嚴格齊邊：行尾 ding⁶（寬 32）右緣貼齊 806（left = 774），行首 ji⁶（寬 20）左緣貼齊 64（left = 64）
    assert.equal(
      computeRubyChunkHorizontalLeft({ rect: onLine1[0].rect, chipWidth: 32, align: onLine1[0].align, viewportWidth: 960 }),
      774
    );
    assert.equal(
      computeRubyChunkHorizontalLeft({ rect: onLine1[1].rect, chipWidth: 20, align: onLine1[1].align, viewportWidth: 960 }),
      64
    );

    const onLine2 = buildRubyLineChunks({
      word: '定義',
      pronunciation: 'ding⁶ ji⁶',
      charRects,
      anchorPoint: { x: 70, y: 250 },
    });
    assert.equal(onLine2[0].isAnchor, false);
    assert.equal(onLine2[1].isAnchor, true);
  });

  test('跨行多字詞（如「士多啤梨」2+2 換行）同一行相鄰字共用一枚連體音標籤（si⁶ do¹ / be¹ lei²）', () => {
    const chunks = buildRubyLineChunks({
      word: '士多啤梨',
      pronunciation: 'si⁶ do¹ be¹ lei²',
      charRects: [
        { left: 760, right: 776, top: 100, bottom: 120, width: 16, height: 20 },
        { left: 776, right: 792, top: 100, bottom: 120, width: 16, height: 20 },
        { left: 80, right: 96, top: 130, bottom: 150, width: 16, height: 20 },
        { left: 96, right: 112, top: 130, bottom: 150, width: 16, height: 20 },
      ],
      anchorPoint: { x: 770, y: 110 },
    });

    assert.equal(chunks.length, 2);
    assert.equal(chunks[0].reading, 'si⁶ do¹');
    assert.equal(chunks[0].rect.left, 760);
    assert.equal(chunks[0].rect.right, 792);
    assert.equal(chunks[1].reading, 'be¹ lei²');
    assert.equal(chunks[1].rect.left, 80);
    assert.equal(chunks[1].rect.right, 112);
  });

  test('支援粵語擴展區代理對漢字（如「𨋢門」lip¹ mun⁴）與字音數不等的外來詞回退（如「hello」haa¹ lou²）', () => {
    assert.deepEqual(splitPronunciationSyllables('𨋢門', 'lip¹ mun⁴'), ['lip¹', 'mun⁴']);
    const astralChunks = buildRubyLineChunks({
      word: '𨋢門',
      pronunciation: 'lip¹ mun⁴',
      charRects: [
        { left: 780, right: 796, top: 100, bottom: 120, width: 16, height: 20 },
        { left: 60, right: 76, top: 130, bottom: 150, width: 16, height: 20 },
      ],
      anchorPoint: { x: 788, y: 110 },
    });
    assert.deepEqual(astralChunks.map((c) => c.reading), ['lip¹', 'mun⁴']);

    // 字元數與音節數無法逐字對齊時（5 個字母 vs 2 音節）：不強拆，整組音標貼在游標所在行而非飄去段落中央
    assert.equal(splitPronunciationSyllables('hello', 'haa¹ lou²'), null);
    const loanChunks = buildRubyLineChunks({
      word: 'hello',
      pronunciation: 'haa¹ lou²',
      charRects: [
        { left: 770, right: 794, top: 100, bottom: 120, width: 24, height: 20 },
        { left: 60, right: 76, top: 130, bottom: 150, width: 16, height: 20 },
      ],
      anchorPoint: { x: 68, y: 140 },
    });
    assert.equal(loanChunks.length, 1);
    assert.equal(loanChunks[0].reading, 'haa¹ lou²');
    assert.equal(loanChunks[0].rect.left, 60);
    assert.equal(loanChunks[0].rect.right, 76);
  });

  test('content script 與 popup.css 在跨行書籤色籤模式下套用切口直角、切口側視覺收窄內距與亞像素精確齊邊定位', () => {
    const indexSrc = read('src/content/index.js');
    const popupCss = read('popup.css');
    assert.match(indexSrc, /buildRubyLineChunks\(/);
    assert.match(indexSrc, /getCharRectsFromRange\(/);
    assert.match(indexSrc, /computeRubyChunkHorizontalLeft\(/);
    assert.match(indexSrc, /chipEl\.getBoundingClientRect\(\)/, '以 getBoundingClientRect 取得亞像素寬高，消除 Retina 下 offsetWidth/offsetHeight 取整造成的 0.5px 右凸與底縫');
    assert.match(indexSrc, /tab-open-right/);
    assert.match(indexSrc, /tab-open-left/);
    assert.match(popupCss, /\.ruby-floating-text\.tab-open-right\s*\{[\s\S]*?border-radius:\s*4px 0 0 0\s*!important[\s\S]*?padding-right:\s*2px\s*!important/);
    assert.match(popupCss, /\.ruby-floating-text\.tab-open-left\s*\{[\s\S]*?border-radius:\s*0 4px 0 0\s*!important[\s\S]*?padding-left:\s*2\.5px\s*!important/);
  });
});

describe('Jyutfont 懸挑音標零裁切 1:1 原樣高亮克隆（不改變原版 CSS.highlights 尺寸、直角、底色與文字清晰度）', () => {
  test('100% 保留原生 getClientRects 行矩形的 top / left / width / height 與 0px 直角，絕不裁切漢字頂部或加圓角', () => {
    const singleLine = buildJyutfontHighlightFragments([
      { left: 333.4375, right: 357.8125, top: 249.5, bottom: 277.5, width: 24.375, height: 28 },
      { left: 357.8125, right: 389.0625, top: 249.5, bottom: 277.5, width: 31.25, height: 28 },
    ], { scrollX: 10, scrollY: 40 });

    assert.equal(singleLine.length, 1);
    assert.deepEqual(singleLine[0], {
      top: 289.5,
      left: 343.4375,
      width: 55.625,
      height: 28,
      borderRadius: '0',
    });

    const crossLine = buildJyutfontHighlightFragments([
      { left: 520, right: 540, top: 100, bottom: 128, width: 20, height: 28 },
      { left: 80, right: 100, top: 136, bottom: 164, width: 20, height: 28 },
    ], { scrollX: 0, scrollY: 0 });

    assert.equal(crossLine.length, 2);
    assert.equal(crossLine[0].top, 100);
    assert.equal(crossLine[0].height, 28);
    assert.equal(crossLine[0].borderRadius, '0');
    assert.equal(crossLine[1].borderRadius, '0');
  });

  test('resolveJyutfontHighlightPaint 使用 multiply/screen 混合模式與內縮 2.5px 下劃線，1:1 還原原生 CSS.highlights 視覺', () => {
    const yellowLight = resolveJyutfontHighlightPaint({
      styleKey: 'yellow',
      onDark: false,
      lightUnderline: '#8A1C1C',
      darkUnderline: '#EA8085',
    });
    assert.equal(yellowLight.blendMode, 'multiply');
    assert.equal(yellowLight.background, 'rgba(222, 170, 80, 0.20)');
    assert.equal(yellowLight.underlineStyle, 'solid');
    assert.equal(yellowLight.underlineColor, '#8A1C1C');
    assert.equal(yellowLight.underlineBottomPx, 2.5);

    const yellowDark = resolveJyutfontHighlightPaint({
      styleKey: 'yellow',
      onDark: true,
      lightUnderline: '#8A1C1C',
      darkUnderline: '#EA8085',
    });
    assert.equal(yellowDark.blendMode, 'screen');
    assert.equal(yellowDark.background, 'rgba(255, 205, 140, 0.16)');
    assert.equal(yellowDark.underlineColor, '#EA8085');

    const dashed = resolveJyutfontHighlightPaint({ styleKey: 'underline-dashed', onDark: false });
    assert.equal(dashed.background, 'transparent');
    assert.equal(dashed.underlineStyle, 'dashed');
  });

  test('content script 使用獨立的 #jyutping-jyutfont-hl-host 混合層繪製高亮，不透過隔離堆疊上下文遮罩黑字', () => {
    const indexSrc = read('src/content/index.js');
    assert.match(indexSrc, /jyutping-jyutfont-hl-host/);
    assert.match(indexSrc, /mix-blend-mode/);
    assert.match(indexSrc, /renderJyutfontHighlightOverlay\(/);
  });
});
