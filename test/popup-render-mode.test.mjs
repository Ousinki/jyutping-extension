// node --test test/popup-render-mode.test.mjs
// 精簡 / Ruby 模式下展開成完整詞典後，彈窗內導航（子詞面板、see also、粵語說法連結）不可縮回小標籤。
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import { resolvePopupRenderMode, resolveCompactExpandKeyAction } from '../src/content/popup-render-mode.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

describe('resolvePopupRenderMode', () => {
  test('一般懸停依設定的懸浮窗樣式', () => {
    assert.equal(resolvePopupRenderMode({ displayStyle: 'full' }), 'full');
    assert.equal(resolvePopupRenderMode({ displayStyle: 'compact' }), 'compact');
    assert.equal(resolvePopupRenderMode({ displayStyle: 'ruby' }), 'ruby');
  });

  test('展開按鈕（forceFull）一律完整模式', () => {
    assert.equal(resolvePopupRenderMode({ displayStyle: 'compact', forceFull: true }), 'full');
    assert.equal(resolvePopupRenderMode({ displayStyle: 'ruby', forceFull: true }), 'full');
  });

  test('已展開的完整詞典內原地導航：即使漏傳 forceFull 也保持完整模式', () => {
    for (const displayStyle of ['compact', 'ruby', 'full']) {
      assert.equal(resolvePopupRenderMode({ displayStyle, inPlaceNavigation: true, showingFull: true }), 'full', displayStyle);
    }
  });

  test('彈窗不是完整模式時，原地導航仍依設定（不會意外放大精簡標籤）', () => {
    assert.equal(resolvePopupRenderMode({ displayStyle: 'compact', inPlaceNavigation: true, showingFull: false }), 'compact');
    assert.equal(resolvePopupRenderMode({ displayStyle: 'ruby', inPlaceNavigation: true, showingFull: false }), 'ruby');
  });

  test('完整彈窗開着時懸停到頁面上的新詞（有位置，非原地導航）仍依設定', () => {
    assert.equal(resolvePopupRenderMode({ displayStyle: 'compact', inPlaceNavigation: false, showingFull: true }), 'compact');
  });
});

