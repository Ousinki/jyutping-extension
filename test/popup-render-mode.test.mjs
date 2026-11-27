// node --test test/popup-render-mode.test.mjs
// 精簡 / Ruby 模式下展開成完整詞典後，彈窗內導航（子詞面板、see also、粵語說法連結）不可縮回小標籤。
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import { resolvePopupRenderMode } from '../src/content/popup-render-mode.js';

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
