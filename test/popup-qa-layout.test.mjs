// node --test test/popup-qa-layout.test.mjs
// AI 問答框開着時，點釋義展開例句仍要放寬到 640px；例句已展開時打開問答也不能把彈窗壓回 320px。
// 快速雙擊釋義 / 詞性分頁不應誤開問答。
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { applyQaWidth, setExamplesExpanded, shouldOpenQaOnDblclick } from '../src/content/popup-qa-layout.js';

function setup() {
  const dom = new JSDOM(`<!doctype html><body>
    <div id="cantonese-popup-dict" style="width: 320px">
      <div class="popup-inner">
        <div class="popup-container">
          <div class="popup-main">
            <div class="popup-headword" id="head">讀音</div>
            <div class="pos-tab-pill" id="pill"><span id="pillLabel">名詞</span></div>
            <div class="def-item has-examples" id="def"><span id="defText">字詞嘅發音</span></div>
            <div class="def-item" id="plainDef">冇例句</div>
            <a class="see-also-link" id="link">讀</a>
          </div>
          <div class="popup-examples" style="display:none"></div>
        </div>
      </div>
    </div>
    <div id="cantonese-translate-popup"><div class="popup-inner"></div></div>
  </body>`);
  const doc = dom.window.document;
  const popup = doc.getElementById('cantonese-popup-dict');
  // 模擬 index.js 的 .has-examples 點擊處理：切換例句欄
  const def = doc.getElementById('def');
  def.addEventListener('click', () => {
    const open = !def.classList.contains('active');
    def.classList.toggle('active', open);
    setExamplesExpanded(popup, open);
  });
  return { doc, popup, def, translate: doc.getElementById('cantonese-translate-popup') };
}

const widthOf = (el) => ({
  width: el.style.getPropertyValue('width'),
  maxWidth: el.style.getPropertyValue('max-width'),
  minWidth: el.style.getPropertyValue('min-width'),
  important: el.style.getPropertyPriority('width'),
});

describe('popup-qa-layout', () => {
  test('問答開着時點 .has-examples → 640px，再點 → 320px，沒有 320px 上限殘留', () => {
    const { popup, def } = setup();
    applyQaWidth(popup);
    assert.deepEqual(widthOf(popup), { width: '320px', maxWidth: '', minWidth: '', important: '' });

    def.click();
    assert.equal(popup.classList.contains('expanded-mode'), true);
    assert.deepEqual(widthOf(popup), { width: '640px', maxWidth: '', minWidth: '', important: '' });

    def.click();
    assert.equal(popup.classList.contains('expanded-mode'), false);
    assert.deepEqual(widthOf(popup), { width: '320px', maxWidth: '', minWidth: '', important: '' });
  });

  test('例句已展開（640px）時打開問答 → 保持 640px', () => {
    const { popup, def } = setup();
    def.click();
    applyQaWidth(popup);
    assert.equal(popup.classList.contains('expanded-mode'), true);
    assert.deepEqual(widthOf(popup), { width: '640px', maxWidth: '', minWidth: '', important: '' });
  });

  test('清掉舊版殘留的 320px !important 上限，例句仍可展開', () => {
    const { popup, def } = setup();
    for (const p of ['width', 'min-width', 'max-width']) popup.style.setProperty(p, '320px', 'important');
    applyQaWidth(popup);
    def.click();
    assert.deepEqual(widthOf(popup), { width: '640px', maxWidth: '', minWidth: '', important: '' });
  });

  test('翻譯浮窗（沒有例句欄）問答時仍固定 320px，避免 loading 時收縮', () => {
    const { translate } = setup();
    applyQaWidth(translate);
    assert.deepEqual(widthOf(translate), { width: '320px', maxWidth: '320px', minWidth: '320px', important: 'important' });
    assert.equal(translate.querySelector('.popup-inner').style.getPropertyValue('width'), '100%');
  });

  test('雙擊釋義（含其中文字）、詞性分頁、連結不開問答；標題與一般釋義可以', () => {
    const { doc } = setup();
    for (const id of ['def', 'defText', 'pill', 'pillLabel', 'link']) {
      assert.equal(shouldOpenQaOnDblclick(doc.getElementById(id)), false, id);
    }
    assert.equal(shouldOpenQaOnDblclick(doc.getElementById('defText').firstChild), false, 'text node');
    for (const id of ['head', 'plainDef']) {
      assert.equal(shouldOpenQaOnDblclick(doc.getElementById(id)), true, id);
    }
    assert.equal(shouldOpenQaOnDblclick(null), false);
  });
});

describe('src/content/index.js 接線', () => {
  const src = readFileSync(new URL('../src/content/index.js', import.meta.url), 'utf8');

  test('showPopupQA 不再把詞典彈窗鎖成 320px !important，改用 applyQaWidth', () => {
    const i = src.indexOf('function showPopupQA(activePopup)');
    const body = src.slice(i, i + 6000);
    assert.match(body, /applyQaWidth\(activePopup\)/);
    assert.doesNotMatch(body, /setProperty\('(max-|min-)?width', '320px', 'important'\)/);
  });

  test('例句展開 / 收起與詞性分頁都經由 setExamplesExpanded', () => {
    assert.doesNotMatch(src, /popup\.style\.width = '640px'/);
    assert.ok((src.match(/setExamplesExpanded\(popup, (true|false)\)/g) || []).length >= 3);
  });

  test('詞典彈窗的雙擊處理經由 shouldOpenQaOnDblclick', () => {
    assert.match(src, /popup\.addEventListener\('dblclick', \(e\) => \{\s*if \(!shouldOpenQaOnDblclick\(e\.target\)\) return;/);
  });
});