describe('src/content/index.js 彈窗內導航', () => {
  const src = readFileSync(new URL('../src/content/index.js', import.meta.url), 'utf8');

  test('所有原地導航的 showPopup(…, null) 呼叫都傳入 forceFull = true', () => {
    const calls = [...src.matchAll(/showPopup\(([^;]*?),\s*null(\s*,\s*(\w+))?\s*\)/g)];
    assert.ok(calls.length >= 4, `expected the in-popup navigation calls, found ${calls.length}`);
    for (const m of calls) assert.equal(m[3], 'true', `missing forceFull: ${m[0]}`);
  });

  test('showPopup 透過 resolvePopupRenderMode 決定模式，並記錄完整模式狀態', () => {
    assert.match(src, /resolvePopupRenderMode\(\{[\s\S]*?inPlaceNavigation: rect == null/);
    assert.match(src, /popupShowingFull = renderMode === 'full'/);
    assert.doesNotMatch(src, /popupDisplayStyle === 'compact' && !forceFull/);
    assert.doesNotMatch(src, /popupDisplayStyle === 'ruby' && !forceFull/);
  });
});

describe('精簡音標 / 內嵌注音：按鍵展開與收起完整詞典（resolveCompactExpandKeyAction）', () => {
  test('預設為 none（關閉）或在完整模式下皆忽略', () => {
    assert.equal(resolveCompactExpandKeyAction({
      displayStyle: 'compact',
      expandKey: 'none',
      key: 'Alt',
      popupVisible: true,
      showingFull: false,
    }), 'ignore');

    assert.equal(resolveCompactExpandKeyAction({
      displayStyle: 'full',
      expandKey: 'alt',
      key: 'Alt',
      popupVisible: true,
      showingFull: false,
    }), 'ignore');
  });

  test('精簡音標與內嵌注音模式下，小籤顯示中單獨敲擊設定按鍵展開完整詞典；再按一次收起', () => {
    const pairs = [
      ['alt', 'Alt'],
      ['ctrl', 'Control'],
      ['shift', 'Shift'],
      ['meta', 'Meta'],
    ];
    for (const displayStyle of ['compact', 'ruby']) {
      for (const [expandKey, key] of pairs) {
        assert.equal(resolveCompactExpandKeyAction({
          displayStyle,
          expandKey,
          key,
          popupVisible: true,
          showingFull: false,
        }), 'expand', `${displayStyle} + ${expandKey} expand`);

        assert.equal(resolveCompactExpandKeyAction({
          displayStyle,
          expandKey,
          key,
          popupVisible: true,
          showingFull: true,
        }), 'collapse', `${displayStyle} + ${expandKey} collapse`);
      }
    }
  });

  test('防誤觸：輸入框內、組合鍵、同時按住其他修飾鍵、或當前無小籤顯示時一律忽略', () => {
    const base = {
      displayStyle: 'compact',
      expandKey: 'shift',
      key: 'Shift',
      popupVisible: true,
      showingFull: false,
    };
    assert.equal(resolveCompactExpandKeyAction({ ...base, isEditable: true }), 'ignore');
    assert.equal(resolveCompactExpandKeyAction({ ...base, hadNonModifierKeyPressed: true }), 'ignore');
    assert.equal(resolveCompactExpandKeyAction({ ...base, otherModifiersHeld: true }), 'ignore');
    assert.equal(resolveCompactExpandKeyAction({ ...base, popupVisible: false }), 'ignore');
    assert.equal(resolveCompactExpandKeyAction({ ...base, key: 'Alt' }), 'ignore');
  });

  test('設定頁、content script 與五語系文案完整接線，且預設值為 none', () => {
    const optHtml = read('options.html');
    const optJs = read('options.js');
    const indexSrc = read('src/content/index.js');

    assert.match(optHtml, /id="compactExpandKeyContainer"/);
    assert.match(optHtml, /<select id="compactExpandKey"/);
    for (const v of ['none', 'alt', 'ctrl', 'shift', 'meta']) {
      assert.match(optHtml, new RegExp(`<select id="compactExpandKey"[\\s\\S]*?<option value="${v}"`), `option ${v}`);
    }

    assert.match(optJs, /compactExpandKeyContainer\.style\.display\s*=\s*\(isCompact\s*\|\|\s*isRuby\)\s*\?\s*'flex'\s*:\s*'none'/);
    assert.match(optJs, /result\.compactExpandKey\s*\|\|\s*'none'/);
    assert.match(optJs, /action:\s*'changeCompactExpandKey'/);

    assert.match(indexSrc, /let compactExpandKey = 'none'/);
    assert.match(indexSrc, /resolveCompactExpandKeyAction\(/);
    // keyup 中展開詞典判定必須先於段落翻譯，避免兩者設同一按鍵時同時觸發
    const expandIdx = indexSrc.indexOf('resolveCompactExpandKeyAction(');
    const paraIdx = indexSrc.indexOf("paragraphTransKey === 'double_shift'");
    assert.ok(expandIdx > 0 && paraIdx > expandIdx, '展開完整詞典優先於段落翻譯判定');

    for (const loc of ['zh_TW', 'zh_CN', 'en', 'ja', 'ko']) {
      const msgs = JSON.parse(read(`_locales/${loc}/messages.json`));
      assert.ok(msgs.optCompactExpandKey && msgs.optCompactExpandKey.message, `${loc}.optCompactExpandKey`);
      assert.ok(msgs.optCompactExpandKeyNone && msgs.optCompactExpandKeyNone.message, `${loc}.optCompactExpandKeyNone`);
    }
  });
});
