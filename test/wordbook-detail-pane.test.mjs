// node --test test/wordbook-detail-pane.test.mjs
// 生詞本右側詞典詳情欄重用 popup.css 的 #cantonese-popup-dict 標記，但它不是懸浮窗：
// popup.css 的默認變量是書布色板（象牙白詞頭、米色紙面），懸浮窗的標題帶 / 固定詞頭 / 序號網格亦會漏進來。
// 鎖定：詳情欄在淺色與深色模式都把 --popup-* 重映射到生詞本自身的 token，並以更高特異度覆蓋懸浮窗版式。
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const html = read('wordbook.html');
const js = read('wordbook.js');
const popupCss = read('popup.css');

const styleText = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');

/** Declarations of the first rule whose selector list contains `selector` exactly. */
function ruleBody(css, selector) {
  const re = /([^{}]+)\{([^{}]*)\}/g;
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
  let m;
  while ((m = re.exec(src))) {
    const selectors = m[1].split(',').map((s) => s.trim());
    if (selectors.includes(selector)) return m[2];
  }
  return null;
}

const decl = (body, prop) => {
  const m = body && body.match(new RegExp(`(?:^|;|\\s)${prop.replace(/[-]/g, '\\-')}\\s*:\\s*([^;]+);`));
  return m ? m[1].trim() : null;
};

const PANE = '#detailScrollBody #cantonese-popup-dict';

describe('生詞本詞典詳情欄', () => {
  test('詳情欄的 #cantonese-popup-dict 仍包在 #detailScrollBody 內（覆蓋規則的前提）', () => {
    assert.match(js, /id="detailScrollBody"[^>]*>\s*<div id="cantonese-popup-dict"/);
  });

  test('淺色模式（無主題前綴）亦重映射詞頭墨色與紙面，不落回書布默認值', () => {
    const body = ruleBody(styleText, PANE);
    assert.ok(body, `${PANE} 規則不存在`);
    assert.equal(decl(body, '--popup-bg'), 'transparent');
    assert.equal(decl(body, '--popup-word-color'), 'var(--text-primary)');
    assert.equal(decl(body, '--popup-text'), 'var(--text-primary)');
    assert.equal(decl(body, '--jy-cloth'), 'transparent');
    // 書布默認值是象牙白 #FFF7F3：若詳情欄沒有覆蓋，淺色頁面上詞頭幾乎不可見
    assert.match(popupCss, /--popup-word-color:\s*#FFF7F3/i, 'popup.css 默認值已變，請重新檢查本測試的前提');
  });

  test('深色模式只覆蓋字面色值，其餘沿用頁面 token', () => {
    const body = ruleBody(styleText, `:root[data-theme="dark"] ${PANE}`);
    assert.ok(body);
    assert.ok(decl(body, '--popup-accent'));
    assert.ok(decl(body, '--popup-def-yue'));
  });

  test('標題帶：透明底、無懸浮窗的 sticky / 內距 / overflow 版式', () => {
    const header = ruleBody(styleText, `${PANE} .popup-main > .word-section`);
    assert.ok(header);
    assert.equal(decl(header, 'background'), 'transparent');
    assert.equal(decl(header, 'position'), 'static');
    assert.equal(decl(header, 'margin'), '0');

    const main = ruleBody(styleText, `${PANE} .popup-main`);
    assert.equal(decl(main, 'display'), 'block');
    assert.equal(decl(main, 'overflow'), 'visible');
  });

  test('釋義不用懸浮窗的序號網格', () => {
    const item = ruleBody(styleText, `${PANE} .def-item`);
    assert.equal(decl(item, 'display'), 'block');
    const before = ruleBody(styleText, `${PANE} .def-item::before`);
    assert.equal(decl(before, 'content'), 'none');
  });

  test('覆蓋規則的特異度（兩個 ID）高於 popup.css 中所有 #cantonese-popup-dict 規則（一個 ID）', () => {
    const selectors = [...popupCss.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{/g)]
      .flatMap((m) => m[1].split(','))
      .map((s) => s.trim())
      .filter((s) => s.includes('#cantonese-popup-dict'));
    assert.ok(selectors.length > 0);
    for (const s of selectors) {
      const ids = (s.match(/#[\w-]+/g) || []).length;
      assert.ok(ids < 2, `popup.css 選擇器有 ${ids} 個 ID，可能壓過生詞本詳情欄的覆蓋：${s}`);
    }
  });
});
