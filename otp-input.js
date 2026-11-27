/**
 * 分格驗證碼輸入（設定頁與生詞本的登入視窗共用）
 *
 * 一般 <script> 載入（wordbook.js 不是 module），掛在 globalThis.JyutOtpInput；
 * options.js（module）在它之後執行，也從 globalThis 取用。
 *
 *   const otp = JyutOtpInput.create(container, { onComplete, onSubmit });
 *   otp.getValue() / otp.clear() / otp.focus() / otp.setDisabled(bool) / otp.setInvalid(bool)
 *
 * 行為：只收數字；輸入後跳到下一格；Backspace 清除本格並退回上一格；左右方向鍵移動；
 * 在任何一格貼上（或瀏覽器自動填入）完整驗證碼會填滿所有格；Enter 觸發 onSubmit；
 * 填滿時觸發 onComplete（由呼叫端防止重複送出）。
 */
(function (root) {
  'use strict';

  const DEFAULT_LENGTH = 6;

  /** 只保留 ASCII 數字（全形數字先轉半形，方便中文輸入法使用者） */
  function digitsOnly(value) {
    return String(value ?? '')
      .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFF10 + 48))
      .replace(/[^0-9]/g, '');
  }

  function create(container, options = {}) {
    if (!container) throw new Error('JyutOtpInput.create: container is required');
    const length = options.length || DEFAULT_LENGTH;
    const label = options.label || '驗證碼';
    const doc = container.ownerDocument;

    container.classList.add('jyut-otp');
    container.setAttribute('role', 'group');
    container.setAttribute('aria-label', `${length} 位${label}`);
    container.replaceChildren();

    /** @type {HTMLInputElement[]} */
    const boxes = [];
    for (let i = 0; i < length; i++) {
      const box = doc.createElement('input');
      box.type = 'text';
      box.className = 'jyut-otp-box';
      box.inputMode = 'numeric';
      box.setAttribute('inputmode', 'numeric');
      box.setAttribute('pattern', '[0-9]*');
      // 只有第一格接受瀏覽器 / 系統的一次性驗證碼自動填入；不設 maxlength，自動填入的整串由 input 事件分配
      box.setAttribute('autocomplete', i === 0 ? 'one-time-code' : 'off');
      box.setAttribute('aria-label', `${label}第 ${i + 1} 位（共 ${length} 位）`);
      box.spellcheck = false;
      box.dataset.index = String(i);
      container.appendChild(box);
      boxes.push(box);
    }

    let lastReported = '';

    const getValue = () => boxes.map((b) => b.value).join('');
    const isComplete = () => boxes.every((b) => b.value.length === 1);

    function focusBox(i) {
      const box = boxes[Math.max(0, Math.min(length - 1, i))];
      box.focus();
      box.select();
    }

    function paint() {
      for (const b of boxes) b.classList.toggle('is-filled', b.value !== '');
    }

    function changed() {
      paint();
      container.classList.remove('is-invalid');
      const value = getValue();
      if (value === lastReported) return;
      lastReported = value;
      options.onChange?.(value);
      if (isComplete()) options.onComplete?.(value);
    }

    /** 從第 start 格開始依序填入；回傳下一個要聚焦的格子 */
    function fill(digits, start) {
      let i = start;
      for (const d of digits) {
        if (i >= length) break;
        boxes[i].value = d;
        i++;
      }
      return Math.min(i, length - 1);
    }

    /** 整串（貼上 / 自動填入）：滿 length 位就從第一格起填滿，否則從目前這格往後填 */
    function distribute(digits, from) {
      const start = digits.length >= length ? 0 : from;
      const chunk = digits.slice(0, length - start);
      if (start === 0 && digits.length >= length) for (const b of boxes) b.value = '';
      const next = fill(chunk, start);
      changed();
      focusBox(isComplete() ? length - 1 : next);
    }

    boxes.forEach((box, i) => {
      box.addEventListener('focus', () => box.select());

      box.addEventListener('input', () => {
        const prev = box.dataset.prev || '';
        let digits = digitsOnly(box.value);
        // 已有數字的格子再輸入一個：保留新輸入的那個
        if (digits.length === 2 && prev && digits.includes(prev)) {
          digits = digits.startsWith(prev) ? digits.slice(1) : digits.slice(0, 1);
        }
        if (digits.length <= 1) {
          box.value = digits;
          box.dataset.prev = digits;
          changed();
          if (digits && i < length - 1) focusBox(i + 1);
          return;
        }
        distribute(digits, i);
        for (const b of boxes) b.dataset.prev = b.value;
      });

      box.addEventListener('paste', (e) => {
        const text = e.clipboardData?.getData('text') ?? '';
        e.preventDefault();
        const digits = digitsOnly(text);
        if (!digits) return;
        distribute(digits, i);
        for (const b of boxes) b.dataset.prev = b.value;
      });

      box.addEventListener('keydown', (e) => {
        if (e.isComposing) return;
        switch (e.key) {
          case 'Backspace': {
            e.preventDefault();
            if (box.value) {
              box.value = '';
              box.dataset.prev = '';
              changed();
              if (i > 0) focusBox(i - 1);
            } else if (i > 0) {
              const prevBox = boxes[i - 1];
              prevBox.value = '';
              prevBox.dataset.prev = '';
              changed();
              focusBox(i - 1);
            }
            break;
          }
          case 'Delete':
            e.preventDefault();
            box.value = '';
            box.dataset.prev = '';
            changed();
            break;
          case 'ArrowLeft':
            e.preventDefault();
            focusBox(i - 1);
            break;
          case 'ArrowRight':
            e.preventDefault();
            focusBox(i + 1);
            break;
          case 'Home':
            e.preventDefault();
            focusBox(0);
            break;
          case 'End':
            e.preventDefault();
            focusBox(length - 1);
            break;
          case 'Enter':
            e.preventDefault();
            options.onSubmit?.(getValue());
            break;
          default:
            // 擋掉非數字的單一字元（快捷鍵、Tab 等照常）
            if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && !/[0-9０-９]/.test(e.key)) {
              e.preventDefault();
            }
        }
      });
    });

    return {
      element: container,
      boxes,
      getValue,
      isComplete,
      focus() {
        const firstEmpty = boxes.findIndex((b) => !b.value);
        focusBox(firstEmpty === -1 ? length - 1 : firstEmpty);
      },
      clear() {
        for (const b of boxes) {
          b.value = '';
          b.dataset.prev = '';
        }
        lastReported = '';
        paint();
        container.classList.remove('is-invalid');
      },
      setValue(value) {
        const digits = digitsOnly(value).slice(0, length);
        boxes.forEach((b, i) => {
          b.value = digits[i] || '';
          b.dataset.prev = b.value;
        });
        lastReported = getValue();
        paint();
      },
      setDisabled(disabled) {
        for (const b of boxes) b.disabled = !!disabled;
        container.classList.toggle('is-disabled', !!disabled);
      },
      setInvalid(invalid) {
        container.classList.toggle('is-invalid', !!invalid);
      },
    };
  }

  root.JyutOtpInput = { create, digitsOnly, DEFAULT_LENGTH };
})(globalThis);
