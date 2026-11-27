// node --test test/otp-input.test.mjs
// 分格驗證碼輸入（otp-input.js）：設定頁與生詞本的登入視窗共用。
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const SOURCE = readFileSync(new URL('../otp-input.js', import.meta.url), 'utf8');

function mount(options = {}) {
  const dom = new JSDOM('<!doctype html><div id="otp"></div>', { runScripts: 'outside-only' });
  const { window } = dom;
  window.eval(SOURCE);
  const events = { complete: [], submit: [], change: [] };
  const otp = window.JyutOtpInput.create(window.document.getElementById('otp'), {
    onComplete: (v) => events.complete.push(v),
    onSubmit: (v) => events.submit.push(v),
    onChange: (v) => events.change.push(v),
    ...options,
  });
  const active = () => otp.boxes.indexOf(window.document.activeElement);
  const type = (i, text) => {
    const box = otp.boxes[i];
    box.focus();
    for (const ch of text) {
      const ev = new window.KeyboardEvent('keydown', { key: ch, bubbles: true, cancelable: true });
      if (!box.dispatchEvent(ev)) continue; // 被擋下的按鍵不會輸入
      box.value = box.value + ch;
      box.dispatchEvent(new window.Event('input', { bubbles: true }));
    }
  };
  const key = (i, k) => {
    const ev = new window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
    otp.boxes[i].dispatchEvent(ev);
    return ev.defaultPrevented;
  };
  const paste = (i, text) => {
    const ev = new window.Event('paste', { bubbles: true, cancelable: true });
    ev.clipboardData = { getData: () => text };
    otp.boxes[i].dispatchEvent(ev);
  };
  return { window, otp, events, type, key, paste, active };
}

describe('分格驗證碼輸入', () => {
  test('六格、無障礙屬性與一次性驗證碼自動填入', () => {
    const { otp } = mount();
    assert.equal(otp.boxes.length, 6);
    assert.equal(otp.element.getAttribute('role'), 'group');
    otp.boxes.forEach((b, i) => {
      assert.equal(b.getAttribute('inputmode'), 'numeric');
      assert.match(b.getAttribute('aria-label'), new RegExp(`第 ${i + 1} 位`));
      assert.equal(b.getAttribute('autocomplete'), i === 0 ? 'one-time-code' : 'off');
    });
  });

  test('輸入數字自動跳到下一格，填滿時觸發一次 onComplete', () => {
    const { otp, events, type, active } = mount();
    type(0, '1');
    assert.equal(active(), 1);
    type(1, '2');
    type(2, '3');
    type(3, '4');
    type(4, '5');
    assert.deepEqual(events.complete, []);
    type(5, '6');
    assert.equal(otp.getValue(), '123456');
    assert.deepEqual(events.complete, ['123456']);
  });

  test('只收數字（全形數字轉半形）', () => {
    const { otp, type, key } = mount();
    assert.equal(key(0, 'a'), true, '字母被擋下');
    type(0, 'x');
    assert.equal(otp.getValue(), '');
    type(0, '７');
    assert.equal(otp.getValue(), '7');
    assert.equal(key(0, 'Tab'), false, 'Tab 照常');
  });

  test('Backspace 清除本格並退回上一格；空格時清除上一格', () => {
    const { otp, type, key, active } = mount();
    type(0, '1');
    type(1, '2');
    type(2, '3');
    // 焦點在第 4 格（空）：Backspace 清除第 3 格並退回
    assert.equal(active(), 3);
    key(3, 'Backspace');
    assert.equal(otp.getValue(), '12');
    assert.equal(active(), 2);
    // 第 2 格有值：清除並退回第 1 格
    otp.boxes[1].focus();
    key(1, 'Backspace');
    assert.equal(otp.boxes[1].value, '');
    assert.equal(active(), 0);
  });

  test('左右方向鍵在格子之間移動', () => {
    const { key, active, otp } = mount();
    otp.boxes[2].focus();
    key(2, 'ArrowRight');
    assert.equal(active(), 3);
    key(3, 'ArrowLeft');
    key(2, 'ArrowLeft');
    assert.equal(active(), 1);
    key(1, 'ArrowLeft');
    key(0, 'ArrowLeft');
    assert.equal(active(), 0, '不會超出第一格');
  });

  test('在任何一格貼上完整驗證碼都會填滿六格', () => {
    const { otp, events, paste } = mount();
    paste(3, ' 654-321 ');
    assert.equal(otp.getValue(), '654321');
    assert.deepEqual(events.complete, ['654321']);
  });

  test('貼上部分數字從目前這格開始填', () => {
    const { otp, paste, active } = mount();
    paste(2, '98');
    assert.deepEqual([...otp.boxes].map((b) => String(b.value)), ['', '', '9', '8', '', '']);
    assert.equal(active(), 4);
  });

  test('瀏覽器把整串驗證碼自動填入第一格時分配到六格', () => {
    const { otp, events, window } = mount();
    otp.boxes[0].value = '246810';
    otp.boxes[0].dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.equal(otp.getValue(), '246810');
    assert.deepEqual(events.complete, ['246810']);
  });

  test('已有數字的格子再輸入：保留新輸入的數字', () => {
    const { otp, type, window } = mount();
    type(0, '1');
    otp.boxes[0].value = '19'; // 游標在原數字之後輸入 9
    otp.boxes[0].dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.equal(otp.boxes[0].value, '9');
  });

  test('Enter 觸發 onSubmit；clear / setDisabled / setInvalid', () => {
    const { otp, events, type, key } = mount();
    type(0, '1');
    type(1, '2');
    key(1, 'Enter');
    assert.deepEqual(events.submit, ['12']);
    otp.setInvalid(true);
    assert.ok(otp.element.classList.contains('is-invalid'));
    otp.setDisabled(true);
    assert.ok(otp.boxes.every((b) => b.disabled));
    otp.setDisabled(false);
    otp.clear();
    assert.equal(otp.getValue(), '');
    assert.ok(!otp.element.classList.contains('is-invalid'));
  });

  test('值沒有改變時不重複觸發 onComplete（配合呼叫端的 in-flight 防重複送出）', () => {
    const { otp, events, paste } = mount();
    paste(0, '111111');
    paste(0, '111111');
    assert.deepEqual(events.complete, ['111111']);
    otp.clear();
    paste(0, '111111');
    assert.equal(events.complete.length, 2, 'clear 後重新填滿可再次送出');
  });
});
