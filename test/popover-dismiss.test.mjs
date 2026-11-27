// node --test test/popover-dismiss.test.mjs
// 擴展頁面的下拉 / 浮出選單：點擊外部（即使被點擊的元素在捕獲或冒泡階段 stopPropagation）、Escape、
// 打開另一個選單、焦點離開、視窗失焦都要可靠地關閉；在選單內點擊不關閉。
import assert from 'node:assert/strict';
import { test, describe, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { createPopoverDismiss } from '../src/shared/popover-dismiss.js';

function setup() {
  const dom = new JSDOM(`<!doctype html><body>
    <div class="custom-select-wrapper" id="a"><div class="custom-select-trigger" id="aTrigger" tabindex="0">A</div><div class="custom-select-panel"><div class="custom-select-item" id="aItem">x</div></div></div>
    <div class="custom-select-wrapper" id="b"><div class="custom-select-trigger" id="bTrigger" tabindex="0">B</div><div class="custom-select-panel"></div></div>
    <button id="stopper">stops propagation</button>
    <input id="field">
    <main id="empty" style="height:200px"></main>
  </body>`);
  const { window } = dom;
  const doc = window.document;
  const ctl = createPopoverDismiss({ win: window });
  const make = (id) => {
    const el = doc.getElementById(id);
    const reasons = [];
    const reg = ctl.register({
      root: el,
      isOpen: () => el.classList.contains('open'),
      close: (reason) => { el.classList.remove('open'); reasons.push(reason); },
    });
    return { el, reasons, open: () => { el.classList.add('open'); reg.opened(); }, reg };
  };
  const press = (target, type = 'pointerdown') => target.dispatchEvent(new window.MouseEvent(type, { bubbles: true, cancelable: true, composed: true }));
  const key = (target, k) => target.dispatchEvent(new window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  return { window, doc, ctl, a: make('a'), b: make('b'), press, key };
}

describe('popover-dismiss', () => {
  let t;
  beforeEach(() => { t = setup(); });

  test('點擊空白處 → 關閉', () => {
    t.a.open();
    t.press(t.doc.getElementById('empty'));
    assert.equal(t.a.el.classList.contains('open'), false);
    assert.deepEqual(t.a.reasons, ['outside']);
  });

  test('被點擊的元素在冒泡階段 stopPropagation → 仍然關閉', () => {
    const stopper = t.doc.getElementById('stopper');
    for (const type of ['pointerdown', 'mousedown', 'click']) stopper.addEventListener(type, (e) => e.stopPropagation());
    t.a.open();
    t.press(stopper);
    assert.equal(t.a.el.classList.contains('open'), false);
  });

  test('頁面在 document 捕獲階段 stopPropagation / stopImmediatePropagation → 仍然關閉（window 捕獲更早）', () => {
    t.doc.addEventListener('pointerdown', (e) => e.stopImmediatePropagation(), true);
    t.doc.addEventListener('mousedown', (e) => e.stopImmediatePropagation(), true);
    t.a.open();
    t.press(t.doc.getElementById('stopper'));
    assert.equal(t.a.el.classList.contains('open'), false);
  });

  test('只有 mousedown（沒有 pointer 事件的環境）也會關閉', () => {
    t.a.open();
    t.press(t.doc.getElementById('empty'), 'mousedown');
    assert.equal(t.a.el.classList.contains('open'), false);
  });

  test('在選單內（觸發鈕、選項）按下 → 不關閉', () => {
    t.a.open();
    t.press(t.doc.getElementById('aTrigger'));
    t.press(t.doc.getElementById('aItem'));
    assert.equal(t.a.el.classList.contains('open'), true);
  });

  test('Escape → 關閉，並吃掉這次按鍵（後面的對話框不會同時被關）', () => {
    let pageSawEscape = false;
    t.doc.addEventListener('keydown', (e) => { if (e.key === 'Escape') pageSawEscape = true; });
    t.a.open();
    t.key(t.doc.getElementById('field'), 'Escape');
    assert.equal(t.a.el.classList.contains('open'), false);
    assert.deepEqual(t.a.reasons, ['escape']);
    assert.equal(pageSawEscape, false);
  });

  test('沒有打開的選單時 Escape 照常傳給頁面', () => {
    let pageSawEscape = false;
    t.doc.addEventListener('keydown', (e) => { if (e.key === 'Escape') pageSawEscape = true; });
    t.key(t.doc.body, 'Escape');
    assert.equal(pageSawEscape, true);
  });

  test('打開另一個選單 → 前一個關閉（同時只開一個）', () => {
    t.a.open();
    t.b.open();
    assert.equal(t.a.el.classList.contains('open'), false);
    assert.equal(t.b.el.classList.contains('open'), true);
    assert.deepEqual(t.a.reasons, ['another']);
  });

  test('焦點移到選單以外（例如 Tab 到輸入框）→ 關閉；焦點在選單內不關', () => {
    t.a.open();
    t.doc.getElementById('aTrigger').focus();
    assert.equal(t.a.el.classList.contains('open'), true);
    t.doc.getElementById('field').focus();
    assert.equal(t.a.el.classList.contains('open'), false);
    assert.deepEqual(t.a.reasons, ['focus']);
  });

  test('視窗失焦（切到其他分頁 / 應用程式）→ 全部關閉', () => {
    t.a.open();
    t.window.dispatchEvent(new t.window.Event('blur'));
    assert.equal(t.a.el.classList.contains('open'), false);
    assert.deepEqual(t.a.reasons, ['blur']);
  });

  test('root 可以是多個元素（觸發鈕 + 浮出面板分開的選單）', () => {
    const btn = t.doc.getElementById('stopper');
    const menu = t.doc.getElementById('empty');
    let open = true;
    t.ctl.register({ root: [btn, menu], isOpen: () => open, close: () => { open = false; } });
    t.press(btn);
    t.press(menu);
    assert.equal(open, true);
    t.press(t.doc.getElementById('field'));
    assert.equal(open, false);
  });

  test('unregister 之後不再管理', () => {
    t.a.open();
    t.a.reg.unregister();
    t.press(t.doc.getElementById('empty'));
    assert.equal(t.a.el.classList.contains('open'), true);
  });
});

describe('各頁面接線', () => {
  const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

  test('popover-dismiss.js 由 build.mjs 打包成全域 JyutPopoverDismiss，並列入打包清單', () => {
    assert.match(read('build.mjs'), /in: 'src\/shared\/popover-dismiss\.js', out: 'popover-dismiss\.js', globalName: 'JyutPopoverDismiss'/);
    assert.match(read('scripts/package.sh'), /popover-dismiss\.js \\/);
  });

  test('設定頁、生詞本、新版說明都在頁面腳本之前載入 popover-dismiss.js', () => {
    for (const [page, script] of [['options.html', 'options.js'], ['wordbook.html', 'wordbook.js'], ['whats-new.html', 'whats-new.js']]) {
      const html = read(page);
      const i = html.indexOf('<script src="popover-dismiss.js"></script>');
      const j = html.indexOf(`src="${script}"`);
      assert.ok(i > 0 && j > i, page);
    }
  });

  test('設定頁自訂下拉登記到統一關閉控制，打開時關掉其他選單', () => {
    const src = read('options.js');
    const i = src.indexOf('function buildSingleCustomSelect(select)');
    const body = src.slice(i, src.indexOf('function initCustomSelects()', i));
    assert.match(body, /popoverDismiss\.register\(\{\s*root: wrapper,/);
    assert.match(body, /if \(dismiss\) dismiss\.opened\(\);/);
    assert.match(body, /aria-expanded/);
  });

  test('生詞本的匯出選單、表頭選單、詞典搜尋下拉、資料夾選單、右鍵選單全部登記', () => {
    const src = read('wordbook.js');
    for (const name of ['exportPopover', 'tableHeaderPopover', 'dictPopover', 'folderMenuPopover', 'customContextPopover']) {
      assert.match(src, new RegExp(`const ${name} = `), name);
      assert.match(src, new RegExp(`${name}\\.opened\\(\\)`), `${name}.opened`);
    }
  });

  test('新版說明的語言選單使用統一關閉控制', () => {
    assert.match(read('whats-new.js'), /getPopoverDismiss\(\)\.register\(\{\s*root: wrapper,/);
  });
});
